"use client";

import { useT } from "@/lib/i18n";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AlertTriangle, Box as BoxIcon, CheckCircle2, ChevronDown, CircleAlert, Grid3x3, Image as ImageIcon, LayoutGrid, Loader2, RefreshCw, ScanSearch, Sparkles, Square, SquareDashed, Wand2, XCircle } from "lucide-react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import { ClampToEdgeWrapping, RepeatWrapping, SRGBColorSpace, TextureLoader, type Texture } from "three";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { apiFetch } from "@/lib/api";
import { uploadPublicFile } from "@/lib/vendor/storage";
import type { MaterialEdit } from "@/lib/vendor/parts";
import { anchorPattern } from "@/lib/vendor/tiling";
import { SizeSlider } from "./PartEditor";

type Quad = [number, number][];
type Mode = "tile" | "single" | "original";
type Method = "standard" | "ai";
type Kind = "auto" | "stripes" | "lattice" | "directional" | "uniform" | "irregular";
type Check = { id: string; status: "pass" | "warn" | "fail"; value: number | null; limit: string; critical: boolean; message: string };
type Size = { width_cm: number; height_cm: number; source: "ai" | "default"; confidence: number; cue: string; region_cm: [number, number] | null };

/** POST /api/textures/extract (backend app/api/textures.py). */
type Extracted = {
  method: Method;
  mode: "tile" | "single";
  color: string;
  normal: string | null;
  roughness: string | null;
  width: number;
  height: number;
  pattern: { kind: string; automatic: boolean; confidence: number; angle: number };
  checks: Check[];
  blocked: boolean;
  reasons: string[];
  quad: Quad;
  auto_quad: boolean;
  turn: number;
  design_angle: number;
  period: [number | null, number | null];
  repeats: [number, number];
  overlay: [number, number][][];
  rectified: string | null;
  stages: { id: string; title: string; image: string | null; metrics: Record<string, unknown> }[];
  size: Size;
  ai: { model: string; image_model: string | null; reconstructed: boolean; cached: boolean; notes: string[]; analysis: Record<string, unknown> | null } | null;
  ai_error: string | null;
};

const KINDS: [Kind, string][] = [
  ["auto", "Detect automatically"],
  ["stripes", "Stripes"],
  ["lattice", "2D pattern (checks, geometric, floral)"],
  ["uniform", "Plain (cloth, leather)"],
  ["directional", "Grain (wood, fibres)"],
  ["irregular", "Irregular (marble, stone)"],
];
const CHECK_LABEL: Record<string, string> = {
  pattern: "Pattern accuracy",
  geometry: "Geometric alignment",
  seams: "Seam visibility",
  colour: "Colour preservation",
  sharpness: "Sharpness",
  lighting: "Lighting uniformity",
  distortion: "Distortion",
  aspect: "Aspect ratio",
  ai_colour: "Colour against the photo",
  ai_agreement: "AI reading agrees",
};

async function asFile(dataUrl: string, name: string): Promise<File> {
  const blob = await (await fetch(dataUrl)).blob();
  return new File([blob], name, { type: blob.type || "image/jpeg" });
}


/** Applying an image to a part, kept simple: the image goes on the part straight away, a size slider sizes it on the
 * furniture live, and Apply keeps it. Repetition, orientation, proportions and mapping are handled automatically.
 * Cleaning the photo up (straightening, even light, a seamless repeat; optionally with AI) is a choice; without it the
 * image is used exactly as uploaded. Cropping, pattern type, rotation, AI and the quality checks are under Advanced
 * settings. Closing without applying puts the part's look back. */
