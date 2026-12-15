"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Check, Clock, Loader2, MapPin, MessageSquare, Star } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/lib/i18n";
import { formatPrice } from "@/lib/plan/pricing";
import { bidInitial, bidTotals, type BidRow, type TaskRow, type VendorProfileData } from "@/lib/tasks";

/** The customer's bids side by side: one column per vendor, one row per term (full names, never cut). The lowest
 * total and the fastest delivery are marked, never named the best. Once a vendor is chosen their bid comes first and
 * the others read "Not selected". Choosing goes through the parent's AcceptDialog (one confirmation everywhere). */
export function BidComparison({
  task, bids, profiles, busy, unread, onChat, onChoose, onReject, actions,
}: {
  task: TaskRow;
  bids: BidRow[];
  profiles: Record<string, VendorProfileData | null>;
  busy: boolean;
  unread: (vendorId: string) => number;
  onChat: (vendorId: string) => void;
  onChoose: (bid: BidRow) => void;
  onReject: (bid: BidRow) => void;
  /** Beside the title (e.g. "Close"). */
  actions?: ReactNode;
}) {
  const t = useT();
  const requested = task.spec.quantity ?? 1;
  const open = task.status === "published";
  const shown = bids.filter((b) => b.status !== "withdrawn");
  const live = shown.filter((b) => b.status === "submitted" || b.status === "accepted");
  // The chosen bid first, then the open ones by total, then the rest.
  const rank = (b: BidRow) => (b.id === task.awarded_bid_id ? 0 : b.status === "submitted" ? 1 : 2);
  const sorted = [...shown].sort((a, b) => rank(a) - rank(b) || bidTotals(a, requested).total - bidTotals(b, requested).total);
  // Lowest only among offers for the quantity asked (a cheaper offer for fewer pieces is not the lowest price).
  const same = live.filter((b) => bidTotals(b, requested).quantity === requested);
  const lowest = same.length > 1 ? Math.min(...same.map((b) => bidTotals(b, requested).total)) : null;
  const fastest = live.length > 1 ? Math.min(...live.map((b) => b.days)) : null;
  const name = (v: string) => profiles[v]?.vendor.name ?? t("Vendor");
  // The vendor's own words, in their own direction (Arabic right-to-left on an English page and back).
  const text = (v: string) => <span dir="auto" className="block">{v.trim() || "—"}</span>;

  const rows: { label: string; cell: (b: BidRow) => ReactNode }[] = [
    { label: "City", cell: (b) => <span className="inline-flex items-center gap-1"><MapPin className="size-3.5 text-slate-400" aria-hidden /><span dir="auto">{profiles[b.vendor_id]?.vendor.location || "—"}</span></span> },
    {
      label: "Rating",
      cell: (b) => {
        const p = profiles[b.vendor_id];
        return p?.stats.rating != null ? <span className="inline-flex items-center gap-1"><Star className="size-3.5 fill-brand-amber text-brand-amber" aria-hidden />{p.stats.rating.toFixed(1)} ({p.stats.reviews})</span> : t("No reviews yet");
      },
    },
    { label: "Completed projects", cell: (b) => String(profiles[b.vendor_id]?.stats.completed_projects ?? 0) },
    {
      label: "Price",
      cell: (b) => {
        const { quantity, total, each } = bidTotals(b, requested);
        return (
          <div className="space-y-1">
            <p className="text-lg font-bold tabular-nums text-brand-navy">{formatPrice(total)}</p>
            <p className="text-xs text-slate-500">{t("Total for {n} pieces · {price} each", { n: quantity, price: formatPrice(Math.round(each)) })}</p>
            {b.price_basis === "per_item" && <p className="text-[11px] text-slate-400">{t("Quoted per piece: {price}", { price: formatPrice(b.price) })}</p>}
            {quantity !== requested && <p className="text-[11px] font-medium text-amber-700">{t("You asked for {n} pieces", { n: requested })}</p>}
            {lowest != null && total === lowest && quantity === requested && b.status !== "rejected" && <Badge>{t("Lowest price")}</Badge>}
          </div>
        );
      },
    },
    {
      label: "Delivery",
      cell: (b) => (
        <div className="space-y-1">
          <p className="inline-flex items-center gap-1 font-semibold text-brand-navy"><Clock className="size-3.5" aria-hidden />{t("{n} days", { n: b.days })}</p>
          {fastest != null && b.days === fastest && b.status !== "rejected" && <div><Badge>{t("Fastest delivery")}</Badge></div>}
        </div>
      ),
    },
    {
      label: "Initial payment",
      cell: (b) => {
        if (!b.initial_payment_type) return <span className="text-slate-400">{t("In the payment terms")}</span>;
        const { total } = bidTotals(b, requested);
        const initial = bidInitial(b, total);
        return (
          <div className="space-y-0.5">
            <p className="font-semibold tabular-nums text-brand-navy">{initial ? formatPrice(initial) : t("None")}</p>
            {b.initial_payment_type === "percent" && <p className="text-[11px] text-slate-500">{t("{n}% of the total", { n: b.initial_payment_value ?? 0 })}</p>}
            <p className="text-[11px] text-slate-500">{t("Then {amount}", { amount: formatPrice(total - initial) })}</p>
          </div>
        );
      },
    },
    { label: "Remaining payment terms", cell: (b) => text(b.remaining_payment_terms ?? "") },
    { label: "Materials provided by", cell: (b) => (b.material_provider ? t(PROVIDER[b.material_provider]) : "—") },
    {
      label: "Schedule",
      cell: (b) => (b.implementation_days ? (
        <ul className="space-y-0.5 text-xs">
          <li>{t("Materials: {n} days", { n: b.material_days ?? 0 })}</li>
          <li>{t("Making: {n} days", { n: b.implementation_days })}</li>
          <li>{t("Delivery: {n} days", { n: b.delivery_days ?? 0 })}</li>
        </ul>
      ) : "—"),
    },
    { label: "Delivery terms", cell: (b) => text(b.delivery_terms ?? "") },
    { label: "Material and wood", cell: (b) => text(b.material) },
    { label: "Fabric", cell: (b) => text(b.fabric) },
    { label: "Installation", cell: (b) => (b.installation == null ? "—" : b.installation ? t("Included") : t("Not included")) },
    { label: "Warranty", cell: (b) => text(b.warranty) },
    { label: "Payment terms", cell: (b) => (b.initial_payment_type ? <span className="text-slate-400">{t("See above")}</span> : text(b.payment_terms)) },
    { label: "Notes", cell: (b) => <p dir="auto" className="max-w-xs whitespace-pre-wrap text-slate-600">{b.note.trim() || "—"}</p> },
  ];

  return (
    <section className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-bold text-brand-navy">{t("Compare bids ({n})", { n: shown.length })}</h2>
          {open && shown.length > 0 && <p className="text-xs text-slate-500">{t("Totals are for the whole request. Compare the terms, chat with vendors, then accept one bid.")}</p>}
        </div>
        {actions}
      </div>
      {shown.length === 0 ? (
        <p className="rounded-xl bg-slate-50 px-4 py-6 text-center text-sm text-slate-500">{t("No bids yet. Vendors who make this kind of furniture see your request and can ask you questions here.")}</p>
      ) : (
        <div className="overflow-x-auto [scrollbar-width:thin]">
          <table className="w-full border-separate border-spacing-0 text-sm">
            <thead>
              <tr>
                <th className="sticky start-0 z-10 w-36 bg-white" />
                {sorted.map((b) => (
                  <th key={b.id} scope="col" className={`min-w-56 rounded-t-xl border-x border-t px-3 py-3 text-start align-top font-normal ${b.id === task.awarded_bid_id ? "border-emerald-300 bg-emerald-50/60" : "border-slate-200 bg-slate-50/60"}`}>
                    <Link dir="auto" href={`/vendors/${b.vendor_id}`} className="block font-semibold leading-snug text-brand-navy hover:underline">{name(b.vendor_id)}</Link>
                    <div className="mt-1.5">
                      {b.id === task.awarded_bid_id ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800"><Check className="size-3" aria-hidden />{t("Selected")}</span>
                      ) : b.status === "rejected" ? (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">{t(open ? "Rejected" : "Not selected")}</span>
                      ) : null}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.label}>
                  <th scope="row" className="sticky start-0 z-10 bg-white py-2.5 pe-3 text-start align-top text-xs font-medium text-slate-500">{t(row.label)}</th>
                  {sorted.map((b) => (
                    <td key={b.id} className={`border-x border-t px-3 py-2.5 align-top text-slate-700 ${b.id === task.awarded_bid_id ? "border-emerald-300 bg-emerald-50/30" : "border-slate-200"} ${b.status === "rejected" ? "opacity-60" : ""}`}>{row.cell(b)}</td>
                  ))}
                </tr>
              ))}
              <tr>
                <th className="sticky start-0 z-10 bg-white" />
                {sorted.map((b) => (
                  <td key={b.id} className={`rounded-b-xl border-x border-b border-t px-3 py-3 align-top ${b.id === task.awarded_bid_id ? "border-emerald-300 bg-emerald-50/30" : "border-slate-200"}`}>
                    <div className="flex flex-wrap gap-2">
                      {open && b.status === "submitted" && (
                        <button type="button" disabled={busy} onClick={() => onChoose(b)} className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-brand-amber px-3 text-xs font-semibold text-brand-navy transition hover:bg-[#e8952a] disabled:opacity-60">
                          <Check className="size-3.5" aria-hidden /> {t("Accept")}
                        </button>
                      )}
                      {open && b.status === "submitted" && (
                        <button type="button" disabled={busy} onClick={() => onReject(b)} className="inline-flex h-9 items-center rounded-xl border border-red-200 px-3 text-xs font-semibold text-red-700 transition hover:bg-red-50 disabled:opacity-60">{t("Reject")}</button>
                      )}
                      <button type="button" onClick={() => onChat(b.vendor_id)} className="inline-flex h-9 items-center gap-1 rounded-xl border border-slate-200 px-3 text-xs font-semibold text-brand-navy transition hover:bg-slate-50">
                        <MessageSquare className="size-3.5" aria-hidden /> {t("Chat")}
                        {unread(b.vendor_id) > 0 && <span className="rounded-full bg-brand-amber px-1.5 text-[11px]">{unread(b.vendor_id)}</span>}
                      </button>
                    </div>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export const PROVIDER = { vendor: "The vendor", customer: "You (the customer)", shared: "Shared" } as const;

/** The one confirmation before choosing a vendor (from a card, the offer, or the comparison). It stays open, with the
 * error, when accepting fails; it closes only once the vendor is chosen. */
export function AcceptDialog({ bid, requested, vendor, busy, error, onCancel, onConfirm }: { bid: BidRow | null; requested: number; vendor: string; busy: boolean; error: string | null; onCancel: () => void; onConfirm: (bid: BidRow) => void }) {
  const t = useT();
  return (
    <Dialog open={Boolean(bid)} onOpenChange={(o) => !o && !busy && onCancel()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        {bid && (
          <>
            <DialogHeader>
              <DialogTitle>{t("Choose {name}?", { name: vendor })}</DialogTitle>
              <DialogDescription>{t("{total} for {n} pieces, delivered in {days} days.", { total: formatPrice(bidTotals(bid, requested).total), n: bidTotals(bid, requested).quantity, days: bid.days })}</DialogDescription>
            </DialogHeader>
            <AcceptSummary bid={bid} requested={requested} vendor={vendor} />
            {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{t(error)}</p>}
            <DialogFooter>
              <button type="button" disabled={busy} onClick={onCancel} className="h-10 rounded-lg border border-slate-200 px-4 text-sm font-medium">{t("Cancel")}</button>
              <button type="button" disabled={busy} onClick={() => onConfirm(bid)} className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-brand-amber px-5 text-sm font-semibold text-brand-navy disabled:opacity-60">
                {busy && <Loader2 className="size-4 animate-spin" aria-hidden />} {t("Choose this vendor")}
              </button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** What accepting means: the agreement in figures (frozen as it is now) and the milestones that follow. */
export function AcceptSummary({ bid, requested, vendor }: { bid: BidRow; requested: number; vendor: string }) {
  const t = useT();
  const { total, quantity } = bidTotals(bid, requested);
  const structured = Boolean(bid.initial_payment_type);
  const initial = structured ? bidInitial(bid, total) : 0;
  const facts: [string, ReactNode][] = structured
    ? [
        [t("Total"), <b key="t" className="tabular-nums">{formatPrice(total)}</b>],
        [t("Initial payment"), initial ? <span key="i" className="tabular-nums">{formatPrice(initial)}</span> : t("None")],
        [t("Remaining"), <span key="r" className="tabular-nums">{formatPrice(total - initial)}{bid.remaining_payment_terms ? ` · ${bid.remaining_payment_terms}` : ""}</span>],
        [t("Materials provided by"), t(PROVIDER[bid.material_provider ?? "vendor"])],
        [t("Schedule"), t("{m} + {i} + {d} days", { m: bid.material_days ?? 0, i: bid.implementation_days ?? 0, d: bid.delivery_days ?? 0 })],
        [t("Delivery terms"), bid.delivery_terms || "—"],
        [t("Pieces"), String(quantity)],
      ]
    : [[t("Total"), <b key="t">{formatPrice(total)}</b>], [t("Payment terms"), bid.payment_terms || "—"]];
  return (
    <div className="space-y-3 text-sm text-slate-700">
      <dl className="divide-y divide-slate-100 rounded-xl border border-slate-200">
        {facts.map(([k, v]) => (
          <div key={k} className="flex items-start justify-between gap-3 px-3 py-2">
            <dt className="text-slate-500">{k}</dt>
            <dd dir="auto" className="text-end font-medium text-brand-navy">{v}</dd>
          </div>
        ))}
      </dl>
      <p className="font-semibold text-brand-navy">{t("What happens next")}</p>
      {structured ? (
        <ol className="list-decimal space-y-1.5 ps-5">
          <li>{t("These terms, your design version and {name}'s payment details are frozen into your agreement. Later changes by the vendor do not alter it.", { name: vendor })}</li>
          <li>{initial ? t("You pay the initial payment directly to the vendor and upload the receipt; the vendor confirms it, then prepares the materials.") : t("No initial payment: the vendor starts with the materials.")}</li>
          <li>{t("You follow the making, review the finished product and approve it or ask for corrections.")}</li>
          <li>{t("After delivery you confirm receipt and pay the rest. Sha2ty never holds money: it only records each step.")}</li>
        </ol>
      ) : (
        <ol className="list-decimal space-y-1.5 ps-5">
          <li>{t("The request stops receiving bids. The other vendors' bids are marked not selected.")}</li>
          <li>{bid.payment_terms.trim() ? t("You pay the vendor directly, as in their bid: {terms}", { terms: bid.payment_terms.trim() }) : t("You agree payment and delivery with the vendor in the chat. Nothing is paid on sha2ty.")}</li>
        </ol>
      )}
      <p className="text-xs text-slate-500">{t("The other bids are marked not selected. This cannot be undone.")}</p>
    </div>
  );
}

const Badge = ({ children }: { children: ReactNode }) => <span className="inline-block rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 ring-1 ring-emerald-200">{children}</span>;
