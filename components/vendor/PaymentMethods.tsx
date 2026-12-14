"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Landmark, Lock, Pencil, Plus, ShieldAlert, Smartphone, Star } from "lucide-react";
import { useT } from "@/lib/i18n";
import { KIND_NAME, myPaymentMethods, savePaymentMethod, setPaymentMethodState, type PaymentMethod, type PaymentMethodInput } from "@/lib/implementation";

const EMPTY: PaymentMethodInput = { kind: "bank_transfer", label: "", bank_name: "", account_holder: "", account_number: "", iban: "", instapay_mobile: "", instapay_ipa: "" };
const IBAN = /^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/;
const MOBILE = /^(\+20|0)1[0125][0-9]{8}$/;
const VODAFONE = /^(\+20|0)10[0-9]{8}$/;
const IPA = /^[a-z0-9._-]{2,64}@instapay$/i;
const ACCOUNT = /^[0-9]{6,34}$/;

/** The vendor's payment methods: bank transfer (bank, holder, account number and / or IBAN) and InstaPay (mobile
 * number or payment address) and Vodafone Cash (wallet number). Several allowed, one preferred, deactivated rather than deleted. Private: only the
 * vendor, the admin and a customer whose request they were hired for see them (a copy frozen into that agreement). */
export function PaymentMethods() {
  const t = useT();
  const [methods, setMethods] = useState<PaymentMethod[] | null>(null);
  const [editing, setEditing] = useState<{ id?: string; form: PaymentMethodInput } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const reload = () => myPaymentMethods().then(setMethods, (e: Error) => setError(e.message));
  useEffect(() => {
    void reload();
  }, []);

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
      await reload();
      return true;
    } catch (caught) {
      setError(t(caught instanceof Error ? caught.message : String(caught)));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const active = (methods ?? []).filter((m) => m.is_active);
  return (
    <section className="mt-6 space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm" aria-labelledby="payment-settings">
      <div>
        <h2 id="payment-settings" className="flex items-center gap-2 text-lg font-semibold text-brand-navy"><Lock className="size-4 text-brand-amber" aria-hidden /> {t("Payment settings")}</h2>
        <p className="mt-1 text-sm text-slate-500">{t("How customers pay you directly. Sha2ty never holds or transfers money.")}</p>
      </div>
      <p className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-xs leading-relaxed text-amber-900">
        <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span>{t("Private: only you, Sha2ty admins and a customer who accepts your bid see these details. Never enter passwords, PINs or OTPs: nobody at Sha2ty will ask for them.")}</span>
      </p>
      {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      {methods === null && !error && <p className="text-sm text-slate-500">{t("Loading…")}</p>}
      {methods?.length === 0 && !editing && <p className="rounded-xl border border-dashed border-slate-200 p-4 text-center text-sm text-slate-500">{t("No payment method yet. Add one to ask customers for an initial payment.")}</p>}
      <ul className="space-y-2">
        {(methods ?? []).map((m) => (
          <li key={m.id} className={`flex flex-wrap items-center gap-3 rounded-xl border p-3 ${m.is_active ? "border-slate-200" : "border-dashed border-slate-200 bg-slate-50 opacity-70"}`}>
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-amber-soft text-brand-navy" aria-hidden>
              {m.kind === "bank_transfer" ? <Landmark className="size-5" /> : <Smartphone className="size-5" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-1.5 text-sm font-semibold text-brand-navy">
                {m.label || t(KIND_NAME[m.kind])}
                {m.is_preferred && <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] text-amber-800"><Star className="size-3 fill-current" aria-hidden />{t("Preferred")}</span>}
                {!m.is_active && <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] text-slate-600">{t("Inactive")}</span>}
              </span>
              <span className="mt-0.5 block truncate text-xs text-slate-500"><bdi dir="ltr">{masked(m)}</bdi></span>
            </span>
            <span className="flex flex-wrap gap-1.5">
              <button type="button" disabled={busy} onClick={() => setEditing({ id: m.id, form: { ...EMPTY, ...strip(m) } })} className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-brand-navy hover:bg-slate-50"><Pencil className="size-3.5" aria-hidden />{t("Edit")}</button>
              {m.is_active && !m.is_preferred && <button type="button" disabled={busy} onClick={() => void run(() => setPaymentMethodState(m.id, { is_preferred: true }))} className="h-8 rounded-lg border border-slate-200 px-2.5 text-xs font-semibold text-brand-navy hover:bg-slate-50">{t("Make preferred")}</button>}
              <button type="button" disabled={busy} onClick={() => void run(() => setPaymentMethodState(m.id, { is_active: !m.is_active }))} className="h-8 rounded-lg px-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-100">{t(m.is_active ? "Deactivate" : "Activate")}</button>
            </span>
          </li>
        ))}
      </ul>
      {editing ? (
        <MethodForm
          initial={editing.form}
          isNew={!editing.id}
          busy={busy}
          onCancel={() => setEditing(null)}
          onSave={async (form) => (await run(() => savePaymentMethod(clean(form, !editing.id && active.length === 0), editing.id))) && setEditing(null)}
        />
      ) : (
        <button type="button" onClick={() => setEditing({ form: EMPTY })} className="inline-flex h-10 items-center gap-2 rounded-xl border border-dashed border-slate-300 px-4 text-sm font-semibold text-brand-navy hover:border-brand-amber hover:bg-brand-amber-soft/40">
          <Plus className="size-4" aria-hidden /> {t("Add a payment method")}
        </button>
      )}
    </section>
  );
}

function MethodForm({ initial, isNew, busy, onCancel, onSave }: { initial: PaymentMethodInput; isNew: boolean; busy: boolean; onCancel: () => void; onSave: (form: PaymentMethodInput) => void }) {
  const t = useT();
  const [form, setForm] = useState(initial);
  const [problem, setProblem] = useState<string | null>(null);
  const set = (patch: Partial<PaymentMethodInput>) => setForm((f) => ({ ...f, ...patch }));
  const field = "mt-1 block h-10 w-full rounded-lg border border-slate-200 px-3 text-sm outline-none focus:border-brand-amber focus:ring-2 focus:ring-brand-amber/20";
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const f = clean(form, false);
    const issue = f.kind === "bank_transfer"
      ? !f.bank_name || !f.account_holder ? "Enter the bank and the account holder's name." : !f.account_number && !f.iban ? "Enter the account number or the IBAN." : f.iban && !IBAN.test(f.iban) ? "The IBAN looks wrong (e.g. EG38 0019 …)." : f.account_number && !ACCOUNT.test(f.account_number) ? "The account number has digits only." : null
      : f.kind === "vodafone_cash" ? (!f.instapay_mobile || !VODAFONE.test(f.instapay_mobile) ? "Enter a Vodafone Cash number (010…)." : null)
      : !f.instapay_mobile && !f.instapay_ipa ? "Enter the mobile number or the InstaPay address." : f.instapay_mobile && !MOBILE.test(f.instapay_mobile) ? "Enter an Egyptian mobile number (01…)." : f.instapay_ipa && !IPA.test(f.instapay_ipa) ? "An InstaPay address ends with @instapay." : null;
    setProblem(issue);
    if (!issue) onSave(form);
  };
  return (
    <form onSubmit={submit} className="space-y-3 rounded-xl border border-brand-amber/40 bg-brand-amber-soft/20 p-4">
      <p className="text-sm font-semibold text-brand-navy">{t(isNew ? "New payment method" : "Edit payment method")}</p>
      {isNew && (
        <div role="radiogroup" aria-label={t("Payment method")} className="grid grid-cols-3 gap-2">
          {(["bank_transfer", "instapay", "vodafone_cash"] as const).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={form.kind === k} onClick={() => set({ kind: k })} className={`flex items-center gap-2 rounded-xl border p-3 text-start text-sm font-semibold ${form.kind === k ? "border-brand-amber bg-white ring-2 ring-brand-amber/40" : "border-slate-200 bg-white text-slate-600"}`}>
              {k === "bank_transfer" ? <Landmark className="size-4" aria-hidden /> : <Smartphone className="size-4" aria-hidden />} {t(KIND_NAME[k])}
            </button>
          ))}
        </div>
      )}
      <label className="block text-sm text-slate-700">{t("Name it (optional)")}<input value={form.label} maxLength={80} onChange={(e) => set({ label: e.target.value })} placeholder={t("e.g. Company account")} className={field} /></label>
      {form.kind === "bank_transfer" ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm text-slate-700">{t("Bank name")}<input required value={form.bank_name ?? ""} maxLength={120} onChange={(e) => set({ bank_name: e.target.value })} className={field} /></label>
          <label className="block text-sm text-slate-700">{t("Account holder name")}<input required value={form.account_holder ?? ""} maxLength={120} onChange={(e) => set({ account_holder: e.target.value })} className={field} /></label>
          <label className="block text-sm text-slate-700">{t("Account number")}<input dir="ltr" inputMode="numeric" autoComplete="off" value={form.account_number ?? ""} onChange={(e) => set({ account_number: e.target.value.replace(/\s/g, "") })} className={field} /></label>
          <label className="block text-sm text-slate-700">IBAN<input dir="ltr" autoComplete="off" value={form.iban ?? ""} onChange={(e) => set({ iban: e.target.value.replace(/\s/g, "").toUpperCase() })} placeholder="EG38…" className={field} /></label>
        </div>
      ) : form.kind === "vodafone_cash" ? (
        <label className="block text-sm text-slate-700">{t("Vodafone Cash number")}<input required dir="ltr" inputMode="tel" autoComplete="off" value={form.instapay_mobile ?? ""} onChange={(e) => set({ instapay_mobile: e.target.value.replace(/\s/g, "") })} placeholder="010…" className={field} /></label>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm text-slate-700">{t("Registered mobile number")}<input dir="ltr" inputMode="tel" autoComplete="off" value={form.instapay_mobile ?? ""} onChange={(e) => set({ instapay_mobile: e.target.value.replace(/\s/g, "") })} placeholder="01…" className={field} /></label>
          <label className="block text-sm text-slate-700">{t("InstaPay address (IPA)")}<input dir="ltr" autoComplete="off" value={form.instapay_ipa ?? ""} onChange={(e) => set({ instapay_ipa: e.target.value.trim() })} placeholder="name@instapay" className={field} /></label>
        </div>
      )}
      <p className="text-xs text-slate-500">{t("Only what customers need to send you money. Never your passwords, PINs or OTPs.")}</p>
      {problem && <p role="alert" className="text-sm text-red-700">{t(problem)}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={busy} className="h-10 rounded-xl bg-brand-navy px-4 text-sm font-semibold text-white disabled:opacity-60">{t("Save")}</button>
        <button type="button" onClick={onCancel} className="h-10 rounded-xl px-4 text-sm font-semibold text-slate-600 hover:bg-slate-100">{t("Cancel")}</button>
      </div>
    </form>
  );
}

