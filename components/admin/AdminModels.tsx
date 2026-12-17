"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { Box, Loader2, Search } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { uploadPublicFile } from "@/lib/vendor/storage";
import { useLocale, useT } from "@/lib/i18n";
import { uniqueByOwnerTitle } from "@/lib/models/unique";

type Kind = "vendor" | "platform" | "customer";
type Row = {
  id: string;
  kind: Kind;
  title: string | null;
  status: string | null;
  category: string | null;
  width_m: number | null;
  height_m: number | null;
  depth_m: number | null;
  thumbnail_url: string | null;
  source_image_url: string | null;
  glb_url: string | null;
  created_at: string | null;
  /** Listings only (not customers' private models). */
  listed?: boolean;
  price?: number | null;
  main_image_url?: string | null;
  owner: { id: string | null; name: string; email: string; status: string | null };
};

const pictureOf = (r: Row) => r.thumbnail_url || r.source_image_url;

const KIND_LABEL: Record<Kind, string> = { vendor: "Vendor", platform: "Sha2ty", customer: "Customer (private)" };

type Call = (path: string, init?: RequestInit) => Promise<Record<string, unknown> | null>;

/** Asks, then deletes any listing as an admin. One placed in saved rooms is said first, and deleted only if the admin
 * still wants it. False when they change their mind (or the session ended); throws when it fails. */
export async function deleteListing(call: Call, id: string, title: string, t: ReturnType<typeof useT>): Promise<boolean> {
  if (!window.confirm(t("Delete “{title}” permanently? This cannot be undone.", { title }))) return false;
  try {
    return Boolean(await call(`/models/${id}`, { method: "DELETE" }));
  } catch (caught) {
    const reason = (caught as Error).message;
    if (!reason.startsWith("This model is used in")) throw caught;
    if (!window.confirm(`${reason} ${t("Those rooms keep their copy. Delete it anyway?")}`)) return false;
    return Boolean(await call(`/models/${id}?force=true`, { method: "DELETE" }));
  }
}

/** Every model on the platform and who owns it: vendors' listings, Sha2ty's catalogue and customers' private models.
 * Admins edit, hide and delete any listing here. Models without a picture are kept out of the list, under "No image". */
