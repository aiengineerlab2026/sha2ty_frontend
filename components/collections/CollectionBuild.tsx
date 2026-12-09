"use client";

/** Furniture from photos, for one collection: the review of what was found (before anything is generated), then the
 * generation of each unique piece with its progress, and the furnished room filling in as pieces finish.
 *
 * Review: the photo with every piece outlined beside the list of pieces (cut-out, name, kind, how many, estimated
 * size and place). Pieces can be renamed, resized, moved, turned, removed, given another photo, marked identical
 * (merged: one model, several instances) or split again, and missing ones added. The cost (one generation per
 * unique piece) is shown before confirming.
 * Generation: each piece's status, retry for a failed one alone, cancel. The page moves the job on while open
 * (leaving only pauses it; opening the page again carries on). */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { CheckCircle2, CircleAlert, Copy, Loader2, Plus, RefreshCw, Trash2, Upload, X } from "lucide-react";
import { Header } from "@/components/shatably/Header";
import { API } from "@/lib/api";
import { useLocale, useT } from "@/lib/i18n";
import { loadPlan } from "@/lib/plan/api";
import type { SceneItem } from "@/lib/collections/scene";
import {
  advanceJob, cancelJob, confirmJob, getCollection, getJob, jobCost, replacePiecePhoto, retryJobItem, saveCollectionVersion, saveReview,
  type CollectionDetail, type RoomJob, type SceneObject,
} from "@/lib/collections/api";
import { CollectionRoom } from "./CollectionRoom";

const field = "h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-sm outline-none focus:border-brand-amber focus:ring-2 focus:ring-brand-amber/20";
const cm = (m: number) => Math.round(m * 100);
const file = (url: string | null | undefined) => (url ? `${API}${url}` : "");

export function CollectionBuild({ id, jobId }: { id: string; jobId: string }) {
  const t = useT();
  const locale = useLocale();
  const [job, setJob] = useState<RoomJob | null>(null);
  const [collection, setCollection] = useState<CollectionDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getJob(jobId).then(setJob, (e: Error) => setError(e.message));
    getCollection(id).then(setCollection, () => undefined);
  }, [id, jobId]);

  if (error && !job) return (<><Header /><p className="mx-auto mt-16 max-w-md text-center text-sm text-red-700">{t(error)}</p></>);
  if (!job || !collection) return (<><Header /><Loader2 className="mx-auto mt-24 size-6 animate-spin text-slate-400" /></>);
  return (
    <>
      <Header />
      <main className="mx-auto max-w-7xl px-4 pb-16 pt-6 sm:px-6">
        <nav className="text-xs text-slate-500">
          <Link href="/collections" className="hover:underline">{t("Room collections")}</Link> / <Link href={`/collections/${id}`} className="hover:underline">{collection.name}</Link>
        </nav>
        {job.status === "review"
          ? <Review job={job} locale={locale} onJob={setJob} />
          : <Progress job={job} collection={collection} onJob={setJob} onCollection={setCollection} />}
      </main>
    </>
  );
}

// ---------------- review ----------------

