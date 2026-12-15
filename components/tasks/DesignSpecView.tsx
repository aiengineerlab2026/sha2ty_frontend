"use client";

import { ViewImage } from "@/components/ui/view-image";
import { useLocale, useT, type T } from "@/lib/i18n";
import { ViewInCamera } from "./ViewInCamera";
import { Box, Download, Focus, Layers, Lock, Maximize2, Ruler, Undo2, X } from "lucide-react";
import { woodType, type PartMaterial } from "@/lib/designs/materials";
import dynamic from "next/dynamic";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { isSoft, sized, type PartSize } from "@/lib/vendor/partSizes";
import { cm } from "@/lib/designs/resize";
import type { DesignSpec } from "@/lib/tasks";
import { arabicName, isFitting, mainName } from "@/lib/designs/partNames";
import type { MaterialEdit } from "@/lib/vendor/parts";

const ModelViewer = dynamic(() => import("@/components/vendor/ModelViewer").then((mod) => mod.ModelViewer), {
  ssr: false,
  loading: () => <div className="h-[min(60vh,520px)] rounded-2xl border border-slate-200 bg-[#e4eaee]" />,
});


/** The customised model exactly as requested (the frozen version), as one focused block: the large 3D model, its size
 * and quantity at a glance, then the parts and materials folded away (technical detail for the workshop). The page
 * around it decides the layout. `download`: the 3D file can be downloaded (the customer; a vendor once hired).
 * `camera`: a "View in camera" button (vendors and admins). `actions`: more buttons beside them (the report).
 * `facts={false}`: leave the size, quantity and buttons out, for a page that shows them elsewhere (DesignSpecFacts). */
