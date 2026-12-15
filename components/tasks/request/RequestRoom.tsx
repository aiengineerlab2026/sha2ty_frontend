"use client";

import { Suspense, useEffect, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { Bounds, ContactShadows } from "@react-three/drei";
import { OrbitControls } from "@/components/three/OrbitControls";
import { BESIDE_SPIN, SpinButton } from "@/components/three/SpinButton";
import { Box, LoaderCircle } from "lucide-react";
import { useT } from "@/lib/i18n";
import { supabase } from "@/lib/supabase/client";
import { FloorPlanViewer } from "@/components/plan/FloorPlanViewer";
import { FurnitureObject } from "@/components/plan/FurnitureObject";
import { ZoomLimit } from "@/components/three/ZoomLimit";
import { GALLERY } from "@/lib/plan/roomMaterials";
import type { CameraView } from "@/lib/plan/coordinateSystem";
import type { PlacedItem, PlanGeometry } from "@/lib/plan/types";

const none = () => undefined;

/** A room request's room, read-only: the whole room in 3D (or 2D), or one of its pieces alone. Anyone who can see the
 * request can read its plan (supabase/request_rooms.sql), so vendors see what they are bidding on. */
export function RequestRoom({ planId, className = "", alone: shown, onAlone }: { planId: string; className?: string; alone?: string | null; onAlone?: (id: string | null) => void }) {
  const t = useT();
  const [plan, setPlan] = useState<{ geometry: PlanGeometry; items: PlacedItem[] } | null | "missing">(null);
  const [own, setOwn] = useState<string | null>(null);
  const alone = shown !== undefined ? shown : own;
  const setAlone = onAlone ?? setOwn;
  const [view, setView] = useState<CameraView>("iso");
  const [spin, setSpin] = useState(false); // Rotate: a slow turn until a hand moves the view
  const [boxes, setBoxes] = useState(false); // dimension boxes on the piece alone (development only, as in the planner)
  useEffect(() => {
    let live = true;
    void supabase().from("floor_plans").select("geometry,items").eq("id", planId).maybeSingle()
      .then(({ data }) => live && setPlan(data?.geometry ? { geometry: data.geometry as PlanGeometry, items: (data.items ?? []) as PlacedItem[] } : "missing"));
    return () => { live = false; };
  }, [planId]);

  if (plan === "missing") return null; // before request_rooms.sql (or a deleted plan): the items list still shows
  const pieces = plan ? plan.items.filter((i) => i.category !== "door") : [];
  const piece = pieces.find((i) => i.instanceId === alone) ?? null;
  const chip = (on: boolean) => `inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold transition ${on ? "bg-brand-navy text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`;
  return (
    <section className={`flex min-h-[420px] flex-col overflow-hidden rounded-[20px] border border-slate-200 bg-white ${className}`}>
      <div className="flex items-center gap-2 overflow-x-auto border-b border-slate-100 p-2.5 [scrollbar-width:thin]">
        <button type="button" aria-pressed={!piece} onClick={() => setAlone(null)} className={chip(!piece)}>
          <Box className="size-4" aria-hidden /> {t("Whole room")}
        </button>
        {pieces.map((i) => (
          <button key={i.instanceId} type="button" aria-pressed={i.instanceId === alone} onClick={() => setAlone(i.instanceId)} className={chip(i.instanceId === alone)}>
            <span dir="auto" className="max-w-40 truncate">{i.title}</span>
          </button>
        ))}
      </div>
      <div className="relative min-h-0 flex-1" style={{ background: GALLERY.bg }}>
        {!plan ? (
          <LoaderCircle className="absolute inset-0 m-auto size-6 animate-spin text-slate-400" aria-label={t("Loading…")} />
        ) : piece ? (
          <>
            <Suspense fallback={<LoaderCircle className="absolute inset-0 m-auto size-6 animate-spin text-slate-400" aria-hidden />}>
              <Canvas shadows dpr={[1, 2]} camera={{ fov: 38, position: [2.6, 1.9, 2.6] }}>
                <hemisphereLight args={["#ffffff", GALLERY.floor, 0.6 * Math.PI]} />
                <directionalLight position={[4, 6, 3]} intensity={0.8 * Math.PI} castShadow />
                <ZoomLimit>
                  <Bounds fit clip observe margin={1.25}>
                    <FurnitureObject key={piece.instanceId} item={{ ...piece, x: 0, y: 0, z: 0, rotation_y: 0, warnings: [] }} selected={false} showDimensions={boxes} onSelect={none} />
                  </Bounds>
                </ZoomLimit>
                <ContactShadows position={[0, 0.002, 0]} scale={6} blur={2.2} far={2} opacity={0.4} color="#2D2014" />
                <OrbitControls makeDefault enableDamping maxPolarAngle={Math.PI / 2 - 0.05} autoRotate={spin} autoRotateSpeed={1.2} zoomButtons={BESIDE_SPIN} onStart={() => setSpin(false)} />
              </Canvas>
            </Suspense>
            {process.env.NODE_ENV !== "production" && (
              <label className="absolute end-3 top-3 z-10 flex h-9 items-center gap-1 rounded-lg bg-black/60 px-2 py-1 text-[11px] text-white">
                <input type="checkbox" checked={boxes} onChange={() => setBoxes((v) => !v)} /> Dimension boxes (dev)
              </label>
            )}
            <p className="pointer-events-none absolute bottom-3 start-3 rounded-full bg-white/90 px-3 py-1.5 text-xs text-slate-700 shadow-sm ring-1 ring-slate-200" dir="ltr">
              {piece.width_m.toFixed(2)} × {piece.depth_m.toFixed(2)} × {piece.height_m.toFixed(2)} m
            </p>
          </>
        ) : (
          <>
            <div className="absolute inset-0">
              <FloorPlanViewer
                geometry={plan.geometry}
                items={plan.items}
                selectedId={null}
                view={view}
                showGrid={false}
                lowWalls={Boolean(plan.geometry.room_set)}
                gallery={Boolean(plan.geometry.room_set)}
                onSelect={(id) => id && setAlone(id)}
                placing={null}
                onPlace={none}
                onCancelPlacing={none}
                onMove={none}
                onItemNormalized={none}
                spin={spin}
                zoomButtons={BESIDE_SPIN}
                onSpinStop={() => setSpin(false)}
              />
            </div>
            <div className="absolute start-3 top-3 z-10 flex rounded-xl bg-white/90 p-1 shadow-sm ring-1 ring-slate-200">
              {(["iso", "2d"] as const).map((v) => (
                <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}
                  className={`h-8 rounded-lg px-3 text-xs font-semibold ${view === v ? "bg-brand-navy text-white" : "text-slate-600 hover:text-brand-navy"}`}>
                  {v === "iso" ? "3D" : "2D"}
                </button>
              ))}
            </div>
            <p className="pointer-events-none absolute bottom-3 start-3 z-10 max-w-[calc(100%-11rem)] rounded-2xl bg-white/90 px-3 py-1.5 text-xs text-slate-700 shadow-sm ring-1 ring-slate-200">
              {t("Click a piece, or pick it above, to see it alone.")}
            </p>
          </>
        )}
        {plan && (piece || view !== "2d") && <SpinButton on={spin} onToggle={() => setSpin((on) => !on)} className="bottom-3 end-3" />}
      </div>
    </section>
  );
}