function Review({ job, locale, onJob }: { job: RoomJob; locale: string; onJob: (j: RoomJob) => void }) {
  const t = useT();
  const [objects, setObjects] = useState<SceneObject[]>(job.scene.objects);
  const [room, setRoom] = useState({ width_m: job.scene.width_m, depth_m: job.scene.depth_m, height_m: job.scene.height_m });
  const [picked, setPicked] = useState<string | null>(null);
  const [left, setLeft] = useState<number | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const addInput = useRef<HTMLInputElement>(null);
  const ar = locale === "ar";
  const unique = objects.filter((o) => !o.same_as).length;

  useEffect(() => {
    jobCost(job.id).then((c) => setLeft(c.left), () => setLeft(undefined));
  }, [job.id]);

  const set = (oid: string, patch: Partial<SceneObject>) => setObjects((list) => list.map((o) => (o.id === oid ? { ...o, ...patch } : o)));
  // Removing a piece others copy: the next copy takes over as the original.
  const remove = (oid: string) => setObjects((list) => {
    const copies = list.filter((o) => o.same_as === oid);
    return list.filter((o) => o.id !== oid).map((o) => (o.same_as === oid ? { ...o, same_as: o.id === copies[0]?.id ? null : copies[0]?.id ?? null } : o));
  });
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try { await work(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  const save = () => saveReview(job.id, room, objects);
  const addPiece = (photo: File) => run(async () => {
    const n = objects.length + 1;
    const oid = `piece_${n}_${Math.random().toString(36).slice(2, 6)}`;
    const piece: SceneObject = {
      id: oid, name_en: photo.name.replace(/\.[^.]+$/, ""), name_ar: photo.name.replace(/\.[^.]+$/, ""), category: "furniture", kind: "", box: [0, 0, 1, 1],
      width_m: 0.8, height_m: 0.8, depth_m: 0.8, x_m: room.width_m / 2, z_m: room.depth_m / 2, rotation_deg: 0, on: null, mount: "floor", same_as: null,
      visible: "full", hidden: "", material: "", color: "", confidence: 1, placement_confidence: 0.1, image_url: "",
    };
    await saveReview(job.id, room, [...objects, piece]);
    const { image_url } = await replacePiecePhoto(job.id, oid, photo);
    setObjects((list) => [...list, { ...piece, image_url }]);
  });
  const confirm = () => run(async () => {
    await save();
    onJob(await confirmJob(job.id));
  });

  return (
    <div className="mt-3 space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-brand-navy">{t("Check the furniture found")}</h1>
          <p className="mt-1 text-sm text-slate-500">{t("Sizes and places are estimated from the photo: correct them, remove what should not be made, mark identical pieces. Nothing is generated until you confirm.")}</p>
        </div>
        <div className="text-end text-sm">
          <p className="font-semibold text-brand-navy">{t("{n} 3D generations", { n: unique })}</p>
          <p className="text-xs text-slate-500">
            {left === undefined ? "…" : left === null ? t("No limit on this account") : t("{n} left on this account", { n: left })}
            {objects.length > unique ? ` · ${t("{n} pieces share a model", { n: objects.length - unique })}` : ""}
          </p>
        </div>
      </div>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <div className="space-y-3">
          {job.photo_url && (
            <div className="relative overflow-hidden rounded-2xl ring-1 ring-slate-200">
              <img src={file(job.photo_url)} alt={t("The room photo")} className="block w-full" />
              {objects.filter((o) => o.box[2] - o.box[0] < 0.999).map((o, i) => (
                <button key={o.id} type="button" onClick={() => setPicked(o.id)} aria-label={o.name_en}
                  style={{ left: `${o.box[0] * 100}%`, top: `${o.box[1] * 100}%`, width: `${(o.box[2] - o.box[0]) * 100}%`, height: `${(o.box[3] - o.box[1]) * 100}%` }}
                  className={`absolute rounded-md border-2 ${picked === o.id ? "border-brand-amber bg-brand-amber/15" : "border-white/90 bg-white/5"} shadow-[0_0_0_1px_rgba(15,23,42,0.4)]`}>
                  <span className="absolute -top-2.5 start-1 rounded-full bg-brand-navy px-1.5 text-[11px] font-bold text-white">{i + 1}</span>
                </button>
              ))}
            </div>
          )}
          <div className="rounded-2xl bg-white p-3 ring-1 ring-slate-200">
            <p className="text-sm font-semibold text-brand-navy">{t("The room")}</p>
            <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
              {(["width_m", "depth_m", "height_m"] as const).map((k) => (
                <label key={k} className="space-y-1">
                  <span className="text-slate-500">{t(k === "width_m" ? "Width" : k === "depth_m" ? "Depth" : "Height")} ({t("m")})</span>
                  <input type="number" step={0.1} min={1} max={30} value={room[k]} onChange={(e) => setRoom((r) => ({ ...r, [k]: Number(e.target.value) }))} className={field} />
                </label>
              ))}
            </div>
            {(job.scene.scale_confidence ?? 1) < 0.6 && (
              <p className="mt-2 rounded-lg bg-amber-50 px-2 py-1.5 text-xs text-amber-900">{t("The room's size is a rough estimate from one photo. If you know one real measurement (a wall, the sofa), enter it so every size follows.")}</p>
            )}
          </div>
        </div>
        <div className="space-y-2">
          {objects.map((o, i) => (
            <PieceRow key={o.id} n={i + 1} o={o} ar={ar} picked={picked === o.id} others={objects.filter((x) => x.id !== o.id && !x.same_as)}
              copies={objects.filter((x) => x.same_as === o.id).length}
              onPick={() => setPicked(o.id)} onChange={(patch) => set(o.id, patch)} onRemove={() => remove(o.id)}
              onPhoto={(photo) => run(async () => { const { image_url } = await replacePiecePhoto(job.id, o.id, photo); set(o.id, { image_url }); })} />
          ))}
          <button type="button" onClick={() => addInput.current?.click()} disabled={busy}
            className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 text-sm font-semibold text-brand-navy hover:bg-slate-50">
            <Plus className="size-4" aria-hidden />{t("Add a missing piece (its photo)")}
          </button>
          <input ref={addInput} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void addPiece(f); }} />
        </div>
      </div>
      {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{t(error)}</p>}
      <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-white/95 py-3 backdrop-blur">
        <button type="button" onClick={() => void run(async () => { onJob(await save()); })} disabled={busy} className="h-11 rounded-xl px-4 text-sm font-semibold text-brand-navy ring-1 ring-slate-200 hover:bg-slate-50">{t("Save changes")}</button>
        <button type="button" onClick={() => void confirm()} disabled={busy || !objects.length || (left != null && left < unique)}
          className="inline-flex h-11 items-center gap-2 rounded-xl bg-brand-amber px-5 text-sm font-semibold text-brand-navy hover:bg-[#e8952a] disabled:opacity-50">
          {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}{t("Generate {n} pieces", { n: unique })}
        </button>
      </div>
    </div>
  );
}

