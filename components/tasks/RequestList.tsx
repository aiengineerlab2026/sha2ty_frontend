"use client";

import { useT } from "@/lib/i18n";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, CalendarDays, Gavel, Loader2, MapPin, Package, Plus, Ruler, Trash2, Wallet } from "lucide-react";
import { useRouter } from "next/navigation";
import { Header } from "@/components/shatably/Header";
import { ReportButton } from "@/components/tasks/ReportButton";
import { authSession } from "@/lib/auth/client";
import { reconcileMetres } from "@/lib/plan/modelNormalization";
import { formatPrice } from "@/lib/plan/pricing";
import { supabase } from "@/lib/supabase/client";
import { inServiceArea } from "@/lib/serviceArea";
import { cancelTask, type BidRow, type TaskRow } from "@/lib/tasks";
import type { VendorProfile } from "@/lib/vendor/types";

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

/** What happens now, in one line, so nobody wonders whether a request was sent or answered. */
function nextStep(task: TaskRow, offers: number, mine: BidRow | undefined, as: "customer" | "vendor", me: string | null): string {
  if (as === "customer") {
    if (task.status === "published") return offers ? "{n} offers in: compare them and choose a vendor." : "Sent to vendors. Waiting for the first offer.";
    if (task.status === "awarded") return "Vendor chosen. Waiting for them to start.";
    if (task.status === "in_progress") return "Being made. Chat with your vendor for updates.";
    return "Done. Rate your vendor to help other customers.";
  }
  const hiredMe = mine && task.awarded_bid_id === mine.id;
  if (task.status === "published") return mine ? (mine.status === "withdrawn" ? "You withdrew your offer." : "Offer sent. Waiting for the customer to choose.") : "Open: send an offer or ask a question.";
  if (hiredMe) return task.status === "awarded" ? "You were chosen. Start the work when ready." : task.status === "in_progress" ? "In progress. Mark it complete when delivered." : "Completed.";
  return me && mine ? "The customer chose another vendor." : "Closed.";
}

const FILTERS: (TaskRow["status"] | "all")[] = ["all", "published", "awarded", "in_progress", "completed"];