/** Only the kind's own fields, empty ones as null (the database checks the combination). */
function clean(f: PaymentMethodInput, preferred: boolean): PaymentMethodInput {
  const v = (x: string | null) => (x && x.trim() ? x.trim() : null);
  const bank = f.kind === "bank_transfer";
  return {
    kind: f.kind, label: f.label.trim(),
    bank_name: bank ? v(f.bank_name) : null, account_holder: bank ? v(f.account_holder) : null, account_number: bank ? v(f.account_number) : null, iban: bank ? v(f.iban) : null,
    instapay_mobile: bank ? null : v(f.instapay_mobile), instapay_ipa: bank || f.kind === "vodafone_cash" ? null : v(f.instapay_ipa),
    ...(preferred ? { is_preferred: true } : {}),
  };
}

const strip = (m: PaymentMethod): PaymentMethodInput => ({ kind: m.kind, label: m.label, bank_name: m.bank_name, account_holder: m.account_holder, account_number: m.account_number, iban: m.iban, instapay_mobile: m.instapay_mobile, instapay_ipa: m.instapay_ipa });

/** Enough to recognise it in a list, not to copy it. */
export function masked(m: PaymentMethod): string {
  const tail = (s: string | null) => (s ? `•••• ${s.slice(-4)}` : "");
  if (m.kind === "bank_transfer") return [m.bank_name, m.iban ? `IBAN ${tail(m.iban)}` : tail(m.account_number)].filter(Boolean).join(" · ");
  return m.instapay_ipa ?? tail(m.instapay_mobile);
}