export function TextureStudio({ file, mode: initialMode, onClose, onApply, onPreview, onEndPreview }: {
  file: File | null;
  mode: "tile" | "single";
  onClose: () => void;
  onApply: (edit: MaterialEdit) => void;
  /** Show this look on the part now (not recorded). */
  onPreview?: (edit: MaterialEdit) => void;
  /** Stop showing it: `putBack` restores the part's saved look (a cancel), otherwise the applied one stays. */
  onEndPreview?: (putBack: boolean) => void;
}) {
  const t = useT();
  const [mode, setMode] = useState<"tile" | "single">(initialMode);
  // A fabric photo becomes one seamless repeating tile (the extraction) unless the person turns it off.
  const [enhance, setEnhance] = useState(true);
  const [method, setMethod] = useState<Method>("standard");
  const [redraw, setRedraw] = useState(false);
  const [kind, setKind] = useState<Kind>("auto");
  const [direction, setDirection] = useState<"auto" | "vertical" | "horizontal">("auto");
  const [photo, setPhoto] = useState<{ url: string; w: number; h: number } | null>(null);
  const [quad, setQuad] = useState<Quad | null>(null);
  const [manual, setManual] = useState(false);
  const [repeat, setRepeat] = useState<[number, number, number, number] | null>(null);
  const [marking, setMarking] = useState(false);
  const [light, setLight] = useState(true);
  const [glare, setGlare] = useState(true);
  const [relief, setRelief] = useState(false); // a photo's relief is a guess: off unless asked for
  const [placement, setPlacement] = useState<"cover" | "contain">("cover");
  const [turns, setTurns] = useState(0); // quarter turns
  const [result, setResult] = useState<Extracted | null>(null);
  const [estimate, setEstimate] = useState<Size | null>(null);
  const [sizeCm, setSizeCm] = useState<number | null>(null); // null: the estimate's
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState<"extract" | "apply" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<string>("surface");
  const [zoom, setZoom] = useState(1);
  const [approved, setApproved] = useState(false);
  const run = useRef(0);
  const applied = useRef(false);

  // The photo: shown, and its real size estimated (the vision model, on the server); it goes on the part at once.
  useEffect(() => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    let live = true;
    const image = new Image();
    image.onload = () => live && setPhoto({ url, w: image.naturalWidth, h: image.naturalHeight });
    image.src = url;
    const body = new FormData();
    body.append("image", file);
    void apiFetch("/api/textures/size", { method: "POST", body }).then((r) => (r.ok ? r.json() : null)).then((size) => size && setEstimate(size as Size)).catch(() => undefined);
    return () => {
      live = false;
      URL.revokeObjectURL(url);
      if (!applied.current) onEndPreview?.(true); // closed without applying: the part as it was
    };
  }, [file]); // eslint-disable-line react-hooks/exhaustive-deps -- once per photo

  type Options = { mode: Mode; method: Method; redraw: boolean; kind: Kind; direction: string; quad: Quad | null; repeat: number[] | null; light: boolean; glare: boolean; relief: boolean };
  const extract = useCallback(async (o: Options) => {
    if (!file) return;
    const id = ++run.current;
    setBusy("extract");
    setError(null);
    try {
      const body = new FormData();
      body.append("image", file);
      body.append("mode", o.mode);
      body.append("method", o.method);
      body.append("redraw", String(o.method === "ai" && o.redraw));
      body.append("pattern", o.kind);
      body.append("direction", o.direction);
      if (o.quad) body.append("quad", JSON.stringify(o.quad));
      if (o.repeat) body.append("repeat", JSON.stringify(o.repeat));
      body.append("light", String(o.light));
      body.append("glare", String(o.glare));
      body.append("maps", String(o.relief));
      body.append("debug", "true");
      const response = await apiFetch("/api/textures/extract", { method: "POST", body });
      const json = await response.json().catch(() => ({}));
      if (id !== run.current) return;
      if (response.status === 401) throw new Error(t("Sign in to prepare a texture from your photo."));
      if (!response.ok) throw new Error(typeof json.detail === "string" ? t(json.detail) : t("The photo could not be processed. Try another photo."));
      const next = json as Extracted;
      setResult(next);
      setQuad(next.quad);
      setStale(false);
      setApproved(false);
    } catch (caught) {
      if (id === run.current) setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      if (id === run.current) setBusy(null);
    }
  }, [file, t]);
  const options = (patch: Partial<Options> = {}): Options => ({ mode, method, redraw, kind, direction, quad: manual ? quad : null, repeat, light, glare, relief, ...patch });
  // The tile is read out of the photo as soon as it is chosen (after this render, not inside it).
  useEffect(() => {
    if (!file || !enhance) return;
    let live = true;
    void Promise.resolve().then(() => (live ? extract(options()) : undefined));
    return () => {
      live = false;
    };
  }, [file]); // eslint-disable-line react-hooks/exhaustive-deps -- once per photo

  // What goes on the part: the image as uploaded, or the cleaned-up one.
  const cleaned = enhance && result ? result : null;
  const source = cleaned ? cleaned.color : photo?.url ?? null;
  const aspect = cleaned ? cleaned.height / cleaned.width : photo ? photo.h / photo.w : 1;
  const sizeEstimate = cleaned?.size ?? estimate;
  const cm = sizeCm ?? sizeEstimate?.width_cm ?? 30;
  const tile = mode === "tile";
  const designTurn = tile && cleaned?.design_angle ? (cleaned.design_angle * Math.PI) / 180 : 0;
  const rotation = designTurn + (turns * Math.PI) / 2;
  const look = (url: string): MaterialEdit => ({
    mapUrl: url, fit: tile ? "tile" : "stretch", seamless: true, tile: Math.max(0.005, cm / 100), placement: tile ? undefined : placement,
    tiling: tile ? "real" : undefined, align: tile ? "center" : undefined, rotation: tile && rotation ? rotation : undefined,
    color: "#ffffff", roughness: 0.85, metalness: 0, material: undefined, mapping: undefined, repeat: undefined, offset: undefined,
    normalUrl: undefined, roughnessUrl: undefined, origin: cleaned ? (cleaned.ai?.reconstructed ? "ai" : "extracted") : "original",
  });
  // Live on the part: every change of image, size, turn or use.
  useEffect(() => {
    if (source && !busy) onPreview?.(look(source));
  }, [source, cm, rotation, mode, placement, busy]); // eslint-disable-line react-hooks/exhaustive-deps

  const redrawn = Boolean(cleaned?.ai?.reconstructed);
  const needsApproval = Boolean(cleaned && (cleaned.blocked || redrawn));
  const blocked = busy !== null || !source || (enhance && (stale || !result)) || (needsApproval && !approved);

  const apply = async () => {
    setBusy("apply");
    setError(null);
    try {
      let edit: MaterialEdit;
      if (cleaned) {
        const stamp = Date.now();
        const [mapUrl, normalUrl, roughnessUrl] = await Promise.all([
          asFile(cleaned.color, `texture-${stamp}.jpg`).then((f) => uploadPublicFile("", f, "textures")),
          relief && cleaned.normal ? asFile(cleaned.normal, `texture-${stamp}-normal.jpg`).then((f) => uploadPublicFile("", f, "textures")) : undefined,
          relief && cleaned.roughness ? asFile(cleaned.roughness, `texture-${stamp}-roughness.jpg`).then((f) => uploadPublicFile("", f, "textures")) : undefined,
        ]);
        edit = { ...look(mapUrl), normalUrl, roughnessUrl };
      } else {
        edit = look(await uploadPublicFile("", file!, "textures"));
      }
      applied.current = true;
      onEndPreview?.(false);
      onApply(edit);
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(null);
    }
  };

  const changed = <V,>(set: (v: V) => void) => (v: V) => {
    set(v);
    setStale(true);
  };
  const stages = cleaned?.stages.filter((st) => st.image) ?? [];
  const stageImage = stages.find((st) => `stage:${st.id}` === view)?.image ?? null;
  const failed = cleaned?.checks.filter((c) => c.status === "fail" && c.critical) ?? [];

  return (
    // Not modal and off to the side: the part stays in view (and can be turned) while the slider sizes the image on it.
    <Dialog modal={false} open={Boolean(file)} onOpenChange={(open) => !open && busy !== "apply" && onClose()}>
      <DialogContent onInteractOutside={(e) => e.preventDefault()} className="flex max-h-[calc(100dvh-1rem)] w-full flex-col gap-0 overflow-hidden p-0 shadow-2xl sm:max-w-md max-lg:top-auto max-lg:bottom-0 max-lg:max-h-[58dvh] max-lg:max-w-full max-lg:translate-y-0 max-lg:rounded-b-none lg:top-20 lg:left-6 lg:max-h-[calc(100dvh-6rem)] lg:translate-x-0 lg:translate-y-0">
        <div className="border-b border-gray-200 px-4 py-3 pe-12">
          <DialogTitle className="text-lg font-bold text-brand-navy">{t("Apply your image")}</DialogTitle>
          <DialogDescription className="mt-0.5 text-[13px] text-gray-500">{t("It is shown on the part now. Size it, then apply.")}</DialogDescription>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
          {/* The image */}
          <div className="relative flex h-24 items-center sm:h-48 justify-center overflow-hidden rounded-xl border border-gray-200 bg-[#F7F8FA]">
            {source && (
              tile
                ? <div className="absolute inset-0" style={{ backgroundImage: `url(${source})`, backgroundSize: `${Math.max(16, Math.min(320, 4 * cm))}px ${Math.max(16, Math.min(320, 4 * cm)) * aspect}px`, backgroundRepeat: "repeat", backgroundPosition: "center" }} role="img" aria-label={t("Your image, repeated")} />
                // eslint-disable-next-line @next/next/no-img-element -- the user's own image or the cleaned-up one
                : <img src={source} alt="" className="max-h-full max-w-full object-contain" />
            )}
            {busy === "extract" && (
              <div className="absolute inset-0 flex items-center justify-center gap-2 bg-white/70 text-sm font-semibold text-brand-navy backdrop-blur-[1px]">
                <Loader2 className="size-4 animate-spin" aria-hidden /> {t("Cleaning up the photo…")}
              </div>
            )}
            {redrawn && <span className="absolute start-2 top-2 inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-semibold text-violet-800 ring-1 ring-violet-200"><Sparkles className="size-3" aria-hidden />{t("AI approximation")}</span>}
          </div>

          {/* Size, live on the part */}
          {tile ? (
            <SizeSlider cm={Math.round(cm * 10) / 10} onInput={(v) => setSizeCm(v)} onCommit={(v) => setSizeCm(v)}
              hint={sizeCm === null && sizeEstimate?.source === "ai" ? t("Estimated from your photo. Drag to change it; the part updates as you go.") : t("The part updates as you drag.")} />
          ) : (
            <div role="radiogroup" aria-label={t("Placement")} className="flex flex-wrap gap-3 text-xs text-gray-700">
              {([["cover", "Cover each face"], ["contain", "Show the whole picture"]] as const).map(([id, label]) => (
                <label key={id} className="flex items-center gap-1.5">
                  <input type="radio" name="placement" checked={placement === id} onChange={() => setPlacement(id)} className="accent-[#EA580C]" /> {t(label)}
                </label>
              ))}
            </div>
          )}

          {/* Optional clean-up */}
          <label className="flex items-start gap-2.5 rounded-xl border border-gray-200 p-3 text-[13px] text-gray-700">
            <input type="checkbox" checked={enhance} onChange={(e) => { setEnhance(e.target.checked); if (e.target.checked && !result) void extract(options()); }} className="mt-0.5 size-4 accent-[#EA580C]" />
            <span>
              <span className="block font-semibold text-gray-800">{t("Make a seamless tile from the photo")}</span>
              <span className="block text-[11px] leading-snug text-gray-500">{t("Finds the fabric's repeating pattern, straightens it and evens out the light, so it repeats without seams. Off: your photo is used exactly as it is.")}</span>
            </span>
          </label>
          {enhance && failed.length > 0 && <p className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-900">{t("The clean-up did not pass all its checks (see Advanced settings). Approve it there, or turn the clean-up off to use your image as it is.")}</p>}
          {cleaned?.ai_error && <p role="status" className="flex items-start gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900"><CircleAlert className="mt-px size-4 shrink-0" aria-hidden />{t(cleaned.ai_error)}</p>}

          {/* Advanced */}
          <details className="group rounded-xl border border-gray-200">
            <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2.5 text-[13px] font-semibold text-gray-700 [&::-webkit-details-marker]:hidden">
              {t("Advanced settings")}
              <ChevronDown className="size-4 transition group-open:rotate-180" aria-hidden />
            </summary>
            <div className="space-y-4 border-t border-gray-100 px-3 py-3">
              <div role="radiogroup" aria-label={t("How to use the image")} className="grid grid-cols-2 gap-2">
                {([["tile", Grid3x3, "Repeat pattern"], ["single", Square, "Single image"]] as const).map(([id, Icon, label]) => (
                  <button key={id} type="button" role="radio" aria-checked={mode === id} onClick={() => { setMode(id); if (enhance) { setStale(false); void extract(options({ mode: id })); } }} className={`flex items-center gap-2 rounded-lg border p-2 text-start text-[13px] font-semibold transition ${mode === id ? "border-brand-amber bg-brand-amber-soft/60 text-brand-navy ring-1 ring-brand-amber" : "border-gray-200 text-gray-600 hover:bg-gray-50"}`}>
                    <Icon className="size-4" aria-hidden /> {t(label)}
                  </button>
                ))}
              </div>
              {tile && (
                <div>
                  <p className="mb-1 text-xs font-semibold text-gray-700">{t("Turn the pattern")}</p>
                  <div role="radiogroup" className="inline-flex rounded-full bg-gray-100 p-0.5 text-[11px] font-semibold">
                    {[0, 1, 2, 3].map((q) => (
                      <button key={q} type="button" role="radio" aria-checked={turns === q} onClick={() => setTurns(q)} className={`rounded-full px-3 py-1 ${turns === q ? "bg-white text-brand-navy shadow-xs" : "text-gray-500"}`}>{q * 90}°</button>
                    ))}
                  </div>
                </div>
              )}
              {enhance && (
                <>
                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <p className="text-xs font-semibold text-gray-700">{t(marking ? "Mark one repeat" : "Crop and straighten")}</p>
                      <div className="flex gap-1">
                        {tile && result?.rectified && (
                          <button type="button" onClick={() => setMarking((v) => !v)} aria-pressed={marking} className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold ${marking ? "bg-brand-navy text-white" : "text-brand-navy hover:bg-gray-100"}`}>
                            <SquareDashed className="size-3.5" aria-hidden /> {t("Mark one repeat")}
                          </button>
                        )}
                        <button type="button" onClick={() => { setManual(false); setRepeat(null); setMarking(false); void extract(options({ quad: null, repeat: null })); }} className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold text-brand-navy hover:bg-gray-100">
                          <ScanSearch className="size-3.5" aria-hidden /> {t("Detect automatically")}
                        </button>
                      </div>
                    </div>
                    {marking && result?.rectified ? (
                      <RepeatMarker src={result.rectified} value={repeat} onChange={(r) => { setRepeat(r); setStale(true); }} />
                    ) : photo ? (
                      <QuadEditor photo={photo} quad={quad} overlay={tile ? result?.overlay ?? [] : []} editable onChange={(next) => { setQuad(next); setManual(true); setStale(true); }} />
                    ) : null}
                  </div>
                  {tile && (
                    <div className="grid gap-2 sm:grid-cols-2">
                      <label className="block text-xs text-gray-700">
                        <span className="font-semibold text-gray-800">{t("Pattern type")}</span>
                        <select value={kind} onChange={(e) => changed(setKind)(e.target.value as Kind)} className="mt-1 block h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-[13px]">
                          {KINDS.map(([id, label]) => <option key={id} value={id}>{t(label)}</option>)}
                        </select>
                      </label>
                      <label className="block text-xs text-gray-700">
                        <span className="font-semibold text-gray-800">{t("Pattern direction")}</span>
                        <select value={direction} onChange={(e) => changed(setDirection)(e.target.value as typeof direction)} className="mt-1 block h-9 w-full rounded-lg border border-gray-200 bg-white px-2 text-[13px]">
                          <option value="auto">{t("Detect automatically")}</option>
                          <option value="vertical">{t("Vertical")}</option>
                          <option value="horizontal">{t("Horizontal")}</option>
                        </select>
                      </label>
                    </div>
                  )}
                  <div className="space-y-1.5 text-[13px] text-gray-700">
                    <p className="text-xs font-semibold text-gray-700">{t("Clean-up")}</p>
                    <div role="radiogroup" aria-label={t("Extraction method")} className="inline-flex rounded-full bg-gray-100 p-0.5 text-xs font-semibold">
                      {([["standard", "Standard"], ["ai", "AI"]] as const).map(([id, label]) => (
                        <button key={id} type="button" role="radio" aria-checked={method === id} onClick={() => { setMethod(id); void extract(options({ method: id })); }} className={`inline-flex items-center gap-1 rounded-full px-3 py-1 ${method === id ? "bg-white text-brand-navy shadow-xs" : "text-gray-500"}`}>
                          {id === "ai" && <Sparkles className="size-3" aria-hidden />} {t(label)}
                        </button>
                      ))}
                    </div>
                    {method === "ai" && (
                      <label className="flex items-start gap-2 text-[11px] text-gray-600">
                        <input type="checkbox" checked={redraw} onChange={(e) => changed(setRedraw)(e.target.checked)} className="mt-0.5 size-3.5 accent-[#EA580C]" />
                        {t("Let the AI redraw the texture when the photo cannot be recovered (an approximation, marked as such).")}
                      </label>
                    )}
                    {([[light, setLight, "Even out shadows and lighting"], [glare, setGlare, "Remove small reflections"], [relief, setRelief, "Approximate surface relief from the photo (normal and roughness maps)"]] as const).map(([value, set, label]) => (
                      <label key={label} className="flex items-start gap-2">
                        <input type="checkbox" checked={value} onChange={(e) => changed(set)(e.target.checked)} className="mt-0.5 size-4 accent-[#EA580C]" />
                        {t(label)}
                      </label>
                    ))}
                    {stale && (
                      <button type="button" onClick={() => void extract(options())} disabled={busy !== null} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-navy px-3 text-xs font-semibold text-white disabled:opacity-50">
                        <RefreshCw className={`size-3.5 ${busy === "extract" ? "animate-spin" : ""}`} aria-hidden /> {t("Regenerate")}
                      </button>
                    )}
                  </div>
                  {result && (
                    <div>
                      <div role="tablist" className="mb-2 inline-flex flex-wrap rounded-full bg-gray-100 p-0.5 text-[11px] font-semibold">
                        {([["tile", "One tile", Square], ["grid", "3×3", Grid3x3], ["surface", "Surface", LayoutGrid], ["mesh", "3D", BoxIcon]] as const).filter(([id]) => tile || id === "tile" || id === "mesh").map(([id, label, Icon]) => (
                          <button key={id} type="button" role="tab" aria-selected={view === id} onClick={() => setView(id)} className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 ${view === id ? "bg-white text-brand-navy shadow-xs" : "text-gray-500"}`}>
                            <Icon className="size-3" aria-hidden /> {t(label)}
                          </button>
                        ))}
                      </div>
                      <Viewport view={!tile && (view === "grid" || view === "surface") ? "tile" : view} src={stageImage ?? result.color} stage={Boolean(stageImage)} aspect={result.height / result.width} size={{ ...(result.size ?? { source: "default", confidence: 0, cue: "", region_cm: null }), width_cm: cm, height_cm: cm * aspect } as Size} zoom={zoom} normal={relief ? result.normal : null} roughness={relief ? result.roughness : null} single={!tile} busy={busy === "extract"} stale={stale && !busy} rotation={rotation} />
                      {view === "surface" && tile && !stageImage && (
                        <label className="mt-2 flex items-center gap-2 text-[11px] text-gray-600">
                          {t("Zoom")}
                          <input type="range" min={0.25} max={4} step={0.05} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="flex-1 accent-[#EA580C]" />
                        </label>
                      )}
                      {stages.length > 0 && (
                        <div className="mt-2 flex gap-1.5 overflow-x-auto pb-1" aria-label={t("Processing stages")}>
                          {stages.map((st) => (
                            <button key={st.id} type="button" onClick={() => setView(view === `stage:${st.id}` ? "surface" : `stage:${st.id}`)} aria-pressed={view === `stage:${st.id}`} title={t(st.title)} className={`shrink-0 overflow-hidden rounded-lg border text-start ${view === `stage:${st.id}` ? "border-brand-amber ring-1 ring-brand-amber" : "border-gray-200"}`}>
                              {/* eslint-disable-next-line @next/next/no-img-element -- a stage picture from the extraction */}
                              <img src={st.image!} alt="" className="h-12 w-16 bg-gray-50 object-cover" />
                              <span className="block max-w-16 truncate px-1 py-0.5 text-[10px] text-gray-600">{t(st.title)}</span>
                            </button>
                          ))}
                        </div>
                      )}
                      <h3 className="mb-1.5 mt-3 text-xs font-semibold text-gray-800">{t("Quality checks")}</h3>
                      <ul className="space-y-1">
                        {result.checks.map((c) => (
                          <li key={c.id} className="flex items-start gap-2 text-xs">
                            {c.status === "pass" ? <CheckCircle2 className="mt-px size-4 shrink-0 text-emerald-600" aria-hidden /> : c.status === "warn" ? <AlertTriangle className="mt-px size-4 shrink-0 text-amber-600" aria-hidden /> : <XCircle className="mt-px size-4 shrink-0 text-rose-600" aria-hidden />}
                            <span className="min-w-0"><span className="font-semibold text-gray-800">{t(CHECK_LABEL[c.id] ?? c.id)}</span><span className="text-gray-600"> · {t(c.message.replace(/ \(.*\)$/, ""))}</span></span>
                          </li>
                        ))}
                      </ul>
                      {needsApproval && (
                        <label className="mt-2 flex items-start gap-2 text-xs font-medium text-gray-700">
                          <input type="checkbox" checked={approved} onChange={(e) => setApproved(e.target.checked)} className="mt-0.5 size-4 accent-[#EA580C]" />
                          {t(redrawn ? "I reviewed this AI approximation and want to use it." : "I reviewed this result and want to use it anyway.")}
                        </label>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </details>
          {error && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-800">{error}</p>}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-gray-200 bg-gray-50 px-4 py-3">
          <button type="button" onClick={onClose} disabled={busy === "apply"} className="h-10 rounded-xl px-4 text-sm font-semibold text-gray-600 hover:bg-gray-100">{t("Cancel")}</button>
          <button type="button" onClick={() => void apply()} disabled={blocked} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[#F59E0B] px-5 text-sm font-bold text-white shadow-[0_6px_16px_-4px_rgba(245,158,11,0.55)] transition hover:bg-[#EA580C] disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none">
            {busy === "apply" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Wand2 className="size-4" aria-hidden />} {t("Apply")}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** A fixed, responsive preview. The tile keeps its proportions in every view: a narrow stripe repeat is shown as a
 * whole surface, never squeezed into a strip. */
function Viewport({ view, src, stage, aspect, size, zoom, normal, roughness, single, busy, stale, rotation }: {
  view: string;
  src: string | null;
  stage: boolean;
  aspect: number;
  size: Size | null;
  zoom: number;
  normal: string | null;
  roughness: string | null;
  single: boolean;
  busy: boolean;
  stale: boolean;
  rotation: number;
}) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const [dims, setDims] = useState({ w: 480, h: 320 });
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setDims({ w: entry.contentRect.width, h: entry.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Surface at real scale: the viewport is 120 cm across at 100% zoom.
  const pxPerCm = dims.w / (120 / zoom);
  const tileW = size ? Math.max(4, size.width_cm * pxPerCm) : dims.w / 4;
  const scaleBar = [1, 2, 5, 10, 20, 50, 100].find((v) => v * pxPerCm >= 48) ?? 100;
  // 3×3: the largest grid that fits, at the tile's proportions.
  const cell = Math.min(dims.w / 3, dims.h / (3 * aspect));
  return (
    <div ref={box} className="relative h-[16rem] w-full overflow-hidden rounded-xl border border-gray-200 bg-[#F7F8FA] sm:h-[20rem]">
      {src && (stage || view === "tile") && (
        // eslint-disable-next-line @next/next/no-img-element -- a data: URL from the extraction, or the user's image
        <img src={src} alt="" className="absolute inset-0 m-auto max-h-full max-w-full object-contain" />
      )}
      {src && !stage && view === "grid" && (
        <div className="absolute inset-0 m-auto" style={{ width: cell * 3, height: cell * 3 * aspect, backgroundImage: `url(${src})`, backgroundSize: `${cell}px ${cell * aspect}px`, backgroundRepeat: "repeat" }} role="img" aria-label={t("3×3")} />
      )}
      {src && !stage && view === "surface" && (
        <>
          <div className="absolute inset-0" style={{ backgroundImage: `url(${src})`, backgroundSize: `${tileW}px ${tileW * aspect}px`, backgroundRepeat: "repeat" }} role="img" aria-label={t("Surface")} />
          {size && (
            <div className="absolute bottom-2 start-2 rounded bg-white/90 px-1.5 py-1 text-[10px] font-semibold text-gray-700 shadow-xs">
              <div className="mb-0.5 h-1 bg-gray-800" style={{ width: scaleBar * pxPerCm }} />
              <bdi>{scaleBar} {t("cm")}</bdi>
            </div>
          )}
        </>
      )}
      {src && !stage && view === "mesh" && <MeshPreview src={src} normal={normal} roughness={roughness} tileCm={size ? [size.width_cm, size.height_cm] : [30, 30 * aspect]} single={single} rotation={rotation} />}
      {busy && (
        <div className="absolute inset-0 flex items-center justify-center gap-2 bg-white/70 text-sm font-semibold text-brand-navy backdrop-blur-[1px]">
          <Loader2 className="size-4 animate-spin" aria-hidden /> {t("Reading the material…")}
        </div>
      )}
      {stale && src && (
        <div className="absolute inset-x-0 bottom-0 bg-brand-navy/85 px-3 py-1.5 text-center text-[11px] font-semibold text-white">{t("Settings changed: regenerate to update the preview.")}</div>
      )}
      {!src && !busy && <ImageIcon className="absolute inset-0 m-auto size-8 text-gray-300" aria-hidden />}
    </div>
  );
}

/** A 50 cm cube wearing the texture at its real size (or the picture once per face), to judge it on a mesh. */
function MeshPreview({ src, normal, roughness, tileCm, single, rotation }: { src: string; normal: string | null; roughness: string | null; tileCm: [number, number]; single: boolean; rotation: number }) {
  const [maps, setMaps] = useState<{ map: Texture; normalMap: Texture | null; roughnessMap: Texture | null } | null>(null);
  const [tw, th] = tileCm;
  useEffect(() => {
    let live = true;
    const loader = new TextureLoader();
    const load = (url: string | null, color: boolean) => (url ? loader.loadAsync(url).then((tex) => {
      tex.wrapS = tex.wrapT = single ? ClampToEdgeWrapping : RepeatWrapping;
      if (!single) {
        // Laid exactly as on the part (lib/vendor/tiling anchorPattern): whole repeats, centred, at the pattern's angle.
        const laid = anchorPattern([0, 1, 0, 1], [50 / tw, 50 / th], rotation, "complete", "center");
        tex.repeat.set(laid.repeat[0], laid.repeat[1]);
        tex.offset.set(laid.offset[0], laid.offset[1]);
        tex.rotation = rotation;
        tex.center.set(0, 0);
      }
      if (color) tex.colorSpace = SRGBColorSpace;
      tex.anisotropy = 8;
      return tex;
    }) : Promise.resolve(null));
    void Promise.all([load(src, true), load(normal, false), load(roughness, false)]).then(([map, normalMap, roughnessMap]) => {
      if (live && map) setMaps({ map, normalMap, roughnessMap });
    });
    return () => {
      live = false;
    };
  }, [src, normal, roughness, tw, th, single, rotation]);
  return (
    <Canvas camera={{ position: [0.62, 0.48, 0.72], fov: 40 }} dpr={[1, 2]} style={{ position: "absolute", inset: 0 }}>
      <ambientLight intensity={0.55} />
      <directionalLight position={[1, 2, 1.5]} intensity={1.6} />
      <directionalLight position={[-1.5, 0.5, -1]} intensity={0.4} />
      {maps && (
        <mesh>
          <boxGeometry args={[0.5, 0.5, 0.5]} />
          <meshStandardMaterial map={maps.map} normalMap={maps.normalMap ?? undefined} roughnessMap={maps.roughnessMap ?? undefined} roughness={0.85} metalness={0} />
        </mesh>
      )}
      <OrbitControls enablePan={false} minDistance={0.6} maxDistance={2.5} />
    </Canvas>
  );
}

/** The photo with the region as four draggable corners (pointer and arrow keys), and the lines the extraction
 * tracked (stripes, repeat rows) drawn over it. Corners are 0..1 of the photo. */
function QuadEditor({ photo, quad, overlay, editable, onChange }: { photo: { url: string; w: number; h: number }; quad: Quad | null; overlay: [number, number][][]; editable: boolean; onChange: (quad: Quad) => void }) {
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
  const tall = photo.h / photo.w > 0.75;
  return (
    <div className="flex h-[16rem] items-center justify-center rounded-xl bg-gray-50 p-3 sm:h-[20rem]">
      <div
        ref={box}
        dir="ltr"
        // Not overflow-hidden: corners on the photo's edges stay grabbable (the padding leaves room for them).
        className="relative max-h-full max-w-full touch-none select-none rounded-lg bg-gray-900"
        style={{ aspectRatio: `${photo.w} / ${photo.h}`, height: tall ? "100%" : undefined, width: tall ? undefined : "100%" }}
        onPointerMove={(event) => drag !== null && move(drag, ...at(event))}
        onPointerUp={() => setDrag(null)}
        onPointerCancel={() => setDrag(null)}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- the user's own photo (object URL) */}
        <img src={photo.url} alt="" draggable={false} className="absolute inset-0 size-full rounded-lg" />
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-hidden rounded-lg" aria-hidden>
          {editable && (
            <>
              <defs>
                <mask id="texture-region">
                  <rect width="100" height="100" fill="white" />
                  <polygon points={points} fill="black" />
                </mask>
              </defs>
              <rect width="100" height="100" fill="rgba(15,23,42,0.5)" mask="url(#texture-region)" />
            </>
          )}
          {overlay.map((line, i) => (
            <polyline key={i} points={line.map(([x, y]) => `${x * 100},${y * 100}`).join(" ")} fill="none" stroke="#38BDF8" strokeOpacity={0.9} vectorEffect="non-scaling-stroke" style={{ strokeWidth: 1.5 }} />
          ))}
          {editable && <polygon points={points} fill="none" stroke="#F59E0B" vectorEffect="non-scaling-stroke" style={{ strokeWidth: 2 }} />}
        </svg>
        {editable && corners.map(([x, y], i) => (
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
    </div>
  );
}

/** The straightened photo with a box the person drags around exactly one repeat ([x, y, w, h], 0..1). */
function RepeatMarker({ src, value, onChange }: { src: string; value: [number, number, number, number] | null; onChange: (rect: [number, number, number, number]) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [from, setFrom] = useState<[number, number] | null>(null);
  const [draft, setDraft] = useState<[number, number, number, number] | null>(null);
  const [ratio, setRatio] = useState(0.75);
  const at = (event: React.PointerEvent): [number, number] => {
    const rect = box.current!.getBoundingClientRect();
    return [Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)), Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height))];
  };
  const shown = draft ?? value;
  return (
    <div className="flex h-[16rem] items-center justify-center rounded-xl bg-gray-50 p-3 sm:h-[20rem]">
      <div
        ref={box}
        dir="ltr"
        className="relative max-h-full max-w-full cursor-crosshair touch-none select-none overflow-hidden rounded-lg"
        style={{ aspectRatio: `${1 / ratio}`, height: ratio > 0.75 ? "100%" : undefined, width: ratio > 0.75 ? undefined : "100%" }}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          const p = at(event);
          setFrom(p);
          setDraft([p[0], p[1], 0, 0]);
        }}
        onPointerMove={(event) => {
          if (!from) return;
          const p = at(event);
          setDraft([Math.min(from[0], p[0]), Math.min(from[1], p[1]), Math.abs(p[0] - from[0]), Math.abs(p[1] - from[1])]);
        }}
        onPointerUp={() => {
          if (draft && draft[2] > 0.02 && draft[3] > 0.02) onChange(draft);
          setFrom(null);
          setDraft(null);
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- the straightened photo from the extraction */}
        <img src={src} alt="" draggable={false} onLoad={(e) => setRatio(e.currentTarget.naturalHeight / e.currentTarget.naturalWidth)} className="absolute inset-0 size-full" />
        {shown && (
          <div className="absolute border-2 border-[#F59E0B] bg-[#F59E0B]/15 shadow-[0_0_0_9999px_rgba(15,23,42,0.45)]" style={{ left: `${shown[0] * 100}%`, top: `${shown[1] * 100}%`, width: `${shown[2] * 100}%`, height: `${shown[3] * 100}%` }} />
        )}
      </div>
    </div>
  );
}
