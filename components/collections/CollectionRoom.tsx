"use client";

/** A collection's furnished room, read-only: its floor and walls (cut away so the furniture shows) and every piece at
 * its saved place, real size (the planner's normalizeModel: bottom-centre on the floor, one scale factor). The camera
 * frames the whole arrangement; Top view looks straight down. A piece clicked here (or picked in the row under the room
 * or in the furniture list) is shown alone with its width, depth and height on it; customising (or, for the owner, the
 * planner) is where pieces are moved and changed. */

import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Box } from "lucide-react";
import { FurnitureObject } from "@/components/plan/FurnitureObject";
import { ALL_AXES, type SizeAxes } from "@/components/three/MeshDimensions";
import { SizeBar } from "@/components/three/SizeBar";
import { ZoomLimit } from "@/components/three/ZoomLimit";
import { Canvas, useThree } from "@react-three/fiber";
import { Bounds, ContactShadows, useBounds, useGLTF } from "@react-three/drei";
import { OrbitControls, TURN_AND_PINCH } from "@/components/three/OrbitControls";
import { BESIDE_SPIN, SpinButton } from "@/components/three/SpinButton";
import { Shape, type Vector3 } from "three";
import { GALLERY, galleryFloorTexture } from "@/lib/plan/roomMaterials";
import { assetUrl } from "@/lib/api";
import { Rug } from "@/components/plan/FloorPlanViewer";
import type { PlacedRug } from "@/lib/plan/types";
import { sizeText, type SizeUnit } from "@/lib/plan/meshDimensions";
import { normalizeModel, type Dimensions } from "@/lib/plan/modelNormalization";
import { applyPoses, assembliesOf, prepare, replayEdits } from "@/components/vendor/ModelViewer";
import type { PlacedItem } from "@/lib/plan/types";
import type { SceneItem } from "@/lib/collections/scene";
import { useT } from "@/lib/i18n";

type Geometry = { rooms?: { polygon?: [number, number][] }[]; walls?: { start: [number, number]; end: [number, number]; thickness?: number; height?: number; elevation?: number }[]; height?: number; rugs?: PlacedRug[] };

function Piece({ item, onPick }: { item: SceneItem; onPick: () => void }) {
  const { scene } = useGLTF(assetUrl(item.glbUrl));
  const object = useMemo(() => normalizeModel(scene, { width: item.width_m, height: item.height_m, depth: item.depth_m }, item.modelId, Boolean(item.stretch)).object,
    [scene, item.width_m, item.height_m, item.depth_m, item.modelId, item.stretch]);
  // The saved fabrics, colours and part edits, as in the planner: each piece's meshes get their own materials
  // (prepare), so two copies of one model show their own fabrics.
  const edits = item as SceneItem & Pick<PlacedItem, "materialEdits" | "partPoses" | "partDocument" | "removedParts">;
  useEffect(() => {
    const custom = Object.keys(edits.materialEdits ?? {}).length || Object.keys(edits.partPoses ?? {}).length || edits.removedParts?.length;
    if (!custom) return;
    const { slots } = prepare(object, edits.partDocument ?? null);
    void replayEdits(slots, edits.materialEdits).then(() => {
      applyPoses(slots, edits.partPoses, assembliesOf(edits.partDocument?.animation));
      for (const slot of slots) if (edits.removedParts?.includes(slot.id)) slot.mesh.visible = false;
    });
  }, [object, edits.materialEdits, edits.partPoses, edits.partDocument, edits.removedParts]);
  useEffect(() => () => { document.body.style.cursor = ""; }, []); // clicked: gone from under the pointer
  return (
    <group position={[item.x, item.y ?? 0, item.z]} rotation={[0, (item.rotation_y * Math.PI) / 180, 0]}
      onClick={(e) => { e.stopPropagation(); if (e.delta <= 5) onPick(); }} // a drag that ends on a piece turns the view, it picks nothing
      onPointerOver={(e) => { e.stopPropagation(); document.body.style.cursor = "pointer"; }}
      onPointerOut={() => { document.body.style.cursor = ""; }}>
      <primitive object={object} />
    </group>
  );
}

