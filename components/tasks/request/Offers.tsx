"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, ChevronDown, MessageSquare, Star } from "lucide-react";
import { useT } from "@/lib/i18n";
import { formatPrice, sortOffers } from "@/lib/plan/pricing";
import { bidInitial, bidTotals, type BidRow, type VendorProfileData } from "@/lib/tasks";
import { PROVIDER } from "../BidComparison";

/** The customer's offers: sort, pick some to compare, and one card per vendor with the terms that decide. */
export function Offers({
  bids, requested, profiles, chosen, unread, open, busy, onChat, onView, onChoose, onReject, onCompare,
}: {
  bids: BidRow[]; // without withdrawn ones
  requested: number;
  profiles: Record<string, VendorProfileData | null>;
  chosen: string | null;
  unread: (vendorId: string) => number;
  onChat: (vendorId: string) => void;
  onView: (bid: BidRow) => void;
  /** The request still takes an answer: each waiting offer is accepted or rejected. */
  open: boolean;
  busy: boolean;
  onChoose: (bid: BidRow) => void;
  onReject: (bid: BidRow) => void;
  onCompare: (ids: string[]) => void;
}) {
  const t = useT();
  const [sort, setSort] = useState<"price" | "days" | "rating">("price");
  const [picked, setPicked] = useState<string[]>([]);
  const sorted = sortOffers(bids, sort, requested, (v) => profiles[v]?.stats.rating ?? null, chosen);
  const toggle = (id: string) => setPicked((now) => (now.includes(id) ? now.filter((x) => x !== id) : [...now, id]));

  if (!bids.length) {
    return (
      <section className="rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
        <p className="font-semibold text-brand-navy">{t("No offers yet")}</p>
        <p className="mx-auto mt-1 max-w-sm text-sm text-slate-500">{t("Vendors who make this kind of furniture see your request: they can send an offer or ask you a question here.")}</p>
      </section>
    );
  }
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm" role="radiogroup" aria-label={t("Sort by")}>
          <span className="text-slate-500">{t("Sort by")}</span>
          <div className="flex rounded-lg bg-slate-100 p-0.5 text-xs font-semibold">
            {(["price", "days", "rating"] as const).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={sort === k} onClick={() => setSort(k)} className={`rounded-md px-3 py-1.5 transition ${sort === k ? "bg-white text-brand-navy shadow-sm" : "text-slate-500 hover:text-brand-navy"}`}>
                {t({ price: "Total price", days: "Delivery time", rating: "Vendor rating" }[k])}
              </button>
            ))}
          </div>
        </div>
        {bids.length > 1 && (
          <button type="button" onClick={() => onCompare(picked.length > 1 ? picked : bids.map((b) => b.id))} className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-sm font-semibold text-brand-navy transition hover:border-brand-navy/30">
            {picked.length > 1 ? t("Compare selected ({n})", { n: picked.length }) : t("Compare all")}
          </button>
        )}
      </div>
      <ul className="space-y-3">
        {sorted.map((bid) => (
          <OfferCard key={bid.id} bid={bid} requested={requested} profile={profiles[bid.vendor_id] ?? null} chosen={bid.id === chosen} unread={unread(bid.vendor_id)}
            picked={bids.length > 1 ? picked.includes(bid.id) : undefined} onPick={() => toggle(bid.id)} onChat={() => onChat(bid.vendor_id)} onView={() => onView(bid)}
            open={open} busy={busy} onChoose={() => onChoose(bid)} onReject={() => onReject(bid)} />
        ))}
      </ul>
    </section>
  );
}

