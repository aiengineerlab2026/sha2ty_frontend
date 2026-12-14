"use client";

import Link from "next/link";
import { ArrowLeft, Check, MessageSquare, Star } from "lucide-react";
import { useT } from "@/lib/i18n";
import { formatPrice } from "@/lib/plan/pricing";
import { bidInitial, bidTotals, type BidRow, type VendorProfileData } from "@/lib/tasks";
import { PROVIDER } from "../BidComparison";
import { panel } from "./Spec";

/** The chosen vendor and, below, the agreed terms (frozen into the agreement when the bid was accepted). */
export function ChosenVendor({ bid, profile, requested, unread, onChat, title }: { bid: BidRow; profile: VendorProfileData | null; requested: number; unread: number; onChat?: () => void; title: string }) {
  const t = useT();
  const { total, quantity } = bidTotals(bid, requested);
  const initial = bid.initial_payment_type ? bidInitial(bid, total) : null;
  const terms: [string, string][] = [
    [t("Total"), formatPrice(total)],
    [t("Pieces"), String(quantity)],
    ...(initial != null ? [[t("Initial payment"), initial ? formatPrice(initial) : t("None")], [t("Remaining"), formatPrice(total - initial)]] as [string, string][] : [[t("Payment terms"), bid.payment_terms || "—"]] as [string, string][]),
    [t("Delivery"), t("{n} days", { n: bid.days })],
    ...(bid.material_provider ? [[t("Materials provided by"), t(PROVIDER[bid.material_provider])]] as [string, string][] : []),
    ...(bid.warranty.trim() ? [[t("Warranty"), bid.warranty]] as [string, string][] : []),
  ];
  return (
    <section className={panel}>
      <div className="flex items-start justify-between gap-3 p-4">
        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-500">{title}</p>
          <Link dir="auto" href={`/vendors/${bid.vendor_id}`} className="mt-0.5 flex items-center gap-1.5 truncate font-bold text-brand-navy hover:underline">
            <Check className="size-4 shrink-0 text-emerald-600" aria-hidden />{profile?.vendor.name ?? t("Vendor")}
          </Link>
          {profile && (
            <p className="mt-0.5 text-xs text-slate-500">
              {profile.stats.rating != null && <><Star className="inline size-3 -translate-y-px fill-brand-amber text-brand-amber" aria-hidden /> {profile.stats.rating.toFixed(1)} · </>}
              {t("{n} completed projects", { n: profile.stats.completed_projects })}
            </p>
          )}
        </div>
        {onChat && (
          <button type="button" onClick={onChat} className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-brand-navy hover:bg-slate-50">
            <MessageSquare className="size-4" aria-hidden /> {t("Chat")}
            {unread > 0 && <span className="rounded-full bg-brand-amber px-1.5 text-[11px] text-brand-navy">{unread}</span>}
          </button>
        )}
      </div>
      <dl className="divide-y divide-slate-100 border-t border-slate-100 text-sm">
        {terms.map(([k, v]) => (
          <div key={k} className="flex items-start justify-between gap-3 px-4 py-2">
            <dt className="text-slate-500">{k}</dt>
            <dd dir="auto" className="text-end font-medium tabular-nums text-brand-navy">{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Where the request stands: the state in a few words, what happens now, and the page's one action when there is one. */
export function StatusCard({ headline, text, action, busy, className = "" }: { headline: string; text: string; action?: { label: string; run: () => void }; busy: boolean; className?: string }) {
  const t = useT();
  return (
    <section className={`flex min-h-0 flex-col gap-2.5 overflow-y-auto rounded-[20px] border border-[#F5E2BF] bg-[#FFF9EF] px-5 py-[18px] ${className}`}>
      <p className="flex items-center gap-2 text-[13px] font-medium text-[#92400E]"><span className="size-2 rounded-full bg-brand-amber" aria-hidden />{t("Status")}</p>
      <p className="text-xl font-semibold leading-snug text-[#111827]">{headline}</p>
      <p className="text-sm leading-relaxed text-slate-600">{text}</p>
      {action && (
        <button type="button" disabled={busy} onClick={action.run} className="mt-auto h-11 rounded-xl bg-brand-amber px-5 text-sm font-bold text-brand-navy transition hover:bg-[#e8952a] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-navy/30 disabled:opacity-60">
          {action.label}
        </button>
      )}
    </section>
  );
}

/** One figure that matters now (offers in, the bid, unread messages), navy, with the way to it. */
export function CountCard({ label, value, sub, link, className = "" }: { label: string; value: string; sub: string; link?: { label: string; run: () => void }; className?: string }) {
  return (
    <section className={`flex min-h-0 flex-col gap-1.5 overflow-hidden rounded-[20px] bg-brand-navy px-5 py-[18px] text-white ${className}`}>
      <p className="text-[13px] text-slate-300">{label}</p>
      <p className={`font-bold leading-tight tabular-nums ${value.length > 4 ? "text-2xl" : "text-5xl"}`}>{value}</p>
      <p className="text-[13px] leading-normal text-slate-300">{sub}</p>
      {link && (
        <button type="button" onClick={link.run} className="mt-auto flex items-center gap-1.5 pt-1 text-start text-sm font-medium text-[#F2A93B] hover:underline">
          {link.label} <ArrowLeft className="size-4 ltr:rotate-180" aria-hidden />
        </button>
      )}
    </section>
  );
}

/** The vendor's own bid while bidding is open: the figures, and "Edit". */
export function MyBidSummary({ bid, requested, onEdit }: { bid: BidRow; requested: number; onEdit: () => void }) {
  const t = useT();
  const { total } = bidTotals(bid, requested);
  const initial = bid.initial_payment_type ? bidInitial(bid, total) : null;
  return (
    <section className={`${panel} p-4`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-brand-navy">{bid.status === "withdrawn" ? t("Your bid (withdrawn)") : t("Your bid")}</h2>
        <button type="button" onClick={onEdit} className="h-8 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-brand-navy hover:bg-slate-50">{t("Edit")}</button>
      </div>
      <p className="mt-2 text-xl font-bold tabular-nums text-brand-navy">{formatPrice(total)}</p>
      <p className="text-sm text-slate-600">{[t("{n} days", { n: bid.days }), initial == null ? null : initial ? t("{amount} up front", { amount: formatPrice(initial) }) : t("No initial payment")].filter(Boolean).join(" · ")}</p>
    </section>
  );
}

/** Where the request is, in five steps (design A): posted, receiving bids, choose an offer, in production, delivered.
 * `step` is the active one (1-5); 6 means every step is done. */
export function RequestProgress({ step }: { step: number }) {
  const t = useT();
  const steps = ["Request posted", "Receiving bids", "Choose an offer", "In production", "Delivered"];
  return (
    <ol aria-label={t("Request progress")} className="grid grid-cols-5 gap-2 rounded-[18px] border border-[#E6E8EC] bg-white px-4 py-4 sm:gap-3 sm:px-6">
      {steps.map((label, i) => {
        const n = i + 1;
        const state = n < step ? "done" : n === step ? "active" : "todo";
        return (
          <li key={label} aria-current={state === "active" ? "step" : undefined} className="flex min-w-0 flex-col gap-2">
            <span className={`h-1.5 rounded-full ${state === "done" ? "bg-brand-navy" : state === "active" ? "bg-brand-amber" : "bg-[#E6E8EC]"}`} aria-hidden />
            <span className={`truncate text-[13px] ${state === "active" ? "font-bold text-[#9A4F06]" : state === "done" ? "font-semibold text-[#1C2333]" : "text-slate-500"}`}>
              <span className="max-sm:sr-only">{n} · </span>{t(label)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** The navy status card (design A): the state, the figure that matters in large type, what happens next and its button. */
export function OverviewStatus({ headline, text, action, count, busy }: {
  headline: string; text: string; action?: { label: string; run: () => void }; busy: boolean;
  count: { label: string; value: string; sub: string; link?: { label: string; run: () => void } } | null;
}) {
  return (
    <section className="flex flex-col gap-4 rounded-[22px] bg-brand-navy p-7 text-white">
      <p className="flex items-center gap-2 text-sm font-semibold text-[#F5C67A]"><span className="size-2 rounded-full bg-brand-amber" aria-hidden />{headline}</p>
      {count && (
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className={`font-extrabold leading-none tabular-nums ${count.value.length > 4 ? "text-4xl" : "text-7xl"}`}>{count.value}</span>
          <span className="text-base text-[#C9CED8]">{count.label}</span>
        </div>
      )}
      <p className="text-[15px] leading-relaxed text-[#C9CED8]">{text}</p>
      {action && (
        <button type="button" disabled={busy} onClick={action.run} className="h-12 rounded-xl bg-brand-amber px-5 text-[15px] font-bold text-brand-navy transition hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 disabled:opacity-60">
          {action.label}
        </button>
      )}
      {count?.link && (
        <button type="button" onClick={count.link.run} className="flex items-center gap-1.5 self-start text-sm font-medium text-[#F5C67A] hover:underline">
          {count.link.label} <ArrowLeft className="size-4 ltr:rotate-180" aria-hidden />
        </button>
      )}
    </section>
  );
}
