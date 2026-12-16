"use client";

/** Adding furniture to a room collection, four ways that mix freely in one collection:
 *  - a photo of a furnished room (the main way): read into separate pieces, reviewed, then each made in 3D;
 *  - photos of single pieces (one piece per photo), reviewed the same way;
 *  - your own GLB files, uploaded in the room planner (placed, moved and resized there).
 * `create`: a new collection first (name, room type, room size). */

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Camera, Images, Library, Loader2, X } from "lucide-react";
import { useT } from "@/lib/i18n";
import { ROOM_TYPES, ROOM_TYPE_LABEL, analyseRoomPhoto, createCollection, furniturePhotos, type Collection, type RoomType } from "@/lib/collections/api";
import { createRoomFromImage } from "@/lib/plan/api";

const field = "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-brand-amber focus:ring-2 focus:ring-brand-amber/20";

export function AddFurniture({ collection, onClose }: { collection: Pick<Collection, "id" | "plan_id"> | null; onClose: () => void }) {
  const t = useT();
  const router = useRouter();
  const [made, setMade] = useState(collection);
  const [name, setName] = useState("");
  const [type, setType] = useState<RoomType>("living_room");
  const [size, setSize] = useState({ width: 4, depth: 4, height: 2.8 });
  // The room: typed dimensions, or a 2D plan image converted to a 3D room (the planner's own conversion).
  const [source, setSource] = useState<"size" | "plan">("size");
  const [planFile, setPlanFile] = useState<File | null>(null);
  const [planStage, setPlanStage] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const roomInput = useRef<HTMLInputElement>(null);
  const piecesInput = useRef<HTMLInputElement>(null);

  const run = async (what: string, work: () => Promise<void>) => {
    setBusy(what);
    setError(null);
    try { await work(); } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  };
  const create = () => run("create", async () => {
    try {
      const geometry = source === "plan" && planFile
        ? await createRoomFromImage(planFile, size.height, ({ stage, percent }) => setPlanStage(`${t(stage)} · ${percent}%`))
        : undefined;
      setMade(await createCollection({ name, room_type: type, ...size, ...(geometry ? { geometry } : {}) }));
    } finally {
      setPlanStage(null);
    }
  });
  // Closed before the page is left: the page is kept, hidden, with its state, and would show the dialog again on Back.
  // Closed while a photo was still being read: the admin stays where they are (the room's page links to the pieces).
  const open = useRef(false);
  useEffect(() => {
    open.current = true;
    return () => { open.current = false; };
  }, []);
  const build = (jobId: string) => {
    if (!open.current) return;
    onClose();
    router.push(`/collections/${made!.id}/build?job=${jobId}`);
  };
  const roomPhoto = (f: File) => void run("room", async () => build((await analyseRoomPhoto(made!.id, f)).id));
  // A copied image (Ctrl/⌘+V anywhere in the dialog) is used as the room photo.
  const paste = (e: React.ClipboardEvent) => {
    if (!made || busy) return;
    const image = [...e.clipboardData.files].find((f) => f.type.startsWith("image/"));
    if (!image) return;
    e.preventDefault();
    roomPhoto(image);
  };

  return (
    <div role="dialog" aria-modal="true" aria-label={t("Add furniture")} onPaste={paste} tabIndex={-1} className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-0 sm:items-center sm:p-4">
      <div className="max-h-[92dvh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-brand-navy">{made ? t("Add furniture") : t("Add room collection")}</h2>
          <button type="button" onClick={onClose} aria-label={t("Close")} className="cursor-pointer rounded-full p-1 text-slate-500 hover:bg-slate-100"><X className="size-5" /></button>
        </div>

        {!made ? (
          <div className="space-y-3 text-sm">
            <label className="block space-y-1">
              <span className="text-xs text-slate-500">{t("Name")}</span>
              <input dir="auto" value={name} onChange={(e) => setName(e.target.value)} maxLength={200} className={field} autoFocus />
            </label>
            <label className="block space-y-1">
              <span className="text-xs text-slate-500">{t("Room type")}</span>
              <select value={type} onChange={(e) => setType(e.target.value as RoomType)} className={field}>
                {ROOM_TYPES.map((rt) => <option key={rt} value={rt}>{t(ROOM_TYPE_LABEL[rt])}</option>)}
              </select>
            </label>
            <div className="flex rounded-xl bg-slate-100 p-1" role="radiogroup" aria-label={t("The room")}>
              {(["size", "plan"] as const).map((s) => (
                <button key={s} type="button" role="radio" aria-checked={source === s} onClick={() => setSource(s)}
                  className={`flex-1 cursor-pointer rounded-lg px-3 py-2 text-sm font-semibold transition ${source === s ? "bg-white text-brand-navy shadow-sm" : "text-slate-500 hover:text-brand-navy"}`}>
                  {t(s === "size" ? "Enter the room's dimensions" : "Upload a 2D plan")}
                </button>
              ))}
            </div>
            {source === "plan" && (
              <label className="flex cursor-pointer flex-col items-center gap-1 rounded-xl border-2 border-dashed border-slate-300 p-4 text-center hover:border-brand-amber">
                <span className="text-sm font-semibold text-brand-navy">{planFile ? planFile.name : t("Choose a floor plan image")}</span>
                <span className="text-xs text-slate-500">{t("It is converted to a 3D room (walls, doors, windows). You can fix it in the room planner.")}</span>
                <input type="file" accept="image/*" hidden onChange={(e) => setPlanFile(e.target.files?.[0] ?? null)} />
              </label>
            )}
            <div className={`grid gap-2 ${source === "plan" ? "grid-cols-1" : "grid-cols-3"}`}>
              {(source === "plan" ? (["height"] as const) : (["width", "depth", "height"] as const)).map((k) => (
                <label key={k} className="block space-y-1">
                  <span className="text-xs text-slate-500">{t(k === "width" ? "Width" : k === "depth" ? "Depth" : "Height")} ({t("m")})</span>
                  <input type="number" min={k === "height" ? 2 : 1} max={k === "height" ? 6 : 30} step={0.1} value={size[k]} onChange={(e) => setSize((s) => ({ ...s, [k]: Number(e.target.value) }))} className={field} />
                </label>
              ))}
            </div>
            <p className="text-xs text-slate-500">{t("Optional: a room photo sets the room's size for you.")}</p>
            {planStage && <p className="text-xs font-semibold text-brand-navy">{planStage}</p>}
            <button type="button" disabled={busy !== null || !name.trim() || (source === "plan" && !planFile)} onClick={create}
              className="inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-brand-navy text-sm font-semibold text-white disabled:opacity-50">
              {busy === "create" && <Loader2 className="size-4 animate-spin" aria-hidden />}{t("Next: add furniture")}
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {/* The main way: one photo of the whole room. */}
            <button type="button" disabled={busy !== null} onClick={() => roomInput.current?.click()}
              className="flex w-full cursor-pointer items-center gap-4 rounded-2xl border-2 border-brand-amber bg-amber-50/60 p-4 text-start transition hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-60">
              <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-brand-amber text-brand-navy">
                {busy === "room" ? <Loader2 className="size-6 animate-spin" /> : <Camera className="size-6" aria-hidden />}
              </span>
              <span>
                <span className="block font-semibold text-brand-navy">{t("Upload a room photo")}</span>
                <span className="block text-xs text-slate-600">{busy === "room" ? t("Reading the room: finding each piece of furniture…") : t("Every piece is found, cut out and made in 3D on its own, placed as in the photo. You review it before anything is generated.")}</span>
                {busy !== "room" && <span className="mt-1 block text-xs font-semibold text-brand-navy/80">{t("Or paste a copied image (Ctrl/⌘+V).")}</span>}
              </span>
            </button>
            <input ref={roomInput} type="file" accept="image/jpeg,image/png,image/webp" hidden
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) roomPhoto(f); }} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Way icon={<Images className="size-5" aria-hidden />} title={t("Furniture photos")} text={t("One piece per photo.")} busy={busy === "pieces"} disabled={busy !== null} onClick={() => piecesInput.current?.click()} />
              <Link href={made.plan_id ? `/plan?plan=${made.plan_id}&collection=${made.id}` : `/collections/${made.id}`} onNavigate={onClose}
                className="flex cursor-pointer flex-col gap-1 rounded-2xl border border-slate-200 p-3 text-start transition hover:border-slate-300">
                <Library className="size-5 text-brand-navy" aria-hidden />
                <span className="text-sm font-semibold text-brand-navy">{t("Your 3D files (GLB)")}</span>
                <span className="text-xs text-slate-500">{t("In the room planner: upload them, place, move and resize them, then save the room.")}</span>
              </Link>
            </div>
            <input ref={piecesInput} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden
              onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; if (files.length) void run("pieces", async () => build((await furniturePhotos(made.id, files, files.map((f) => f.name.replace(/\.[^.]+$/, "")))).id)); }} />
            <div className="flex justify-end">
              <Link href={`/collections/${made.id}`} onNavigate={onClose} className="text-sm font-semibold text-brand-navy hover:underline">{t("Done: view the collection")}</Link>
            </div>
          </div>
        )}
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{t(error)}</p>}
      </div>
    </div>
  );
}

function Way({ icon, title, text, busy, disabled, onClick }: { icon: React.ReactNode; title: string; text: string; busy: boolean; disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick} className="flex cursor-pointer flex-col gap-1 rounded-2xl border border-slate-200 p-3 text-start transition hover:border-slate-300 disabled:cursor-not-allowed disabled:opacity-60">
      <span className="text-brand-navy">{busy ? <Loader2 className="size-5 animate-spin" /> : icon}</span>
      <span className="text-sm font-semibold text-brand-navy">{title}</span>
      <span className="text-xs text-slate-500">{text}</span>
    </button>
  );
}