export function DesignSpecView({ spec, quantity, download = false, camera = false, tall = false, fill = false, actions, facts = true }: { spec: DesignSpec; quantity?: number; download?: boolean; camera?: boolean; tall?: boolean; fill?: boolean; actions?: ReactNode; facts?: boolean }) {
  const t = useT();
  const locale = useLocale();
  const [partsOpen, setPartsOpen] = useState(false); // the parts and materials panel over the model
  const [sizes, setSizes] = useState(false); // each part's W × H × D on the model, for the workshop
  const [rows, setRows] = useState<({ key: string; name: string } & PartSize)[] | null>(null); // the same sizes, as a table
  // The part lit up on the model: from its label, its row in the table or its card in the part list.
  const [lit, setLit] = useState<string | null>(null);
  const viewer = useRef<HTMLDivElement>(null);
  // Sizes for every part but pillows, the mattress and bedding.
  const names = useMemo(
    () => spec.parts.map((p) => ({ id: p.id, name: t(p.name), skip: !sized({ name: p.name, material: spec.materials.find((x) => x.part_id === p.id)?.material }) })),
    [spec.parts, spec.materials, t],
  );
  // What the view showed before each change (Undo steps back through them).
  const [history, setHistory] = useState<(string | null)[]>([]);
  const [resetView, setResetView] = useState(0);
  const choose = (next: string | null) => {
    if (next === lit) return;
    setHistory((h) => [...h, lit]);
    setLit(next);
  };
  const undo = () => {
    setLit(history.at(-1) ?? null);
    setHistory((h) => h.slice(0, -1));
  };
  const partSizes = useMemo(() => ({ names, show: sizes, onSizes: setRows, lit, onLit: choose }), [names, sizes, lit]); // eslint-disable-line react-hooks/exhaustive-deps
  // The picture on a part is saved with the request. The file sometimes has only the colour underneath it
  // (a rebuild put the previous finish back before the picture was written), so the viewer lays it on again.
  const materialEdits = useMemo(() => {
    const out: Record<string, MaterialEdit> = {};
    for (const row of spec.materials) {
      const { part_id, ...edit } = row;
      delete (edit as { part?: string }).part;
      out[part_id] = edit as MaterialEdit;
    }
    return out;
  }, [spec.materials]);
  const partDocument = useMemo(
    () => spec.part_document ?? { components: spec.parts.map((p) => ({ id: p.id, name: p.name, editable: false as const })) },
    [spec.part_document, spec.parts],
  );
  /** Show one part alone (again: the whole model), bringing the model into view when it is scrolled away. */
  const light = (key: string | undefined) => {
    if (!key) return;
    choose(lit === key ? null : key);
    viewer.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };
  const fullscreen = () => (document.fullscreenElement ? void document.exitFullscreen() : void viewer.current?.requestFullscreen?.());
  const d = spec.dimensions;
  const s = spec.source;
  const sameSize = isSameSize(spec);
  const card = "rounded-3xl border border-[#E5E7EB] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04),0_12px_32px_-16px_rgba(16,24,40,0.12)]";
  // The main parts only: no hardware by name, and nothing under 12% of the model's largest side once measured.
  const biggest = Math.max(d?.width ?? 0, d?.height ?? 0, d?.depth ?? 0);
  const small = (name: string) => {
    if (isFitting(name)) return true;
    const size = rows?.find((r) => r.name === t(name));
    return Boolean(size && biggest && Math.max(size.width, size.height, size.depth) < 0.12 * biggest);
  };
  const listed = spec.parts.filter((part) => !isSoft(part.name));
  const main = listed.filter((part) => !small(part.name));
  const fittings = listed.length - main.length;
  // One row per kind of part (its name without position or number), material and size: "Wood grain door × 2".
  const lines = (() => {
    const out = new Map<string, { part: (typeof main)[number]; count: number; name: string; size: (PartSize & { key: string }) | undefined }>();
    for (const part of main) {
      const name = mainName(locale === "ar" ? arabicName(t(part.name)) : t(part.name));
      const mat = spec.materials.find((x) => x.part_id === part.id);
      const size = rows?.find((r) => r.name === t(part.name));
      const cm = (v?: number) => (v == null ? "" : Math.round(v * 1000));
      const key = `${name}|${part.variant?.id ?? ""}|${JSON.stringify(mat ? { ...mat, part: undefined, part_id: undefined } : null)}|${part.requested !== false}|${cm(size?.width)}x${cm(size?.height)}x${cm(size?.depth)}`;
      const seen = out.get(key);
      if (seen) seen.count += size?.count ?? 1;
      else out.set(key, { part, count: size?.count ?? 1, name, size });
    }
    return [...out.values()];
  })();
  const litName = rows?.find((r) => r.key === lit)?.name;
  // The sizes, parts and materials: the whole model's size first (as pills), then each main part as a row: its
  // material swatch, name and material, its size (W × H × D) and how many. Click a part to light it on the model.
  const pill = "inline-flex items-center gap-1 rounded-lg bg-slate-50 px-2 py-1 text-[11px] font-semibold tabular-nums text-brand-navy ring-1 ring-slate-200";
  const partsList = (
      <div className="space-y-3 p-4">
        <ul className="space-y-1.5">
          {lines.map(({ part, count, name, size }, i) => {
            const mat = spec.materials.find((x) => x.part_id === part.id);
            const isWood = mat?.material?.kind === "wood";
            const key = size?.key;
            const on = Boolean(lit && lit === key);
            const used = isWood
              ? woodName(t, mat!.material!)
              : mat?.material
                ? materialUsed(t, mat.material)
                : mat
                  ? [mat.mapUrl ? t("Pattern") : null, mat.color && !mat.mapUrl ? mat.color : null].filter(Boolean).join(" · ") || t("Changed finish")
                  : t("As in the catalogue model");
            return (
              <li
                key={`${part.id}-${i}`}
                onClick={() => light(key)}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && key && (e.preventDefault(), light(key))}
                tabIndex={key ? 0 : undefined}
                aria-current={on ? "true" : undefined}
                className={`flex items-center gap-3 rounded-xl border p-2.5 outline-none transition focus-visible:ring-2 focus-visible:ring-brand-amber ${key ? "cursor-pointer hover:border-slate-300 hover:shadow-sm" : ""} ${on ? "border-brand-amber bg-amber-50/70" : part.requested === false ? "border-dashed border-slate-200 opacity-50" : "border-slate-200/80 bg-white"}`}
              >
                <Swatch mat={mat} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-brand-navy">
                    {name}
                    {part.requested === false && <span className="ms-1.5 rounded bg-slate-100 px-1 py-0.5 text-[11px] font-medium text-slate-500">{t("not requested")}</span>}
                  </span>
                  <span className="mt-0.5 block truncate text-[11px] text-slate-500">
                    {used}
                    {mat?.mapUrl && !isWood && <> · <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}><ViewImage src={mat.mapUrl} alt={t("Image")} className="text-brand-navy underline">{t("Image")}</ViewImage></span></>}
                  </span>
                  {part.variant && <span className="mt-1 inline-block rounded-md bg-brand-navy/5 px-1.5 py-0.5 text-[11px] font-semibold text-brand-navy">{t("Style: {style}", { style: t(part.variant.name) })}</span>}
                  {/* A part the customer added (one the vendor offers for this model): optional, priced in the bid. */}
                  {spec.part_document?.added?.some((a) => a.id === part.id) && <span className="ms-1 mt-1 inline-block rounded-md bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900 ring-1 ring-amber-200">{t("Optional part added by the customer")}</span>}
                  {size && <span className={`mt-1.5 ${pill}`} dir="ltr">{cm(size.width)} × {cm(size.height)} × {cm(size.depth)} <span className="font-normal text-slate-500">{t("cm")}</span></span>}
                </span>
                <span className="shrink-0 rounded-full bg-brand-navy/5 px-2 py-0.5 text-xs font-bold tabular-nums text-brand-navy">×{count}</span>
              </li>
            );
          })}
        </ul>
        <p className="text-[11px] leading-relaxed text-slate-500">
          {listed.length < spec.parts.length ? t("Sizes of one piece; pillows, the mattress and bedding are not included.") : t("Sizes of one piece.")} {t("Click a part to highlight it on the model.")}
          {fittings > 0 && <> {t("{n} small fittings (handles, locks, keys…) are not listed.", { n: fittings })}</>}
        </p>
        <a href={`/catalog/models/${s.model_id}`} className="inline-block text-xs font-semibold text-brand-navy underline decoration-brand-amber/60 underline-offset-4">{t("Original catalogue listing")}</a>
      </div>
  );
  const glass = "border border-white/70 bg-white/65 shadow-lg shadow-slate-900/10 backdrop-blur-md";
  // The model: large, on a studio backdrop, its tools floating on glass (one part alone, undo, sizes on the model,
  // reset, full screen); the moving parts' bar and the hand icons are the viewer's own.
  const modelCard = (
    // fill: the model alone, filling its box (the request page's grid cell): no card or title of its own.
    <section aria-label={fill ? t("The model to make") : undefined} className={fill ? "h-full" : `${card} overflow-hidden`}>
      <div className={`flex flex-wrap items-center justify-between gap-3 px-5 pb-3 pt-5 sm:px-6 ${fill ? "hidden" : ""}`}>
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-100 to-amber-50 text-[#b8731d] ring-1 ring-amber-200/60"><Box className="size-5" aria-hidden /></span>
          <div className="min-w-0">
            <h2 className="font-bold text-brand-navy">{t("The model to make")}</h2>
            <p className="truncate text-xs text-slate-500">{t("{title} · as saved for this request", { title: spec.title })}</p>
          </div>
        </div>
      </div>
      {spec.glb_url ? (
        <div ref={viewer} className={`relative scroll-mt-20 ${fill ? "h-full" : "px-3 pb-3 sm:px-4"} [&:fullscreen]:flex [&:fullscreen]:items-center [&:fullscreen]:bg-white [&:fullscreen]:p-6`}>
          <div className={`w-full ${fill ? "h-full" : ""}`}>
            <ModelViewer
              url={spec.glb_url}
              dimensions={d}
              proportional={spec.resize_mode !== "independent"}
              sizeNote={sameSize ? undefined : t("Requested size")}
              partSizes={partSizes}
              resetView={resetView}
              tall={tall}
              stretch={fill}
              bar
              // The editor's movable parts, read-only: their hand icons open and close them; nothing is saved. Older
              // requests carry only part names: their doors and drawers are found from those.
              parts={partDocument}
              edits={materialEdits}
              replay
            />
          </div>
          {/* One top bar: parts and materials at the start, the view tools at the end. */}
          <div className="pointer-events-none absolute inset-x-6 top-3 z-20 flex items-start justify-between gap-2" role="toolbar" aria-label={t("Model tools")}>
          <button type="button" onClick={() => setPartsOpen((v) => !v)} aria-pressed={partsOpen} className={`pointer-events-auto inline-flex h-11 items-center gap-2 rounded-2xl px-3.5 text-sm font-semibold transition active:scale-[0.98] ${partsOpen ? "bg-brand-navy text-white shadow-lg shadow-brand-navy/20" : `${glass} text-brand-navy hover:bg-white`}`}>
            <Layers className="size-4" aria-hidden /> <span className="max-sm:sr-only">{t("Parts and materials")}</span>
            <span className={`rounded-full px-2 py-0.5 text-[11px] tabular-nums ${partsOpen ? "bg-white/20" : "bg-brand-amber/15 text-[#9a5b0b]"}`}>{lines.length}</span>
          </button>
          <div className={`pointer-events-auto flex items-center gap-0.5 rounded-2xl p-1 ${glass}`}>
            <button type="button" onClick={undo} disabled={!history.length} title={t("Undo")} aria-label={t("Undo")} className="inline-flex size-9 items-center justify-center rounded-xl text-slate-600 transition hover:bg-white hover:text-brand-navy disabled:opacity-40 disabled:hover:bg-transparent">
              <Undo2 className="size-4" aria-hidden />
            </button>
            <label title={t("Show dimensions on the model")} className="flex h-9 cursor-pointer items-center gap-2 rounded-xl px-2.5 text-xs font-semibold text-slate-600 hover:bg-white">
              <span className="relative inline-flex">
                <input type="checkbox" checked={sizes} onChange={(e) => setSizes(e.target.checked)} className="peer sr-only" />
                <span className="h-5 w-9 rounded-full bg-slate-300/80 transition peer-checked:bg-brand-amber peer-focus-visible:ring-2 peer-focus-visible:ring-brand-amber/40" />
                <span className="absolute start-0.5 top-0.5 size-4 rounded-full bg-white shadow transition peer-checked:translate-x-4 rtl:peer-checked:-translate-x-4" />
              </span>
              <Ruler className="size-4" aria-hidden /> <span className="max-sm:sr-only">{t("Dimensions")}</span>
            </label>
            <button type="button" onClick={() => setResetView((n) => n + 1)} title={t("Reset view")} aria-label={t("Reset view")} className="inline-flex size-9 items-center justify-center rounded-xl text-slate-600 transition hover:bg-white hover:text-brand-navy disabled:opacity-40 disabled:hover:bg-transparent">
              <Focus className="size-4" aria-hidden />
            </button>
            <button type="button" onClick={fullscreen} title={t("Full screen")} aria-label={t("Full screen")} className="inline-flex size-9 items-center justify-center rounded-xl text-slate-600 transition hover:bg-white hover:text-brand-navy disabled:opacity-40 disabled:hover:bg-transparent">
              <Maximize2 className="size-4" aria-hidden />
            </button>
          </div>
          </div>
          {/* Parts and materials as a panel over the model: clicking a part lights it up on the model beside it. */}
          {partsOpen && (
            <div role="dialog" aria-label={t("Parts and materials")} className="absolute bottom-[4.5rem] start-6 top-[4.25rem] z-30 flex w-[22rem] max-w-[calc(100%-3rem)] flex-col overflow-hidden rounded-2xl border border-white/70 bg-white/95 shadow-2xl shadow-slate-900/20 backdrop-blur-md motion-safe:animate-in fade-in slide-in-from-start-4 duration-200">
              <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
                <p className="flex items-center gap-2 font-bold text-brand-navy"><Layers className="size-4 text-[#b8731d]" aria-hidden /> {t("Parts and materials")}</p>
                <button type="button" onClick={() => setPartsOpen(false)} aria-label={t("Close")} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-brand-navy"><X className="size-4" aria-hidden /></button>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-width:thin]">{partsList}</div>
            </div>
          )}
          {lit && (
            <div className="absolute end-6 top-[4.25rem] z-20 flex items-center gap-2 rounded-xl bg-brand-navy/90 px-3 py-1.5 text-xs font-medium text-white shadow-lg backdrop-blur">
              {t("Highlighted: {part}", { part: litName ?? "" })}
              <button type="button" onClick={() => choose(null)} className="rounded-md bg-white/15 px-1.5 py-0.5 font-semibold hover:bg-white/25">{t("Show all")}</button>
            </div>
          )}
        </div>
      ) : (
        spec.thumbnail_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={spec.thumbnail_url} alt="" className="max-h-96 w-full object-contain p-4" />
        )
      )}
      {facts && <DesignSpecFacts spec={spec} quantity={quantity} download={download} camera={camera} actions={actions} className="px-5 pb-5 pt-1 sm:px-6" />}
    </section>
  );



  return (
    <div className={fill ? "h-full" : "space-y-4"}>
      {modelCard}
      {!spec.glb_url && <section className={`${card} overflow-hidden`}><p className="flex items-center gap-2 border-b border-slate-100 px-5 py-4 font-bold text-brand-navy"><Layers className="size-4 text-[#b8731d]" aria-hidden /> {t("Parts and materials")}</p>{partsList}</section>}
    </div>
  );
}