export function AdminModels({ call }: { call: Call }) {
  const t = useT();
  const locale = useLocale();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<Kind | "all" | "bare">("all");
  const [editing, setEditing] = useState<Row | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  // A model's technical record (admins only: validation found / repaired / left, photo comparison, corrections).
  const [open, setOpen] = useState<string | null>(null);
  const [diagnostics, setDiagnostics] = useState<Record<string, Record<string, unknown> | string>>({});
  const toggle = (id: string) => {
    setOpen((current) => (current === id ? null : id));
    if (diagnostics[id]) return;
    call(`/models/${id}/diagnostics`).then(
      (body) => setDiagnostics((d) => ({ ...d, [id]: body ?? "–" })),
      (caught: Error) => setDiagnostics((d) => ({ ...d, [id]: caught.message })),
    );
  };

  const json = (method: string, body: unknown): RequestInit => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  /** Throws with the reason when it fails. */
  const patch = async (r: Row, changes: Partial<Row>) => {
    if (!(await call(`/models/${r.id}`, json("PATCH", changes)))) return;
    const shown = "main_image_url" in changes && changes.main_image_url ? { thumbnail_url: changes.main_image_url } : {};
    setRows((list) => list?.map((x) => (x.id === r.id ? { ...x, ...changes, ...shown } : x)) ?? null);
  };
  const act = async (id: string, work: () => Promise<void>) => {
    setBusy(id);
    setError(null);
    try {
      await work();
    } catch (caught) {
      setError(t((caught as Error).message));
    } finally {
      setBusy(null);
    }
  };
  const remove = (r: Row) => void act(r.id, async () => {
    if (await deleteListing(call, r.id, r.title || t("Untitled model"), t)) setRows((list) => list?.filter((x) => x.id !== r.id) ?? null);
  });

  useEffect(() => {
    call("/models").then(
      (body) => body && setRows(body.models as Row[]),
      (caught: Error) => setError(caught.message),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return uniqueByOwnerTitle((rows ?? []).filter((r) => (kind === "bare" ? !pictureOf(r) : Boolean(pictureOf(r)) && (kind === "all" || r.kind === kind)) && (!q || [r.title, r.owner.name, r.owner.email, r.category].some((x) => x?.toLowerCase().includes(q)))));
  }, [rows, kind, query]);
  const count = (k: Kind | "all" | "bare") => (rows ?? []).filter((r) => (k === "bare" ? !pictureOf(r) : Boolean(pictureOf(r)) && (k === "all" || r.kind === k))).length;
  const date = new Intl.DateTimeFormat(locale === "ar" ? "ar-EG" : "en-GB", { dateStyle: "medium" });
  const size = (r: Row) => (r.width_m && r.height_m ? [r.width_m, r.height_m, r.depth_m].filter(Boolean).map((v) => Number(v).toFixed(2)).join(" × ") + " m" : "–");

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center gap-3">
        <Box className="size-5 text-brand-navy" aria-hidden />
        <h2 className="flex-1 text-lg font-semibold text-brand-navy">{t("All models")}</h2>
        <label className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("Search title, owner or email…")} aria-label={t("Search models")} className="h-9 w-full rounded-lg border border-slate-200 ps-8 pe-2 text-sm outline-none focus:border-brand-amber" />
        </label>
      </div>
      <p className="mt-1 text-sm text-slate-500">{t("Every model added on the platform and who owns it. Customers' private models are only visible to them and to admins.")}</p>
      <div className="mt-3 flex flex-wrap gap-1.5" role="tablist">
        {(["all", "vendor", "platform", "customer", "bare"] as const).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={kind === k} onClick={() => setKind(k)} className={`rounded-full px-3 py-1 text-xs font-medium ${kind === k ? "bg-brand-navy text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>
            {t(k === "all" ? "All" : k === "bare" ? "No image" : KIND_LABEL[k])} <span className="tabular-nums opacity-70">{count(k)}</span>
          </button>
        ))}
      </div>
      {kind === "bare" && <p className="mt-3 text-sm text-slate-500">{t("Not shown to shoppers or in the other tabs. Add an image to bring a model back, or delete it.")}</p>}
      {error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}
      {rows === null && !error && <p className="mt-3 text-sm text-slate-500">{t("Loading…")}</p>}
      {rows && !shown.length && <p className="mt-3 text-sm text-slate-500">{t("No models match.")}</p>}
      {shown.length > 0 && (
        <div className="mt-3 max-h-[32rem] overflow-auto rounded-xl border border-slate-100">
          <table className="w-full min-w-[44rem] text-start text-sm">
            <thead className="sticky top-0 bg-slate-50 text-xs text-slate-500">
              <tr>
                <th className="px-3 py-2 text-start font-medium">{t("Model")}</th>
                <th className="px-3 py-2 text-start font-medium">{t("Owner")}</th>
                <th className="px-3 py-2 text-start font-medium">{t("Type")}</th>
                <th className="px-3 py-2 text-start font-medium">{t("Status")}</th>
                <th className="px-3 py-2 text-start font-medium">{t("Size")}</th>
                <th className="px-3 py-2 text-start font-medium">{t("Added")}</th>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const image = pictureOf(r);
                const href = r.kind === "customer" ? r.glb_url : `/catalog/models/${r.id}`;
                const record = diagnostics[r.id];
                return (
                  <Fragment key={`${r.kind}:${r.id}`}>
                  <tr className="border-t border-slate-100 align-middle">
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2.5">
                        <span className="size-10 shrink-0 overflow-hidden rounded-md bg-slate-100">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          {image && <img src={image} alt="" loading="lazy" className="size-full object-cover" />}
                        </span>
                        <span className="min-w-0">
                          {href ? (
                            <a href={href} target="_blank" rel="noreferrer" className="block max-w-[14rem] truncate font-medium text-brand-navy hover:underline">{r.title || t("Untitled model")}</a>
                          ) : (
                            <span className="block max-w-[14rem] truncate font-medium text-brand-navy">{r.title || t("Untitled model")}</span>
                          )}
                          {r.category && <span className="block text-xs text-slate-400">{r.category}</span>}
                        </span>
                      </div>
                    </td>
                    <td className="px-3 py-2">
                      <span className="block max-w-[14rem] truncate text-slate-700">{r.owner.name || "–"}</span>
                      {r.owner.email && <a href={`mailto:${r.owner.email}`} className="block max-w-[14rem] truncate text-xs text-slate-500 hover:underline">{r.owner.email}</a>}
                    </td>
                    <td className="px-3 py-2 text-xs text-slate-600">{t(KIND_LABEL[r.kind])}</td>
                    <td className="px-3 py-2 text-xs text-slate-600">{r.status ? t(r.status.charAt(0).toUpperCase() + r.status.slice(1)) : "–"}{r.listed === false && <span className="block text-slate-400">{t("Hidden from the shop")}</span>}</td>
                    <td className="px-3 py-2 text-xs tabular-nums text-slate-600"><bdi>{size(r)}</bdi></td>
                    <td className="px-3 py-2 text-xs text-slate-500">{r.created_at ? date.format(new Date(r.created_at)) : "–"}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-end">
                      {r.kind !== "customer" && (
                        <>
                          <button type="button" disabled={busy === r.id} onClick={() => setEditing(r)} className="rounded-md px-2 py-1 text-xs font-medium text-brand-navy hover:bg-slate-100 disabled:opacity-50">{t("Edit")}</button>
                          <button type="button" disabled={busy === r.id} onClick={() => void act(r.id, () => patch(r, { listed: r.listed === false }))} className="rounded-md px-2 py-1 text-xs text-slate-600 hover:bg-slate-100 disabled:opacity-50">{t(r.listed === false ? "Show" : "Hide")}</button>
                          <button type="button" disabled={busy === r.id} onClick={() => remove(r)} className="rounded-md px-2 py-1 text-xs text-red-700 hover:bg-red-50 disabled:opacity-50">{t("Delete")}</button>
                        </>
                      )}
                      {r.glb_url && (
                        <button type="button" aria-expanded={open === r.id} onClick={() => toggle(r.id)} className="rounded-md px-2 py-1 text-xs text-slate-600 hover:bg-slate-100">
                          {t("Diagnostics")}
                        </button>
                      )}
                    </td>
                  </tr>
                  {open === r.id && (
                    <tr className="bg-slate-50">
                      <td colSpan={7} className="px-3 py-2">
                        {/* Raw, untranslated on purpose: the engine's own record, for admins and developers. */}
                        <pre dir="ltr" className="max-h-72 overflow-auto whitespace-pre-wrap text-start text-[11px] leading-snug text-slate-700">
                          {record === undefined ? t("Loading…") : typeof record === "string" ? record : JSON.stringify(record, null, 2)}
                        </pre>
                      </td>
                    </tr>
                  )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {editing && <EditModel key={editing.id} row={editing} onClose={() => setEditing(null)} onSave={(changes) => patch(editing, changes)} />}
    </section>
  );
}

type Changes = Partial<Pick<Row, "title" | "price" | "width_m" | "height_m" | "depth_m" | "listed" | "main_image_url">>;
type Editable = Pick<Row, "id" | "kind" | "title" | "price" | "width_m" | "height_m" | "depth_m" | "listed"> & { owner: { name: string } };

/** A listing's details, whoever owns it. Its 3D parts and materials are edited in its owner's studio. */
export function EditModel({ row, onClose, onSave }: { row: Editable; onClose: () => void; onSave: (changes: Changes) => Promise<void> }) {
  const t = useT();
  const text = (v: number | null | undefined) => (v == null ? "" : String(v));
  const [form, setForm] = useState({ title: row.title ?? "", price: text(row.price), width_m: text(row.width_m), height_m: text(row.height_m), depth_m: text(row.depth_m), listed: row.listed !== false });
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      // Only what changed is sent: an old value out of today's limits never blocks another edit.
      const changes: Changes = {};
      if (form.title.trim() !== (row.title ?? "")) changes.title = form.title.trim();
      if (form.listed !== (row.listed !== false)) changes.listed = form.listed;
      for (const k of ["price", "width_m", "height_m", "depth_m"] as const) if (form[k] !== text(row[k])) changes[k] = form[k] === "" ? null : Number(form[k]);
      if (file) changes.main_image_url = await uploadPublicFile("", file, `${row.id}/main`);
      if (Object.keys(changes).length) await onSave(changes);
      onClose();
    } catch (caught) {
      setError((caught as Error).message);
      setBusy(false);
    }
  };
  const field = "mt-1 h-9 w-full rounded-lg border border-slate-200 px-2 text-sm outline-none focus:border-brand-amber";
  const number = (k: "price" | "width_m" | "height_m" | "depth_m", label: string, max?: number) => (
    <label className="block text-sm">{t(label)}<input type="number" step="any" min="0" max={max} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} className={field} /></label>
  );
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} className="space-y-3">
          <DialogHeader>
            <DialogTitle>{t("Edit model")}</DialogTitle>
            <DialogDescription>{row.owner.name || t(KIND_LABEL[row.kind])}</DialogDescription>
          </DialogHeader>
          <label className="block text-sm">{t("Model name")}<input required maxLength={200} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className={field} /></label>
          {number("price", "Price (EGP)")}
          <div className="grid grid-cols-3 gap-3">{number("width_m", "Width m", 50)}{number("height_m", "Height m", 50)}{number("depth_m", "Depth m", 50)}</div>
          <label className="block text-sm">{t("Main image")}<input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="mt-1 block w-full text-sm" /></label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.listed} onChange={(e) => setForm({ ...form, listed: e.target.checked })} className="size-4 accent-brand-amber" />{t("Show in the shop")}</label>
          {error && <p role="alert" className="text-sm text-red-700">{t(error)}</p>}
          <DialogFooter>
            <button type="button" disabled={busy} onClick={onClose} className="h-9 rounded-lg border border-slate-200 px-3 text-sm">{t("Cancel")}</button>
            <button type="submit" disabled={busy} className="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-brand-amber px-4 text-sm font-semibold text-brand-navy disabled:opacity-60">{busy && <Loader2 className="size-4 animate-spin" aria-hidden />}{t("Save changes")}</button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
