"use client";

/** A collection's furnished room, read-only: its floor and walls (cut away so the furniture shows) and every piece at
 * its saved place, real size (the planner's normalizeModel: bottom-centre on the floor, one scale factor). The camera
 * frames the whole arrangement; Top view looks straight down. A click selects a piece. */

import { Suspense, useMemo, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { Bounds, OrbitControls, useGLTF } from "@react-three/drei";
import { Shape } from "three";
import { assetUrl } from "@/lib/api";
import { normalizeModel } from "@/lib/plan/modelNormalization";
import type { SceneItem } from "@/lib/collections/scene";
import { useT } from "@/lib/i18n";

type Geometry = { rooms?: { polygon?: [number, number][] }[]; walls?: { start: [number, number]; end: [number, number]; thickness?: number; height?: number }[]; height?: number };

function Piece({ item, selected, onSelect }: { item: SceneItem; selected: boolean; onSelect: (id: string) => void }) {
  const { scene } = useGLTF(assetUrl(item.glbUrl));
  // ponytail: the scene's material edits are not replayed here (the planner and item editor show them).
  const object = useMemo(() => normalizeModel(scene, { width: item.width_m, height: item.height_m, depth: item.depth_m }, item.modelId, Boolean(item.stretch)).object,
    [scene, item.width_m, item.height_m, item.depth_m, item.modelId, item.stretch]);
  return (
    <group position={[item.x, item.y ?? 0, item.z]} rotation={[0, (item.rotation_y * Math.PI) / 180, 0]}
      onClick={(e) => { e.stopPropagation(); onSelect(item.instanceId); }}>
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

export function CollectionRoom({ geometry, items, selected, onSelect }: { geometry: Geometry; items: SceneItem[]; selected: string | null; onSelect: (id: string | null) => void }) {
  const t = useT();
  const [top, setTop] = useState(false);
  const floors = useMemo(() => (geometry.rooms ?? []).filter((r) => (r.polygon?.length ?? 0) >= 3).map((r) => new Shape(r.polygon!.map(([x, z]) => ({ x, y: z }) as never))), [geometry]);
  const span = Math.max(4, ...items.map((i) => Math.hypot(i.x, i.z) + i.width_m));
  return (
    <div className="relative h-full min-h-[22rem] w-full overflow-hidden rounded-2xl bg-[radial-gradient(ellipse_at_50%_40%,#ffffff_0%,#f1f5f9_100%)]">
      <Canvas key={top ? "top" : "orbit"} shadows dpr={[1, 2]} camera={{ fov: 40, position: top ? [0, span * 2, 0.001] : [span, span * 0.9, span] }} onPointerMissed={() => onSelect(null)}>
        <ambientLight intensity={0.6 * Math.PI} />
        <directionalLight position={[6, 10, 4]} intensity={0.7 * Math.PI} castShadow />
        <Bounds fit clip observe margin={1.15}>
          <group>
            {floors.map((shape, i) => (
              <mesh key={i} rotation={[Math.PI / 2, 0, 0]} receiveShadow>
                <shapeGeometry args={[shape]} />
                <meshStandardMaterial color="#e7d8c3" side={2} />
              </mesh>
            ))}
            {(geometry.walls ?? []).map((w, i) => {
              const dx = w.end[0] - w.start[0], dz = w.end[1] - w.start[1];
              const h = Math.min(w.height ?? geometry.height ?? 2.8, 0.9); // cut away: the furniture stays in view
              return (
                <mesh key={i} position={[(w.start[0] + w.end[0]) / 2, h / 2, (w.start[1] + w.end[1]) / 2]} rotation={[0, -Math.atan2(dz, dx), 0]}>
                  <boxGeometry args={[Math.hypot(dx, dz), h, w.thickness ?? 0.12]} />
                  <meshStandardMaterial color="#f4f1ec" />
                </mesh>
              );
            })}
            {items.map((item) => item.glbUrl ? (
              <Suspense key={item.instanceId} fallback={<Placeholder item={item} />}>
                <Piece item={item} selected={selected === item.instanceId} onSelect={onSelect} />
              </Suspense>
            ) : <Placeholder key={item.instanceId} item={item} />)}
          </group>
        </Bounds>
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
