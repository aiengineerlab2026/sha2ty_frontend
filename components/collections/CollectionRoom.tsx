"use client";

/** A collection's furnished room, read-only: its floor and walls (cut away so the furniture shows) and every piece at
 * its saved place, real size (the planner's normalizeModel: bottom-centre on the floor, one scale factor). The camera
 * frames the whole arrangement; Top view looks straight down. Pieces are not picked here: the furniture list highlights
 * one, and customising (or, for the owner, the planner) is where they are moved and changed. */

import { Suspense, useEffect, useMemo, useState } from "react";
import { ZoomLimit } from "@/components/three/ZoomLimit";
import { Canvas } from "@react-three/fiber";
import { Bounds, ContactShadows, OrbitControls, useGLTF } from "@react-three/drei";
import { Shape } from "three";
import { GALLERY, galleryFloorTexture } from "@/lib/plan/roomMaterials";
import { assetUrl } from "@/lib/api";
import { Rug } from "@/components/plan/FloorPlanViewer";
import type { PlacedRug } from "@/lib/plan/types";
import { normalizeModel } from "@/lib/plan/modelNormalization";
import { applyPoses, assembliesOf, prepare, replayEdits } from "@/components/vendor/ModelViewer";
import type { PlacedItem } from "@/lib/plan/types";
import type { SceneItem } from "@/lib/collections/scene";
import { useT } from "@/lib/i18n";

type Geometry = { rooms?: { polygon?: [number, number][] }[]; walls?: { start: [number, number]; end: [number, number]; thickness?: number; height?: number; elevation?: number }[]; height?: number; rugs?: PlacedRug[] };

function Piece({ item, selected }: { item: SceneItem; selected: boolean }) {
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
  return (
    <group position={[item.x, item.y ?? 0, item.z]} rotation={[0, (item.rotation_y * Math.PI) / 180, 0]}>
      <primitive object={object} />
      {selected && (
        <mesh position={[0, item.height_m / 2, 0]}>
          <boxGeometry args={[item.width_m + 0.04, item.height_m + 0.04, item.depth_m + 0.04]} />
          <meshBasicMaterial color="#f2a33a" wireframe />
        </mesh>
      )}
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

export function CollectionRoom({ geometry, items, selected }: { geometry: Geometry; items: SceneItem[]; selected: string | null }) {
  const t = useT();
  const [top, setTop] = useState(false);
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
    <div className="relative h-full min-h-[22rem] w-full overflow-hidden rounded-2xl" style={{ background: GALLERY.bg }}>
      <Canvas key={top ? "top" : "orbit"} shadows dpr={[1, 2]} camera={{ fov: 40, position: top ? [0, span * 2, 0.001] : [span, span * 0.9, span] }}>
        <hemisphereLight args={["#ffffff", GALLERY.floor, 0.55 * Math.PI]} />
        <directionalLight position={[center[0] + 6, 10, center[1] + 4]} intensity={0.75 * Math.PI} castShadow />
        <ZoomLimit>
        <Bounds fit clip observe margin={1.15}>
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
                <Piece item={item} selected={selected === item.instanceId} />
              </Suspense>
            ) : <Placeholder key={item.instanceId} item={item} />)}
          </group>
        </Bounds>
        </ZoomLimit>
        <OrbitControls makeDefault enableDamping maxPolarAngle={top ? 0.01 : Math.PI / 2.05} />
      </Canvas>
      <div className="absolute end-3 top-3 flex rounded-full bg-white/90 p-1 text-xs font-semibold shadow-sm ring-1 ring-slate-200">
        {[false, true].map((v) => (
          <button key={String(v)} type="button" onClick={() => setTop(v)} aria-pressed={top === v}
            className={`rounded-full px-3 py-1.5 ${top === v ? "bg-brand-navy text-white" : "text-slate-600"}`}>{t(v ? "Top view" : "3D view")}</button>
        ))}
      </div>
    </div>
  );
}
