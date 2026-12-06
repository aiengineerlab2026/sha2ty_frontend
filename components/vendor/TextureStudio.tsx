"use client";

import { useT } from "@/lib/i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Grid3x3, Image as ImageIcon, Loader2, RefreshCw, ScanSearch, Wand2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { apiFetch } from "@/lib/api";
import { uploadPublicFile } from "@/lib/vendor/storage";
import type { MaterialEdit } from "@/lib/vendor/parts";

type Quad = [number, number][];
type Mode = "tile" | "single";

/** POST /api/textures/extract (backend app/api/textures.py). */
type Extracted = {
  color: string;
  normal: string | null;
  roughness: string | null;
  width: number;
  height: number;
  confidence: number;
  needs_review: boolean;
  reasons: string[];
  quad: Quad;
  auto_quad: boolean;
  tilt: number;
  period: [number | null, number | null];
  repeats: [number, number];
};

const DEFAULT_TILE_CM = 30;

async function asFile(dataUrl: string, name: string): Promise<File> {
  const blob = await (await fetch(dataUrl)).blob();
  return new File([blob], name, { type: blob.type || "image/jpeg" });
}

/** The material read out of a photo before it goes on the part: the photo with the region used (four corners the user
 * can drag: they also straighten a photo taken at an angle), the processed texture (one tile, or the tile repeated
 * 3×3 so a seam would show), how sure the extraction is, and the tile's real size. Nothing is applied until "Apply";
 * a low-confidence result asks for the corners first. */
