"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useT } from "@/lib/i18n";
import { formatPrice } from "@/lib/plan/pricing";
import { advanceTask, bidInitial, bidTotals, placeBid, reviseBid, type BidRow, type BidTerms, type TaskRow } from "@/lib/tasks";
import { myPaymentMethods } from "@/lib/implementation";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/** What a vendor offers, as fields the customer compares side by side (BidComparison). Material and fabric start
 * from what the customer chose; the price is for one piece or the whole quantity, said in words beside it. The money
 * terms are structured: an initial payment (none, fixed or a percentage) with the remainder worked out, who provides
 * the materials, and how long each phase takes. Accepting the bid freezes them into the agreement. */
export function VendorBid({ task, bid, vendorId, busy, act }: { task: TaskRow; bid?: BidRow; vendorId: string; busy: boolean; act: (work: () => Promise<unknown>) => Promise<boolean> }) {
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
