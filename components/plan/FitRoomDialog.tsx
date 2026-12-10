"use client";

import { useEffect, useMemo, useState } from "react";
import { FileImage, LoaderCircle, Ruler } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { useT } from "@/lib/i18n";
import { PLAN_IMAGE_TYPES, createRoomFromDimensions, createRoomFromImage } from "@/lib/plan/api";
import { bounds, cleanOutline, extractRoom, linkedSize, offsetPolygon, roomSummary, wallFor, type Opening } from "@/lib/plan/fitRoom";
import type { PlanGeometry, Vec2 } from "@/lib/plan/types";

type Step =
  | { kind: "choose" }
  | { kind: "size" }
  | { kind: "upload" }
  | { kind: "analysing"; stage: string; percent: number }
  | { kind: "pick"; plan: PlanGeometry; image: string; roomId: string | null; width: string; depth: string; area: string; keep: boolean; confirmed: boolean }
  | { kind: "building" };

/** "Fit into my room": the customer's own room, typed in or picked out of their floor plan (read by the planner's
 * floor-plan analysis), built with the planner's room generator. `onRoom` gets the new room; the planner moves the
 * furniture into it. Sizes are the room's inside (floor) size: the walls are built around it. */
export function FitRoomDialog({ open, onOpenChange, current, onRoom }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  current: { width: number; depth: number; height: number; thickness: number };
  onRoom: (room: PlanGeometry) => void;
}) {
  const t = useT();
  const [step, setStep] = useState<Step>({ kind: "choose" });
  const [size, setSize] = useState({ width: String(round(current.width)), depth: String(round(current.depth)), height: String(round(current.height)) });
  const [error, setError] = useState<string | null>(null);

  const close = (next: boolean) => {
    if (step.kind === "analysing" || step.kind === "building") return; // a request is running: finish it first
    onOpenChange(next);
    if (!next) {
      if (step.kind === "pick") URL.revokeObjectURL(step.image);
      setStep({ kind: "choose" });
      setError(null);
    }
  };

  /** Walls on the centre line of the outline grown by half a wall, so the floor keeps the size given. */
  const build = async (floor: Vec2[], name: string, openings?: { doors: Opening[]; windows: Opening[]; openings: Opening[] }, measured?: Measured) => {
    const height = num(size.height) || current.height;
    // The walls never decide whether the room can be built: a traced outline is cleaned and, where it has a short
    // side, the wall made thinner (it only shows as a low kerb).
    const outline = cleanOutline(floor);
    const thickness = wallFor(outline, current.thickness || 0.12);
    const grown = offsetPolygon(outline, thickness / 2);
    const box = bounds(grown);
    const shift = (p: Vec2): Vec2 => [round(p[0] - box.minX), round(p[1] - box.minZ)];
    const move = (list: Opening[] = []) => list.map((o) => ({ ...o, start: shift(o.start), end: shift(o.end) }));
    setStep({ kind: "building" });
    setError(null);
    try {
      const room = await createRoomFromDimensions({ polygon: grown.map(shift), height, wall_thickness: thickness, name });
      // The plan's measurements stay with the room built from it (printed area, sizes, where they came from).
      const rooms = measured ? room.rooms.map((r, i) => (i === 0 ? { ...r, dimensions: measured } : r)) : room.rooms;
      onRoom({ ...room, rooms, doors: move(openings?.doors), windows: move(openings?.windows), openings: move(openings?.openings) });
      onOpenChange(false);
      setStep({ kind: "choose" });
    } catch (caught) {
      setError(message(caught));
      setStep(openings ? { kind: "upload" } : { kind: "size" });
    }
  };

  const analyse = async (file: File) => {
    if (!PLAN_IMAGE_TYPES.includes(file.type)) {
      setError(t("Use a PNG, JPG or WebP image of the floor plan."));
      return;
    }
    setError(null);
    setStep({ kind: "analysing", stage: "Uploading", percent: 0 });
    try {
      const plan = await createRoomFromImage(file, num(size.height) || current.height, ({ stage, percent }) => setStep({ kind: "analysing", stage, percent }));
      if (!plan.rooms?.length) throw new Error(t("No rooms were found in this plan. Try a clearer image."));
      const first = plan.rooms.length === 1 ? plan.rooms[0] : null;
      setStep({ kind: "pick", plan, image: URL.createObjectURL(file), keep: true, ...sizeFields(first) });
    } catch (caught) {
      setError(message(caught));
      setStep({ kind: "upload" });
    }
  };

  // Paste a plan image (⌘V) while choosing one.
  useEffect(() => {
    if (!open || step.kind !== "upload") return;
    const onPaste = (event: ClipboardEvent) => {
      const file = Array.from(event.clipboardData?.files ?? []).find((f) => f.type.startsWith("image/"));
      if (file) void analyse(file);
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  });

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("Fit into my room")}</DialogTitle>
          <DialogDescription>{t("The furniture keeps its sizes and arrangement. Pieces that do not fit are marked in red for you to move.")}</DialogDescription>
        </DialogHeader>

        {step.kind === "choose" && (
          <div className="grid gap-3 sm:grid-cols-2">
            <Choice icon={<Ruler className="size-5" />} title={t("Enter my room dimensions")} text={t("Width, length and height of your room.")} onClick={() => setStep({ kind: "size" })} />
            <Choice icon={<FileImage className="size-5" />} title={t("Upload my 2D floor plan")} text={t("A PNG or JPG plan with one or more rooms: pick yours.")} onClick={() => setStep({ kind: "upload" })} />
          </div>
        )}

        {step.kind === "size" && (
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              const w = num(size.width), d = num(size.depth);
              if (!(w >= 1 && d >= 1 && w <= 50 && d <= 50)) return setError(t("Enter a width and length between 1 and 50 m."));
              void build([[0, 0], [w, 0], [w, d], [0, d]], t("My room"));
            }}
          >
            <div className="grid grid-cols-3 gap-3">
              <Field label={t("Width (m)")} value={size.width} onChange={(width) => setSize({ ...size, width })} />
              <Field label={t("Length (m)")} value={size.depth} onChange={(depth) => setSize({ ...size, depth })} />
              <Field label={t("Height (m)")} value={size.height} onChange={(height) => setSize({ ...size, height })} />
            </div>
            <Actions onBack={() => setStep({ kind: "choose" })} submit={t("Fit furniture")} />
          </form>
        )}

        {step.kind === "upload" && (
          <div className="space-y-4">
            <label className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-10 text-center text-sm text-slate-600 hover:border-brand-amber hover:bg-amber-50/40">
              <FileImage className="size-8 text-brand-amber" aria-hidden />
              <span className="font-semibold text-brand-navy">{t("Choose or paste your floor plan")}</span>
              <span className="text-xs">{t("PNG or JPG · paste with ⌘V / Ctrl+V")}</span>
              <input type="file" accept={PLAN_IMAGE_TYPES.join(",")} className="sr-only" onChange={(e) => e.target.files?.[0] && void analyse(e.target.files[0])} />
            </label>
            <div className="flex justify-start">
              <button type="button" onClick={() => setStep({ kind: "choose" })} className="h-9 rounded-xl px-3 text-sm font-semibold text-brand-navy ring-1 ring-slate-200">{t("Back")}</button>
            </div>
          </div>
        )}

        {step.kind === "analysing" && (
          <div className="space-y-3 py-6" role="status">
            <p className="flex items-center gap-2 text-sm font-semibold text-brand-navy"><LoaderCircle className="size-4 animate-spin" aria-hidden />{t(step.stage || "Analyzing")}</p>
            <Progress value={step.percent} />
            <p className="text-xs text-slate-500">{t("Reading rooms, walls, doors and windows from your plan…")}</p>
          </div>
        )}

        {step.kind === "pick" && <PickRoom step={step} onChange={setStep} onBack={() => setStep({ kind: "upload" })} onBuild={(floor, name, openings, measured) => void build(floor, name, openings, measured)} />}

        {step.kind === "building" && (
          <p className="flex items-center gap-2 py-6 text-sm font-semibold text-brand-navy" role="status"><LoaderCircle className="size-4 animate-spin" aria-hidden />{t("Building your room in 3D…")}</p>
        )}

        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      </DialogContent>
    </Dialog>
  );
}