/** Requests: a customer's own (with how many bids came in), or for a vendor the open ones plus those they bid on. */
export function RequestList({ as }: { as: "customer" | "vendor" }) {
  const t = useT();
  const router = useRouter();
  const [vendor, setVendor] = useState<VendorProfile | null>(null);
  const [rows, setRows] = useState<TaskRow[] | null>(null);
  const [bids, setBids] = useState<BidRow[]>([]);
  const [me, setMe] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<TaskRow["status"] | "all">("all");
  const [nearOnly, setNearOnly] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const areas = (vendor as (VendorProfile & { service_areas?: string[] }) | null)?.service_areas ?? [];

  useEffect(() => {
    void authSession().then(async ({ data }) => {
      if (!data.session) {
        router.push(`/vendor/login?next=${encodeURIComponent(as === "vendor" ? "/vendor/tasks" : "/tasks")}`);
        return;
      }
      const uid = data.session.user.id;
      setMe(uid);
      const profile = await supabase().from("vendors").select("*").eq("id", uid).maybeSingle();
      setVendor(profile.data);
      const [tasks, visibleBids] = await Promise.all([
        supabase().from("freelance_tasks").select("*").order("created_at", { ascending: false }).limit(200),
        supabase().from("task_bids").select("*").limit(1000),
      ]);
      if (tasks.error) {
        setError(tasks.error.message);
        return;
      }
      const all = ((tasks.data ?? []) as TaskRow[]).filter((x) => x.status !== "cancelled"); // cancelled ones are deleted
      setRows(as === "customer" ? all.filter((x) => x.customer_id === uid) : all.filter((x) => x.customer_id !== uid));
      setBids((visibleBids.data ?? []) as BidRow[]);
    });
  }, [as, router]);

  // Deletes the request from the database in any state (bids, chat, proposals and review with it), as on its page.
  const remove = async (task: TaskRow) => {
    const message = task.awarded_bid_id
      ? t("Delete this request permanently? A vendor was chosen to make it: their job, the offers, messages and proposed changes are deleted too, for you and every vendor. This cannot be undone.")
      : t("Delete this request permanently? Its offers, messages and proposed changes are deleted too, for you and every vendor. This cannot be undone.");
    if (!window.confirm(message)) return;
    setRemoving(task.id);
    setError(null);
    try {
      await cancelTask(task.id);
      setRows((current) => current?.filter((x) => x.id !== task.id) ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setRemoving(null);
    }
  };

  return (
    <div className="min-h-full bg-slate-50">
      <Header vendor={vendor} />
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div className="min-w-0">
            <h1 className="text-3xl font-bold tracking-tight text-gray-900">{as === "customer" ? t("My requests") : t("Customer requests")}</h1>
            <p className="mt-1 text-sm text-gray-500">
              {as === "customer" ? t("Pieces you asked vendors to make. Open one to compare offers and chat.") : t("Customers looking for a vendor. Open one to see what they want made, ask questions and send an offer.")}
            </p>
          </div>
          {as === "customer" && (
            <Link href="/tasks/new" className="inline-flex h-11 shrink-0 items-center gap-2 rounded-xl bg-[#F59E0B] px-5 text-sm font-bold text-white shadow-[0_6px_16px_-4px_rgba(245,158,11,0.55)] transition hover:bg-[#EA580C] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B] focus-visible:ring-offset-2 max-sm:w-full max-sm:justify-center">
              <Plus className="size-4" strokeWidth={2.5} aria-hidden /> {t("Request a custom piece")}
            </Link>
          )}
        </div>
        {rows && rows.length > 0 && (
          <div className="mt-6 flex flex-wrap items-center gap-2 border-t border-gray-200/80 pt-5">
            <div role="tablist" aria-label={t("Filter")} className="inline-flex max-w-full gap-1 overflow-x-auto rounded-full bg-white p-1 ring-1 ring-gray-200 shadow-xs [scrollbar-width:none] max-sm:flex max-sm:w-full">
              {FILTERS.filter((f) => ["all", "published", "in_progress", "completed"].includes(f) || rows.some((r) => r.status === f)).map((f) => {
                const on = filter === f;
                return (
                  <button key={f} type="button" role="tab" aria-selected={on} onClick={() => setFilter(f)} className={`inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-4 text-sm font-semibold transition-colors max-sm:flex-1 max-sm:justify-center max-sm:px-3 ${on ? "bg-brand-navy text-white shadow-sm" : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"}`}>
                    {f === "all" ? t("All") : t(STATUS[f])}
                    <span className={`rounded-full px-1.5 text-xs tabular-nums ${on ? "bg-white/15" : "bg-gray-100 text-gray-500"}`}>{f === "all" ? rows.length : rows.filter((r) => r.status === f).length}</span>
                  </button>
                );
              })}
            </div>
            {as === "vendor" && areas.length > 0 && (
              <button type="button" aria-pressed={nearOnly} onClick={() => setNearOnly((v) => !v)} className={`inline-flex h-11 items-center gap-1.5 rounded-full px-4 text-sm font-semibold transition-colors ${nearOnly ? "bg-emerald-700 text-white" : "bg-white text-emerald-800 ring-1 ring-emerald-200 hover:bg-emerald-50"}`}>
                <MapPin className="size-3.5" aria-hidden />{t("In my service areas")}
              </button>
            )}
          </div>
        )}
        {as === "vendor" && rows && areas.length === 0 && (
          <p className="mt-4 text-sm text-gray-500">
            {t("Tip: add the areas you deliver to in")} <Link href="/vendor/settings" className="font-semibold text-brand-navy underline">{t("Settings")}</Link> {t("to spot nearby requests quickly.")}
          </p>
        )}
        {error && <p className="mt-4 text-sm text-red-700">{error}</p>}
        {rows === null && !error && <p className="mt-6 text-sm text-gray-500">{t("Loading…")}</p>}
        <ul className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {(rows ?? []).filter((task) => (filter === "all" || task.status === filter) && (!nearOnly || inServiceArea(task.location, areas))).map((task) => {
            const design = task.spec.design;
            const brief = task.spec.brief;
            const picture = design?.thumbnail_url ?? brief?.images[0] ?? null;
            const near = as === "vendor" && inServiceArea(task.location, areas);
            const taskBids = bids.filter((b) => b.task_id === task.id && b.status !== "withdrawn");
            const mine = bids.find((b) => b.task_id === task.id && b.vendor_id === me);
            const size = design?.dimensions;
            const count = taskBids.length;
            const facts: { icon: typeof Ruler; label: string; value: string; muted?: boolean }[] = [
              ...(design || brief ? [{ icon: Package, label: "Pieces", value: String(task.spec.quantity ?? 1) }] : []),
              { icon: Ruler, label: "Size", value: size ? `${(["width", "height", "depth"] as const).map((k) => Math.round(reconcileMetres(size[k]) * 100)).join(" × ")} ${t("cm")}` : brief ? `${brief.dimensions.width} × ${brief.dimensions.height} × ${brief.dimensions.depth} ${t("cm")}` : t("Not set"), muted: !size && !brief },
              { icon: CalendarDays, label: "Wanted by", value: task.deadline ? new Date(task.deadline).toLocaleDateString("en-GB") : t("Flexible"), muted: !task.deadline },
              { icon: Wallet, label: "Budget", value: task.budget_max != null ? t("up to {price}", { price: formatPrice(task.budget_max) }) : t("Open budget"), muted: task.budget_max == null },
              { icon: MapPin, label: "Location", value: task.location || t("Not set"), muted: !task.location },
            ];
            return (
              <li key={task.id} className="group relative flex flex-col overflow-hidden rounded-2xl border border-gray-200/80 bg-white shadow-xs transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md">
                <Link
                  href={`/tasks/${task.id}`}
                  className="flex flex-1 flex-col focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#F59E0B]"
                >
                  {/* The piece on a soft studio backdrop; status in one corner, delete in the other. */}
                  <span className="relative block aspect-[16/10] overflow-hidden bg-[#F7F8FA]">
                    {picture ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={picture} alt="" loading="lazy" className={`size-full transition duration-300 group-hover:scale-[1.03] ${design ? "object-contain p-6 mix-blend-multiply" : "object-cover"}`} />
                    ) : (
                      <span className="flex size-full flex-col items-center justify-center gap-2 text-gray-400">
                        <Package className="size-8" strokeWidth={1.5} aria-hidden />
                        <span className="text-xs">{t("No preview")}</span>
                      </span>
                    )}
                    <span className="absolute start-3 top-3 flex flex-col items-start gap-1.5">
                      <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold shadow-xs ring-1 ${TONE[task.status]}`}>
                        <span className="size-1.5 rounded-full bg-current" aria-hidden />
                        {t(STATUS[task.status])}
                      </span>
                      {near && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-800 shadow-xs ring-1 ring-emerald-200"><MapPin className="size-3" aria-hidden />{t("In your area")}</span>}
                    </span>
                  </span>

                  <span className="flex flex-1 flex-col gap-4 p-4">
                    <span className="block min-w-0">
                      <bdi className="line-clamp-1 text-base font-bold text-gray-900">{task.title}</bdi>
                      {task.description && <bdi className="mt-0.5 line-clamp-1 text-sm text-gray-500">{task.description}</bdi>}
                    </span>
                    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl bg-gray-50/80 p-3">
                      {facts.map(({ icon: Icon, label, value, muted }) => (
                        <div key={label} className="min-w-0 odd:last:col-span-2">
                          <dt className="flex items-center gap-1 text-xs text-gray-500">
                            <Icon className="size-3.5 shrink-0" aria-hidden />
                            {t(label)}
                          </dt>
                          <dd className={`mt-0.5 truncate text-sm tabular-nums ${muted ? "text-gray-400" : "font-medium text-gray-800"}`}><bdi>{value}</bdi></dd>
                        </div>
                      ))}
                    </dl>
                    <span className="mt-auto flex items-center justify-between gap-3 border-t border-gray-100 pt-3 text-xs">
                      <span className="line-clamp-2 min-w-0 font-medium text-gray-600">{t(nextStep(task, count, mine, as, me), { n: count })}</span>
                      {as === "customer" ? (
                        <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full py-1 pe-1 ps-2.5 font-semibold ${count ? "bg-amber-50 text-amber-900" : "bg-gray-100 text-gray-600"}`}>
                          <Gavel className="size-3.5" aria-hidden />
                          {t("Bids received")}
                          <span className={`flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 tabular-nums ${count ? "bg-[#F59E0B] text-white" : "bg-white text-gray-500"}`}>{count}</span>
                        </span>
                      ) : (
                        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-gray-100 px-2.5 py-1 font-semibold text-gray-600">
                          {t("Your bid")}
                          <span className={`tabular-nums ${mine ? "text-brand-navy" : "text-gray-400"}`}>{mine ? formatPrice(mine.price) : t("None yet")}</span>
                        </span>
                      )}
                    </span>
                  </span>
                </Link>
                {as === "customer" && (
                  <button
                    type="button"
                    onClick={() => void remove(task)}
                    disabled={removing === task.id}
                    aria-label={t("Delete request")}
                    title={t("Delete request")}
                    className="absolute end-3 top-3 z-10 flex size-9 items-center justify-center rounded-full bg-white/95 text-gray-500 shadow-xs ring-1 ring-gray-200 transition hover:bg-red-50 hover:text-red-600 hover:ring-red-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 disabled:opacity-60"
                  >
                    {removing === task.id ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Trash2 className="size-4" aria-hidden />}
                  </button>
                )}
                <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 border-t border-gray-100 px-4 py-3">
                  <ReportButton compact taskId={task.id} spec={design} />
                  <Link
                    href={`/tasks/${task.id}`}
                    className="flex h-10 items-center justify-center gap-1.5 rounded-xl bg-brand-navy px-3 text-sm font-semibold text-white transition-colors hover:bg-brand-navy/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B]"
                  >
                    <span className="truncate">{as === "customer" ? t("View bids & chat") : mine ? t("View your bid") : t("View & bid")}</span>
                    <ArrowRight className="size-4 shrink-0 transition-transform rtl:-scale-x-100 group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5" aria-hidden />
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
        {rows && rows.length > 0 && !rows.some((task) => filter === "all" || task.status === filter) && (
          <p className="mt-6 rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">{t("Nothing here yet.")}</p>
        )}
        {rows?.length === 0 && (
          <p className="mt-6 rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
            {as === "customer" ? (
              <>
                {t("No requests yet. Describe a piece you want made, or customise a model from the catalogue and request it.")}
                <span className="mt-4 flex flex-wrap justify-center gap-2">
                  <Link href="/tasks/new" className="inline-flex h-10 items-center gap-2 rounded-xl bg-brand-amber px-4 text-sm font-semibold text-brand-navy">{t("Request a custom piece")}</Link>
                  <Link href="/catalog/models" className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700">{t("Browse furniture")}</Link>
                </span>
              </>
            ) : (
              t("No open requests right now. New customer requests appear here; meanwhile keep your profile and listings up to date.")
            )}
          </p>
        )}
      </main>
    </div>
  );
}
