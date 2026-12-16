"use client";

import { useLocale, useT } from "@/lib/i18n";
import { outdatedViews, refreshTaskViews } from "@/lib/designs/requestViews";
import { WORK_ORDER_VERSION } from "@/lib/designs/workOrder";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Armchair, Check, MessageSquare, PencilRuler, Trash2, X } from "lucide-react";
import { Header } from "@/components/shatably/Header";
import { authSession } from "@/lib/auth/client";
import { formatPrice, sortOffers } from "@/lib/plan/pricing";
import { supabase } from "@/lib/supabase/client";
import {
  acceptBid, advanceTask, bidTotals, cancelTask, listProposals, loadTask, myReview, onMessages, rejectBid, reviewVendor, reviseBid, taskMessages, vendorProfile,
  type BidRow, type Message, type Proposal, type RequestViews, type TaskRow, type VendorProfileData,
} from "@/lib/tasks";
import type { VendorProfile } from "@/lib/vendor/types";
import { DesignSpecAssets, DesignSpecFacts, DesignSpecView } from "./DesignSpecView";
import { ReportButton } from "./ReportButton";
import { AcceptDialog, AcceptSummary, BidComparison } from "./BidComparison";
import { implAction, loadImplementation, MILESTONE_TITLE, mySummaries, NEXT_SHORT, raiseComplaint, respondToComplaint, uploadEvidence, type Summary } from "@/lib/implementation";
import { Implementation, NEXT, type ImplApi } from "./Implementation";
import { RaiseComplaint } from "./RaiseComplaint";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { RequestHeader, type MenuItem, type TabItem } from "./request/Header";
import { Offers } from "./request/Offers";
import { Messages } from "./request/Messages";
import { MobileFold, ModelPreview, panel, SpecSection } from "./request/Spec";
import { ChosenVendor, MyBidSummary, OverviewStatus, RequestProgress, StatusCard } from "./request/Context";
import { Proposals } from "./request/Proposals";
import { RequestRoom } from "./request/RequestRoom";
import { RoomReportButton } from "./RoomReportButton";
import { ReviewForm } from "./request/ReviewForm";
import { VendorBid } from "./request/VendorBid";

const STATUS: Record<TaskRow["status"], string> = {
  published: "Receiving bids",
  awarded: "Vendor chosen",
  in_progress: "In progress",
  completed: "Completed",
  cancelled: "Cancelled",
};

const TONE: Record<TaskRow["status"], string> = {
  published: "bg-amber-50 text-amber-800 ring-amber-200",
  awarded: "bg-sky-50 text-sky-800 ring-sky-200",
  in_progress: "bg-indigo-50 text-indigo-800 ring-indigo-200",
  completed: "bg-emerald-50 text-emerald-800 ring-emerald-200",
  cancelled: "bg-slate-100 text-slate-500 ring-slate-200",
};

type Tab = "overview" | "offers" | "messages" | "implementation";

/** One request, as a workspace with tabs. What leads follows the request's state: the model and specification while
 * waiting for offers, the offers once they arrive, the implementation once a vendor is chosen, the completion and the
 * review at the end. The side column holds the context (the chosen vendor and agreement, the model, small). A vendor
 * sees the full specification, asks questions, bids, revises or withdraws, and follows the work once hired. */