/** One offer: who, the money, the time, the materials; the rest of the terms on demand. */
function OfferCard({ bid, requested, profile, chosen, unread, picked, onPick, onChat, onView, open, busy, onChoose, onReject }: {
  bid: BidRow; requested: number; profile: VendorProfileData | null; chosen: boolean; unread: number; picked?: boolean; onPick: () => void; onChat: () => void; onView: () => void;
  open: boolean; busy: boolean; onChoose: () => void; onReject: () => void;
}) {
  const t = useT();
  const [more, setMore] = useState(false);
  const { total, quantity, each } = bidTotals(bid, requested);
  const initial = bid.initial_payment_type ? bidInitial(bid, total) : null;
  const name = profile?.vendor.name ?? t("Vendor");
  const extra = ([
    ["Schedule", bid.implementation_days ? t("Materials {m} · making {i} · delivery {d} days", { m: bid.material_days ?? 0, i: bid.implementation_days, d: bid.delivery_days ?? 0 }) : ""],
    ["Delivery terms", bid.delivery_terms ?? ""],
    ["Remaining payment terms", bid.remaining_payment_terms ?? ""],
    ["Payment terms", bid.initial_payment_type ? "" : bid.payment_terms],
    ["Fabric", bid.fabric],
    ["Installation", bid.installation == null ? "" : t(bid.installation ? "Included" : "Not included")],
    ["Notes", bid.note],
  ] as const).filter(([, v]) => v?.trim());
  return (
    <li className={`rounded-2xl border bg-white p-5 transition ${chosen ? "border-emerald-300" : picked ? "border-brand-navy/40" : "border-slate-200"} ${bid.status === "rejected" ? "opacity-60" : ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Link dir="auto" href={`/vendors/${bid.vendor_id}`} className="truncate text-base font-bold text-brand-navy hover:underline">{name}</Link>
            {chosen && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800"><Check className="size-3" aria-hidden />{t("Selected")}</span>}
            {bid.status === "rejected" && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">{t(open ? "Rejected" : "Not selected")}</span>}
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            {profile?.stats.rating != null ? <><Star className="inline size-3 -translate-y-px fill-brand-amber text-brand-amber" aria-hidden /> {profile.stats.rating.toFixed(1)} ({profile.stats.reviews}) · </> : <>{t("No reviews yet")} · </>}
            {t("{n} completed projects", { n: profile?.stats.completed_projects ?? 0 })}
          </p>
        </div>
        {picked !== undefined && (
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-600">
            <input type="checkbox" checked={picked} onChange={onPick} className="size-4 accent-brand-navy" /> {t("Compare")}
          </label>
        )}
      </div>

      <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
        <div>
          <dt className="text-xs text-slate-500">{t("Total")}</dt>
          <dd className="text-xl font-bold tabular-nums text-brand-navy">{formatPrice(total)}</dd>
          <dd className="text-xs tabular-nums text-slate-500">{t("{n} pieces · {price} each", { n: quantity, price: formatPrice(Math.round(each)) })}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">{t("Delivery")}</dt>
          <dd className="font-semibold text-brand-navy">{t("{n} days", { n: bid.days })}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">{t("Initial payment")}</dt>
          <dd className="font-semibold tabular-nums text-brand-navy">{initial == null ? "—" : initial ? formatPrice(initial) : t("None")}</dd>
          {initial != null && <dd className="text-xs tabular-nums text-slate-500">{t("Remaining {amount}", { amount: formatPrice(total - initial) })}</dd>}
        </div>
        <div>
          <dt className="text-xs text-slate-500">{t("Materials")}</dt>
          <dd className="font-semibold text-brand-navy">{bid.material_provider ? t(PROVIDER[bid.material_provider]) : "—"}</dd>
          {bid.material.trim() && <dd dir="auto" className="truncate text-xs text-slate-500" title={bid.material}>{bid.material}</dd>}
        </div>
      </dl>
      {quantity !== requested && (
        <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">{t("This offer is for {n} pieces; you asked for {m}.", { n: quantity, m: requested })}</p>
      )}
      {bid.warranty.trim() && <p className="mt-3 text-xs text-slate-600"><span className="text-slate-500">{t("Warranty")}:</span> <span dir="auto">{bid.warranty}</span></p>}

      {more && extra.length > 0 && (
        <dl className="mt-4 space-y-2 border-t border-slate-100 pt-4 text-sm">
          {extra.map(([k, v]) => (
            <div key={k} className="grid gap-1 sm:grid-cols-[10rem_1fr]"><dt className="text-slate-500">{t(k)}</dt><dd dir="auto" className="whitespace-pre-wrap text-slate-800">{v}</dd></div>
          ))}
        </dl>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-4">
        {open && bid.status === "submitted" && (
          <>
            <button type="button" disabled={busy} onClick={onChoose} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-amber px-4 text-sm font-semibold text-brand-navy transition hover:bg-[#e8952a] disabled:opacity-60"><Check className="size-4" aria-hidden />{t("Accept")}</button>
            <button type="button" disabled={busy} onClick={onReject} className="h-9 rounded-lg border border-red-200 px-3 text-sm font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-60">{t("Reject")}</button>
          </>
        )}
        <button type="button" onClick={onView} className="h-9 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-brand-navy transition hover:bg-slate-50">{t("View offer")}</button>
        <button type="button" onClick={onChat} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-sm font-semibold text-brand-navy transition hover:bg-slate-50">
          <MessageSquare className="size-4" aria-hidden /> {t("Chat")}
          {unread > 0 && <span className="rounded-full bg-brand-amber px-1.5 text-[11px] text-brand-navy">{unread}</span>}
        </button>
        {extra.length > 0 && (
          <button type="button" onClick={() => setMore((v) => !v)} aria-expanded={more} className="ms-auto inline-flex h-9 items-center gap-1 px-2 text-sm font-medium text-slate-600 hover:text-brand-navy">
            {more ? t("Fewer details") : t("All terms")} <ChevronDown className={`size-4 transition ${more ? "rotate-180" : ""}`} aria-hidden />
          </button>
        )}
      </div>
    </li>
  );
}
