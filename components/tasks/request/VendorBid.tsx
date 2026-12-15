"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useT } from "@/lib/i18n";
import { formatPrice } from "@/lib/plan/pricing";
import { advanceTask, bidInitial, bidTotals, placeBid, reviseBid, type BidRow, type BidTerms, type TaskRow } from "@/lib/tasks";
import { myPaymentMethods } from "@/lib/implementation";

/** What a vendor offers, as fields the customer compares side by side (BidComparison): one total price for the whole
 * request, an initial payment (none, fixed or a percentage) with the remainder worked out, and how many days the work
 * takes. The customer provides the materials. Accepting the bid freezes the terms into the agreement. */
export function VendorBid({ task, bid, vendorId, busy, act }: { task: TaskRow; bid?: BidRow; vendorId: string; busy: boolean; act: (work: () => Promise<unknown>) => Promise<boolean> }) {
  const t = useT();
  const requested = task.spec.quantity ?? 1;
  const [terms, setTerms] = useState<BidTerms>(() => ({
    price: bid?.price ?? 0,
    price_basis: "total", // one total price for the whole request
    quantity: bid?.quantity ?? requested,
    days: bid?.days ?? 14,
    material: bid?.material ?? "",
    fabric: bid?.fabric ?? "",
    installation: bid?.installation ?? null,
    warranty: bid?.warranty ?? "",
    payment_terms: bid?.payment_terms ?? "",
    note: bid?.note ?? "",
    initial_payment_type: bid?.initial_payment_type ?? "percent",
    initial_payment_value: bid?.initial_payment_value ?? 30,
    material_provider: "customer", // the customer delivers the materials
    material_days: 0,
    implementation_days: bid?.days ?? 14, // the whole work, in days
    delivery_days: 0,
    delivery_terms: bid?.delivery_terms ?? "",
    remaining_payment_terms: bid?.remaining_payment_terms ?? "",
  }));
  // An older bid priced per piece is shown (and saved) as its total.
  const [price, setPrice] = useState(bid ? String(bidTotals(bid, requested).total) : "");
  const [methods, setMethods] = useState<number | null>(null); // active payment methods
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
  if (bid?.status === "rejected") return <p className="rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-500">{t("The customer rejected your offer.")}</p>;
  const withdrawn = bid?.status === "withdrawn";
  const amount = Number(price);
  const quantity = terms.quantity ?? requested;
  const total = amount;
  const initial = bidInitial(terms, total);
  const value = terms.initial_payment_value ?? 0;
  const tooMuch = terms.initial_payment_type === "fixed" ? value > total : terms.initial_payment_type === "percent" ? value > 100 : false;
  const needsMethod = initial > 0 && methods === 0;
  const days = terms.implementation_days ?? 0;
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
          quantity,
          initial_payment_value: terms.initial_payment_type === "none" ? null : value,
          delivery_terms: (terms.delivery_terms ?? "").trim(), remaining_payment_terms: (terms.remaining_payment_terms ?? "").trim(),
          payment_terms: terms.initial_payment_type === "none" ? t("No initial payment") : t("{amount} up front, {rest} remaining", { amount: formatPrice(initial), rest: formatPrice(Math.max(total - initial, 0)) }),
        };
        void act(() => (bid ? reviseBid(bid.id, { ...body, status: "submitted" }) : placeBid(task.id, vendorId, body)));
      }}
    >
      <h2 className="font-semibold text-brand-navy">{bid ? (withdrawn ? t("Your bid (withdrawn)") : t("Your bid")) : t("Place a bid")}</h2>
      {/* Two columns on a wide screen: the whole bid fits without scrolling. */}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-3">
          <label className="block text-sm">{t("Total price (EGP)")}
            <input required type="number" min="0" value={price} onChange={(e) => setPrice(e.target.value)} className={field} />
          </label>
          {requested > 1 && <p className="text-xs text-slate-500">{t("For all {n} pieces of the request.", { n: requested })}</p>}
          <label className="block text-sm">{t("Days to finish")}<input required type="number" min="1" max="730" value={terms.implementation_days ?? 1} onChange={(e) => set({ implementation_days: Math.max(1, Math.round(Number(e.target.value) || 1)) })} className={field} /></label>
          <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-700">{t("The customer delivers the materials.")}</p>
          <fieldset className="text-sm">
            <legend>{t("Installation")}</legend>
            <div className="mt-1 flex gap-4">
              {([true, false] as const).map((v) => (
                <label key={String(v)} className="inline-flex items-center gap-1.5"><input type="radio" name="installation" required checked={terms.installation === v} onChange={() => set({ installation: v })} /> {t(v ? "Included" : "Not included")}</label>
              ))}
            </div>
          </fieldset>
          <label className="block text-sm">{t("Warranty")}<input maxLength={300} value={terms.warranty} onChange={(e) => set({ warranty: e.target.value })} placeholder={t("e.g. 1 year on the frame")} className={field} /></label>
          <label className="block text-sm">{t("Additional notes")}<textarea value={terms.note} onChange={(e) => set({ note: e.target.value })} rows={2} maxLength={2000} className={field} /></label>
        </div>
        <div>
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
        </div>
      </div>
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
