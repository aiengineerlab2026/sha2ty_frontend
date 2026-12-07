"use client";

import { useLocale, useT } from "@/lib/i18n";
import { outdatedViews, refreshTaskViews } from "@/lib/designs/requestViews";
import { WORK_ORDER_VERSION } from "@/lib/designs/workOrder";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, CalendarClock, Check, ChevronDown, History, Layers, MessageSquare, MoreHorizontal, PencilRuler, Star, StickyNote, Trash2, Wallet } from "lucide-react";
import { Header } from "@/components/shatably/Header";
import { authSession } from "@/lib/auth/client";
import { formatPrice } from "@/lib/plan/pricing";
import { supabase } from "@/lib/supabase/client";
import {
  acceptBid, advanceTask, cancelTask, decideProposal, listProposals, loadTask, myReview, onMessages, placeBid, reviewVendor, reviseBid, taskMessages, vendorProfile,
  bidInitial, bidTotals, type BidRow, type BidTerms, type Message, type Proposal, type RequestViews, type TaskRow, type VendorProfileData,
} from "@/lib/tasks";
import type { VendorProfile } from "@/lib/vendor/types";
import { DesignSpecFacts, DesignSpecView } from "./DesignSpecView";
import { ReportButton } from "./ReportButton";
import { TaskChat } from "./TaskChat";
import { AcceptSummary, BidComparison } from "./BidComparison";
import { BriefView } from "./CustomRequest";
import { implAction, loadImplementation, MILESTONE_TITLE, mySummaries, myPaymentMethods, NEXT_SHORT, raiseComplaint, respondToComplaint, uploadEvidence, type Summary } from "@/lib/implementation";
import { NEXT } from "./Implementation";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Implementation, type ImplApi } from "./Implementation";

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

/** One request. The customer compares bids (with each vendor's profile), chats with any bidder, hires one,
 * follows the work up with them and reviews them at the end. A vendor sees the full model specification, asks
 * questions, bids, revises or withdraws, and starts the work once hired. */