function PieceRow({ n, o, ar, picked, others, copies, onPick, onChange, onRemove, onPhoto }: {
  n: number; o: SceneObject; ar: boolean; picked: boolean; others: SceneObject[]; copies: number;
  onPick: () => void; onChange: (patch: Partial<SceneObject>) => void; onRemove: () => void; onPhoto: (f: File) => void;
}) {
  const t = useT();
  const photo = useRef<HTMLInputElement>(null);
  const name = ar ? o.name_ar || o.name_en : o.name_en || o.name_ar;
  return (
    <div onClick={onPick} className={`rounded-2xl bg-white p-3 ring-1 transition ${picked ? "ring-2 ring-brand-amber" : "ring-slate-200"}`}>
      <div className="flex gap-3">
        <button type="button" onClick={() => photo.current?.click()} title={t("Replace its photo")}
          className="group relative size-20 shrink-0 overflow-hidden rounded-xl bg-[repeating-conic-gradient(#f1f5f9_0_25%,#fff_0_50%)] bg-[length:12px_12px] ring-1 ring-slate-200">
          {o.image_url && <img src={file(o.image_url)} alt="" className="size-full object-contain" />}
          <span className="absolute inset-0 hidden items-center justify-center bg-slate-900/40 text-white group-hover:flex"><Upload className="size-4" aria-hidden /></span>
        </button>
        <input ref={photo} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onPhoto(f); }} />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex items-center gap-2">
            <span className="rounded-full bg-brand-navy px-1.5 text-[11px] font-bold text-white">{n}</span>
            <input dir="auto" value={name} onChange={(e) => onChange(ar ? { name_ar: e.target.value } : { name_en: e.target.value })} aria-label={t("Name")} className={`${field} font-semibold`} />
            <button type="button" onClick={onRemove} aria-label={t("Remove")} className="rounded-lg p-2 text-red-600 hover:bg-red-50"><Trash2 className="size-4" /></button>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {o.same_as ? <span className="rounded-full bg-sky-50 px-2 py-0.5 font-semibold text-sky-800">{t("Same model as {name}", { name: others.find((x) => x.id === o.same_as)?.name_en ?? o.same_as })}</span>
              : copies > 0 ? <span className="rounded-full bg-sky-50 px-2 py-0.5 font-semibold text-sky-800">× {copies + 1}</span> : null}
            {o.visible === "partial" && <span className="rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-amber-800" title={o.hidden}>{t("Partly hidden: estimated")}</span>}
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">{t("Sure: {n}%", { n: Math.round(o.confidence * 100) })}</span>
            {o.on && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">{t("Stands on {name}", { name: o.on })}</span>}
          </div>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2 text-xs sm:grid-cols-6">
        {(["width_m", "depth_m", "height_m"] as const).map((k) => (
          <label key={k} className="space-y-1">
            <span className="text-slate-500">{t(k === "width_m" ? "Width" : k === "depth_m" ? "Depth" : "Height")} ({t("cm")})</span>
            <input type="number" min={5} max={1000} value={cm(o[k])} onChange={(e) => Number(e.target.value) > 0 && onChange({ [k]: Number(e.target.value) / 100 })} className={field} />
          </label>
        ))}
        <label className="space-y-1">
          <span className="text-slate-500">{t("From left")} ({t("m")})</span>
          <input type="number" step={0.1} value={o.x_m} onChange={(e) => onChange({ x_m: Number(e.target.value) })} className={field} />
        </label>
        <label className="space-y-1">
          <span className="text-slate-500">{t("From back")} ({t("m")})</span>
          <input type="number" step={0.1} value={o.z_m} onChange={(e) => onChange({ z_m: Number(e.target.value) })} className={field} />
        </label>
        <label className="space-y-1">
          <span className="text-slate-500">{t("Facing")}</span>
          <select value={Math.round(o.rotation_deg / 90) * 90 % 360} onChange={(e) => onChange({ rotation_deg: Number(e.target.value) })} className={field}>
            {[0, 90, 180, 270].map((d) => <option key={d} value={d}>{t(d === 0 ? "The camera" : d === 90 ? "Right" : d === 180 ? "The back wall" : "Left")}</option>)}
          </select>
        </label>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
        <label className="flex items-center gap-1.5">
          <Copy className="size-3.5 text-slate-500" aria-hidden />
          <span className="text-slate-500">{t("Identical to")}</span>
          <select value={o.same_as ?? ""} onChange={(e) => onChange({ same_as: e.target.value || null })} className={`${field} h-8 w-auto`}>
            <option value="">{t("None: its own model")}</option>
            {others.map((x) => <option key={x.id} value={x.id}>{x.name_en || x.id}</option>)}
          </select>
        </label>
        <select value={o.category} onChange={(e) => onChange({ category: e.target.value as SceneObject["category"] })} aria-label={t("Category")} className={`${field} h-8 w-auto`}>
          <option value="furniture">{t("Furniture")}</option>
          <option value="lighting">{t("Lighting")}</option>
          <option value="decor">{t("Decor")}</option>
        </select>
        <input dir="auto" value={o.kind} onChange={(e) => onChange({ kind: e.target.value })} placeholder={t("What it is (e.g. corner sofa)")} aria-label={t("What it is")} className={`${field} h-8 w-48`} />
      </div>
    </div>
  );
}

