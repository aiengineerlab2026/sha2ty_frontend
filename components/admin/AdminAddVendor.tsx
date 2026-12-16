"use client";

import { useState } from "react";
import { LoaderCircle } from "lucide-react";
import { AdminGate, type AdminCall } from "@/components/admin/AdminConsole";
import { Button } from "@/components/ui/button";
import { ROOM_TYPES, ROOM_TYPE_LABEL } from "@/lib/collections/api";
import { FURNITURE_TYPES } from "@/lib/plan/categories";
import { useT } from "@/lib/i18n";

const field = "mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-brand-amber focus:ring-2 focus:ring-brand-amber/20";

function Form({ call }: { call: AdminCall }) {
  const t = useT();
  const [name, setName] = useState("");
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");
  const [workType, setWorkType] = useState("");
  const [instapay, setInstapay] = useState("");
  const [bankAccount, setBankAccount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const body = await call("/vendors", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          location: location.trim(),
          description: description.trim(),
          work_type: workType,
          instapay: instapay.trim(),
          bank_account: bankAccount.trim(),
        }),
      });
      const vendor = body?.vendor as { name?: string } | undefined;
      setDone(vendor?.name ?? name.trim());
      setName("");
      setLocation("");
      setDescription("");
      setWorkType("");
      setInstapay("");
      setBankAccount("");
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(e) => void save(e)} className="mx-auto max-w-xl space-y-5 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
      <div>
        <h1 className="text-2xl font-bold text-brand-navy">{t("Add vendor")}</h1>
        <p className="mt-1 text-sm text-slate-500">{t("Add a workshop that makes furniture for sha2ty. Payment details are optional.")}</p>
      </div>
      <label className="block text-sm font-medium text-brand-navy">
        {t("Vendor name")}
        <input required value={name} onChange={(e) => setName(e.target.value)} maxLength={120} className={field} />
      </label>
      <label className="block text-sm font-medium text-brand-navy">
        {t("Location")}
        <input required value={location} onChange={(e) => setLocation(e.target.value)} maxLength={200} className={field} />
      </label>
      <label className="block text-sm font-medium text-brand-navy">
        {t("Description")}
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} rows={4} className={`${field} h-auto py-2`} />
      </label>
      <label className="block text-sm font-medium text-brand-navy">
        {t("Type of rooms or models")}
        <select value={workType} onChange={(e) => setWorkType(e.target.value)} className={field}>
          <option value="">{t("Choose a type")}</option>
          <optgroup label={t("Rooms")}>
            {ROOM_TYPES.map((id) => (
              <option key={id} value={id}>{t(ROOM_TYPE_LABEL[id])}</option>
            ))}
          </optgroup>
          <optgroup label={t("Models")}>
            {FURNITURE_TYPES.map((type) => (
              <option key={type.id} value={type.id}>{t(type.label)}</option>
            ))}
          </optgroup>
        </select>
      </label>
      <label className="block text-sm font-medium text-brand-navy">
        {t("InstaPay number")}
        <span className="ms-1 font-normal text-slate-400">{t("(optional)")}</span>
        <input dir="ltr" value={instapay} onChange={(e) => setInstapay(e.target.value)} placeholder="01… or name@instapay" className={field} />
      </label>
      <label className="block text-sm font-medium text-brand-navy">
        {t("Bank account")}
        <span className="ms-1 font-normal text-slate-400">{t("(optional)")}</span>
        <input dir="ltr" inputMode="numeric" value={bankAccount} onChange={(e) => setBankAccount(e.target.value)} className={field} />
      </label>
      {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{t(error)}</p>}
      {done && <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{t("“{name}” was added.", { name: done })}</p>}
      <Button type="submit" disabled={busy || !name.trim() || !location.trim()} className="bg-brand-amber text-brand-navy hover:bg-[#e8952a]">
        {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : null}
        {busy ? t("Saving…") : t("Add vendor")}
      </Button>
    </form>
  );
}

export function AdminAddVendor() {
  return <AdminGate>{(call) => <Form call={call} />}</AdminGate>;
}