export function TaskDetail({ id }: { id: string }) {
  const t = useT();
  const [vendor, setVendor] = useState<VendorProfile | null>(null);
  const [me, setMe] = useState<string | null>(null);
  const [task, setTask] = useState<TaskRow | null>(null);
  const [bids, setBids] = useState<BidRow[]>([]);
  const [profiles, setProfiles] = useState<Record<string, VendorProfileData | null>>({});
  const [messages, setMessages] = useState<Message[]>([]);
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [shownProposal, setShownProposal] = useState<string | null>(null); // the one opened in 3D
  // ?chat=<vendor id>: opened from a notification.
  const search = useSearchParams();
  const [chatWith, setChatWith] = useState<string | null>(search.get("chat"));
  // ?sent=1: just published from the custom request form.
  const justSent = search.get("sent") === "1";
  const [review, setReview] = useState<{ rating: number; comment: string } | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [summary, setSummary] = useState<Summary | null>(null); // the implementation's state, when there is an agreement
  const [drawer, setDrawer] = useState(Boolean(search.get("chat"))); // the conversations drawer (?chat= from a notification)
  const [compare, setCompare] = useState(false);
  const [offer, setOffer] = useState<BidRow | null>(null);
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

  useEffect(() => {
    void authSession().then(async ({ data }) => {
      const uid = data.session?.user.id ?? null;
      setMe(uid);
      if (uid) {
        const profile = await supabase().from("vendors").select("*").eq("id", uid).maybeSingle();
        setVendor(profile.data);
      }
      reload().catch((e: Error) => setError(e.message));
    });
  }, [reload]);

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
  const party = mine || Boolean(hired && hired.vendor_id === me);
  const implApi = useMemo<ImplApi>(() => ({
    load: () => loadImplementation(id),
    action: (action, payload, key, revision) => implAction(id, action, payload, key, revision),
    upload: (file) => uploadEvidence(id, file),
    complain: (category, description, files, key) => raiseComplaint(id, category, description, files, key),
    respond: (complaint, body, files) => respondToComplaint(complaint, body, files),
  }), [id]);
  const open = task?.status === "published";
  const live = task && task.status !== "cancelled";
  const threadOf = (vendorId: string) => messages.filter((m) => m.vendor_id === vendorId);
  const unreadOf = (vendorId: string) => threadOf(vendorId).filter((m) => m.sender_id !== me && !m.read_at).length;
  const ranked = useMemo(() => [...bids].sort((a, b) => Number(a.status === "withdrawn") - Number(b.status === "withdrawn") || a.price - b.price), [bids]);
  // The customer's open thread: the chosen vendor once hired, else the one picked (or the first bidder).
  const customerThread = mine ? chatWith ?? hired?.vendor_id ?? null : null;
  const name = (vendorId: string) => profiles[vendorId]?.vendor.name ?? t("Vendor");
  // Vendors who asked something without bidding (yet): the customer sees and answers them too.
  const askers = [...new Set(messages.filter((m) => m.sender_id === m.vendor_id).map((m) => m.vendor_id))].filter((v) => !bids.some((b) => b.vendor_id === v));
  const canAnswer = (vendorId: string) => bids.some((b) => b.vendor_id === vendorId) || messages.some((m) => m.vendor_id === vendorId && m.sender_id === vendorId);

  // The customer's chat tabs: everyone who bid or asked something (the hired vendor first).
  const contacts = mine ? [...new Set([...(hired ? [hired.vendor_id] : []), ...ranked.map((b) => b.vendor_id), ...askers])] : [];
  const card = "rounded-3xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04),0_12px_32px_-16px_rgba(16,24,40,0.12)]";
  const unreadAll = messages.filter((m) => m.sender_id !== me && !m.read_at).length;
  const scrollTo = (anchor: string) => document.getElementById(anchor)?.scrollIntoView({ behavior: "smooth", block: "start" });
  const openChat = (vendorId?: string) => {
    if (vendorId) setChatWith(vendorId);
    setDrawer(true);
  };
  const shownBids = ranked.filter((b) => b.status !== "withdrawn");
  const hiredMe = Boolean(hired && hired.vendor_id === me);

  // What the person should do now: one sentence and one button, by role and the request's state.
  const next: { text: string; action?: { label: string; run: () => void } } | null = !task
    ? null
    : mine
      ? agreed && summary
        ? summary.status === "completed"
          ? review === null ? { text: t("Done. Rate your vendor to help other customers."), action: { label: t("Rate your vendor"), run: () => scrollTo("review") } } : { text: t("Completed. Thank you for your review.") }
          : summary.status === "cancelled" ? { text: t("This agreement was cancelled.") }
          : summary.status === "paused" ? { text: t("An admin paused this request while a complaint is reviewed.") }
          : summary.customer_next ? { text: t(NEXT[summary.customer_next] ?? summary.customer_next), action: { label: t(NEXT_SHORT[summary.customer_next] ?? "Continue"), run: () => scrollTo("implementation") } }
          : { text: t("Nothing to do now: waiting for the vendor.") }
        : open
          ? shownBids.length
            ? { text: t("{n} offers in: compare them and choose a vendor.", { n: shownBids.length }), action: shownBids.length > 1 ? { label: t("Compare offers"), run: () => setCompare(true) } : { label: t("View the offer"), run: () => setOffer(shownBids[0]) } }
            : { text: task.spec.design ? t("Vendors see your design and send bids. Nothing is decided until you choose one.") : t("Vendors see your request and send bids. Nothing is decided until you choose one.") }
          : task.status === "in_progress" && !agreed
            ? { text: t("Being made. Confirm when the work is finished."), action: { label: t("Mark as completed"), run: () => window.confirm(t("Confirm the work is finished?")) && void act(() => advanceTask(task.id, "completed")) } }
            : task.status === "completed"
              ? review === null && hired ? { text: t("Done. Rate your vendor to help other customers."), action: { label: t("Rate your vendor"), run: () => scrollTo("review") } } : { text: t("Completed.") }
              : { text: t("Waiting for {name} to start the work.", { name: hired ? name(hired.vendor_id) : t("the vendor") }) }
      : vendor && me
        ? hiredMe && agreed && summary
          ? summary.vendor_next && summary.status === "active"
            ? { text: t(NEXT[summary.vendor_next] ?? summary.vendor_next), action: { label: t(NEXT_SHORT[summary.vendor_next] ?? "Continue"), run: () => scrollTo("implementation") } }
            : { text: t(summary.status === "completed" ? "Completed." : summary.status === "paused" ? "An admin paused this request while a complaint is reviewed." : "Nothing to do now: waiting for the customer.") }
          : hiredMe
            ? task.status === "awarded" ? { text: t("You were chosen. Start the work when ready."), action: { label: t("Start work"), run: () => void act(() => advanceTask(task.id, "in_progress")) } } : { text: t("Share progress photos in the chat. The customer marks the work completed.") }
            : open
              ? myBid && myBid.status === "submitted" ? { text: t("Your bid is with the customer. You can change it until they choose a vendor."), action: { label: t("Update your bid"), run: () => setBidOpen(true) } } : { text: t("Open: send an offer or ask a question."), action: { label: t("Place a bid"), run: () => setBidOpen(true) } }
              : { text: t(myBid?.status === "rejected" ? "The customer chose another vendor." : "This request is closed: it no longer takes bids.") }
        : { text: t("Log in to bid or chat.") };

  // Secondary and destructive actions, out of the way.
  const more: { label: string; icon: typeof Wallet; run?: () => void; href?: string; danger?: boolean }[] = task
    ? [
        ...(me && (mine ? contacts.length > 0 : Boolean(vendor)) ? [{ label: unreadAll ? t("Messages ({n} new)", { n: unreadAll }) : t("Messages"), icon: MessageSquare, run: () => openChat() }] : []),
        ...(mine && task.design_id && open ? [{ label: t("Edit customised model"), icon: PencilRuler, href: `/designs/${task.design_id}` }] : []),
        ...(mine && shownBids.length > 1 && !open ? [{ label: t("All bids ({n})", { n: shownBids.length }), icon: Wallet, run: () => setCompare(true) }] : []),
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

  const facts = task ? [
    task.location || null,
    task.deadline ? t("Wanted by {date}", { date: new Date(task.deadline).toLocaleDateString() }) : null,
    task.budget_max != null ? t("Budget up to {price}", { price: formatPrice(task.budget_max) }) : null,
    task.spec.design || task.spec.brief ? t("{n} pieces", { n: task.spec.quantity ?? 1 }) : null,
    t("Published {date}", { date: new Date(task.created_at).toLocaleDateString() }),
  ].filter(Boolean) as string[] : [];

  return (
    // Wide screens: exactly the window's height (no page scroll); each column scrolls on its own.
    <div className="min-h-full bg-[#F6F7F9] lg:flex lg:h-dvh lg:flex-col lg:overflow-hidden">
      <Header vendor={vendor} />
      <main className="mx-auto w-full max-w-[1400px] space-y-5 px-4 py-5 sm:px-6 lg:flex lg:min-h-0 lg:flex-1 lg:flex-col lg:space-y-4 lg:pb-4 lg:pt-4">
        <Link href={vendor && !mine ? "/vendor/tasks" : "/tasks"} className="group -ms-2 inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-sm font-medium text-slate-500 transition hover:bg-white hover:text-brand-navy hover:shadow-xs">
          <ArrowLeft className="size-4 transition group-hover:-translate-x-0.5 rtl:-scale-x-100 rtl:group-hover:translate-x-0.5" aria-hidden /> {t("Back to requests")}
        </Link>
        {error && <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{t(error)}</p>}
        {!task && !error && (
          <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]" aria-busy="true"><div className={`${card} h-96 animate-pulse`} /><div className={`${card} h-64 animate-pulse`} /></div>
        )}
        {task && (
          <>
            {mine && justSent && open && (
              <p role="status" className="flex items-start gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
                <Check className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>{t("Your request was sent to the vendors on Sha2ty. Their offers and questions appear on this page; nothing is decided until you choose one.")}</span>
              </p>
            )}
            {/* Compact header: what it is, where it stands, the essentials; secondary actions in a menu. */}
            <header className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h1 className="text-2xl font-extrabold tracking-tight text-[#111827] sm:text-3xl"><bdi>{task.title}</bdi></h1>
                <div className="mt-2.5 flex flex-wrap items-center gap-2 text-sm text-slate-500">
                  <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ring-1 ${TONE[task.status]}`}>
                    <span className="size-1.5 rounded-full bg-current" aria-hidden /> {t(agreed && summary && summary.status === "active" ? MILESTONE_TITLE[summary.milestone] : STATUS[task.status])}
                  </span>
                  {hired && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200"><Check className="size-3" aria-hidden />{name(hired.vendor_id)}</span>}
                  {open && task.audience === "vendor_exclusive" && <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">{t("Only for {vendor}", { vendor: task.spec.vendor?.name || name(task.exclusive_vendor_id ?? "") })}</span>}
                  <span className="text-[13px] tabular-nums text-slate-500">{facts.join("  •  ")}</span>
                </div>
              </div>
              {more.length > 0 && <MoreMenu items={more} />}
            </header>

            <div className="grid items-start gap-5 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:grid-rows-1 lg:gap-6">
              {/* Side column (first on phones): the current step, offers or the bid, then the implementation. */}
              <aside className="min-w-0 space-y-5 max-lg:order-first lg:col-start-2 lg:row-start-1 lg:h-full lg:overflow-y-auto lg:overscroll-contain lg:pb-2 [scrollbar-width:thin]">
                {next && (
                  <section className={`${card} relative overflow-hidden p-6`}>
                    <span aria-hidden className="absolute -end-10 -top-10 size-32 rounded-full bg-brand-amber/10 blur-2xl" />
                    <p className="inline-flex items-center gap-1.5 text-xs font-bold text-[#b8731d]"><span className="size-1.5 rounded-full bg-brand-amber motion-safe:animate-pulse" aria-hidden />{t("What happens now")}</p>
                    <p className="mt-2 text-base font-semibold leading-relaxed text-[#111827]">{next.text}</p>
                    <div className="mt-4 flex flex-wrap gap-2">
                      {next.action && (
                        <button type="button" disabled={busy} onClick={next.action.run} className="inline-flex h-12 flex-1 items-center justify-center gap-2 rounded-2xl bg-gradient-to-b from-[#f7b24d] to-[#ea8a12] px-5 text-sm font-bold text-white shadow-[0_10px_24px_-10px_rgba(234,138,18,0.8)] transition hover:-translate-y-0.5 hover:brightness-105 active:translate-y-0 active:scale-[0.99] disabled:opacity-60">
                          {next.action.label}
                        </button>
                      )}
                      {me && (mine ? contacts.length > 0 : Boolean(vendor)) && (
                        <button type="button" onClick={() => openChat()} className={`inline-flex h-12 items-center justify-center gap-2 rounded-2xl border border-[#E5E7EB] bg-white px-5 text-sm font-semibold text-brand-navy transition hover:-translate-y-0.5 hover:border-brand-navy/30 hover:shadow-sm active:translate-y-0 ${next.action ? "" : "flex-1"}`}>
                          <MessageSquare className="size-4" aria-hidden /> {t("Messages")}
                          {unreadAll > 0 && <span className="rounded-full bg-brand-amber px-1.5 text-[11px] text-brand-navy">{unreadAll}</span>}
                        </button>
                      )}
                    </div>
                  </section>
                )}

                {task.spec.design && (
                  <section className={card}>
                    <DesignSpecFacts spec={task.spec.design} quantity={task.spec.quantity ?? 1} download={mine || hiredMe} camera={!mine} narrow className="p-5"
                      actions={<ReportButton taskId={task.id} spec={task.spec.design} before={mine ? refreshViews : undefined} />} />
                  </section>
                )}

                {/* Before a vendor is chosen: offers as compact cards; the full table in a dialog. */}
                {mine && open && (
                  <section className={`${card} p-6`}>
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="flex items-center gap-2 font-bold text-brand-navy"><Wallet className="size-4 text-[#b8731d]" aria-hidden /> {t("Offers ({n})", { n: shownBids.length })}</h2>
                      {shownBids.length > 1 && <button type="button" onClick={() => setCompare(true)} className="text-sm font-semibold text-brand-navy underline-offset-4 hover:underline">{t("Compare all")}</button>}
                    </div>
                    {shownBids.length === 0 ? (
                      <p className="mt-3 rounded-xl bg-slate-50 px-4 py-5 text-center text-sm text-slate-500">{t("No bids yet. Vendors who make this kind of furniture see your request and can ask you questions here.")}</p>
                    ) : (
                      <ul className="mt-3 space-y-2">
                        {shownBids.map((b) => <OfferCard key={b.id} bid={b} requested={task.spec.quantity ?? 1} profile={profiles[b.vendor_id] ?? null} name={name(b.vendor_id)} unread={unreadOf(b.vendor_id)} onView={() => setOffer(b)} />)}
                      </ul>
                    )}
                  </section>
                )}

                {/* After acceptance: the implementation (milestones, payments, complaints). */}
                {agreed && party && hired && (
                  <div id="implementation" className="scroll-mt-4">
                    <Implementation api={implApi} vendorName={name(hired.vendor_id)} onChanged={() => void reload().catch(() => undefined)} />
                  </div>
                )}

                {/* The bid: a summary here while bidding is open (the form opens in a popup); hired or closed, its state. */}
                {vendor && !mine && open && myBid && (
                  <section className={`${card} p-6`}>
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="font-bold text-brand-navy">{myBid.status === "withdrawn" ? t("Your bid (withdrawn)") : t("Your bid")}</h2>
                      <button type="button" onClick={() => setBidOpen(true)} className="h-9 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-brand-navy hover:bg-slate-50">{t("Edit")}</button>
                    </div>
                    <p className="mt-2 text-xl font-bold tabular-nums text-brand-navy">{formatPrice(bidTotals(myBid, task.spec.quantity ?? 1).total)}</p>
                    <p className="text-sm text-slate-600">{[t("{n} days", { n: myBid.days }), myBid.initial_payment_type ? (bidInitial(myBid, bidTotals(myBid, task.spec.quantity ?? 1).total) ? t("{amount} up front", { amount: formatPrice(bidInitial(myBid, bidTotals(myBid, task.spec.quantity ?? 1).total)) }) : t("No initial payment")) : null].filter(Boolean).join(" · ")}</p>
                  </section>
                )}
                {vendor && !mine && !open && !(hiredMe && agreed) && <VendorBid task={task} bid={myBid} vendorId={vendor.id} busy={busy} act={act} />}
                {vendor && !mine && open && (
                  <Dialog open={bidOpen} onOpenChange={setBidOpen}>
                    <DialogContent className="max-h-[92dvh] overflow-y-auto p-0 sm:max-w-lg">
                      <DialogTitle className="sr-only">{myBid ? t("Your bid") : t("Place a bid")}</DialogTitle>
                      {error && <p className="m-4 mb-0 rounded-xl bg-red-50 p-3 text-sm text-red-700">{t(error)}</p>}
                      <VendorBid task={task} bid={myBid} vendorId={vendor.id} busy={busy} act={async (work) => { if (await act(work)) setBidOpen(false); return true; }} />
                    </DialogContent>
                  </Dialog>
                )}

                {mine && task.status === "completed" && hired && review === null && <div id="review" className="scroll-mt-4"><ReviewForm onSubmit={(rating, comment) => act(() => reviewVendor(task.id, hired.vendor_id, rating, comment))} name={name(hired.vendor_id)} busy={busy} /></div>}
                {mine && review && <p className={`${card} p-4 text-sm text-slate-600`}>{t("Your review: {stars} {comment}", { stars: "★".repeat(review.rating), comment: review.comment })}</p>}
              </aside>

              {/* Main column: what is to be made. Technical detail folded. */}
              <div className="min-w-0 space-y-5 lg:col-start-1 lg:row-start-1 lg:h-full lg:overflow-y-auto lg:overscroll-contain lg:pb-2 [scrollbar-width:thin]">
                {task.spec.design ? (
        <DesignSpecView spec={task.spec.design} tall facts={false} />
                ) : (
                  <>
                    {task.spec.brief && <BriefView brief={task.spec.brief} quantity={task.spec.quantity ?? 1} />}
                    {(task.spec.lines ?? []).length > 0 && (
                      <Fold title={t("Items")} count={(task.spec.lines ?? []).length}>
                        <ul className="divide-y divide-slate-100">
                          {(task.spec.lines ?? []).map((line) => (
                            <li key={line.name + line.quantity} className="flex justify-between gap-3 py-2.5 text-sm">
                              <span>{line.name}<span className="text-slate-400"> · {line.quantity} {line.unit === "m2" ? "m²" : ""}</span></span>
                              <span className="font-semibold">{line.total == null ? "—" : formatPrice(line.total)}</span>
                            </li>
                          ))}
                        </ul>
                      </Fold>
                    )}
                  </>
                )}
                {task.description && (
                  <Fold title={t("Customer notes")} icon={StickyNote} open>
                    <p dir="auto" className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{task.description}</p>
                  </Fold>
                )}
                {proposals.length > 0 && (
                  <Fold title={mine ? t("Proposed changes") : t("Your proposals")} icon={History} count={proposals.length} open={mine && open && proposals.some((p) => p.status === "pending")}>
                    <ol className="space-y-3">
                      {proposals.map((p) => (
                        <li key={p.id}>
                          <ProposalCard proposal={p} vendorName={mine ? name(p.vendor_id) : t("Your proposal")} open={shownProposal === p.id} onToggle={() => setShownProposal((v) => (v === p.id ? null : p.id))}>
                            {mine && open && p.status === "pending" && (
                              <>
                                <button type="button" disabled={busy} onClick={() => window.confirm(t("Accept this change? It becomes your design's latest version and what every vendor bids on.")) && void act(() => decideProposal(p.id, true))} className="rounded-lg bg-brand-amber px-3 py-1 font-semibold text-brand-navy disabled:opacity-60">{t("Accept change")}</button>
                                <button type="button" disabled={busy} onClick={() => void act(() => decideProposal(p.id, false))} className="rounded-lg border border-slate-200 px-3 py-1 font-semibold text-slate-600 disabled:opacity-60">{t("Reject")}</button>
                              </>
                            )}
                          </ProposalCard>
                        </li>
                      ))}
                    </ol>
                  </Fold>
                )}
              </div>
            </div>

            {/* The full side-by-side comparison, on demand. */}
            <Dialog open={compare} onOpenChange={setCompare}>
              <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-5xl">
                <DialogTitle className="sr-only">{t("Compare bids ({n})", { n: shownBids.length })}</DialogTitle>
                <BidComparison task={task} bids={bids} profiles={profiles} busy={busy} unread={unreadOf} onChat={(v) => { setCompare(false); openChat(v); }} onAccept={(bid) => act(() => acceptBid(bid.id)).then(() => setCompare(false))} />
              </DialogContent>
            </Dialog>

            {/* One offer in full, with choosing and chatting. */}
            <Dialog open={Boolean(offer)} onOpenChange={(o) => !o && setOffer(null)}>
              <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
                {offer && (
                  <>
                    <DialogHeader>
                      <DialogTitle><Link href={`/vendors/${offer.vendor_id}`} className="hover:underline">{name(offer.vendor_id)}</Link></DialogTitle>
                      <DialogDescription>{[profiles[offer.vendor_id]?.vendor.location, profiles[offer.vendor_id]?.stats.rating != null ? `★ ${profiles[offer.vendor_id]!.stats.rating!.toFixed(1)}` : null, t("{n} completed projects", { n: profiles[offer.vendor_id]?.stats.completed_projects ?? 0 })].filter(Boolean).join(" · ")}</DialogDescription>
                    </DialogHeader>
                    <AcceptSummary bid={offer} requested={task.spec.quantity ?? 1} vendor={name(offer.vendor_id)} />
                    {(offer.material || offer.fabric || offer.warranty || offer.note) && (
                      <dl className="space-y-1.5 rounded-xl bg-slate-50 p-3 text-sm">
                        {([["Material and wood", offer.material], ["Fabric", offer.fabric], ["Warranty", offer.warranty], ["Notes", offer.note]] as const).filter(([, v]) => v?.trim()).map(([k, v]) => (
                          <div key={k} className="flex gap-3"><dt className="w-28 shrink-0 text-slate-500">{t(k)}</dt><dd dir="auto" className="whitespace-pre-wrap text-slate-800">{v}</dd></div>
                        ))}
                      </dl>
                    )}
                    <DialogFooter className="gap-2">
                      <button type="button" onClick={() => { const v = offer.vendor_id; setOffer(null); openChat(v); }} className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-200 px-4 text-sm font-semibold text-brand-navy"><MessageSquare className="size-4" aria-hidden />{t("Chat")}</button>
                      {open && offer.status === "submitted" && (
                        <button type="button" disabled={busy} onClick={() => void act(() => acceptBid(offer.id)).then(() => setOffer(null))} className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-brand-amber px-5 text-sm font-bold text-brand-navy disabled:opacity-60">
                          <Check className="size-4" aria-hidden />{t("Choose this vendor")}
                        </button>
                      )}
                    </DialogFooter>
                  </>
                )}
              </DialogContent>
            </Dialog>

            {/* Conversations in a drawer (a tab per vendor for the customer). */}
            <Dialog open={drawer} onOpenChange={setDrawer}>
              <DialogContent className="!left-auto !top-0 !h-dvh !max-h-dvh !w-full !max-w-md !translate-x-0 !translate-y-0 flex flex-col gap-0 rounded-none p-0 sm:!max-w-md ltr:!right-0 rtl:!left-0 rtl:!right-auto">
                <DialogTitle className="border-b border-slate-100 px-4 py-3 text-base">{t("Messages")}</DialogTitle>
                {mine && contacts.length > 0 && (
                  <div className="flex shrink-0 gap-1.5 overflow-x-auto border-b border-slate-100 px-3 py-2 [scrollbar-width:none]" role="tablist" aria-label={t("Vendors")}>
                    {contacts.map((v) => (
                      <button key={v} type="button" role="tab" aria-selected={customerThread === v} onClick={() => setChatWith(v)} className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${customerThread === v ? "bg-brand-navy text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>
                        <span className="max-w-[8rem] truncate">{name(v)}</span>
                        {unreadOf(v) > 0 && <span className="rounded-full bg-brand-amber px-1.5 text-[10px] text-brand-navy">{unreadOf(v)}</span>}
                      </button>
                    ))}
                  </div>
                )}
                <div className="min-h-0 flex-1">
                  {me && mine && customerThread && (
                    <TaskChat fill taskId={task.id} vendorId={customerThread} me={me} title={hired?.vendor_id === customerThread ? t("{name} · your vendor", { name: name(customerThread) }) : name(customerThread)}
                      messages={threadOf(customerThread)} canSend={Boolean(live && canAnswer(customerThread))} onSent={(m) => setMessages((list) => [...list, m])} />
                  )}
                  {me && mine && !customerThread && <p className="p-6 text-center text-sm text-slate-500">{t("Vendors who bid or ask a question appear here.")}</p>}
                  {me && vendor && !mine && (
                    <TaskChat fill taskId={task.id} vendorId={vendor.id} me={me} title={t("Chat with the customer")} messages={threadOf(vendor.id)} canSend={Boolean(live && (open || myBid))} onSent={(m) => setMessages((list) => [...list, m])} />
                  )}
                </div>
              </DialogContent>
            </Dialog>
          </>
        )}
      </main>
    </div>
  );
}