export function TextureStudio({ file, mode: initialMode, onClose, onApply }: {
  file: File | null;
  mode: Mode;
  onClose: () => void;
  onApply: (edit: MaterialEdit) => void;
}) {
  const t = useT();
  const [mode, setMode] = useState<Mode>(initialMode);
  const [photo, setPhoto] = useState<{ url: string; w: number; h: number } | null>(null);
  const [quad, setQuad] = useState<Quad | null>(null);
  const [manual, setManual] = useState(false);
  const [light, setLight] = useState(true);
  const [glare, setGlare] = useState(true);
  const [relief, setRelief] = useState(true);
  const [result, setResult] = useState<Extracted | null>(null);
  const [stale, setStale] = useState(false);
  // Busy from the start: the photo is read as soon as the studio opens.
  const [busy, setBusy] = useState<"extract" | "apply" | null>(file ? "extract" : null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<"repeat" | "one">("repeat");
  const [tileCm, setTileCm] = useState(DEFAULT_TILE_CM);
  const run = useRef(0);

  const extract = useCallback(async (opts: { mode: Mode; quad: Quad | null; light: boolean; glare: boolean; relief: boolean }) => {
    if (!file) return;
    const id = ++run.current;
    const body = new FormData();
    body.append("image", file);
    body.append("mode", opts.mode);
    if (opts.quad) body.append("quad", JSON.stringify(opts.quad));
    body.append("light", String(opts.light));
    body.append("glare", String(opts.glare));
    body.append("maps", String(opts.relief));
    try {
      const response = await apiFetch("/api/textures/extract", { method: "POST", body });
      const json = await response.json().catch(() => ({}));
      if (id !== run.current) return; // a newer request replaced this one
      if (response.status === 401) throw new Error(t("Sign in to prepare a texture from your photo."));
      if (!response.ok) throw new Error(typeof json.detail === "string" ? t(json.detail) : t("The photo could not be processed. Try another photo."));
      const next = json as Extracted;
      setResult(next);
      setQuad(next.quad);
      setStale(false);
    } catch (caught) {
      if (id === run.current) setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      if (id === run.current) setBusy(null);
    }
  }, [file, t]);

  // The photo (the parent mounts a fresh studio per photo): show it, and read it with the automatic region.
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => setPhoto({ url, w: image.naturalWidth, h: image.naturalHeight });
    image.src = url;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the request's answer arrives later (after awaits)
    void extract({ mode: initialMode, quad: null, light: true, glare: true, relief: true });
    return () => URL.revokeObjectURL(url);
  }, [file]); // eslint-disable-line react-hooks/exhaustive-deps -- once per photo; option changes ask for Regenerate

  const start = (opts: Parameters<typeof extract>[0]) => {
    setBusy("extract");
    setError(null);
    void extract(opts);
  };
  const regenerate = () => start({ mode, quad: manual ? quad : null, light, glare, relief });
  const changed = <V,>(set: (v: V) => void) => (v: V) => {
    set(v);
    setStale(true);
  };
  const autoRegion = () => {
    setManual(false);
    start({ mode, quad: null, light, glare, relief });
  };

  const apply = async () => {
    if (!result) return;
    setBusy("apply");
    setError(null);
    try {
      const stamp = Date.now();
      const [mapUrl, normalUrl, roughnessUrl] = await Promise.all([
        asFile(result.color, `texture-${stamp}.jpg`).then((f) => uploadPublicFile("", f, "textures")),
        result.normal ? asFile(result.normal, `texture-${stamp}-normal.jpg`).then((f) => uploadPublicFile("", f, "textures")) : undefined,
        result.roughness ? asFile(result.roughness, `texture-${stamp}-roughness.jpg`).then((f) => uploadPublicFile("", f, "textures")) : undefined,
      ]);
      onApply({
        mapUrl,
        normalUrl,
        roughnessUrl,
        seamless: mode === "tile",
        fit: mode === "tile" ? "tile" : "stretch",
        tile: Math.max(1, tileCm) / 100,
        color: "#ffffff",
        roughness: 0.85,
        metalness: 0,
        material: undefined,
        mapping: undefined,
        repeat: undefined,
        rotation: undefined,
        offset: undefined,
      });
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(null);
    }
  };

  const level = !result ? null : result.confidence >= 0.8 ? "high" : result.confidence >= 0.6 ? "medium" : "low";
  // A doubtful automatic result is not applied: the user marks the material first (then it is their call).
  const blocked = !result || stale || busy !== null || (result.needs_review && !manual);
  const aspect = result ? result.height / result.width : 1;

  return (
    <Dialog open={Boolean(file)} onOpenChange={(open) => !open && busy !== "apply" && onClose()}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl">
        <div className="border-b border-gray-200 px-5 py-4 pe-12">
          <DialogTitle className="text-lg font-bold text-brand-navy">{t("Prepare your texture")}</DialogTitle>
          <DialogDescription className="mt-0.5 text-[13px] text-gray-500">
            {t("The material is read from your photo: straightened, evenly lit and, for a pattern, cut to one seamless repeat.")}
          </DialogDescription>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {/* Mode */}
          <div role="radiogroup" aria-label={t("How to use the image")} className="mb-4 grid grid-cols-2 gap-2 sm:max-w-md">
            {([["tile", Grid3x3, "Tile pattern", "Find the repeat and make it seamless."], ["single", ImageIcon, "Single image", "The whole picture once, at its own proportions."]] as const).map(([id, Icon, label, hint]) => (
              <button key={id} type="button" role="radio" aria-checked={mode === id} onClick={() => changed(setMode)(id)} className={`flex items-start gap-2 rounded-xl border p-2.5 text-start transition ${mode === id ? "border-brand-amber bg-brand-amber-soft/60 ring-1 ring-brand-amber" : "border-gray-200 hover:bg-gray-50"}`}>
                <Icon className={`mt-0.5 size-4 shrink-0 ${mode === id ? "text-[#EA580C]" : "text-gray-400"}`} aria-hidden />
                <span className="min-w-0">
                  <span className="block text-[13px] font-semibold text-brand-navy">{t(label)}</span>
                  <span className="block text-[11px] leading-snug text-gray-500">{t(hint)}</span>
                </span>
              </button>
            ))}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {/* Original + region */}
            <section className="min-w-0">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-[13px] font-semibold text-gray-800">{t("Original photo")}</h3>
                <button type="button" onClick={autoRegion} disabled={busy !== null} className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold text-brand-navy hover:bg-gray-100 disabled:opacity-50">
                  <ScanSearch className="size-3.5" aria-hidden /> {t("Detect automatically")}
                </button>
              </div>
              {photo ? (
                <QuadEditor photo={photo} quad={quad} onChange={(next) => { setQuad(next); setManual(true); setStale(true); }} />
              ) : (
                <div className="aspect-4/3 animate-pulse rounded-xl bg-gray-100" />
              )}
              <p className="mt-2 text-[11px] leading-snug text-gray-500">{t("Drag the four corners onto the material's corners (or a flat, evenly lit part of it). This also straightens a photo taken at an angle.")}</p>
            </section>

            {/* Processed */}
            <section className="min-w-0">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-[13px] font-semibold text-gray-800">{t("Processed texture")}</h3>
                {mode === "tile" && (
                  <div role="tablist" className="inline-flex rounded-full bg-gray-100 p-0.5 text-[11px] font-semibold">
                    {(["repeat", "one"] as const).map((v) => (
                      <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => setView(v)} className={`rounded-full px-2.5 py-1 ${view === v ? "bg-white text-brand-navy shadow-xs" : "text-gray-500"}`}>
                        {t(v === "repeat" ? "Repeated 3×3" : "One tile")}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <div className="relative overflow-hidden rounded-xl border border-gray-200 bg-[#F7F8FA]">
                {result ? (
                  mode === "tile" && view === "repeat" ? (
                    <div className="mx-auto" style={{ aspectRatio: `${1 / aspect}`, width: `min(100%, ${22 / aspect}rem)`, backgroundImage: `url(${result.color})`, backgroundSize: "33.3333% 33.3333%", backgroundRepeat: "repeat" }} role="img" aria-label={t("Repeated 3×3")} />
                  ) : (
                    // eslint-disable-next-line @next/next/no-img-element -- a data: URL from the extraction
                    <img src={result.color} alt="" className="mx-auto max-h-[22rem] w-auto object-contain" />
                  )
                ) : (
                  <div className="aspect-4/3" />
                )}
                {busy === "extract" && (
                  <div className="absolute inset-0 flex items-center justify-center gap-2 bg-white/70 text-sm font-semibold text-brand-navy backdrop-blur-[1px]">
                    <Loader2 className="size-4 animate-spin" aria-hidden /> {t("Reading the material…")}
                  </div>
                )}
                {stale && result && busy !== "extract" && (
                  <div className="absolute inset-x-0 bottom-0 bg-brand-navy/85 px-3 py-1.5 text-center text-[11px] font-semibold text-white">{t("Settings changed: regenerate to update the preview.")}</div>
                )}
              </div>
              {result && (
                <div className={`mt-2 rounded-xl border p-2.5 text-xs ${level === "high" ? "border-emerald-200 bg-emerald-50 text-emerald-900" : level === "medium" ? "border-amber-200 bg-amber-50 text-amber-900" : "border-rose-200 bg-rose-50 text-rose-900"}`}>
                  <p className="flex items-center gap-1.5 font-semibold">
                    {level === "high" ? <CheckCircle2 className="size-4" aria-hidden /> : <AlertTriangle className="size-4" aria-hidden />}
                    {t(level === "high" ? "Extraction confidence: high" : level === "medium" ? "Extraction confidence: medium" : "Extraction confidence: low")}
                    <span className="tabular-nums opacity-70">{Math.round(result.confidence * 100)}%</span>
                  </p>
                  {result.reasons.length > 0 && (
                    <ul className="mt-1 list-disc space-y-0.5 ps-5">
                      {result.reasons.map((reason) => <li key={reason}>{t(reason)}</li>)}
                    </ul>
                  )}
                  {result.needs_review && !manual && <p className="mt-1 font-semibold">{t("Adjust the corners on the photo, then regenerate.")}</p>}
                  {mode === "tile" && (result.period[0] || result.period[1]) && (
                    <p className="mt-1 opacity-80">{t("Repeat found in the photo: {n} times combined.", { n: String(result.repeats[0] * result.repeats[1]) })}</p>
                  )}
                </div>
              )}
            </section>
          </div>

          {/* Options and size */}
          <div className="mt-4 grid gap-3 border-t border-gray-100 pt-4 sm:grid-cols-2">
            <fieldset className="space-y-1.5 text-[13px] text-gray-700">
              <legend className="mb-1 text-[13px] font-semibold text-gray-800">{t("Corrections")}</legend>
              {([[light, setLight, "Even out shadows and lighting"], [glare, setGlare, "Remove small reflections"], [relief, setRelief, "Surface relief (normal and roughness maps)"]] as const).map(([value, set, label]) => (
                <label key={label} className="flex items-center gap-2">
                  <input type="checkbox" checked={value} onChange={(e) => changed(set)(e.target.checked)} className="size-4 accent-[#EA580C]" />
                  {t(label)}
                </label>
              ))}
            </fieldset>
            {mode === "tile" ? (
              <label className="block text-[13px] text-gray-700">
                <span className="font-semibold text-gray-800">{t("Tile width (cm)")}</span>
                <input type="number" min={1} max={500} step={1} value={tileCm} onChange={(e) => setTileCm(Number(e.target.value) || DEFAULT_TILE_CM)} className="mt-1 block h-10 w-full rounded-lg border border-gray-200 px-3 text-sm" />
                <span className="mt-1 block text-[11px] text-gray-500">
                  {t("Measure one repeat on the real material.")}
                  {result && ` ${t("Height: {cm} cm", { cm: String(Math.round(tileCm * aspect * 10) / 10) })}`}
                </span>
              </label>
            ) : (
              <p className="text-[11px] leading-snug text-gray-500">{t("The picture covers each face of the part at its own proportions; nothing is stretched.")}</p>
            )}
          </div>
          {error && <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-800">{error}</p>}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-gray-200 bg-gray-50 px-5 py-3">
          <button type="button" onClick={onClose} disabled={busy === "apply"} className="h-10 rounded-xl px-4 text-sm font-semibold text-gray-600 hover:bg-gray-100">{t("Cancel")}</button>
          <button type="button" onClick={regenerate} disabled={busy !== null || !file} className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-4 text-sm font-semibold transition disabled:opacity-50 ${stale ? "border-brand-navy bg-brand-navy text-white" : "border-gray-300 bg-white text-brand-navy hover:bg-gray-50"}`}>
            <RefreshCw className={`size-4 ${busy === "extract" ? "animate-spin" : ""}`} aria-hidden /> {t("Regenerate")}
          </button>
          <button type="button" onClick={() => void apply()} disabled={blocked} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#F59E0B] px-5 text-sm font-bold text-white shadow-[0_6px_16px_-4px_rgba(245,158,11,0.55)] transition hover:bg-[#EA580C] disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none">
            {busy === "apply" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Wand2 className="size-4" aria-hidden />} {t("Apply to part")}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** The photo with the region as four draggable corners (pointer and arrow keys). Corners are 0..1 of the photo. */
function QuadEditor({ photo, quad, onChange }: { photo: { url: string; w: number; h: number }; quad: Quad | null; onChange: (quad: Quad) => void }) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const corners: Quad = quad ?? [[0, 0], [1, 0], [1, 1], [0, 1]];
  const names = ["Top-left corner", "Top-right corner", "Bottom-right corner", "Bottom-left corner"];
  const move = (i: number, x: number, y: number) => {
    const next = corners.map((p) => [...p]) as Quad;
    next[i] = [Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y))];
    onChange(next);
  };
  const at = (event: React.PointerEvent) => {
    const rect = box.current!.getBoundingClientRect();
    return [(event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height] as const;
  };
  const points = corners.map(([x, y]) => `${x * 100},${y * 100}`).join(" ");
  return (
    <div
      ref={box}
      dir="ltr"
      // Not overflow-hidden: corners on the photo's edges stay grabbable (the dialog's padding leaves room for them).
      className="relative mx-auto touch-none select-none rounded-xl bg-gray-900"
      // As wide as the column, but never taller than 22rem: the box keeps the photo's proportions either way.
      style={{ aspectRatio: `${photo.w} / ${photo.h}`, width: `min(100%, ${(22 * photo.w) / photo.h}rem)` }}
      onPointerMove={(event) => drag !== null && move(drag, ...at(event))}
      onPointerUp={() => setDrag(null)}
      onPointerCancel={() => setDrag(null)}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- the user's own photo (object URL) */}
      <img src={photo.url} alt="" draggable={false} className="absolute inset-0 size-full rounded-xl" />
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-hidden rounded-xl" aria-hidden>
        <defs>
          <mask id="texture-region">
            <rect width="100" height="100" fill="white" />
            <polygon points={points} fill="black" />
          </mask>
        </defs>
        <rect width="100" height="100" fill="rgba(15,23,42,0.55)" mask="url(#texture-region)" />
        <polygon points={points} fill="none" stroke="#F59E0B" strokeWidth="0.6" vectorEffect="non-scaling-stroke" style={{ strokeWidth: 2 }} />
      </svg>
      {corners.map(([x, y], i) => (
        <button
          key={i}
          type="button"
          aria-label={t(names[i])}
          onPointerDown={(event) => {
            event.currentTarget.parentElement?.setPointerCapture(event.pointerId);
            setDrag(i);
          }}
          onKeyDown={(event) => {
            const step = event.shiftKey ? 0.05 : 0.01;
            const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
            if (!d) return;
            event.preventDefault();
            move(i, x + d[0], y + d[1]);
          }}
          className={`absolute size-6 -translate-x-1/2 -translate-y-1/2 cursor-grab rounded-full border-2 border-white bg-[#F59E0B] shadow-md outline-none ring-[#F59E0B]/40 focus-visible:ring-4 ${drag === i ? "scale-125 cursor-grabbing" : ""}`}
          style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
        />
      ))}
    </div>
  );
}
