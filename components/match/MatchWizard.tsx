"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Armchair, ArrowLeft, ArrowRight, Images, ImagePlus, LoaderCircle, Minus, PackageCheck, Plus, Search, ShoppingCart, Wand2 } from "lucide-react";
import { useCart } from "@/lib/cart";
import { customisedModels } from "@/lib/designs/api";
import { fetchCatalog } from "@/lib/plan/api";
import { supabase, supabaseConfigured } from "@/lib/supabase/client";
import { fetchOrders } from "@/lib/orders";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { authSession } from "@/lib/auth/client";
import { useLocale, useT } from "@/lib/i18n";
import { requestMatch } from "@/lib/match/api";
import { stepsFor, type MatchPosition, type MatchType, type MatchVariation, type Unit } from "@/lib/match/match";
import type { CatalogModel } from "@/lib/plan/types";
import { fetchGenerationQuota, generateFromPhoto, type GenerateProgress } from "@/lib/vendor/generate";
import { uploadPublicFile } from "@/lib/vendor/storage";
import { MatchResults } from "./MatchResults";

const MAX_BYTES = 15 * 1024 * 1024;
const ACCEPT = ["image/jpeg", "image/png", "image/webp"];

const TYPES: { id: MatchType; icon: typeof Armchair }[] = [{ id: "furniture", icon: Armchair }];

/** Cart / bought line kinds that can be matched, and the match type each becomes. */
const PICKABLE = { model: "furniture", design: "furniture", user_model: "furniture", carpet: "carpet", wall: "wall_paint" } as const;
type Pick = { kind: keyof typeof PICKABLE; id: string; name: string; bought: boolean; image?: string | null };

const POSITIONS: { id: MatchPosition; label: string }[] = [
  { id: "front", label: "Front" },
  { id: "left", label: "Left" },
  { id: "right", label: "Right" },
  { id: "behind", label: "Behind" },
];


/** The item shown with the other one: a catalogue model, or (in the 3D editor) the shopper's saved design or own model.
 * `snapshot`: the editor's picture of the model as it is now (unsaved edits included), sent with its current size. */
export type MatchItem = { [K in "id" | "title" | "thumbnail" | "width_m" | "height_m" | "depth_m"]: CatalogModel[K] } & { kind?: "model" | "design" | "user_model"; snapshot?: () => Promise<Blob | null> };

/** "Match" on a model's page or in the 3D editor: wizard → backend compositing → full-screen results (kept for
 * reopening). `canOpen` may refuse (unsaved edits: the backend only sees the saved design). */