/** The plan with its rooms outlined: click one (or pick it from the list), check its size, build it. */
function PickRoom({ step, onChange, onBack, onBuild }: {
  step: Extract<Step, { kind: "pick" }>;
  onChange: (step: Step) => void;
  onBack: () => void;
  onBuild: (floor: Vec2[], name: string, openings: { doors: Opening[]; windows: Opening[]; openings: Opening[] }, measured: Measured) => void;
}) {
  const t = useT();
  const { plan, image, roomId } = step;
  const room = plan.rooms.find((r) => r.id === roomId) ?? null;
  const summary = room ? roomSummary(room) : null;
  const uncertain = (plan.scale_confidence ?? 1) < 0.7 || Boolean((plan as { scale?: { estimated?: boolean } }).scale?.estimated);
  // Outlines over the image when the analysis returned the rooms in its pixels; else drawn in metres alone.
  const overlay = useMemo(() => {
    const px = (plan as unknown as { rooms_px?: { id: string; polygon: Vec2[] }[]; image_size?: { width: number; height: number } });
    if (px.rooms_px?.length && px.image_size) return { box: `0 0 ${px.image_size.width} ${px.image_size.height}`, rooms: px.rooms_px, image: true };
    const all = bounds(plan.rooms.flatMap((r) => r.polygon));
    return { box: `${all.minX - 0.2} ${all.minZ - 0.2} ${all.width + 0.4} ${all.depth + 0.4}`, rooms: plan.rooms.map((r) => ({ id: r.id, polygon: r.polygon })), image: false };
  }, [plan]);
  const select = (id: string) => onChange({ ...step, ...sizeFields(plan.rooms.find((entry) => entry.id === id) ?? null) });
  const w = num(step.width), d = num(step.depth);
  // One field corrected: the other two follow (proportions kept by default); the typed text stays as typed.
  const edit = (field: "width" | "depth" | "area", text: string) => {
    const value = num(text);
    const next = summary && value > 0 ? linkedSize({ width: w || summary.width, depth: d || summary.depth }, summary.fill, field, value, step.keep) : null;
    onChange({ ...step, confirmed: true, ...(next ? { width: String(next.width), depth: String(next.depth), area: String(next.area) } : {}), [field]: text });
  };
  // Printed on the plan (sizes or an area) = reliable; otherwise only a confident plan scale is, and the customer
  // confirms a measurement before building.
  const reliable = summary ? summary.source !== "measured" || !uncertain : false;
  const ready = w >= 1 && d >= 1 && w <= 50 && d <= 50 && (reliable || step.confirmed);
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-600">{t("Click the room for this furniture.")}</p>
      <div className="relative overflow-hidden rounded-xl border border-slate-200 bg-white">
        <svg viewBox={overlay.box} className="block h-auto max-h-[46dvh] w-full" role="group" aria-label={t("Rooms in your plan")}>
          {overlay.image && <image href={image} x={0} y={0} width="100%" height="100%" preserveAspectRatio="none" />}
          {overlay.rooms.map((r) => {
            const on = r.id === roomId;
            return (
              <polygon
                key={r.id}
                points={r.polygon.map((p) => p.join(",")).join(" ")}
                onClick={() => select(r.id)}
                className={`cursor-pointer transition-colors ${on ? "fill-amber-400/45 stroke-amber-500" : "fill-sky-400/10 stroke-sky-500 hover:fill-sky-400/30"}`}
                strokeWidth={overlay.image ? 3 : 0.05}
                vectorEffect="non-scaling-stroke"
              />
            );
          })}
        </svg>
      </div>
      <div className="flex flex-wrap gap-2">
        {plan.rooms.map((r) => {
          const s = roomSummary(r);
          return (
            <button key={r.id} type="button" aria-pressed={r.id === roomId} onClick={() => select(r.id)}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold ring-1 ${r.id === roomId ? "bg-brand-amber text-brand-navy ring-brand-amber" : "text-slate-600 ring-slate-200 hover:bg-slate-50"}`}>
              {r.name || t("Room")} · <span dir="ltr">{s.printedArea ?? s.area} m²</span>
            </button>
          );
        })}
      </div>
      {room && summary && (
        <form
          className="space-y-3 rounded-xl border border-slate-200 p-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!ready) return;
            const out = extractRoom(plan, room.id, { width: w, depth: d });
            onBuild(out.polygon, out.name || t("My room"), { doors: out.doors, windows: out.windows, openings: out.openings }, {
              width: w, length: d, ...(summary.printedArea ? { printed_area: summary.printedArea, area_text: room.dimensions?.area_text, area_source: room.dimensions?.area_source } : {}),
              ...(room.dimensions?.printed ? { printed: room.dimensions.printed } : {}),
            });
          }}
        >
          <div className="space-y-1">
            <p className="text-sm font-semibold text-brand-navy">
              {summary.name || t("Room")} — <span dir="ltr">{summary.printedArea ?? summary.area} m²</span>
            </p>
            <ul className="text-xs text-slate-600">
              <li>{t("Width")}: <span dir="ltr">{summary.source === "printed dimensions" ? "" : "≈ "}{summary.width} m</span></li>
              <li>{t("Length")}: <span dir="ltr">{summary.source === "printed dimensions" ? "" : "≈ "}{summary.depth} m</span></li>
              <li>{t("Measurement source")}: {t(summary.source === "printed dimensions" ? "Printed room dimensions" : summary.source === "printed area" ? "Printed room area" : "Measured on the drawing")}</li>
              {summary.source === "printed area" && <li>{t("Dimensions calculated from the room shape")}</li>}
            </ul>
          </div>
          {!reliable && (
            <p className="text-xs text-amber-800">{t("This plan has no printed measurements for this room. Check at least one of its sizes, or confirm them, before building.")}</p>
          )}
          <div className="grid grid-cols-3 gap-3">
            <Field label={t("Width (m)")} value={step.width} onChange={(text) => edit("width", text)} />
            <Field label={t("Length (m)")} value={step.depth} onChange={(text) => edit("depth", text)} />
            <Field label={t("Area (m²)")} value={step.area} max={2500} onChange={(text) => edit("area", text)} />
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
            <label className="inline-flex items-center gap-1.5">
              <input type="checkbox" checked={step.keep} onChange={(e) => onChange({ ...step, keep: e.target.checked })} /> {t("Keep the room's proportions")}
            </label>
            {!reliable && (
              <label className="inline-flex items-center gap-1.5 font-semibold text-brand-navy">
                <input type="checkbox" checked={step.confirmed} onChange={(e) => onChange({ ...step, confirmed: e.target.checked })} /> {t("These measurements are right")}
              </label>
            )}
          </div>
          <Actions onBack={onBack} submit={t("Build this room")} disabled={!ready} />
        </form>
      )}
      {!room && (
        <div className="flex justify-start">
          <button type="button" onClick={onBack} className="h-9 rounded-xl px-3 text-sm font-semibold text-brand-navy ring-1 ring-slate-200">{t("Back")}</button>
        </div>
      )}
    </div>
  );
}

function Choice({ icon, title, text, onClick }: { icon: React.ReactNode; title: string; text: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex flex-col items-start gap-2 rounded-2xl border border-slate-200 p-4 text-start transition hover:-translate-y-px hover:border-brand-amber hover:shadow-md">
      <span className="flex size-10 items-center justify-center rounded-xl bg-amber-50 text-brand-amber">{icon}</span>
      <span className="text-sm font-semibold text-brand-navy">{title}</span>
      <span className="text-xs text-slate-500">{text}</span>
    </button>
  );
}

function Field({ label, value, onChange, max = 50 }: { label: string; value: string; onChange: (value: string) => void; max?: number }) {
  return (
    <label className="text-xs font-medium text-slate-600">
      {label}
      <input type="number" inputMode="decimal" min={0.5} max={max} step={0.01} value={value} onChange={(e) => onChange(e.target.value)}
        className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm text-brand-navy focus:border-brand-amber focus:outline-none focus:ring-[3px] focus:ring-brand-amber/20" />
    </label>
  );
}

function Actions({ onBack, submit, disabled }: { onBack: () => void; submit: string; disabled?: boolean }) {
  const t = useT();
  return (
    <div className="flex items-center justify-between gap-2">
      <button type="button" onClick={onBack} className="h-10 rounded-xl px-4 text-sm font-semibold text-brand-navy ring-1 ring-slate-200">{t("Back")}</button>
      <button type="submit" disabled={disabled} className="h-10 rounded-xl bg-brand-amber px-5 text-sm font-semibold text-brand-navy disabled:opacity-50">{submit}</button>
    </div>
  );
}

type Measured = NonNullable<PlanGeometry["rooms"][number]["dimensions"]>;
const num = (value: string) => Number(value.replace(",", "."));
/** The size fields for a picked room (empty without one): what the plan printed, or the drawing at its scale. */
function sizeFields(room: PlanGeometry["rooms"][number] | null) {
  const s = room ? roomSummary(room) : null;
  return { roomId: room?.id ?? null, width: s ? String(s.width) : "", depth: s ? String(s.depth) : "", area: s ? String(s.area) : "", confirmed: false };
}
const round = (n: number) => Math.round(n * 10000) / 10000;
const message = (caught: unknown) => (caught instanceof Error ? caught.message : String(caught));
