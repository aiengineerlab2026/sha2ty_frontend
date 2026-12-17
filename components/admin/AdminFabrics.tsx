"use client";

import { useT } from "@/lib/i18n";
import { useEffect, useState, type FormEvent } from "react";
import { ExternalLink, LoaderCircle, Pencil, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ImagePicker } from "@/components/vendor/ImagePicker";
import { CURRENCY, formatPrice } from "@/lib/plan/pricing";
import { AdminGate, type AdminCall } from "@/components/admin/AdminConsole";
import { shopUrl } from "@/lib/designs/fabric";

type Fabric = {
  id: string;
  name: string;
  texture_url: string;
  tile_m: number;
  price_per_m: number | null;
  description: string | null;
  product_url?: string | null;
};

export function AdminFabricsPage() {
  return <AdminGate>{(call) => <AdminFabrics call={call} />}</AdminGate>;
}

/** Admin catalogue fabrics customers pick before uploading their own (backend/app/api/admin_fabrics.py). */
export function AdminFabrics({ call }: { call: AdminCall }) {
  const t = useT();
  const [fabrics, setFabrics] = useState<Fabric[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Fabric | "new" | null>(null);

  useEffect(() => {
    call("/fabrics").then(
      (body) => body && setFabrics(body.fabrics as Fabric[]),
      (caught: Error) => setError(caught.message),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const remove = async (fabric: Fabric) => {
    if (!window.confirm(t("Remove this fabric? Designs that already use it keep their look."))) return;
    try {
      await call(`/fabrics/${fabric.id}`, { method: "DELETE" });
      setFabrics((list) => list?.filter((f) => f.id !== fabric.id) ?? null);
    } catch (caught) {
      setError((caught as Error).message);
    }
  };

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-brand-navy">{t("Fabrics")}</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">{t("These fabrics appear first when a customer customises a part. Add a photo, the price per metre, and a shop link. They can still upload their own fabric after.")}</p>
        </div>
        <Button type="button" onClick={() => setEditing("new")}>
          <Plus className="size-4" aria-hidden /> {t("Add fabric")}
        </Button>
      </div>
      {error && <p className="mt-3 rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700">{error}</p>}
      {fabrics === null && !error && <p className="mt-4 text-sm text-slate-500">{t("Loading…")}</p>}
      {fabrics?.length === 0 && <p className="mt-4 text-sm text-slate-500">{t("No fabrics yet.")}</p>}
      {!!fabrics?.length && (
        <ul className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {fabrics.map((f) => {
            const href = shopUrl(f.product_url || f.description);
            return (
              <li key={f.id} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={f.texture_url} alt="" className="aspect-square w-full object-cover" />
                <div className="space-y-1 p-2.5">
                  <p className="truncate text-sm font-semibold text-brand-navy">{f.name}</p>
                  <p className="text-xs font-medium tabular-nums text-slate-600">{f.price_per_m == null ? t("Price on request") : `${formatPrice(Number(f.price_per_m))} / ${t("m")}`}</p>
                  {href && (
                    <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 truncate text-[11px] font-semibold text-brand-navy hover:underline">
                      <ExternalLink className="size-3 shrink-0" aria-hidden /> {t("Product link")}
                    </a>
                  )}
                  <div className="flex justify-end gap-0.5 pt-1">
                    <button type="button" onClick={() => setEditing(f)} title={t("Edit")} aria-label={t("Edit")} className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-50 hover:text-brand-navy">
                      <Pencil className="size-4" aria-hidden />
                    </button>
                    <button type="button" onClick={() => void remove(f)} title={t("Remove")} aria-label={t("Remove")} className="rounded-lg p-1.5 text-slate-400 transition hover:bg-red-50 hover:text-red-600">
                      <Trash2 className="size-4" aria-hidden />
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {editing && (
        <FabricDialog
          fabric={editing === "new" ? null : editing}
          call={call}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            setFabrics((list) => (list?.some((f) => f.id === saved.id) ? list.map((f) => (f.id === saved.id ? { ...f, ...saved } : f)) : [saved, ...(list ?? [])]));
            setEditing(null);
          }}
        />
      )}
    </section>
  );
}

function FabricDialog({ fabric, call, onClose, onSaved }: { fabric: Fabric | null; call: AdminCall; onClose: () => void; onSaved: (fabric: Fabric) => void }) {
  const t = useT();
  const [name, setName] = useState(fabric?.name ?? "");
  const [price, setPrice] = useState(fabric?.price_per_m == null ? "" : String(Number(fabric.price_per_m)));
  const [link, setLink] = useState(shopUrl(fabric?.product_url || fabric?.description) ?? "");
  const [tile, setTile] = useState(String(Math.round((fabric?.tile_m ?? 0.3) * 100)));
  const [image, setImage] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!fabric && !image) return setError(t("Add a fabric image."));
    if (price.trim() === "" || !(Number(price) >= 0)) return setError(t("Enter a price per metre."));
    if (!shopUrl(link)) return setError(t("Enter a product link (http or https)."));
    const form = new FormData();
    form.append("name", name);
    form.append("price", price);
    form.append("link", link.trim());
    form.append("tile_cm", tile);
    if (image) form.append("image", image);
    setSaving(true);
    setError(null);
    try {
      const body = await call(fabric ? `/fabrics/${fabric.id}` : "/fabrics", { method: fabric ? "PATCH" : "POST", body: form });
      if (body) onSaved(body.fabric as Fabric);
    } catch (caught) {
      setError((caught as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const label = "block text-sm text-slate-600";
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-label={fabric ? t("Edit fabric") : t("Add fabric")}>
      <form onSubmit={submit} className="max-h-[92dvh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl bg-white p-5 shadow-xl">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold text-brand-navy">{fabric ? t("Edit fabric") : t("Add fabric")}</h3>
          <button type="button" onClick={onClose} aria-label={t("Close")} className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-50 hover:text-brand-navy">
            <X className="size-4" aria-hidden />
          </button>
        </div>
        <ImagePicker value={image} onChange={setImage} label={t("Fabric photo")} variant="dropzone" current={fabric?.texture_url} />
        <label className={label}>{t("Name")}
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder={t("e.g. Grey linen")} className="mt-1" />
        </label>
        <label className={label}>{t("Price per metre ({currency})", { currency: CURRENCY })}
          <Input type="number" min="0" step="0.01" required value={price} onChange={(e) => setPrice(e.target.value)} className="mt-1 tabular-nums" />
        </label>
        <label className={label}>{t("Product link")}
          <Input type="url" required value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" className="mt-1" dir="ltr" />
        </label>
        <label className={label}>{t("Pattern repeat (cm)")}
          <Input type="number" min="1" max="500" value={tile} onChange={(e) => setTile(e.target.value)} className="mt-1 tabular-nums" />
        </label>
        {error && <p className="text-sm text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>{t("Cancel")}</Button>
          <Button type="submit" disabled={saving}>
            {saving && <LoaderCircle className="size-4 animate-spin" aria-hidden />} {fabric ? t("Save changes") : t("Add fabric")}
          </Button>
        </div>
      </form>
    </div>
  );
}