/** A section folded by default (or open), one title row. */
function Fold({ title, icon: Icon = Layers, count, open = false, children }: { title: string; icon?: typeof Layers; count?: number; open?: boolean; children: ReactNode }) {
  return (
    <details open={open} className="group rounded-3xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04),0_12px_32px_-16px_rgba(16,24,40,0.12)]">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-6 py-4 transition hover:bg-slate-50/60 [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-2 font-bold text-brand-navy"><Icon className="size-4 text-[#b8731d]" aria-hidden /> {title}
          {count != null && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold tabular-nums text-slate-600">{count}</span>}
        </span>
        <ChevronDown className="size-4 text-slate-400 transition group-open:rotate-180" aria-hidden />
      </summary>
      <div className="border-t border-[#EEF0F3] p-6">{children}</div>
    </details>
  );
}

/** Secondary and destructive actions. */
function MoreMenu({ items }: { items: { label: string; icon: typeof Layers; run?: () => void; href?: string; danger?: boolean }[] }) {
  const t = useT();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[#E5E7EB] bg-white px-4 text-sm font-semibold text-brand-navy shadow-xs transition hover:border-brand-navy/30 hover:shadow-sm">
          <MoreHorizontal className="size-4" aria-hidden /> {t("More")}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-52">
        {items.map((item) => item.href ? (
          <DropdownMenuItem key={item.label} asChild><Link href={item.href} className="flex items-center gap-2"><item.icon className="size-4" aria-hidden />{item.label}</Link></DropdownMenuItem>
        ) : (
          <DropdownMenuItem key={item.label} onSelect={() => item.run?.()} className={`flex items-center gap-2 ${item.danger ? "text-red-600 focus:text-red-700" : ""}`}><item.icon className="size-4" aria-hidden />{item.label}</DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** One offer, compact: who, the total, how long, the initial payment; "View offer" opens it in full. */
function OfferCard({ bid, requested, profile, name, unread, onView }: { bid: BidRow; requested: number; profile: VendorProfileData | null; name: string; unread: number; onView: () => void }) {
  const t = useT();
  const { total } = bidTotals(bid, requested);
  const initial = bid.initial_payment_type ? bidInitial(bid, total) : null;
  return (
    <li className={`rounded-xl border p-3 ${bid.status === "rejected" ? "border-slate-200 opacity-60" : "border-slate-200 hover:border-brand-amber/60"}`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p dir="auto" className="truncate font-semibold text-brand-navy">{name}</p>
          <p className="text-xs text-slate-500">{profile?.stats.rating != null ? <><Star className="inline size-3 fill-brand-amber text-brand-amber" aria-hidden /> {profile.stats.rating.toFixed(1)} · </> : null}{t("{n} completed projects", { n: profile?.stats.completed_projects ?? 0 })}</p>
        </div>
        <p className="shrink-0 text-lg font-bold tabular-nums text-brand-navy">{formatPrice(total)}</p>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
        <span className="inline-flex items-center gap-1"><CalendarClock className="size-3.5 text-slate-400" aria-hidden />{t("{n} days", { n: bid.days })}</span>
        {initial != null && <span className="inline-flex items-center gap-1"><Wallet className="size-3.5 text-slate-400" aria-hidden />{initial ? t("{amount} up front", { amount: formatPrice(initial) }) : t("No initial payment")}</span>}
        {bid.status === "rejected" && <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-500">{t("Not selected")}</span>}
      </div>
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={onView} className="h-9 flex-1 rounded-lg bg-brand-navy px-3 text-sm font-semibold text-white transition hover:bg-brand-navy/90">{t("View offer")}</button>
        {unread > 0 && <span className="inline-flex h-9 items-center gap-1 rounded-lg bg-amber-50 px-2.5 text-xs font-semibold text-amber-800"><MessageSquare className="size-3.5" aria-hidden />{unread}</span>}
      </div>
    </li>
  );
}

const PROPOSAL_TONE: Record<Proposal["status"], string> = {
  pending: "bg-amber-50 text-amber-800",
  accepted: "bg-emerald-50 text-emerald-700",
  rejected: "bg-slate-100 text-slate-500",
};
const PROPOSAL_STATUS: Record<Proposal["status"], string> = { pending: "Waiting for the customer", accepted: "Accepted", rejected: "Rejected" };

/** One proposed change: who, why, its status, and the proposed model in full (3D, size, materials) on demand. */
function ProposalCard({ proposal, vendorName, open, onToggle, children }: { proposal: Proposal; vendorName: string; open: boolean; onToggle: () => void; children?: ReactNode }) {
  const t = useT();
  return (
    <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-start gap-3">
        {proposal.thumbnail_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={proposal.thumbnail_url} alt="" className="size-16 shrink-0 rounded-lg border border-slate-200 bg-slate-50 object-contain" />
        )}
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2">
            <Link href={`/vendors/${proposal.vendor_id}`} className="font-semibold text-brand-navy hover:underline">{vendorName}</Link>
            <span className={`rounded-full px-2 py-0.5 text-xs ${PROPOSAL_TONE[proposal.status]}`}>{t(PROPOSAL_STATUS[proposal.status])}</span>
            <span className="text-xs text-slate-400">{new Date(proposal.created_at).toLocaleDateString()}</span>
          </p>
          {proposal.note && <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">{proposal.note}</p>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <button type="button" onClick={onToggle} aria-expanded={open} className="rounded-lg border border-slate-200 px-3 py-1 font-semibold text-brand-navy hover:bg-slate-50">
          {open ? t("Hide the proposed model") : t("View the proposed model")}
        </button>
        {children}
      </div>
      {open && <DesignSpecView spec={proposal.spec} download />}
    </div>
  );
}

/** What a vendor offers, as fields the customer compares side by side (BidComparison). Material and fabric start
 * from what the customer chose; the price is for one piece or the whole quantity, said in words beside it. The money
 * terms are structured: an initial payment (none, fixed or a percentage) with the remainder worked out, who provides
 * the materials, and how long each phase takes. Accepting the bid freezes them into the agreement. */
function VendorBid({ task, bid, vendorId, busy, act }: { task: TaskRow; bid?: BidRow; vendorId: string; busy: boolean; act: (work: () => Promise<unknown>) => Promise<boolean> }) {
  const t = useT();
  const design = task.spec.design;
  const requested = task.spec.quantity ?? 1;
  // The customer's choices, as the starting text (the vendor changes them when they offer something else).
  const chosenWood = design?.materials.find((m) => m.material?.kind === "wood")?.material?.name ?? task.spec.brief?.material ?? "";
  const chosenFabric = [...new Set(design?.materials.filter((m) => m.material?.kind === "fabric").map((m) => m.material!.name) ?? [])].join("، ");
  const [terms, setTerms] = useState<BidTerms>(() => ({
    price: bid?.price ?? 0,
    price_basis: bid?.price_basis ?? "total",
    quantity: bid?.quantity ?? requested,
    days: bid?.days ?? 14,
    material: bid?.material ?? chosenWood,
    fabric: bid?.fabric ?? chosenFabric,
    installation: bid?.installation ?? null,
    warranty: bid?.warranty ?? "",
    payment_terms: bid?.payment_terms ?? "",
    note: bid?.note ?? "",
    initial_payment_type: bid?.initial_payment_type ?? "percent",
    initial_payment_value: bid?.initial_payment_value ?? 30,
    material_provider: bid?.material_provider ?? "vendor",
    material_days: bid?.material_days ?? 5,
    implementation_days: bid?.implementation_days ?? Math.max(1, (bid?.days ?? 14) - 7),
    delivery_days: bid?.delivery_days ?? 2,
    delivery_terms: bid?.delivery_terms ?? "",
    remaining_payment_terms: bid?.remaining_payment_terms ?? "",
  }));
  const [price, setPrice] = useState(bid ? String(bid.price) : "");
  const [methods, setMethods] = useState<number | null>(null); // active payment methods
  const [schedule, setSchedule] = useState(false); // the materials and schedule popup
  useEffect(() => {
    void myPaymentMethods().then((list) => setMethods(list.filter((m) => m.is_active).length), () => setMethods(0));
  }, []);
  const set = (patch: Partial<BidTerms>) => setTerms((now) => ({ ...now, ...patch }));
  const open = task.status === "published";
  const hiredMe = bid && task.awarded_bid_id === bid.id;
  if (hiredMe) {
    return (
      <section className="space-y-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-sm">
        <p className="font-semibold text-emerald-800">{t("You were hired for {price} in {n} days.", { price: formatPrice(bidTotals(bid, requested).total), n: bid.days })}</p>
        {/* Requests accepted before the milestones keep the old two steps. */}
        {!bid.initial_payment_type && task.status === "awarded" && (
          <button type="button" disabled={busy} onClick={() => void act(() => advanceTask(task.id, "in_progress"))} className="rounded-lg bg-brand-amber px-3 py-2 font-semibold text-brand-navy">
            {t("Start work")}
          </button>
        )}
        {!bid.initial_payment_type && task.status === "in_progress" && <p className="text-emerald-800">{t("Share progress photos in the chat. The customer marks the work completed.")}</p>}
      </section>
    );
  }
  // Closed (a vendor chosen, cancelled…): no new or changed bids.
  if (!open) return <p className="rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-500">{t(bid?.status === "rejected" ? "The customer chose another vendor." : "This request is closed: it no longer takes bids.")}</p>;
  const withdrawn = bid?.status === "withdrawn";
  const amount = Number(price);
  const quantity = terms.quantity ?? requested;
  const total = terms.price_basis === "per_item" ? amount * quantity : amount;
  const initial = bidInitial(terms, total);
  const value = terms.initial_payment_value ?? 0;
  const tooMuch = terms.initial_payment_type === "fixed" ? value > total : terms.initial_payment_type === "percent" ? value > 100 : false;
  const needsMethod = initial > 0 && methods === 0;
  const days = (terms.material_days ?? 0) + (terms.implementation_days ?? 0) + (terms.delivery_days ?? 0);
  const field = "mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5";
  const seg = (on: boolean) => `flex-1 rounded-md px-2 py-1.5 transition ${on ? "bg-white text-brand-navy shadow-sm" : "text-slate-500"}`;
  return (
    <form
      className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
      onSubmit={(event) => {
        event.preventDefault();
        if (!(amount >= 0) || tooMuch || needsMethod || !(days >= 1)) return;
        const body: BidTerms = {
          ...terms, price: amount, days, material: terms.material.trim(), fabric: terms.fabric.trim(), warranty: terms.warranty.trim(), note: terms.note.trim(),
          initial_payment_value: terms.initial_payment_type === "none" ? null : value,
          delivery_terms: (terms.delivery_terms ?? "").trim(), remaining_payment_terms: (terms.remaining_payment_terms ?? "").trim(),
          payment_terms: terms.initial_payment_type === "none" ? t("No initial payment") : t("{amount} up front, {rest} remaining", { amount: formatPrice(initial), rest: formatPrice(Math.max(total - initial, 0)) }),
        };
        void act(() => (bid ? reviseBid(bid.id, { ...body, status: "submitted" }) : placeBid(task.id, vendorId, body)));
      }}
    >
      <h2 className="font-semibold text-brand-navy">{bid ? (withdrawn ? t("Your bid (withdrawn)") : t("Your bid")) : t("Place a bid")}</h2>
      <fieldset className="space-y-2">
        <legend className="text-sm">{t("Price (EGP)")}</legend>
        <div className="flex rounded-lg bg-slate-100 p-0.5 text-xs font-semibold" role="radiogroup">
          {(["total", "per_item"] as const).map((basis) => (
            <button key={basis} type="button" role="radio" aria-checked={terms.price_basis === basis} onClick={() => set({ price_basis: basis })} className={seg(terms.price_basis === basis)}>
              {basis === "total" ? t("Total for all pieces") : t("Price per piece")}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <input required type="number" min="0" aria-label={t("Price (EGP)")} value={price} onChange={(e) => setPrice(e.target.value)} className={field} />
          <label className="block text-sm">{t("Pieces")}<input required type="number" min="1" max="1000" value={quantity} onChange={(e) => set({ quantity: Math.max(1, Math.round(Number(e.target.value) || 1)) })} className={field} /></label>
        </div>
        {price !== "" && amount >= 0 && (
          <p className="text-xs font-medium text-slate-600">
            {terms.price_basis === "per_item"
              ? t("{each} per piece × {n} = {total} total", { each: formatPrice(amount), n: quantity, total: formatPrice(amount * quantity) })
              : t("{total} for all {n} pieces ({each} each)", { total: formatPrice(amount), n: quantity, each: formatPrice(Math.round(amount / quantity)) })}
          </p>
        )}
        {quantity !== requested && <p className="text-xs text-amber-700">{t("The customer asked for {n} pieces.", { n: requested })}</p>}
      </fieldset>

      <fieldset className="space-y-2 rounded-xl bg-slate-50 p-3">
        <legend className="px-1 text-sm font-semibold text-brand-navy">{t("Payment")}</legend>
        <p className="text-xs text-slate-500">{t("Initial payment before you prepare the materials")}</p>
        <div className="flex rounded-lg bg-slate-100 p-0.5 text-xs font-semibold" role="radiogroup" aria-label={t("Initial payment")}>
          {(["none", "percent", "fixed"] as const).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={terms.initial_payment_type === k} onClick={() => set({ initial_payment_type: k, initial_payment_value: k === "percent" ? 30 : k === "fixed" ? Math.round(total * 0.3) : null })} className={seg(terms.initial_payment_type === k)}>
              {t({ none: "None", percent: "Percentage", fixed: "Fixed amount" }[k])}
            </button>
          ))}
        </div>
        {terms.initial_payment_type !== "none" && (
          <label className="block text-sm">{terms.initial_payment_type === "percent" ? t("Percentage of the total") : t("Amount (EGP)")}
            <input required type="number" min="0" max={terms.initial_payment_type === "percent" ? 100 : undefined} step="any" value={value} onChange={(e) => set({ initial_payment_value: Number(e.target.value) })} aria-invalid={tooMuch} className={`${field} ${tooMuch ? "border-red-300" : ""}`} />
          </label>
        )}
        {tooMuch && <p className="text-xs font-medium text-red-700">{t("The initial payment cannot be more than the total.")}</p>}
        {price !== "" && !tooMuch && (
          <dl className="grid grid-cols-2 gap-2 text-xs">
            <div className="rounded-lg bg-white p-2"><dt className="text-slate-500">{t("Initial payment")}</dt><dd className="font-semibold tabular-nums text-brand-navy">{formatPrice(initial)}</dd></div>
            <div className="rounded-lg bg-white p-2"><dt className="text-slate-500">{t("Remaining")}</dt><dd className="font-semibold tabular-nums text-brand-navy">{formatPrice(Math.max(total - initial, 0))}</dd></div>
          </dl>
        )}
        <label className="block text-sm">{t("Remaining payment terms")}<input maxLength={600} value={terms.remaining_payment_terms ?? ""} onChange={(e) => set({ remaining_payment_terms: e.target.value })} placeholder={t("e.g. the rest on delivery, before unloading")} className={field} /></label>
        {needsMethod && (
          <p role="alert" className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900">
            {t("Add an active payment method in your settings before asking for an initial payment.")}{" "}
            <Link href="/vendor/settings" className="font-semibold underline">{t("Payment settings")}</Link>
          </p>
        )}
      </fieldset>

      {/* Materials and schedule: one line here, the fields in a popup. */}
      <div className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 p-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-brand-navy">{t("Materials and schedule")}</p>
          <p className="truncate text-xs text-slate-600">{t({ vendor: "I provide them", customer: "The customer", shared: "Shared" }[terms.material_provider ?? "vendor"])} · {t("{m} + {i} + {d} days", { m: terms.material_days ?? 0, i: terms.implementation_days ?? 1, d: terms.delivery_days ?? 0 })}{terms.delivery_terms ? ` · ${terms.delivery_terms}` : ""}</p>
        </div>
        <button type="button" onClick={() => setSchedule(true)} className="h-9 shrink-0 rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-brand-navy hover:bg-slate-50">{t("Edit")}</button>
      </div>
      <Dialog open={schedule} onOpenChange={setSchedule}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("Materials and schedule")}</DialogTitle>
            <DialogDescription>{t("Who provides the materials and how long each phase takes.")}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
        <div role="radiogroup" aria-label={t("Who provides the materials")} className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-0.5 text-xs font-semibold">
          {(["vendor", "customer", "shared"] as const).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={terms.material_provider === k} onClick={() => set({ material_provider: k })} className={seg(terms.material_provider === k)}>
              {t({ vendor: "I provide them", customer: "The customer", shared: "Shared" }[k])}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-3 gap-2">
          <label className="block text-xs">{t("Materials (days)")}<input required type="number" min="0" max="365" value={terms.material_days ?? 0} onChange={(e) => set({ material_days: Math.max(0, Math.round(Number(e.target.value) || 0)) })} className={field} /></label>
          <label className="block text-xs">{t("Making (days)")}<input required type="number" min="1" max="730" value={terms.implementation_days ?? 1} onChange={(e) => set({ implementation_days: Math.max(1, Math.round(Number(e.target.value) || 1)) })} className={field} /></label>
          <label className="block text-xs">{t("Delivery (days)")}<input required type="number" min="0" max="365" value={terms.delivery_days ?? 0} onChange={(e) => set({ delivery_days: Math.max(0, Math.round(Number(e.target.value) || 0)) })} className={field} /></label>
        </div>
        <p className="text-xs font-medium text-slate-600">{t("{n} days in all", { n: days })}</p>
        <label className="block text-sm">{t("Delivery terms")}<input maxLength={600} value={terms.delivery_terms ?? ""} onChange={(e) => set({ delivery_terms: e.target.value })} placeholder={t("e.g. delivered and assembled in Cairo and Giza")} className={field} /></label>
          </div>
          <DialogFooter>
            <button type="button" onClick={() => setSchedule(false)} className="h-10 rounded-xl bg-brand-navy px-5 text-sm font-semibold text-white">{t("Done")}</button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <label className="block text-sm">{t("Material and wood")}<input maxLength={300} value={terms.material} onChange={(e) => set({ material: e.target.value })} placeholder={t("e.g. solid beech, walnut stain")} className={field} /></label>
      <label className="block text-sm">{t("Fabric")}<input maxLength={300} value={terms.fabric} onChange={(e) => set({ fabric: e.target.value })} className={field} /></label>
      <fieldset className="text-sm">
        <legend>{t("Installation")}</legend>
        <div className="mt-1 flex gap-4">
          {([true, false] as const).map((v) => (
            <label key={String(v)} className="inline-flex items-center gap-1.5"><input type="radio" name="installation" required checked={terms.installation === v} onChange={() => set({ installation: v })} /> {t(v ? "Included" : "Not included")}</label>
          ))}
        </div>
      </fieldset>
      <label className="block text-sm">{t("Warranty")}<input maxLength={300} value={terms.warranty} onChange={(e) => set({ warranty: e.target.value })} placeholder={t("e.g. 1 year on the frame")} className={field} /></label>
      <label className="block text-sm">{t("Additional notes")}<textarea value={terms.note} onChange={(e) => set({ note: e.target.value })} rows={3} maxLength={2000} className={field} /></label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy || tooMuch || needsMethod} className="rounded-lg bg-brand-amber px-4 py-2 text-sm font-semibold text-brand-navy disabled:opacity-60">
          {!bid ? t("Submit bid") : withdrawn ? t("Submit again") : t("Update bid")}
        </button>
        {bid && !withdrawn && (
          <button type="button" disabled={busy} onClick={() => window.confirm(t("Withdraw your bid?")) && void act(() => reviseBid(bid.id, { status: "withdrawn" }))} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">
            {t("Withdraw")}
          </button>
        )}
      </div>
      {bid && !withdrawn && <p className="text-xs text-emerald-700">{t("Your bid is with the customer. You can change it until they choose a vendor.")}</p>}
    </form>
  );
}

function ReviewForm({ name, busy, onSubmit }: { name: string; busy: boolean; onSubmit: (rating: number, comment: string) => void }) {
  const t = useT();
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(rating, comment.trim());
      }}
      className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"
    >
      <h2 className="font-semibold text-brand-navy">{t("How was {name}?", { name })}</h2>
      <div className="flex gap-1" role="radiogroup" aria-label={t("Rating")}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={rating === n} onClick={() => setRating(n)} className="p-0.5">
            <Star className={`size-6 ${n <= rating ? "fill-brand-amber text-brand-amber" : "text-slate-300"}`} aria-hidden />
          </button>
        ))}
      </div>
      <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={3} maxLength={2000} placeholder={t("Quality, timing, communication…")} className="w-full rounded-lg border px-2 py-1.5 text-sm" />
      <button type="submit" disabled={busy} className="rounded-lg bg-brand-amber px-4 py-2 text-sm font-semibold text-brand-navy disabled:opacity-60">{t("Publish review")}</button>
      <p className="text-xs text-slate-500">{t("Reviews are public on the vendor's page and cannot be edited by the vendor.")}</p>
    </form>
  );
}
