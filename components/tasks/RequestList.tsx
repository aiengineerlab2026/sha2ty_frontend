"use client";

import { useT } from "@/lib/i18n";
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, MapPin, Package, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { Header } from "@/components/shatably/Header";
import { authSession } from "@/lib/auth/client";
import { formatPrice } from "@/lib/plan/pricing";
import { supabase } from "@/lib/supabase/client";
import { inServiceArea } from "@/lib/serviceArea";
import type { BidRow, TaskRow } from "@/lib/tasks";
import { mySummaries, stage, type Summary } from "@/lib/implementation";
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
  const [query, setQuery] = useState("");
  // Requests with an agreement: their milestone, progress and whose turn it is.
  const [sums, setSums] = useState<Record<string, Summary>>({});
  const areas = (vendor as (VendorProfile & { service_areas?: string[] }) | null)?.service_areas ?? [];

  useEffect(() => {
    void authSession().then(async ({ data }) => {
      if (!data.session) {
        router.push(`/login?next=${encodeURIComponent(as === "vendor" ? "/vendor/tasks" : "/tasks")}`);
        return;
      }
      const uid = data.session.user.id;
      setMe(uid);
      const profile = await supabase().from("vendors").select("*").eq("id", uid).maybeSingle();
      setVendor(profile.data);
      const [tasks, visibleBids, summaries] = await Promise.all([
        supabase().from("freelance_tasks").select("*").order("created_at", { ascending: false }).limit(200),
        supabase().from("task_bids").select("*").limit(1000),
        mySummaries(),
      ]);
      setSums(summaries);
      if (tasks.error) {
        setError(tasks.error.message);
        return;
      }
      // Cancelled requests are deleted, except agreements an admin cancelled (kept with their history).
      const all = ((tasks.data ?? []) as TaskRow[]).filter((x) => x.status !== "cancelled" || summaries[x.id]);
      setRows(as === "customer" ? all.filter((x) => x.customer_id === uid) : all.filter((x) => x.customer_id !== uid));
      setBids((visibleBids.data ?? []) as BidRow[]);
    });
  }, [as, router]);

  const words = query.trim().toLowerCase();
  const shown = (rows ?? []).filter((task) => (filter === "all" || task.status === filter) && (!nearOnly || inServiceArea(task.location, areas)) && (!words || `${task.title} ${task.location}`.toLowerCase().includes(words)));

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
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("Search requests")} aria-label={t("Search requests")} className="h-10 w-full rounded-full border border-gray-200 bg-white px-4 text-sm shadow-xs outline-none focus:border-brand-amber focus:ring-2 focus:ring-brand-amber/20 sm:w-64" />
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
        <ul className="mt-5 grid grid-cols-1 gap-4 lg:grid-cols-2">
          {shown.map((task) => {
            const design = task.spec.design;
            const brief = task.spec.brief;
            const picture = design?.thumbnail_url ?? brief?.images[0] ?? null;
            const near = as === "vendor" && inServiceArea(task.location, areas);
            const count = bids.filter((b) => b.task_id === task.id && b.status !== "withdrawn" && (task.status !== "published" || b.status !== "rejected")).length;
            const mine = bids.find((b) => b.task_id === task.id && b.vendor_id === me);
            const sum = sums[task.id];
            const now = sum ? stage(sum, as) : null;
            const action = now?.action ?? null;
            // One action per card: what to do next, else open it.
            const label = action ? t(action) : sum ? t("Open the project") : as === "customer" ? (count && task.status === "published" ? t("Compare {n} offers", { n: count }) : t("View request")) : mine ? t("View your bid") : t("View & bid");
            return (
              <li key={task.id}>
                <Link href={`/tasks/${task.id}`} className="group flex gap-4 rounded-2xl border border-gray-200/80 bg-white p-3 shadow-xs transition hover:border-gray-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B] sm:p-4">
                  <span className="relative size-24 shrink-0 overflow-hidden rounded-xl bg-[#F7F8FA] sm:size-28">
                    {picture ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={picture} alt="" loading="lazy" className={`size-full ${design ? "object-contain p-2 mix-blend-multiply" : "object-cover"}`} />
                    ) : (
                      <span className="flex size-full items-center justify-center text-gray-300"><Package className="size-7" strokeWidth={1.5} aria-hidden /></span>
                    )}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${sum?.status === "paused" ? "bg-amber-50 text-amber-800 ring-amber-200" : TONE[task.status]}`}>
                        <span className="size-1.5 rounded-full bg-current" aria-hidden />{now ? t(now.label) : t(STATUS[task.status])}
                      </span>
                      {near && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 ring-1 ring-emerald-200"><MapPin className="size-3" aria-hidden />{t("In your area")}</span>}
                      {sum && sum.open_complaints > 0 && <span className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700 ring-1 ring-red-200">{t("{n} open complaints", { n: sum.open_complaints })}</span>}
                    </span>
                    <bdi className="mt-1.5 line-clamp-1 text-base font-bold text-gray-900">{task.title}</bdi>
                    {now && sum ? (
                      <span className="mt-2 block">
                        <span className="flex items-center justify-between text-xs text-gray-500"><span>{t("Paid {paid} of {total}", { paid: formatPrice(sum.confirmed), total: formatPrice(sum.total) })}</span><span className="tabular-nums">{now.percent}%</span></span>
                        <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-gray-100" role="progressbar" aria-valuenow={now.percent} aria-valuemin={0} aria-valuemax={100} aria-label={t("Progress")}>
                          <span className="block h-full rounded-full bg-[#F59E0B]" style={{ width: `${now.percent}%` }} />
                        </span>
                      </span>
                    ) : (
                      <span className="mt-1 text-xs text-gray-500">
                        {as === "customer" ? (count ? t("{n} offers received", { n: count }) : t("No offers yet")) : mine ? t("Your bid: {price}", { price: formatPrice(mine.price) }) : [task.location, task.budget_max != null ? t("up to {price}", { price: formatPrice(task.budget_max) }) : null].filter(Boolean).join(" · ")}
                      </span>
                    )}
                    <span className={`mt-auto inline-flex w-fit items-center gap-1.5 pt-3 text-sm font-semibold ${action ? "text-amber-700" : "text-brand-navy"}`}>
                      {label}
                      <ArrowRight className="size-4 transition-transform rtl:-scale-x-100 group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5" aria-hidden />
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
        {rows && rows.length > 0 && !shown.length && (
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