export function MatchButton({ model, canOpen, compact = false }: { model: MatchItem; canOpen?: () => boolean; compact?: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  // Bumped on every Match press: the wizard remounts, so it starts empty at step 1.
  const [session, setSession] = useState(0);
  const [results, setResults] = useState<{ variations: MatchVariation[]; warnings: string[]; type: MatchType } | null>(null);
  const [resultsOpen, setResultsOpen] = useState(false);
  const [index, setIndex] = useState(0);
  const [selectedId, setSelectedId] = useState<string>();

  if (!model.thumbnail && !model.snapshot) return null; // nothing to match against
  return (
    <>
      {/* `compact`: icon buttons for a toolbar (the editor's top bar on phones). */}
      <div className={`flex gap-2 ${compact ? "shrink-0" : "flex-wrap"}`}>
        <button
          type="button"
          onClick={() => {
            if (canOpen && !canOpen()) return;
            setSession((n) => n + 1);
            setOpen(true);
          }}
          aria-label={t("See how it looks with other items")}
          title={compact ? t("See how it looks with other items") : undefined}
          className={compact ? "inline-flex size-10 items-center justify-center rounded-xl bg-brand-navy text-white shadow-sm transition hover:bg-brand-navy-hover" : "inline-flex h-10 items-center gap-2 rounded-xl bg-brand-navy px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-navy-hover"}>
          <Wand2 className="size-4 text-brand-amber" aria-hidden /> {!compact && t("See how it looks with other items")}
        </button>
        {results && (
          <button type="button" onClick={() => setResultsOpen(true)} aria-label={t("View results ({n})", { n: results.variations.length })} className={compact ? "inline-flex size-10 items-center justify-center rounded-xl border border-slate-200 bg-white text-brand-navy shadow-sm" : "inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 transition hover:border-slate-300 hover:text-brand-navy"}>
            <Images className="size-4" aria-hidden /> {!compact && t("View results ({n})", { n: results.variations.length })}
          </button>
        )}
      </div>
      <MatchWizard
        key={session}
        open={open}
        onOpenChange={setOpen}
        model={model}
        onDone={(next) => {
          setResults(next);
          setIndex(0);
          setSelectedId(undefined);
          setOpen(false);
          setResultsOpen(true);
        }}
      />
      {results && resultsOpen && (
        <MatchResults
          title={t("How it looks with other items")}
          variations={results.variations}
          warnings={results.warnings}
          index={index}
          onIndex={setIndex}
          selectedId={selectedId}
          onSelect={(id) => setSelectedId((cur) => (cur === id ? undefined : id))}
          onClose={() => setResultsOpen(false)}
        />
      )}
    </>
  );
}

function MatchWizard({ open, onOpenChange, model, onDone }: { open: boolean; onOpenChange: (v: boolean) => void; model: MatchItem; onDone: (r: { variations: MatchVariation[]; warnings: string[]; type: MatchType }) => void }) {
  const t = useT();
  const [type, setType] = useState<MatchType>("furniture");
  const [step, setStep] = useState(0);
  const [unit, setUnit] = useState<Unit>("cm");
  const [width, setWidth] = useState("");
  const [height, setHeight] = useState("");
  const [depth, setDepth] = useState("");
  const [modelDims, setModelDims] = useState({ w: "", d: "", h: "" });
  const [file, setFile] = useState<File | null>(null);
  const [useColor, setUseColor] = useState(false);
  const [color, setColor] = useState("#D8C9B0");
  const [tile, setTile] = useState("60");
  const [position, setPosition] = useState<MatchPosition | null>(null);
  const [count, setCount] = useState(3);
  const [busy, setBusy] = useState(false);
  const [percent, setPercent] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const [picked, setPicked] = useState<Pick | null>(null);
  const picks = usePicks(model.id);

  const missing = { w: !model.width_m, d: false, h: !model.height_m }; // depth is optional (the width stands in)
  const steps = stepsFor(type, picked ? { modelSizeMissing: missing.w || missing.d || missing.h } : undefined);
  const current = steps[step];
  const num = (v: string) => Number(v.replace(",", "."));
  const positive = (v: string) => Number.isFinite(num(v)) && num(v) > 0;

  const valid: Record<string, boolean> = {
    dimensions: (picked !== null || (positive(width) && positive(height) && (!depth || positive(depth)))) && (!missing.w || positive(modelDims.w)) && (!missing.d || positive(modelDims.d)) && (!missing.h || positive(modelDims.h)),
    image: type === "wall_paint" && useColor ? /^#[0-9a-f]{6}$/i.test(color) : Boolean(file) && (type !== "wall_paint" || positive(tile)),
    position: Boolean(position),
    variations: count >= 1 && count <= 5,
  };

  const reset = () => {
    abort.current?.abort();
    setStep(0);
    setError(null);
    setBusy(false);
  };

  const generate = async () => {
    setBusy(true);
    setPercent(0);
    setError(null);
    abort.current = new AbortController();
    try {
      const picture = model.snapshot ? await model.snapshot() : null;
      if (model.snapshot && !picture) throw new Error("Could not take a picture of the model. Try again.");
      const inUnit = (m: number | null) => (m ? (unit === "m" ? m : m * 100) : undefined); // the snapshot's size, metres → the form's unit
      const result = await requestMatch(
        {
          modelId: model.id,
          modelKind: picture ? "snapshot" : model.kind,
          modelImage: picture && new File([picture], `model.${picture.type === "image/webp" ? "webp" : "png"}`, { type: picture.type }),
          matchType: type,
          width: picked ? undefined : num(width),
          height: picked ? undefined : num(height),
          depth: !picked && depth ? num(depth) : undefined,
          otherKind: picked?.kind,
          otherId: picked?.id,
          unit,
          position: type === "carpet" ? undefined : (position ?? undefined),
          variationsCount: count,
          uploadedImage: picked || (type === "wall_paint" && useColor) ? null : file,
          color: type === "wall_paint" && useColor ? color : undefined,
          tileSize: type === "wall_paint" && !useColor ? num(tile) : undefined,
          modelWidth: picture ? inUnit(model.width_m) : missing.w ? num(modelDims.w) : undefined,
          modelDepth: picture ? inUnit(model.depth_m) : missing.d ? num(modelDims.d) : undefined,
          modelHeight: picture ? inUnit(model.height_m) : missing.h ? num(modelDims.h) : undefined,
        },
        abort.current.signal,
        (p) => setPercent((cur) => Math.max(cur, p)), // never step backwards
      );
      onDone({ ...result, type });
      setBusy(false);
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === "AbortError") return;
      setError(caught instanceof Error ? t(caught.message) : String(caught));
      setBusy(false);
    }
  };

  const dimLabels =
    type === "carpet" ? ["Carpet width", "Carpet length"] : type === "wall_paint" ? ["Wall area width", "Wall area height"] : ["Width", "Height"];

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) reset();
        onOpenChange(v);
      }}
    >
      <DialogContent className="flex max-h-[min(92dvh,52rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <div className="border-b border-slate-100 px-5 pb-3 pt-5">
          <DialogTitle className="text-lg font-semibold text-brand-navy">{t("See how {name} looks with other items", { name: model.title })}</DialogTitle>
          <DialogDescription className="mt-0.5 text-xs text-slate-500">{t("Step {i} of {n}", { i: step + 1, n: steps.length })}</DialogDescription>
          <div className="mt-3 flex gap-1" aria-hidden>
            {steps.map((s, i) => (
              <span key={s} className={`h-1 flex-1 rounded-full ${i <= step ? "bg-brand-amber" : "bg-slate-200"}`} />
            ))}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
          {current === "dimensions" && (
            <Question title={t("Choose another piece")} hint={t("Pick a model, or upload a photo to turn into 3D. Depth is optional if you type the size instead.")}>
              {picks.length > 0 && (
                <div className="mb-6">
                  <h4 className="text-sm font-semibold text-brand-navy">{t("Or pick something from your cart or bought items")}</h4>
                  <p className="mt-0.5 text-xs text-slate-500">{t("Its photo and size are already known, so there's nothing to measure or upload.")}</p>
                  <div role="radiogroup" className="mt-3 grid gap-2 sm:grid-cols-2">
                    {picks.filter((p) => PICKABLE[p.kind] === "furniture").map((p) => {
                      const on = picked?.kind === p.kind && picked.id === p.id;
                      const Icon = TYPES[0].icon;
                      return (
                        <button
                          key={`${p.kind}:${p.id}`}
                          type="button"
                          role="radio"
                          aria-checked={on}
                          onClick={() => {
                            setPicked(p);
                            setType("furniture");
                            setPosition(null);
                          }}
                          className={`flex items-center gap-3 rounded-xl border p-3 text-start transition ${on ? "border-brand-amber bg-brand-amber-soft/50 shadow-sm" : "border-slate-200 hover:border-slate-300 hover:bg-slate-50"}`}
                        >
                          <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${on ? "bg-brand-amber text-white" : "bg-slate-100 text-slate-600"}`}>
                            <Icon className="size-4" aria-hidden />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-medium text-brand-navy">{p.name}</span>
                            <span className="flex items-center gap-1 text-xs text-slate-500">
                              {p.bought ? <PackageCheck className="size-3" aria-hidden /> : <ShoppingCart className="size-3" aria-hidden />}
                              {t(p.bought ? "Bought" : "In your cart")}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              <ModelChooser
                modelId={model.id}
                picked={picked}
                onPick={(p) => {
                  setPicked(p);
                  setType("furniture");
                  setPosition(null);
                }}
              />
              <UnitToggle unit={unit} onUnit={setUnit} />
              {!picked && (
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  <NumberField label={t(dimLabels[0])} unit={unit} value={width} onChange={setWidth} required />
                  <NumberField label={t(dimLabels[1])} unit={unit} value={height} onChange={setHeight} required />
                  {type === "furniture" && <NumberField label={t("Depth (optional)")} unit={unit} value={depth} onChange={setDepth} />}
                </div>
              )}
              {(missing.w || missing.d || missing.h) && (
                <div className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-3">
                  <p className="text-xs text-amber-800">{t("This model has no size in the catalogue. Enter it so both items are scaled correctly.")}</p>
                  <div className="mt-2 grid gap-3 sm:grid-cols-3">
                    {missing.w && <NumberField label={t("Model width")} unit={unit} value={modelDims.w} onChange={(w) => setModelDims((d) => ({ ...d, w }))} required />}
                    {missing.d && <NumberField label={t("Model depth")} unit={unit} value={modelDims.d} onChange={(v) => setModelDims((d) => ({ ...d, d: v }))} required />}
                    {missing.h && <NumberField label={t("Model height")} unit={unit} value={modelDims.h} onChange={(h) => setModelDims((d) => ({ ...d, h }))} required />}
                  </div>
                </div>
              )}
            </Question>
          )}

          {current === "image" && (
            <Question title={t(type === "wall_paint" ? "Upload a texture or choose a colour" : "Upload the photo to match")}>
              {type === "wall_paint" && (
                <div className="mb-3 flex gap-2" role="radiogroup">
                  {[false, true].map((c) => (
                    <button key={String(c)} type="button" role="radio" aria-checked={useColor === c} onClick={() => setUseColor(c)} className={`h-9 rounded-lg px-3 text-sm font-medium ${useColor === c ? "bg-brand-navy text-white" : "border border-slate-200 text-slate-600"}`}>
                      {t(c ? "Solid colour" : "Texture image")}
                    </button>
                  ))}
                </div>
              )}
              {type === "wall_paint" && useColor ? (
                <div className="flex items-center gap-3">
                  <input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label={t("Paint colour")} className="size-14 cursor-pointer rounded-xl border border-slate-200" />
                  <input value={color} onChange={(e) => setColor(e.target.value)} aria-label={t("Hex colour")} className="h-10 w-32 rounded-xl border border-slate-200 px-3 font-mono text-sm uppercase" />
                </div>
              ) : (
                <>
                  <Upload file={file} onFile={setFile} />
                  {type === "wall_paint" && (
                    <div className="mt-3 max-w-48">
                      <NumberField label={t("One tile of the texture covers")} unit={unit} value={tile} onChange={setTile} required />
                    </div>
                  )}
                </>
              )}
            </Question>
          )}

          {current === "position" && (
            <Question title={t(type === "wall_paint" ? "Which wall?" : "Where should it go?")} hint={t("Relative to the model, as seen in its photo.")}>
              <div role="radiogroup" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {POSITIONS.map((p) => (
                  <button key={p.id} type="button" role="radio" aria-checked={position === p.id} onClick={() => setPosition(p.id)} className={`h-12 rounded-xl border text-sm font-semibold transition ${position === p.id ? "border-brand-amber bg-brand-amber-soft/50 text-brand-navy" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}>
                    {t(p.label)}
                  </button>
                ))}
              </div>
              {type === "wall_paint" && position && position !== "behind" && (
                <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                  {t(position === "front" ? "The wall in front of the model is behind the camera, so the wall behind it will be painted." : "Only the part of this wall that is visible in the photo can be painted.")}
                </p>
              )}
            </Question>
          )}

          {current === "variations" && (
            <Question title={t("How many variations would you like to generate?")} hint={t(type === "wall_paint" && useColor ? "A solid colour is shown from different camera angles." : "Each variation shows a different camera angle or arrangement.")}>
              <div className="inline-flex items-center rounded-2xl border border-slate-200 bg-white p-1">
                <button type="button" aria-label={t("Less")} disabled={count <= 1} onClick={() => setCount((c) => c - 1)} className="flex size-11 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-50 disabled:opacity-30">
                  <Minus className="size-4" />
                </button>
                <output aria-live="polite" className="w-12 text-center text-2xl font-semibold tabular-nums text-brand-navy">
                  {count}
                </output>
                <button type="button" aria-label={t("More")} disabled={count >= 5} onClick={() => setCount((c) => c + 1)} className="flex size-11 items-center justify-center rounded-xl text-slate-600 hover:bg-slate-50 disabled:opacity-30">
                  <Plus className="size-4" />
                </button>
              </div>
            </Question>
          )}

          {busy && (
            <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm font-medium text-slate-600">{t("Generating… this can take a minute or two")}</span>
                <span className="text-2xl font-semibold tabular-nums text-brand-navy" aria-hidden>
                  {percent}%
                </span>
              </div>
              <div role="progressbar" aria-label={t("Generating")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} className="mt-3 h-2.5 overflow-hidden rounded-full bg-slate-200">
                <div className="h-full rounded-full bg-brand-amber transition-[width] duration-700 ease-out" style={{ width: `${percent}%` }} />
              </div>
            </div>
          )}
          {error && <p className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-slate-50/60 px-5 py-3">
          <button type="button" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0 || busy} className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-slate-600 hover:text-brand-navy disabled:invisible">
            <ArrowLeft className="rtl:-scale-x-100 size-4" aria-hidden /> {t("Back")}
          </button>
          {current === "variations" ? (
            <button type="button" onClick={() => void generate()} disabled={busy || !valid.variations} className="inline-flex h-10 items-center gap-2 rounded-xl bg-brand-amber px-5 text-sm font-semibold text-brand-navy shadow-sm transition hover:bg-[#e8952a] disabled:opacity-60">
              {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <Wand2 className="size-4" aria-hidden />}
              {busy ? t("Generating… {n}%", { n: percent }) : t("Generate")}
            </button>
          ) : (
            <button type="button" onClick={() => setStep((s) => s + 1)} disabled={!valid[current]} className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-brand-navy px-5 text-sm font-semibold text-white transition hover:bg-brand-navy-hover disabled:opacity-40">
              {t("Next")} <ArrowRight className="rtl:-scale-x-100 size-4" aria-hidden />
            </button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Question({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="text-base font-semibold text-brand-navy">{title}</h3>
      {hint && <p className="mt-1 text-sm text-slate-500">{hint}</p>}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function UnitToggle({ unit, onUnit }: { unit: Unit; onUnit: (u: Unit) => void }) {
  const t = useT();
  return (
    <div role="radiogroup" aria-label={t("Unit")} className="inline-flex rounded-lg border border-slate-200 p-0.5 text-sm">
      {(["cm", "m"] as const).map((u) => (
        <button key={u} type="button" role="radio" aria-checked={unit === u} onClick={() => onUnit(u)} className={`h-8 rounded-md px-3 font-medium ${unit === u ? "bg-brand-navy text-white" : "text-slate-600"}`}>
          {t(u === "cm" ? "Centimetres" : "Metres")}
        </button>
      ))}
    </div>
  );
}

function NumberField({ label, unit, value, onChange, required = false }: { label: string; unit: Unit; value: string; onChange: (v: string) => void; required?: boolean }) {
  const t = useT();
  return (
    <label className="block space-y-1.5">
      <span className="text-xs font-semibold text-slate-700">
        {label} {required && <span className="text-red-500">*</span>}
      </span>
      <span className="relative block">
        <input type="number" inputMode="decimal" min="0" step="any" value={value} required={required} onChange={(e) => onChange(e.target.value)} className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50/80 pe-10 ps-3 text-sm tabular-nums outline-none focus:border-brand-amber focus:bg-white focus:ring-4 focus:ring-brand-amber/15" />
        <span className="pointer-events-none absolute end-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">{t(unit)}</span>
      </span>
    </label>
  );
}

/** Drag-and-drop / click upload with preview and replace. Keeps the original file (no re-encoding). */
function Upload({ file, onFile }: { file: File | null; onFile: (f: File | null) => void }) {
  const t = useT();
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const preview = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);
  const take = (f: File | undefined) => {
    if (!f) return;
    if (!ACCEPT.includes(f.type)) return setError(t("Upload a JPG, PNG or WebP image."));
    if (f.size > MAX_BYTES) return setError(t("Images must be 15 MB or smaller."));
    setError(null);
    onFile(f);
  };
  return (
    <div>
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          take(e.dataTransfer.files[0]);
        }}
        className={`flex min-h-44 cursor-pointer flex-col items-center justify-center gap-2 overflow-hidden rounded-2xl border-2 border-dashed p-3 text-center transition ${drag ? "border-brand-amber bg-brand-amber-soft/40" : "border-slate-200 bg-slate-50 hover:border-slate-300"}`}
      >
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={preview} alt="" className="max-h-56 rounded-lg object-contain" />
        ) : (
          <>
            <ImagePlus className="size-6 text-slate-400" aria-hidden />
            <span className="text-sm font-medium text-slate-700">{t("Drop an image here or click to upload")}</span>
            <span className="text-xs text-slate-400">{t("JPG, PNG or WebP · up to 15 MB")}</span>
          </>
        )}
        <input type="file" accept={ACCEPT.join(",")} className="sr-only" onChange={(e) => take(e.target.files?.[0])} />
      </label>
      {file && (
        <p className="mt-2 flex items-center justify-between gap-2 text-xs text-slate-500">
          <span className="truncate">{file.name}</span>
          <button type="button" onClick={() => onFile(null)} className="font-medium text-slate-600 hover:text-red-600">
            {t("Replace")}
          </button>
        </p>
      )}
      {error && <p className="mt-2 text-xs text-red-700">{error}</p>}
    </div>
  );
}

/** Matchable items from the cart and from past orders (cart first, no duplicates, not this model). */
function usePicks(modelId: string): Pick[] {
  const cart = useCart();
  const [bought, setBought] = useState<Pick[]>([]);
  useEffect(() => {
    void fetchOrders()
      .then((orders) => setBought(orders.flatMap((o) => o.lines).flatMap((l) => (l.kind in PICKABLE ? [{ kind: l.kind as Pick["kind"], id: l.refId, name: l.name, bought: true }] : []))))
      .catch(() => undefined); // signed out / orders table missing: cart only
  }, []);
  return useMemo(() => {
    const fromCart = cart.flatMap((l): Pick[] => (l.kind in PICKABLE ? [{ kind: l.kind as Pick["kind"], id: l.refId, name: l.name, bought: false }] : []));
    const seen = new Set<string>();
    return [...fromCart, ...bought].filter((p) => {
      const key = `${p.kind}:${p.id}`;
      if (seen.has(key) || (p.kind === "model" && p.id === modelId)) return false;
      seen.add(key);
      return true;
    });
  }, [cart, bought, modelId]);
}

type Pane = "all" | "upload";

/** Catalogue + the shopper's own models in one list, or a photo turned into 3D and then matched. */
function ModelChooser({ modelId, picked, onPick }: { modelId: string; picked: Pick | null; onPick: (p: Pick) => void }) {
  const t = useT();
  const locale = useLocale();
  const [pane, setPane] = useState<Pane>("all");
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<Pick[] | null>(null);
  const [photo, setPhoto] = useState<File | null>(null);
  const [converting, setConverting] = useState(false);
  const [progress, setProgress] = useState<GenerateProgress | null>(null);
  const [convertError, setConvertError] = useState<string | null>(null);

  useEffect(() => {
    if (pane !== "all") return;
    let live = true;
    const fail = () => live && setItems([]);
    const timer = setTimeout(() => {
      const q = query.trim().toLowerCase();
      const catalog = fetchCatalog(query.trim(), 0, false).then(
        (r) => r.companies.flatMap((c) => c.models).filter((m) => m.id !== modelId && m.width_m && m.height_m).map((m) => ({ kind: "model" as const, id: m.id, name: m.title, bought: false, image: m.thumbnail })),
        () => [] as Pick[],
      );
      const designs = customisedModels().then(
        (list) => list.filter((d) => d.current?.data.item).map((d) => ({ kind: "design" as const, id: d.id, name: d.title || d.current!.data.item!.source.title, bought: false, image: d.current?.thumbnail_url || d.thumbnail_url })),
        () => [] as Pick[],
      );
      const mine = supabaseConfigured()
        ? supabase()
            .from("user_models")
            .select("*")
            .eq("status", "ready")
            .not("width_m", "is", null)
            .order("created_at", { ascending: false })
            .then(({ data }) => ((data ?? []) as { id: string; title: string; thumbnail_url?: string | null; source_image_url: string | null }[]).map((m) => ({ kind: "user_model" as const, id: m.id, name: m.title, bought: false, image: m.thumbnail_url || m.source_image_url })))
        : Promise.resolve([] as Pick[]);
      void Promise.all([catalog, designs, mine]).then(
        ([a, b, c]) => {
          if (!live) return;
          const all = [...b, ...c, ...a].filter((p) => p.image && (!q || p.name.toLowerCase().includes(q)));
          const seen = new Set<string>();
          setItems(all.filter((p) => {
            const key = `${p.kind}:${p.id}`;
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
          }));
        },
        fail,
      );
    }, query ? 300 : 0);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [pane, query, modelId]);

  const convert = async () => {
    if (!photo || converting) return;
    setConverting(true);
    setConvertError(null);
    setProgress({ percent: 2, status: t("Uploading photo…") });
    let createdId: string | null = null;
    try {
      const { data } = await authSession();
      const userId = data.session?.user.id;
      if (!userId || !supabaseConfigured()) throw new Error(t("Sign in to convert a photo to 3D."));
      const quota = await fetchGenerationQuota();
      const provider = quota?.provider ?? "meshy";
      if (quota && quota.remaining[provider] <= 0) throw new Error(t("No 3D generations left on this account."));
      const draftName = `${t("From photo")} · ${Date.now()}`;
      const insert = await supabase().from("user_models").insert({ title: draftName, status: "generating", category: "furniture", source: "photo", provider }).select("id").single();
      if (insert.error?.code === "PGRST204") {
        const retry = await supabase().from("user_models").insert({ title: draftName, status: "generating", category: "furniture" }).select("id").single();
        if (retry.error || !retry.data) throw new Error(retry.error?.message ?? t("Could not save the model."));
        createdId = retry.data.id as string;
      } else if (insert.error || !insert.data) {
        throw new Error(insert.error?.message ?? t("Could not save the model."));
      } else {
        createdId = insert.data.id as string;
      }
      const photoUrl = await uploadPublicFile(userId, photo, `${createdId}/photo`);
      const gen = await generateFromPhoto(photo, provider, createdId, (p) => setProgress(p), photoUrl, {
        category: "furniture", title: draftName, lang: locale === "ar" ? "ar" : "en",
      });
      const name = gen.reading?.name.trim() || t("From photo");
      const { error } = await supabase().from("user_models").update({
        status: "ready", glb_url: gen.glbUrl, source_glb_url: gen.sourceGlbUrl, components: gen.components,
        source_image_url: photoUrl, thumbnail_url: photoUrl, title: name, error: null,
        width_m: gen.reading?.width_m || 1, height_m: gen.reading?.height_m || 0.8, depth_m: gen.reading?.depth_m || 0.8,
      }).eq("id", createdId);
      if (error) throw new Error(error.message);
      onPick({ kind: "user_model", id: createdId, name, bought: false, image: photoUrl });
      setPane("all");
      setItems(null);
    } catch (caught) {
      if (createdId) void supabase().from("user_models").update({ status: "failed", error: caught instanceof Error ? caught.message : String(caught) }).eq("id", createdId);
      setConvertError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setConverting(false);
    }
  };

  return (
    <div className="mb-6">
      <div className="flex flex-wrap items-center gap-1.5" role="tablist">
        {(["all", "upload"] as const).map((id) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={pane === id}
            onClick={() => setPane(id)}
            className={`rounded-full px-3 py-1 text-xs font-medium ${pane === id ? "bg-brand-navy text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
          >
            {t(id === "all" ? "All models" : "Upload a 2D photo")}
          </button>
        ))}
        {pane === "all" && (
          <label className="relative ms-auto w-full sm:w-48">
            <Search className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-slate-400" aria-hidden />
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setItems(null);
              }}
              placeholder={t("Search…")}
              aria-label={t("Search models")}
              className="h-8 w-full rounded-lg border border-slate-200 ps-8 pe-2 text-xs outline-none focus:border-brand-amber"
            />
          </label>
        )}
      </div>
      {pane === "upload" ? (
        <div className="mt-3">
          <p className="mb-3 text-xs text-slate-500">{t("Upload a photo of a piece. It is converted to 3D, then shown with this model.")}</p>
          <Upload file={photo} onFile={(f) => { setPhoto(f); setConvertError(null); }} />
          <button
            type="button"
            disabled={!photo || converting}
            onClick={() => void convert()}
            className="mt-3 inline-flex h-10 items-center gap-2 rounded-xl bg-brand-navy px-4 text-sm font-semibold text-white transition hover:bg-brand-navy-hover disabled:opacity-40"
          >
            {converting ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <Wand2 className="size-4 text-brand-amber" aria-hidden />}
            {converting ? t("Converting photo to 3D… {n}%", { n: progress?.percent ?? 0 }) : t("Convert photo to 3D")}
          </button>
          {converting && progress?.status && <p className="mt-2 text-xs text-slate-500">{t(progress.status)}</p>}
          {picked?.kind === "user_model" && pane === "upload" && !converting && (
            <p className="mt-2 text-xs font-medium text-emerald-700">{t("Ready: “{title}”. Continue to place it.", { title: picked.name })}</p>
          )}
          {convertError && <p className="mt-2 text-xs text-red-700">{convertError}</p>}
        </div>
      ) : items === null ? (
        <LoaderCircle className="mt-3 size-5 animate-spin text-slate-400" aria-label={t("Loading…")} />
      ) : !items.length ? (
        <p className="mt-3 text-xs text-slate-500">{t("No models match.")}</p>
      ) : (
        <div role="radiogroup" className="mt-3 grid max-h-64 grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4">
          {items.map((p) => {
            const on = picked?.kind === p.kind && picked.id === p.id;
            return (
              <button key={`${p.kind}:${p.id}`} type="button" role="radio" aria-checked={on} onClick={() => onPick(p)} className={`overflow-hidden rounded-xl border text-start transition ${on ? "border-brand-amber ring-2 ring-brand-amber/30" : "border-slate-200 hover:border-slate-300"}`}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.image!} alt="" loading="lazy" className="aspect-square w-full bg-slate-50 object-cover" />
                <span className="block truncate px-2 py-1.5 text-xs font-medium text-brand-navy">{p.name || t("Model")}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