// ---------------- generation ----------------

function Progress({ job, collection, onJob, onCollection }: { job: RoomJob; collection: CollectionDetail; onJob: (j: RoomJob) => void; onCollection: (c: CollectionDetail) => void }) {
  const t = useT();
  const [placed, setPlaced] = useState<SceneItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const doneCount = job.items.filter((i) => i.status === "done").length;

  const reloadRoom = useCallback(() => {
    if (collection.plan_id) loadPlan(collection.plan_id).then((p) => setPlaced((p.items ?? []) as unknown as SceneItem[]), () => undefined);
  }, [collection.plan_id]);
  useEffect(reloadRoom, [reloadRoom, doneCount]);

  // While generating, the page moves the job on every few seconds (stopped when the page closes; resumed on return).
  // One call at a time: a generator that answers in one long request (Astra / Sol) is never asked again meanwhile.
  useEffect(() => {
    if (job.status !== "generating") return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => advanceJob(job.id).then((next) => live && onJob(next), (e: Error) => live && setError(e.message)).finally(() => { if (live) timer = setTimeout(tick, 4000); });
    timer = setTimeout(tick, 1500);
    return () => { live = false; clearTimeout(timer); };
  }, [job.id, job.status, onJob]);

  // Pieces still being made stand in the room as boxes at their estimated size and place.
  const items = useMemo(() => {
    const have = new Set(placed.map((p) => p.instanceId));
    const waiting = job.scene.objects.filter((o) => !have.has(`room-${o.id}`) && job.items.some((i) => i.object_ids.includes(o.id) && i.status !== "cancelled"))
      .map((o): SceneItem => ({ instanceId: `room-${o.id}`, modelId: "", title: o.name_en, glbUrl: "", width_m: o.width_m, height_m: o.height_m, depth_m: o.depth_m, x: o.x_m, y: 0, z: o.z_m, rotation_y: o.rotation_deg }));
    return [...placed, ...waiting];
  }, [placed, job]);

  const act = async (what: string, work: () => Promise<void>) => {
    setBusy(what);
    setError(null);
    try { await work(); } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  };
  const save = () => act("save", async () => {
    const c = await saveCollectionVersion(collection.id, collection.version_count);
    onCollection({ ...collection, ...c });
    setSaved(c.version_count);
  });

  return (
    <div className="mt-3 space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-brand-navy">{job.status === "generating" ? t("Making the furniture") : t("The furniture is ready")}</h1>
          <p className="mt-1 text-sm text-slate-500">{t("Each piece is made on its own and placed where the photo had it (estimated). Finished pieces appear in the room; the others are boxes for now.")}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {job.status === "generating" && (
            <button type="button" onClick={() => void act("cancel", async () => onJob(await cancelJob(job.id)))} disabled={busy !== null}
              className="inline-flex h-10 items-center gap-2 rounded-xl px-4 text-sm font-semibold text-red-700 ring-1 ring-red-200 hover:bg-red-50"><X className="size-4" aria-hidden />{t("Stop")}</button>
          )}
          {collection.plan_id && (
            <Link href={`/plan?plan=${collection.plan_id}&collection=${collection.id}`} className="inline-flex h-10 items-center rounded-xl px-4 text-sm font-semibold text-brand-navy ring-1 ring-slate-200 hover:bg-slate-50">{t("Edit in the room planner")}</Link>
          )}
          <button type="button" onClick={() => void save()} disabled={busy !== null || doneCount === 0}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-brand-amber px-4 text-sm font-semibold text-brand-navy hover:bg-[#e8952a] disabled:opacity-50">
            {busy === "save" && <Loader2 className="size-4 animate-spin" aria-hidden />}{t("Save to collection")}
          </button>
        </div>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-valuenow={job.progress} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full bg-brand-amber transition-all" style={{ width: `${job.progress}%` }} />
      </div>
      {saved && <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{t("Saved as version {n}", { n: saved })} · <Link href={`/collections/${collection.id}`} className="font-semibold underline">{t("View collection")}</Link></p>}
      {(error || job.error) && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{t(error ?? job.error!)}</p>}
      <div className="grid gap-5 lg:grid-cols-[1fr_22rem]">
        <div className="h-[56vh] min-h-[22rem]">
          <CollectionRoom geometry={{ rooms: [{ polygon: [[0, 0], [job.scene.width_m, 0], [job.scene.width_m, job.scene.depth_m], [0, job.scene.depth_m]] }] }} items={items} selected={null} onSelect={() => undefined} />
        </div>
        <ul className="space-y-2">
          {job.items.map((item) => {
            const o = job.scene.objects.find((x) => x.id === item.object_id);
            return (
              <li key={item.id} className="flex items-center gap-3 rounded-2xl bg-white p-3 ring-1 ring-slate-200">
                <div className="size-12 shrink-0 overflow-hidden rounded-lg bg-slate-50 ring-1 ring-slate-200">{o?.image_url && <img src={file(o.image_url)} alt="" className="size-full object-contain" />}</div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-brand-navy">{item.label}{item.object_ids.length > 1 ? ` × ${item.object_ids.length}` : ""}</p>
                  <p className="text-xs text-slate-500">
                    {o ? `${cm(o.width_m)} × ${cm(o.depth_m)} × ${cm(o.height_m)} ${t("cm")} · ${t("estimated")}` : ""}
                  </p>
                  {item.error && <p className="text-xs text-red-700">{t(item.error)}</p>}
                </div>
                {item.status === "done" ? <CheckCircle2 className="size-5 text-emerald-600" aria-label={t("Ready")} />
                  : item.status === "failed" || item.status === "cancelled" ? (
                    <button type="button" onClick={() => void act(item.id, async () => onJob(await retryJobItem(job.id, item.id)))} disabled={busy !== null}
                      className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-brand-navy ring-1 ring-slate-200 hover:bg-slate-50">
                      {busy === item.id ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" aria-hidden />}{t("Retry")}
                    </button>
                  ) : item.status === "queued" ? <span className="text-xs text-slate-500">{t("Waiting")}</span>
                  : <Loader2 className="size-5 animate-spin text-brand-amber" aria-label={t("Generating")} />}
                {item.status === "failed" && <CircleAlert className="size-4 text-red-600" aria-hidden />}
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