export function TaskDetail({ id }: { id: string }) {
  const t = useT();
  const [vendor, setVendor] = useState<VendorProfile | null>(null);
  const [me, setMe] = useState<string | null>(null);
  const [task, setTask] = useState<TaskRow | null>(null);
  const [bids, setBids] = useState<BidRow[]>([]);
  const [profiles, setProfiles] = useState<Record<string, VendorProfileData | null>>({});
  const [messages, setMessages] = useState<Message[]>([]);
  const [piece, setPiece] = useState<string | null>(null);
  const roomRef = useRef<HTMLDivElement>(null); // the room viewer: a piece picked in the list below scrolls back to it
  /** The whole room as the viewer shows it, for the report's first page: back to the whole room if a piece is alone,
   * then read in the frame the viewer has just drawn (so the picture is not blank). */
  const roomPicture = async (): Promise<Blob | null> => {
    if (piece) {
      setPiece(null);
      await new Promise((r) => setTimeout(r, 1200)); // the whole room loads and its camera settles
    }
    const canvas = roomRef.current?.querySelector("canvas");
    if (!canvas) return null;
    return new Promise((done) => requestAnimationFrame(() => canvas.toBlob(done, "image/jpeg", 0.92)));
  };
  const [now] = useState(() => Date.now()); // "days left" counts from when the page opened
  const [proposals, setProposals] = useState<Proposal[]>([]);
  // ?chat=<vendor id>: opened from a notification.
  const search = useSearchParams();
  const [chatWith, setChatWith] = useState<string | null>(search.get("chat"));
  // ?sent=1: just published from the custom request form.
  const justSent = search.get("sent") === "1";
  const [review, setReview] = useState<{ rating: number; comment: string } | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<Summary | null>(null); // the implementation's state, when there is an agreement
  const [tab, setTab] = useState<Tab | null>(search.get("chat") ? "messages" : null); // null: the state's own tab
  const [comparing, setComparing] = useState<string[] | null>(null); // bids compared side by side, in place
  const [offer, setOffer] = useState<BidRow | null>(null); // one offer in full
  const [choosing, setChoosing] = useState<BidRow | null>(null); // the confirmation before choosing a vendor
  const [bidOpen, setBidOpen] = useState(false); // the vendor's bid form, in a popup

  const reload = useCallback(async () => {
    const next = await loadTask(id);
    setTask(next.task);
    setBids(next.bids);
    const thread = await taskMessages(id).catch(() => [] as Message[]);
    setMessages(thread);
    // Before proposals.sql (or for plan requests) there are none.
    const offered = next.task?.spec.design ? await listProposals(id).catch(() => [] as Proposal[]) : [];
    setProposals(offered);
    if (next.task?.status === "completed") setReview(await myReview(id));
    if (next.task?.awarded_bid_id) setSummary((await mySummaries())[id] ?? null);
    // Bidders, and vendors who wrote before bidding.
    const ids = [...new Set([...next.bids.map((b) => b.vendor_id), ...thread.map((m) => m.vendor_id), ...offered.map((p) => p.vendor_id)])];
    const loaded = await Promise.all(ids.map((v) => vendorProfile(v).catch(() => null)));
    setProfiles(Object.fromEntries(ids.map((v, i) => [v, loaded[i]])));
  }, [id]);

  // One first load per request: React runs effects twice in development, and a second load replaced the request with
  // a copy, so the model was painted again (the page "loaded twice"). The ref outlives that second run.
  const firstLoad = useRef<string | null>(null);
  useEffect(() => {
    if (firstLoad.current === id) return;
    firstLoad.current = id;
    void authSession().then(async ({ data }) => {
      const uid = data.session?.user.id ?? null;
      setMe(uid);
      if (uid) {
        const profile = await supabase().from("vendors").select("*").eq("id", uid).maybeSingle();
        setVendor(profile.data);
      }
      reload().catch((e: Error) => setError(e.message));
    });
  }, [id, reload]);

  // Live: messages of this task arrive as they are sent (each user only receives what they may read).
  useEffect(() => onMessages(id, (m) => setMessages((list) => (list.some((x) => x.id === m.id) ? list : [...list, m]))), [id]);

  const router = useRouter();
  const act = async (work: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      await work();
      await reload();
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const mine = Boolean(task && me === task.customer_id);
  // The customer's request with pictures from before dimensions were written on the parts: made again from its frozen
  // model in the background (the report, here and for vendors, then shows them).
  const locale = useLocale();
  // One job per pictures version: a page left open while the pictures gain something (part pictures) makes them again.
  const viewsJob = useRef<{ version: number; job: Promise<RequestViews | null> } | null>(null);
  const refreshViews = (): Promise<RequestViews | null> => {
    if (!task?.spec.design || !mine || !outdatedViews(task.spec.design)) return Promise.resolve(null);
    if (viewsJob.current?.version !== WORK_ORDER_VERSION) {
      const job = refreshTaskViews(task.id, task.spec.design, locale === "ar" ? "ar" : "en")
        // The request on this page has the new pictures from now on (no second run, no stale check).
        .then((views) => {
          setTask((now) => (now?.spec.design ? { ...now, spec: { ...now.spec, design: { ...now.spec.design, views } } } : now));
          return views;
        })
        .catch((caught) => {
          viewsJob.current = null;
          throw caught;
        });
      viewsJob.current = { version: WORK_ORDER_VERSION, job };
    }
    return viewsJob.current.job;
  };
  useEffect(() => {
    void refreshViews().catch(() => undefined); // retried (with its error shown) when the report is downloaded
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per request, when it is known to be the customer's
  }, [task?.id, mine]);
  const myBid = bids.find((b) => b.vendor_id === me);
  const hired = bids.find((b) => b.id === task?.awarded_bid_id) ?? null;
  // A bid accepted with structured terms has an agreement and its milestones (supabase/implementation.sql); older
  // ones keep the two-step flow.
  const agreed = Boolean(hired?.initial_payment_type);
  const hiredMe = Boolean(hired && hired.vendor_id === me);
  const party = mine || hiredMe;
  const implApi = useMemo<ImplApi>(() => ({
    load: () => loadImplementation(id),
    action: (action, payload, key, revision) => implAction(id, action, payload, key, revision),
    upload: (file) => uploadEvidence(id, file),
    complain: (category, description, files, key) => raiseComplaint(id, category, description, files, key),
    respond: (complaint, body, files) => respondToComplaint(complaint, body, files),
  }), [id]);
  const open = task?.status === "published";
  const live = task && task.status !== "cancelled";
  const requested = task?.spec.quantity ?? 1;
  const threadOf = (vendorId: string) => messages.filter((m) => m.vendor_id === vendorId);
  const unreadOf = (vendorId: string) => threadOf(vendorId).filter((m) => m.sender_id !== me && !m.read_at).length;
  const unreadAll = messages.filter((m) => m.sender_id !== me && !m.read_at).length;
  const name = (vendorId: string) => profiles[vendorId]?.vendor.name ?? t("Vendor");
  // Offers by the whole request's total (per-piece quotes and other quantities compare fairly); withdrawn ones hidden.
  const shownBids = sortOffers(bids.filter((b) => b.status !== "withdrawn"), "price", requested, (v) => profiles[v]?.stats.rating ?? null, task?.awarded_bid_id ?? null);
  const waiting = open ? shownBids.filter((b) => b.status === "submitted") : shownBids; // rejected ones stay listed, not counted
  // Vendors who asked something without bidding (yet): the customer sees and answers them too.
  const askers = [...new Set(messages.filter((m) => m.sender_id === m.vendor_id).map((m) => m.vendor_id))].filter((v) => !bids.some((b) => b.vendor_id === v));
  const canAnswer = (vendorId: string) => bids.some((b) => b.vendor_id === vendorId) || messages.some((m) => m.vendor_id === vendorId && m.sender_id === vendorId);
  // The customer's conversations: everyone who bid or asked something (the chosen vendor first).
  const contacts = mine ? [...new Set([...(hired ? [hired.vendor_id] : []), ...shownBids.map((b) => b.vendor_id), ...askers])] : [];
  const customerThread = mine ? chatWith ?? contacts[0] ?? null : null;
  const completed = task?.status === "completed" || summary?.status === "completed";

  // Which tab leads: the implementation once there is an agreement (until it is done), the offers once they arrive.
  const auto: Tab = agreed && party && !completed ? "implementation" : mine && open && shownBids.length ? "offers" : "overview";
  const current = tab ?? auto;
  const go = (to: Tab) => {
    setComparing(null);
    setTab(to);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const openChat = (vendorId?: string) => {
    if (vendorId) setChatWith(vendorId);
    go("messages");
  };
  const choose = (bid: BidRow) => {
    setError(null);
    setOffer(null);
    setChoosing(bid);
  };
  const reject = (bid: BidRow) => {
    if (!window.confirm(t("Reject the offer from {name}? They cannot send another one for this request.", { name: name(bid.vendor_id) }))) return;
    setOffer(null);
    void act(() => rejectBid(bid.id));
  };
  // The dialog closes only once the vendor is chosen; a failure stays in it, with the error.
  const accept = async (bid: BidRow) => {
    if (await act(() => acceptBid(bid.id))) {
      setChoosing(null);
      setComparing(null);
      setTab(null);
    }
  };

  // What the person should do now: one sentence and, when there is one, one button, by role and state.
  const next: { text: string; action?: { label: string; run: () => void } } | null = !task
    ? null
    : mine
      ? agreed && summary
        ? summary.status === "completed"
          ? review === null ? { text: t("Done. Rate your vendor to help other customers."), action: { label: t("Rate your vendor"), run: () => go("overview") } } : { text: t("Completed. Thank you for your review.") }
          : summary.status === "cancelled" ? { text: t("This agreement was cancelled.") }
          : summary.status === "paused" ? { text: t("An admin paused this request while a complaint is reviewed.") }
          : summary.customer_next ? { text: t(NEXT[summary.customer_next] ?? summary.customer_next), action: { label: t(NEXT_SHORT[summary.customer_next] ?? "Continue"), run: () => go("implementation") } }
          : { text: t("Nothing to do now: waiting for the vendor.") }
        : open
          ? waiting.length
            ? { text: t("{n} offers in: accept one, or reject those that do not suit you.", { n: waiting.length }), action: waiting.length > 1 ? { label: t("Compare offers"), run: () => { setTab("offers"); setComparing(waiting.map((b) => b.id)); } } : { label: t("View the offer"), run: () => setOffer(waiting[0]) } }
            : { text: task.spec.design ? t("Vendors see your design and send bids. Nothing is decided until you choose one.") : t("Vendors see your request and send bids. Nothing is decided until you choose one.") }
          : task.status === "in_progress" && !agreed
            ? { text: t("Being made. Confirm when the work is finished."), action: { label: t("Mark as completed"), run: () => window.confirm(t("Confirm the work is finished?")) && void act(() => advanceTask(task.id, "completed")) } }
            : task.status === "completed"
              ? review === null && hired ? { text: t("Done. Rate your vendor to help other customers."), action: { label: t("Rate your vendor"), run: () => go("overview") } } : { text: t("Completed.") }
              : { text: t("Waiting for {name} to start the work.", { name: hired ? name(hired.vendor_id) : t("the vendor") }) }
      : vendor && me
        ? hiredMe && agreed && summary
          ? summary.vendor_next && summary.status === "active"
            ? { text: t(NEXT[summary.vendor_next] ?? summary.vendor_next), action: { label: t(NEXT_SHORT[summary.vendor_next] ?? "Continue"), run: () => go("implementation") } }
            : { text: t(summary.status === "completed" ? "Completed." : summary.status === "paused" ? "An admin paused this request while a complaint is reviewed." : "Nothing to do now: waiting for the customer.") }
          : hiredMe
            ? task.status === "awarded" ? { text: t("You were chosen. Start the work when ready."), action: { label: t("Start work"), run: () => void act(() => advanceTask(task.id, "in_progress")) } } : { text: t("Share progress photos in the chat. The customer marks the work completed.") }
            : open
              ? myBid?.status === "rejected" ? { text: t("The customer rejected your offer.") } : myBid && myBid.status === "submitted" ? { text: t("Your bid is with the customer. You can change it until they choose a vendor."), action: { label: t("Update your bid"), run: () => setBidOpen(true) } } : { text: t("Open: send an offer or ask a question."), action: { label: t("Place a bid"), run: () => setBidOpen(true) } }
              : { text: t(myBid?.status === "rejected" ? "The customer chose another vendor." : "This request is closed: it no longer takes bids.") }
        : { text: t("Log in to bid or chat.") };
  // The status card's headline: the state in a few words.
  const headline = mine && open ? (waiting.length ? t("{n} offers received", { n: waiting.length }) : t("Waiting for offers"))
    : t(agreed && summary && summary.status === "active" ? MILESTONE_TITLE[summary.milestone] : STATUS[task?.status ?? "published"]);

  // Secondary and destructive actions, out of the way.
  const more: MenuItem[] = task
    ? [
        ...(mine && task.design_id && open ? [{ label: t("Edit customised model"), icon: PencilRuler, href: `/designs/${task.design_id}` }] : []),
        ...(!mine && vendor && task.spec.design && open ? [{ label: proposals.some((p) => p.status === "pending") ? t("Edit my proposal") : t("Propose changes"), icon: PencilRuler, href: `/tasks/${task.id}/propose` }] : []),
        ...(!mine && open && myBid?.status === "submitted" ? [{ label: t("Withdraw"), icon: Trash2, danger: true, run: () => window.confirm(t("Withdraw your bid?")) && void act(() => reviseBid(myBid.id, { status: "withdrawn" })) }] : []),
        ...(mine && !agreed ? [{
          label: t("Delete request"), icon: Trash2, danger: true,
          run: () => window.confirm(hired
            ? t("Delete this request permanently? {name} was chosen to make it: their job, the offers, messages and proposed changes are deleted too, for you and every vendor. This cannot be undone.", { name: name(hired.vendor_id) })
            : t("Delete this request permanently? Its offers, messages and proposed changes are deleted too, for you and every vendor. This cannot be undone.")) && void act(async () => { await cancelTask(task.id); router.replace("/tasks"); }),
        }] : []),
      ]
    : [];

  const day = (d: string) => new Date(d).toLocaleDateString();
  const daysLeft = task?.deadline && open ? Math.ceil((new Date(task.deadline).getTime() - now) / 86400000) : null;
  const facts = task ? ([
    task.location ? { label: t("City"), value: task.location } : null,
    task.budget_max != null ? { label: t("Budget"), value: t("Up to {price}", { price: formatPrice(task.budget_max) }) } : null,
    task.deadline ? { label: t("Wanted by"), value: day(task.deadline), note: daysLeft != null && daysLeft >= 0 ? t("{n} days left", { n: daysLeft }) : undefined } : null,
    task.spec.design || task.spec.brief ? { label: t("Quantity"), value: t("{n} pieces", { n: requested }) } : null,
  ].filter(Boolean) as { label: string; value: string; note?: string }[]) : [];

  // The room's pieces, identical ones together ("× 2"); a click shows that piece alone in the room above.
  const pieces = Object.values((task?.spec.furniture ?? []).reduce<Record<string, { title: string; size: string | null; ids: string[] }>>((acc, f) => {
    const d = f.dimensions;
    const size = d ? `${Math.round(d.width * 100)} × ${Math.round(d.depth * 100)} × ${Math.round(d.height * 100)} cm` : null;
    (acc[f.title] ??= { title: f.title, size, ids: [] }).ids.push(f.instanceId);
    return acc;
  }, {}));
  const details = task ? [
    ...facts.map(({ label, value }) => ({ label: label === t("City") ? t("Delivery city") : label, value })),
    ...(pieces.length ? [{ label: t("Pieces"), value: String(pieces.reduce((n, p) => n + p.ids.length, 0)) }] : []),
  ] : [];
  // 1 posted · 2 receiving bids · 3 choose an offer · 4 in production · 5 delivered (6: all done).
  const progress = !task ? 1 : completed ? 6 : task.status === "awarded" || task.status === "in_progress" || agreed ? 4 : waiting.length ? 3 : 2;

  // The one figure that matters now, beside the status: offers in, the vendor's bid, the agreement, unread messages.
  const count = !task ? null
    : hired && party ? { label: mine ? t("Your vendor") : t("Your agreement"), value: formatPrice(bidTotals(hired, requested).total), sub: mine ? name(hired.vendor_id) : t("{n} days", { n: hired.days }),
      link: agreed ? { label: t("Implementation"), run: () => go("implementation") } : { label: t("Messages"), run: () => openChat(hired.vendor_id) } }
    : mine ? { label: t("Offers received"), value: String(waiting.length), sub: waiting.length ? t("Compare the terms, then choose a vendor.") : t("Offers appear here as soon as they arrive."),
      link: shownBids.length ? { label: t("View offers"), run: () => go("offers") } : contacts.length ? { label: t("Open messages"), run: () => go("messages") } : undefined }
    : vendor && myBid && open && myBid.status !== "rejected" ? { label: t("Your bid"), value: formatPrice(bidTotals(myBid, requested).total), sub: t("{n} days", { n: myBid.days }), link: { label: t("Edit"), run: () => setBidOpen(true) } }
    : me && vendor ? { label: t("Messages"), value: String(unreadAll), sub: t("Unread messages"), link: { label: t("Open messages"), run: () => go("messages") } }
    : null;

  const tabs: TabItem<Tab>[] = !task ? [] : [
    { id: "overview", label: t("Overview") },
    ...(mine ? [{ id: "offers" as const, label: t("Offers"), badge: waiting.length }] : []),
    ...(me && (mine || vendor) ? [{ id: "messages" as const, label: t("Messages"), badge: unreadAll || undefined, alert: unreadAll > 0 }] : []),
    ...(agreed && party && hired ? [{ id: "implementation" as const, label: t("Implementation"), alert: Boolean(summary?.status === "active" && (mine ? summary.customer_next : summary.vendor_next)) }] : []),
  ];

  const design = task?.spec.design;
  const files = task && design ? (
    <DesignSpecAssets spec={design} download={mine || hiredMe} camera={!mine} narrow
      actions={<ReportButton taskId={task.id} spec={design} before={mine ? refreshViews : undefined} />} />
  ) : undefined;

  return (
    <div className="min-h-full bg-[#F6F7F9]">
      <Header vendor={vendor} />
      <main className="mx-auto w-full max-w-[1400px] space-y-5 px-4 py-5 sm:px-6 lg:py-6">
        {error && !choosing && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{t(error)}</p>}
        {!task && !error && (
          <div className="space-y-5" aria-busy="true">
            <div className="h-16 w-2/3 animate-pulse rounded-xl bg-slate-200/60" />
            <div className="grid gap-6 lg:grid-cols-[minmax(0,65fr)_minmax(0,35fr)]"><div className={`${panel} h-96 animate-pulse`} /><div className={`${panel} h-64 animate-pulse`} /></div>
          </div>
        )}
        {task && (
          <>
            {mine && justSent && open && (
              <p role="status" className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
                <Check className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>{t("Your request was sent to the vendors on Sha2ty. Their offers and questions appear on this page; nothing is decided until you choose one.")}</span>
              </p>
            )}
            <RequestHeader
              back={vendor && !mine ? "/vendor/tasks" : "/tasks"}
              title={task.title}
              status={{ label: t(agreed && summary && summary.status === "active" ? MILESTONE_TITLE[summary.milestone] : STATUS[task.status]), tone: TONE[task.status] }}
              badges={open && task.audience === "vendor_exclusive" ? <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">{t("Only for {vendor}", { vendor: task.spec.vendor?.name || name(task.exclusive_vendor_id ?? "") })}</span> : undefined}
              facts={facts}
              tabs={tabs}
              current={current}
              onTab={go}
              more={more}
            />
            {task.status !== "cancelled" && summary?.status !== "cancelled" && <RequestProgress step={progress} />}

            {comparing ? (
              // Side by side, the page's full width: the chosen ones (or all), choosing through the one confirmation.
              <BidComparison task={task} bids={bids.filter((b) => comparing.includes(b.id))} profiles={profiles} busy={busy} unread={unreadOf} onChat={openChat} onChoose={choose} onReject={reject}
                actions={<button type="button" onClick={() => setComparing(null)} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-brand-navy hover:bg-slate-50"><X className="size-4" aria-hidden />{t("Close comparison")}</button>} />
            ) : current === "overview" ? (
              <div role="tabpanel" className="space-y-5">
                {/* Design A: the room or model large at the start with what it holds under it; the status, the
                    request's details and the customer's notes beside it. */}
                <div className="flex flex-wrap items-start gap-6">
                  <section className="flex min-w-0 flex-[999_1_620px] flex-col gap-6">
                    {design ? <div className="h-[480px] min-h-0 overflow-hidden rounded-[22px] lg:h-[560px]"><DesignSpecView spec={design} facts={false} fill /></div>
                      : task.plan_id ? <div ref={roomRef} className="scroll-mt-24"><RequestRoom planId={task.plan_id} alone={piece} onAlone={setPiece} className="h-[480px] rounded-[22px] border-[#E6E8EC] lg:h-[560px]" /></div>
                      : null}
                    {pieces.length > 0 ? (
                      <section className="rounded-[22px] border border-[#E6E8EC] bg-white p-6">
                        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                          <h2 className="text-xl font-bold text-[#1C2333]">{t("Pieces in this room")}</h2>
                          {task.plan_id && <span className="text-sm text-slate-500">{t("Tap a piece to see it alone")}</span>}
                        </div>
                        <ul className="divide-y divide-[#EEF0F3]">
                          {pieces.map((p) => (
                            <li key={p.title}>
                              <button type="button" disabled={!task.plan_id} aria-pressed={p.ids.includes(piece ?? "")} onClick={() => { setPiece(p.ids.includes(piece ?? "") ? null : p.ids[0]); roomRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }); }}
                                className="flex w-full cursor-pointer items-center gap-4 rounded-xl py-3.5 text-start transition hover:bg-slate-50 disabled:cursor-default disabled:hover:bg-transparent">
                                <span className={`flex size-12 shrink-0 items-center justify-center rounded-xl ${p.ids.includes(piece ?? "") ? "bg-brand-navy text-white" : "bg-[#F4EEE4] text-[#8A6A3D]"}`}><Armchair className="size-[22px]" aria-hidden /></span>
                                <span className="min-w-0 flex-1">
                                  <span dir="auto" className="block truncate font-semibold text-[#1C2333]">{p.title}</span>
                                  {p.size && <span dir="ltr" className="block text-[13px] text-slate-500">{p.size}</span>}
                                </span>
                                <span className="text-sm font-semibold tabular-nums">× {p.ids.length}</span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      </section>
                    ) : !design && <SpecSection task={task} notes={false} />}
                    {design && (
                      <section className="rounded-[22px] border border-[#E6E8EC] bg-white p-6">
                        <h2 className="mb-3 text-xl font-bold text-[#1C2333]">{t("Dimensions and material")}</h2>
                        <DesignSpecFacts spec={design} quantity={requested} assets={false} />
                      </section>
                    )}
                  </section>
                  <aside className="flex min-w-0 flex-[1_1_340px] flex-col gap-6">
                    {next && <OverviewStatus headline={headline} text={next.text} action={next.action} count={count} busy={busy} />}
                    {details.length > 0 && (
                      <section className="flex flex-col gap-3.5 rounded-[22px] border border-[#E6E8EC] bg-white p-6">
                        <h2 className="text-lg font-bold text-[#1C2333]">{t("Request details")}</h2>
                        <dl className="divide-y divide-[#EEF0F3] text-[15px]">
                          {details.map((f) => (
                            <div key={f.label} className="flex justify-between gap-3 py-3 first:pt-0 last:pb-0">
                              <dt className="text-slate-500">{f.label}</dt>
                              <dd className="text-end font-bold tabular-nums text-[#1C2333]"><bdi>{f.value}</bdi></dd>
                            </div>
                          ))}
                        </dl>
                        {!design && task.plan_id && <RoomReportButton taskId={task.id} planId={task.plan_id} roomPicture={roomPicture} className="mt-1" />}
                      </section>
                    )}
                    {task.description && (
                      <section className="flex flex-col gap-2.5 rounded-[22px] border border-[#E6E8EC] bg-white p-6">
                        <h2 className="text-lg font-bold text-[#1C2333]">{mine ? t("Your notes") : t("Customer notes")}</h2>
                        <p dir="auto" className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-[#3A4252]">{task.description}</p>
                      </section>
                    )}
                    {files && (
                      <section className="rounded-[22px] border border-[#E6E8EC] bg-white p-6">
                        <h2 className="mb-2 text-lg font-bold text-[#1C2333]">{t("Files")}</h2>
                        {files}
                      </section>
                    )}
                  </aside>
                </div>
                {completed && hired && (
                  <section className={`${panel} p-5`}>
                    <p className="flex items-center gap-2 font-bold text-emerald-800"><Check className="size-5" aria-hidden />{t("Completed")}</p>
                    <p className="mt-1 text-sm text-slate-600">{t("Made by {name} for {price}.", { name: name(hired.vendor_id), price: formatPrice(bidTotals(hired, requested).total) })}</p>
                    {mine && review && <p className="mt-3 rounded-lg bg-slate-50 p-3 text-sm text-slate-700">{t("Your review: {stars} {comment}", { stars: "★".repeat(review.rating), comment: review.comment })}</p>}
                  </section>
                )}
                {mine && completed && hired && review === null && <div id="review"><ReviewForm onSubmit={(rating, comment) => act(() => reviewVendor(task.id, hired.vendor_id, rating, comment))} name={name(hired.vendor_id)} busy={busy} /></div>}
                <Proposals proposals={proposals} mine={mine} open={Boolean(open)} busy={busy} name={name} act={act} />
                {me && live && (mine || myBid || hiredMe) && <RaiseComplaint taskId={task.id} canRaise />}
              </div>
            ) : (
              <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,65fr)_minmax(0,35fr)]">
                <div role="tabpanel" className="min-w-0 space-y-5">
                  {current === "offers" && mine && (
                    <Offers bids={shownBids} requested={requested} profiles={profiles} chosen={task.awarded_bid_id} unread={unreadOf} onChat={openChat} onView={setOffer} onCompare={setComparing}
                      open={Boolean(open)} busy={busy} onChoose={choose} onReject={reject} />
                  )}
                  {current === "messages" && me && (
                    <Messages taskId={task.id} me={me} contacts={contacts} current={customerThread} onPick={setChatWith} name={name} chosenVendor={hired?.vendor_id ?? null}
                      threadOf={threadOf} unreadOf={unreadOf} vendorId={!mine && vendor ? vendor.id : null}
                      canSend={(v) => Boolean(live && (mine ? canAnswer(v) : open || myBid))} onSent={(m) => setMessages((list) => [...list, m])} />
                  )}
                  {current === "implementation" && agreed && party && hired && (
                    <Implementation api={implApi} vendorName={name(hired.vendor_id)} onChanged={() => void reload().catch(() => undefined)} />
                  )}
                  {current !== "implementation" && current !== "overview" && me && live && (mine || myBid || hiredMe) && (
                    <RaiseComplaint taskId={task.id} canRaise />
                  )}
                </div>

                {/* Context for the work in hand. Phones: after it, the secondary parts folded. */}
                <aside className="min-w-0 space-y-4">
                  {next && <StatusCard headline={headline} text={next.text} action={next.action} busy={busy} />}
                  {hired && party && (
                    <MobileFold title={mine ? t("Your vendor and agreement") : t("Your agreement")} defaultOpen={current !== "implementation"}>
                      <ChosenVendor bid={hired} profile={profiles[hired.vendor_id] ?? null} requested={requested} unread={unreadOf(hired.vendor_id)}
                        title={mine ? t("Your vendor") : t("Your agreement")} onChat={mine ? () => openChat(hired.vendor_id) : undefined} />
                    </MobileFold>
                  )}
                  {vendor && !mine && open && myBid && myBid.status !== "rejected" && <MyBidSummary bid={myBid} requested={requested} onEdit={() => setBidOpen(true)} />}
                  {vendor && !mine && !open && !(hiredMe && agreed) && <VendorBid task={task} bid={myBid} vendorId={vendor.id} busy={busy} act={act} />}
                  {design && (
                    <MobileFold title={t("The requested model")}>
                      <ModelPreview spec={design} quantity={requested} onDetails={() => go("overview")} />
                    </MobileFold>
                  )}
                  {!design && (
                    <MobileFold title={t("Specifications")}>
                      <SpecSection task={task} narrow />
                    </MobileFold>
                  )}
                </aside>
              </div>
            )}

            {/* The vendor's bid form. */}
            {vendor && !mine && open && (
              <Dialog open={bidOpen} onOpenChange={setBidOpen}>
                <DialogContent className="max-h-[92dvh] overflow-y-auto p-0 sm:max-w-lg md:max-w-3xl">
                  <DialogTitle className="sr-only">{myBid ? t("Your bid") : t("Place a bid")}</DialogTitle>
                  {error && <p role="alert" className="m-4 mb-0 rounded-xl bg-red-50 p-3 text-sm text-red-700">{t(error)}</p>}
                  <VendorBid task={task} bid={myBid} vendorId={vendor.id} busy={busy} act={async (work) => { if (await act(work)) setBidOpen(false); return true; }} />
                </DialogContent>
              </Dialog>
            )}

            {/* One offer in full; choosing goes through the confirmation. */}
            <Dialog open={Boolean(offer)} onOpenChange={(o) => !o && setOffer(null)}>
              <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
                {offer && (
                  <>
                    <DialogHeader>
                      <DialogTitle><Link href={`/vendors/${offer.vendor_id}`} className="hover:underline">{name(offer.vendor_id)}</Link></DialogTitle>
                      <DialogDescription>{[profiles[offer.vendor_id]?.vendor.location, profiles[offer.vendor_id]?.stats.rating != null ? `★ ${profiles[offer.vendor_id]!.stats.rating!.toFixed(1)}` : null, t("{n} completed projects", { n: profiles[offer.vendor_id]?.stats.completed_projects ?? 0 })].filter(Boolean).join(" · ")}</DialogDescription>
                    </DialogHeader>
                    <AcceptSummary bid={offer} requested={requested} vendor={name(offer.vendor_id)} />
                    {(offer.material || offer.fabric || offer.warranty || offer.note) && (
                      <dl className="space-y-1.5 rounded-xl bg-slate-50 p-3 text-sm">
                        {([["Material and wood", offer.material], ["Fabric", offer.fabric], ["Warranty", offer.warranty], ["Notes", offer.note]] as const).filter(([, v]) => v?.trim()).map(([k, v]) => (
                          <div key={k} className="flex gap-3"><dt className="w-28 shrink-0 text-slate-500">{t(k)}</dt><dd dir="auto" className="whitespace-pre-wrap text-slate-800">{v}</dd></div>
                        ))}
                      </dl>
                    )}
                    <DialogFooter className="gap-2">
                      <button type="button" onClick={() => { const v = offer.vendor_id; setOffer(null); openChat(v); }} className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-4 text-sm font-semibold text-brand-navy"><MessageSquare className="size-4" aria-hidden />{t("Chat")}</button>
                      {open && offer.status === "submitted" && (
                        <button type="button" disabled={busy} onClick={() => reject(offer)} className="h-10 rounded-lg border border-red-200 px-4 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60">{t("Reject")}</button>
                      )}
                      {open && offer.status === "submitted" && (
                        <button type="button" disabled={busy} onClick={() => choose(offer)} className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-brand-amber px-5 text-sm font-bold text-brand-navy disabled:opacity-60">
                          <Check className="size-4" aria-hidden />{t("Accept")}
                        </button>
                      )}
                    </DialogFooter>
                  </>
                )}
              </DialogContent>
            </Dialog>

            <AcceptDialog bid={choosing} requested={requested} vendor={choosing ? name(choosing.vendor_id) : ""} busy={busy} error={error}
              onCancel={() => { setChoosing(null); setError(null); }} onConfirm={(bid) => void accept(bid)} />
          </>
        )}
      </main>
    </div>
  );
}