/** Walls as a short kerb, as in the room editor: the whole room and its furniture always in view, from any side. */
const LOW_WALL = 0.3;

type Wall = NonNullable<Geometry["walls"]>[number];

function GalleryWall({ wall }: { wall: Wall }) {
  const dx = wall.end[0] - wall.start[0], dz = wall.end[1] - wall.start[1];
  const height = Math.min(wall.height ?? LOW_WALL, LOW_WALL);
  return (
    <mesh position={[(wall.start[0] + wall.end[0]) / 2, height / 2, (wall.start[1] + wall.end[1]) / 2]} rotation={[0, -Math.atan2(dz, dx), 0]} castShadow receiveShadow>
      <boxGeometry args={[Math.hypot(dx, dz), height, wall.thickness ?? 0.12]} />
      <meshStandardMaterial color={GALLERY.wall} roughness={0.95} />
    </mesh>
  );
}

/** A piece still loading, or still being made (no file yet): its box at its (estimated) size, so the room never looks
 * emptier than it is. */
function Placeholder({ item }: { item: SceneItem }) {
  return (
    <mesh position={[item.x, (item.y ?? 0) + item.height_m / 2, item.z]} rotation={[0, (item.rotation_y * Math.PI) / 180, 0]}>
      <boxGeometry args={[item.width_m, item.height_m, item.depth_m]} />
      <meshStandardMaterial color="#cbd5e1" transparent opacity={0.5} />
    </mesh>
  );
}

const none = () => undefined;

/** Where the camera looks from before Bounds frames what is shown: again for a piece, the room and the top view, which
 * share one canvas. Inside Bounds, so it runs first. */
function View({ from, top = false }: { from: [number, number, number]; top?: boolean }) {
  const bounds = useBounds();
  const get = useThree((state) => state.get);
  const was = useRef(top);
  useLayoutEffect(() => {
    const { camera, controls } = get();
    camera.position.set(...from);
    (controls as unknown as { target: Vector3 } | null)?.target.set(0, 0, 0);
    camera.lookAt(0, 0, 0);
    if (was.current === top) return; // just shown: Bounds frames it itself
    was.current = top;
    bounds.refresh().clip().fit();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a new view moves the camera; nothing else may
  }, [top]);
  return null;
}

/** One piece alone, at the origin, its sizes on it (cm). */
function Alone({ item, sizes, unit, axes, onPart, onWhole }: { item: SceneItem; sizes: boolean; unit: SizeUnit; axes: SizeAxes; onPart: (size: Dimensions | null) => void; onWhole: (size: Dimensions) => void }) {
  const placed = useMemo(() => ({ ...item, title: item.title ?? "", company: "", x: 0, y: 0, z: 0, rotation_y: 0, warnings: [] }) as unknown as PlacedItem, [item]);
  const t = useT();
  return (
    <>
      <ZoomLimit>
        <Bounds fit clip observe margin={2}>
          <View from={[2.6, 1.9, 2.6]} />
          <FurnitureObject item={placed} selected={false} sizesIn={sizes ? t("cm") : undefined} measure={sizes} measureTint="#e11d48" sizeAxes={axes} sizeUnit={unit} onMeasuredMesh={onPart} onNormalized={(report) => onWhole(report.finalSize)} onSelect={none} />
        </Bounds>
      </ZoomLimit>
      <ContactShadows position={[0, 0.002, 0]} scale={6} blur={2.2} far={2} opacity={0.4} color="#2D2014" />
    </>
  );
}