/** Whether the requested size is the catalogue model's own (within 5 mm on every side). */
function isSameSize(spec: DesignSpec) {
  const d = spec.dimensions;
  const s = spec.source;
  const near = (a?: number | null, b?: number | null) => a != null && b != null && Math.abs(a - b) < 0.005;
  return !d || (near(d.width, s.width_m) && near(d.height, s.height_m) && near(d.depth, s.depth_m));
}

/** The model at a glance: its size and how many as spec chips, the wood, what to make, then the buttons (the report,
 * the camera, the 3D file). `narrow`: two chips per row and the lock note on its own line, for a side column. */
export function DesignSpecFacts({ spec, quantity, download = false, camera = false, actions, narrow = false, assets = true, className = "" }: { spec: DesignSpec; quantity?: number; download?: boolean; camera?: boolean; actions?: ReactNode; narrow?: boolean; assets?: boolean; className?: string }) {
  const t = useT();
  const d = spec.dimensions;
  const s = spec.source;
  const stretched = spec.resize_mode === "independent";
  const sameSize = isSameSize(spec);
  const requested = spec.parts.filter((p) => p.requested !== false);
  const partial = requested.length < spec.parts.length;
  // The whole model is made in one wood (the editor applies it to every wooden part).
  const wood = spec.materials.find((x) => x.material?.kind === "wood");
  return (
      <div className={`${narrow ? "space-y-2.5" : "space-y-4"} ${className}`}>
        <dl className={`grid grid-cols-2 gap-2 ${narrow ? "sm:grid-cols-4 lg:gap-1.5" : "sm:grid-cols-4"}`}>
          {([["Width", d?.width, true], ["Height", d?.height, true], ["Depth", d?.depth, true], ["Quantity", quantity, false]] as const).filter(([, v]) => v != null).map(([label, v, size]) => (
            <div key={label} className={`rounded-2xl ring-1 transition ${narrow ? "px-2.5 py-2" : "px-4 py-3"} hover:-translate-y-0.5 hover:shadow-sm ${size ? "bg-[#F6F7F9] ring-[#E5E7EB]" : "bg-amber-50 ring-amber-200/70"}`}>
              <dt className={`text-xs font-medium ${size ? "text-slate-500" : "text-[#9a5b0b]"}`}>{t(label)}</dt>
              <dd className="mt-0.5 flex items-baseline gap-1">
                <span className={`${narrow ? "text-lg" : "text-xl"} font-extrabold tabular-nums tracking-tight text-brand-navy`}>{size ? cm(v as number) : v}</span>
                {size && <span className="text-xs font-medium text-slate-500">{t("cm")}</span>}
              </dd>
            </div>
          ))}
        </dl>
        {(wood || !sameSize) && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-600">
            {wood && <span className="inline-flex items-center gap-2 font-medium"><Swatch mat={wood} small /> {woodName(t, wood.material!)}</span>}
            {!sameSize && <span className="tabular-nums text-slate-500">{t("Resized from the catalogue model “{title}”", { title: s.title })}: <bdi dir="ltr">{cm(s.width_m)} × {cm(s.height_m)} × {cm(s.depth_m)} {t("cm")}</bdi></span>}
          </div>
        )}
        {spec.personalisation && <Personalisation p={spec.personalisation} />}
        {partial && <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-900">{t("Make only: {parts}", { parts: requested.map((p) => t(p.name)).join(", ") })}</p>}
        {stretched && <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">{t("The customer changed width, height and depth separately: parts were scaled with the model, so check proportions of cushions, legs and frame.")}</p>}
        {assets && <DesignSpecAssets spec={spec} download={download} camera={camera} actions={actions} narrow={narrow} className="border-t border-[#EEF0F3] pt-4" />}
      </div>
  );
}

/** The request's files: the report, the model in the room, the .glb (or why it is locked). */
export function DesignSpecAssets({ spec, download = false, camera = false, actions, narrow = false, className = "" }: { spec: DesignSpec; download?: boolean; camera?: boolean; actions?: ReactNode; narrow?: boolean; className?: string }) {
  const t = useT();
  if (!actions && !(spec.glb_url && (camera || download))) return null;
  return (
          <div className={`${narrow ? "grid gap-2 [&>*]:w-full [&_a]:h-11 [&_a]:justify-start [&_button]:h-11 [&_button]:w-full [&_button]:justify-start" : "flex flex-wrap items-center gap-2"} ${className}`}>
            {actions}
            {spec.glb_url && camera && <ViewInCamera glb={spec.glb_url} title={spec.title} size={spec.dimensions} />}
            {spec.glb_url && download && (
              <a href={spec.glb_url} download className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-[#E5E7EB] bg-white px-3.5 text-sm font-semibold text-brand-navy transition hover:-translate-y-0.5 hover:border-brand-amber/60 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-amber/50">
                <Download className="size-4" aria-hidden /> {t("Download 3D model (.glb)")}
              </a>
            )}
            {spec.glb_url && !download && (
              <span className={`inline-flex items-center gap-1.5 text-xs text-slate-500 ${narrow ? "" : "sm:ms-auto"}`}><Lock className="size-3.5" aria-hidden />{t("The 3D model can be downloaded once the customer accepts your offer.")}</span>
            )}
          </div>
  );
}

type SpecMaterial = DesignSpec["materials"][number];

function Swatch({ mat, small = false }: { mat?: SpecMaterial; small?: boolean }) {
  return (
    <span className={`${small ? "size-6" : "size-10"} shrink-0 overflow-hidden rounded-md border border-slate-200`} style={{ background: mat?.mapUrl ? undefined : mat?.color ?? "#f1f5f9" }}>
      {mat?.mapUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={mat.mapUrl} alt="" className="size-full object-cover" />
      )}
    </span>
  );
}

/** "Oak (Solid oak)": the wood used, without quantities or prices; "MDF · Paint: White" when it is painted over. */
function woodName(t: T, m: PartMaterial) {
  const kind = t(woodType(m.wood_type)?.name ?? "Wood");
  const board = m.name && m.name !== kind ? `${m.name} (${kind})` : kind;
  return m.paint ? `${board} · ${t("Paint")}${m.paint.color_name ? `: ${t(m.paint.color_name)}` : ""}` : board;
}

/** "Green linen (Fabric)" / "Sage paint (Paint: Sage green)": the material used on the wood, without amounts or prices. */
function materialUsed(t: T, m: PartMaterial) {
  const kind = m.kind === "paint" ? `${t("Paint")}${m.color_name ? `: ${t(m.color_name)}` : ""}` : t("Fabric");
  return `${m.name} (${kind})`;
}

/** The personalised text exactly as written (its own direction), how it is made, and the light asked for. */
function Personalisation({ p }: { p: NonNullable<DesignSpec["personalisation"]> }) {
  const t = useT();
  const kind: Record<string, string> = { printed: "Printed", raised: "Raised", engraved: "Engraved", illuminated: "Illuminated" };
  return (
    <section className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/60 p-3 text-xs text-slate-700">
      <p className="font-semibold text-brand-navy">{t("Personalisation")}</p>
      <ul className="space-y-1.5">
        {p.texts.map((x, i) => (
          <li key={i} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span dir={x.direction} className="text-sm font-bold text-brand-navy">“{x.text}”</span>
            <span>{t(kind[x.style] ?? x.style)} · {x.part} · {x.font} · {t(x.orientation === "vertical" ? "Stacked" : "Across")} · {x.letter_height_mm} {t("mm")}{x.depth_mm ? ` · ${t("depth")} ${x.depth_mm} ${t("mm")}` : ""}</span>
            <span className="inline-block size-3 rounded-full ring-1 ring-slate-300" style={{ background: x.light?.color ?? x.color }} aria-hidden />
            {x.engraving === "visual" && <span className="w-full text-[11px] text-amber-800">{t("Engraving shown as a preview: the maker decides how it is cut.")}</span>}
          </li>
        ))}
      </ul>
      {p.lighting && <p>{t("Light")}: <span className="inline-block size-3 rounded-full align-middle ring-1 ring-slate-300" style={{ background: p.lighting.color }} aria-hidden /> {p.lighting.kelvin ? `${p.lighting.kelvin} K · ` : ""}{Math.round(p.lighting.intensity * 100)}%</p>}
      {p.lamp && <p dir="auto">{t("Letter lamp")}: “{p.lamp.letter}” {p.lamp.name ? `· “${p.lamp.name}”` : ""} · {[p.lamp.width, p.lamp.height, p.lamp.depth].map((v) => Math.round(v * 1000) / 10).join(" × ")} {t("cm")}</p>}
      {p.electrics_confirmed_by_vendor && <p className="font-medium text-amber-900">{t("The wiring, power supply and how it is made are confirmed by the maker.")}</p>}
    </section>
  );
}