export function CollectionRoom({ geometry, items, selected: shown, onSelect: pickShown, compact = false }: { geometry: Geometry; items: SceneItem[]; selected: string | null; onSelect?: (id: string | null) => void; /** The mobile app's 3D pane: dimension tools sit at the top, not under the web page's photo/3D tabs. */ compact?: boolean }) {
  const t = useT();
  // The page's choice when it keeps one (so its furniture list can pick too), this view's own otherwise.
  const [own, setOwn] = useState<string | null>(null);
  const selected = pickShown ? shown : own;
  const onSelect = pickShown ?? setOwn;
  const alone = items.find((i) => i.instanceId === selected && i.glbUrl) ?? null;
  const [spin, setSpin] = useState(false); // Rotate: a slow turn until a hand moves the view
  const stop = () => setSpin(false);
  const chip = (on: boolean) => `inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold shadow-sm transition ${on ? "bg-brand-navy text-white" : "bg-white/95 text-slate-700 ring-1 ring-slate-200 hover:bg-white"}`;
  const [top, setTop] = useState(false);
  const [sizes, setSizes] = useState(false); // the piece alone: its width, depth and height on it, when ticked
  const [axes, setAxes] = useState<SizeAxes>(ALL_AXES);
  const [unit, setUnit] = useState<SizeUnit>("cm");
  const [part, setPart] = useState<Dimensions | null>(null); // ... or one of its parts', when one was clicked
  const [real, setReal] = useState<{ id: string; size: Dimensions } | null>(null); // the piece as drawn, once loaded
  const whole = !alone ? null : real?.id === alone.instanceId ? real.size : { width: alone.width_m, height: alone.height_m, depth: alone.depth_m };
  const floors = useMemo(() => (geometry.rooms ?? []).filter((r) => (r.polygon?.length ?? 0) >= 3).map((r) => new Shape(r.polygon!.map(([x, z]) => ({ x, y: z }) as never))), [geometry]);
  // The plan's centre and size: which side each wall faces, and where the furniture's shadows fall.
  const { center, size } = useMemo(() => {
    const pts = (geometry.rooms ?? []).flatMap((r) => r.polygon ?? []);
    if (!pts.length) return { center: [0, 0] as [number, number], size: 8 };
    const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
    return { center: [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2] as [number, number], size: Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) };
  }, [geometry]);
  const span = Math.max(4, ...items.map((i) => Math.hypot(i.x, i.z) + i.width_m));
  return (
    <div className="relative flex h-full min-h-[22rem] w-full flex-col overflow-hidden rounded-2xl" style={{ background: GALLERY.bg }}>
      <div className="relative min-h-0 flex-1">
      {alone ? (
        <p className="pointer-events-none absolute bottom-3 start-3 max-w-[calc(100%-11rem)] truncate rounded-full bg-white/95 px-3 py-1.5 text-sm font-semibold text-brand-navy shadow-sm ring-1 ring-slate-200">
          <span dir="auto">{alone.title}</span>{whole && !part && <> · {t("Width")} {sizeText(whole.width, unit)} × {t("Depth")} {sizeText(whole.depth, unit)} × {t("Height")} {sizeText(whole.height, unit)} {t(unit)}</>}
        </p>
      ) : null}
      {alone && (
        <div className={`pointer-events-none absolute inset-x-3 z-10 flex flex-col items-center gap-1.5 ${compact ? "top-3" : "top-[4.5rem]"}`}>
          <div className="pointer-events-auto max-w-full">
            <SizeBar on={sizes} onToggle={() => setSizes((on) => !on)} axes={axes} onAxes={setAxes} unit={unit} onUnit={setUnit} size={part ?? whole} fine={Boolean(part)} />
          </div>
          {sizes && (
            <p className="rounded-full bg-white/90 px-3 py-1.5 text-xs font-medium leading-snug text-slate-600 shadow-sm ring-1 ring-slate-200">
              {t("Select any mesh to see its dimensions.")}
            </p>
          )}
        </div>
      )}
      {/* One canvas for the room, the top view and a piece: a new one would start a new WebGL context and send every
          model to the graphics card again. */}
      <Canvas shadows dpr={[1, 2]} camera={{ fov: 40, position: [span, span * 0.9, span] }}>
        <hemisphereLight args={["#ffffff", GALLERY.floor]} intensity={(alone ? 0.6 : 0.55) * Math.PI} />
        <directionalLight position={alone ? [4, 6, 3] : [center[0] + 6, 10, center[1] + 4]} intensity={(alone ? 0.8 : 0.75) * Math.PI} castShadow />
        {alone ? (
          <Suspense key={alone.instanceId} fallback={<Placeholder item={{ ...alone, x: 0, y: 0, z: 0, rotation_y: 0 }} />}>
            <Alone item={alone} sizes={sizes} unit={unit} axes={axes} onPart={setPart} onWhole={(size) => setReal({ id: alone.instanceId, size })} />
          </Suspense>
        ) : (
        <ZoomLimit key="room">
        <Bounds fit clip observe margin={1.15}>
          <View from={top ? [0, span * 2, 0.001] : [span, span * 0.9, span]} top={top} />
          <group>
            {floors.map((shape, i) => (
              <mesh key={i} rotation={[Math.PI / 2, 0, 0]} receiveShadow>
                <shapeGeometry args={[shape]} />
                <meshStandardMaterial map={galleryFloorTexture() ?? undefined} roughness={0.8} side={2} />
              </mesh>
            ))}
            {(geometry.walls ?? []).filter((w) => !w.elevation).map((w, i) => (
              <GalleryWall key={i} wall={w} />
            ))}
            <ContactShadows position={[center[0], 0.004, center[1]]} scale={size + 1} blur={2.4} far={2} opacity={0.4} color="#2D2014" resolution={1024} />
            {/* Carpets laid in the planner (the plan's geometry), drawn as there. */}
            {(geometry.rugs ?? []).map((rug) => <Rug key={rug.id} rug={rug} />)}
            {items.map((item) => item.glbUrl ? (
              <Suspense key={item.instanceId} fallback={<Placeholder item={item} />}>
                <Piece item={item} onPick={() => onSelect?.(item.instanceId)} />
              </Suspense>
            ) : <Placeholder key={item.instanceId} item={item} />)}
          </group>
        </Bounds>
        </ZoomLimit>
        )}
        <OrbitControls makeDefault enableDamping maxPolarAngle={alone ? Math.PI / 2 - 0.05 : top ? 0.01 : Math.PI / 2.05} autoRotate={spin} autoRotateSpeed={1.2} zoomButtons={BESIDE_SPIN} touches={compact ? TURN_AND_PINCH : undefined} onStart={stop} />
      </Canvas>
      <SpinButton on={spin} onToggle={() => setSpin((on) => !on)} className="bottom-3 end-3" />
      </div>
      {!alone && <div className="absolute end-3 top-[4.5rem] flex rounded-full sm:top-3 bg-white/90 p-1 text-xs font-semibold shadow-sm ring-1 ring-slate-200">
        {[false, true].map((v) => (
          <button key={String(v)} type="button" onClick={() => setTop(v)} aria-pressed={top === v}
            className={`rounded-full px-3 py-1.5 ${top === v ? "bg-brand-navy text-white" : "text-slate-600"}`}>{t(v ? "Top view" : "3D view")}</button>
        ))}
      </div>}
      {/* The whole room, or one piece alone with its sizes. */}
      {items.some((i) => i.glbUrl) && <div className="flex shrink-0 gap-2 overflow-x-auto border-t border-black/5 bg-white/70 p-2.5 [scrollbar-width:thin]">
        <button type="button" aria-pressed={!alone} onClick={() => onSelect(null)} className={chip(!alone)}>
          <Box className="size-4" aria-hidden /> {t("Whole room")}
        </button>
        {items.filter((i) => i.glbUrl).map((i) => (
          <button key={i.instanceId} type="button" aria-pressed={i.instanceId === alone?.instanceId} onClick={() => onSelect(i.instanceId)} className={chip(i.instanceId === alone?.instanceId)}>
            <span dir="auto" className="max-w-40 truncate">{i.title ?? t("Piece")}</span>
          </button>
        ))}
      </div>}
    </div>
  );
}
