"use client";

import { assetUrl } from "@/lib/api";
import { tilted } from "@/lib/plan/placementValidation";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Box3, Group, Mesh, Vector3, type Object3D } from "three";
import { choosePart } from "@/lib/vendor/parts3d";
import { Edges, useGLTF } from "@react-three/drei";
import { DimensionLabels, MeshDimensions, type SizeAxes } from "@/components/three/MeshDimensions";
import { dragged } from "@/components/three/OrbitControls";
import { meshByKey, meshKey, type SizeUnit } from "@/lib/plan/meshDimensions";
import { alignLike, normalizeModel, type Dimensions, type NormalizationReport } from "@/lib/plan/modelNormalization";
import type { PlacedItem } from "@/lib/plan/types";
import type { PartInfo } from "@/lib/vendor/parts";
import { Animator, applyPoses, assembliesOf, movableParts, DRAG, hoverHit, partBox, prepare, replayEdits, reseat, restOf, SelectionOutline, slotHit, toggleHit, type Slot } from "@/components/vendor/ModelViewer";
import { enabledAnimations, type AnimationConfig } from "@/lib/vendor/animation";

const DEV = process.env.NODE_ENV !== "production";

type Hit = {
  stopPropagation: () => void;
  object: Object3D;
  delta: number;
  face?: { materialIndex?: number } | null;
  ctrlKey?: boolean;
  metaKey?: boolean;
  intersections?: { object: Object3D; distance: number; face?: { materialIndex?: number } | null }[];
};

/** The part under the pointer: everything in the ray, by priority (added parts, through open fronts); else the nearest. */
function partAt(slots: Slot[], event: Hit): string | null {
  let node: Object3D | null = event.object;
  while (node && !(node as Mesh).isMesh) node = node.parent;
  const mesh = node as Mesh | null;
  const hits = event.intersections?.length ? event.intersections : mesh ? [{ object: mesh, distance: 0, face: event.face }] : [];
  const parts = hits.flatMap((h) => {
    const m = h.object as Mesh;
    if (!m.isMesh) return [];
    const slot = slotHit(slots, m, Array.isArray(m.material) ? h.face?.materialIndex ?? 0 : 0);
    return slot ? [{ id: slot.id, distance: h.distance, added: false, open: false, visible: m.visible }] : [];
  });
  return choosePart(parts, 0.003) ?? (mesh ? slotHit(slots, mesh, Array.isArray(mesh.material) ? event.face?.materialIndex ?? 0 : 0)?.id ?? null : null);
}

export function FurnitureObject({
  item,
  selected,
  showDimensions,
  sizesIn,
  measure = false,
  onMeasuredMesh,
  sizeUnit,
  onSelect,
  onNormalized,
  onParts,
  onMeasured,
  editing = false,
  alsoParts,
  partId = null,
  showPartSizes = false,
  sizeAxes,
  measureTint,
  onPickPart,
  interactive = true,
  onMovable,
  onPress,
}: {
  /** The left button pressed on the model: a drag may start (the viewer moves it while the button is held). */
  onPress?: () => void;
  item: PlacedItem;
  selected: boolean;
  showDimensions?: boolean;
  /** For anyone (not only development): width, depth and height on the model, in cm, with this unit word (cm, سم). */
  sizesIn?: string;
  /** A click on one mesh of the model lights it and shows its own size instead; on it again, or off it, the whole
   * model's size is back. (In edit mode the selected part's size shows without it.) */
  measure?: boolean;
  /** The size (metres) of the one mesh measured now; null: none, the whole model's is shown. */
  onMeasuredMesh?: (size: Dimensions | null) => void;
  /** The sizes' unit (cm when unset). */
  sizeUnit?: SizeUnit;
  onSelect: () => void;
  onNormalized?: (report: NormalizationReport) => void;
  onParts?: (id: string, parts: PartInfo[], separated: boolean) => void;
  /** Size after per-mesh edits, plus each part's surface area. Collision uses this size. */
  onMeasured?: (id: string, size: Dimensions, areas: Record<string, number>) => void;
  editing?: boolean;
  /** Meshes selected besides `partId`, outlined as well. */
  alsoParts?: string[];
  partId?: string | null;
  /** Edit mode: size lines on the selected mesh. Off: none. */
  showPartSizes?: boolean;
  /** Which of width, depth and height to draw (all of them when unset). */
  sizeAxes?: SizeAxes;
  /** Overlay on a mesh picked for its size (collection: a red wash). */
  measureTint?: string;
  /** `add`: shift / ctrl / ⌘ held (add the mesh to the selection, or take it out). */
  onPickPart?: (id: string, add?: boolean) => void;
  /** false while another tool owns the pointer (panning, placing, drawing): clicks pass through. */
  interactive?: boolean;
  /** Movable parts: the configuration checked on this model's meshes, or one opened / closed by a click on it. */
  onMovable?: (change: { config?: AnimationConfig; toggle?: string }) => void;
}) {
  const { scene } = useGLTF(assetUrl(item.glbUrl));
  const placed = useRef<Group>(null);
  const slots = useRef<Slot[]>([]);
  const prepared = useRef<Object3D | null>(null);
  const [slotRev, setSlotRev] = useState(0);
  const [animSlots, setAnimSlots] = useState<Slot[]>([]); // slots.current, for the animation player
  const lit = useRef<Mesh[]>([]);
  const [meshAt, setMeshAt] = useState<string | null>(null); // the mesh measured (meshKey)

  // Normalisation depends only on the source and the catalogue size — never on the item's
  // position, rotation, the room or the camera — so dragging/rotating cannot change scale.
  const { object: closed, report } = useMemo(
    () => normalizeModel(scene, { width: item.width_m, height: item.height_m, ...(item.depth_m > 0 ? { depth: item.depth_m } : {}) }, item.modelId, Boolean(item.stretch)),
    [scene, item.width_m, item.height_m, item.depth_m, item.modelId, item.stretch],
  );
  // The open state (a wardrobe): its own file, placed exactly like the closed one (same scale, rotation, origin), so
  // switching never moves or resizes the item. Edits and part poses are by part id, the same in both states.
  const open = item.state === "open" && item.openGlbUrl ? item.openGlbUrl : null;
  const { scene: openScene } = useGLTF(assetUrl(open ?? item.glbUrl)); // the closed file again (cached) when closed
  const object = useMemo(() => (open ? alignLike(openScene, closed) : closed), [open, openScene, closed]);

  useEffect(() => {
    onNormalized?.(report);
    // report is recomputed only with `object`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [report]);

  // Movable parts play on the closed file (the open-state file is already open).
  // Movable parts as checked on this model's meshes (refine): kept on the item by onMovable.
  const movable = open ? null : item.partDocument?.animation ?? null;
  const animated = !open && (enabledAnimations(item.partDocument?.animation).length > 0 || (item.partDocument?.components?.length ?? 0) > 1);
  const custom = editing || animated || Boolean(item.materialEdits && Object.keys(item.materialEdits).length) || Boolean(item.partPoses && Object.keys(item.partPoses).length) || Boolean(item.removedParts?.length);
  useLayoutEffect(() => {
    if (!custom) return;
    if (prepared.current !== object) {
      const next = prepare(object, item.partDocument ?? null); // a customised model keeps its design's part ids
      slots.current = next.slots;
      prepared.current = object;
      // At rest (just prepared): every door and drawer found and checked on the meshes; interiors opened (added to the parts).
      if (!open) {
        // At rest (just prepared): every door and drawer found on the meshes, hinged and with its handles.
        const found = movableParts(item.partDocument?.animation, next.slots, object, item.partDocument);
        if (found && JSON.stringify(found) !== JSON.stringify(item.partDocument?.animation ?? null)) onMovable?.({ config: found });
      }
      onParts?.(
        item.instanceId,
        next.slots.map((slot) => ({ id: slot.id, name: slot.name, nameAr: slot.nameAr, editable: true, ...(slot.naming ? { naming: slot.naming } : {}) })),
        next.slots.length > 1,
      );
      setSlotRev((n) => n + 1);
      setAnimSlots(next.slots);
    }
    let cancel = false;
    void replayEdits(slots.current, item.materialEdits).then(() => {
      if (cancel) return;
      applyPoses(slots.current, item.partPoses, assembliesOf(item.partDocument?.animation)); // handles move with their part
      // A customised model's removed parts are not drawn.
      for (const slot of slots.current) if (item.removedParts?.includes(slot.id)) slot.mesh.visible = false;
      const size = reseat(object);
      const areas: Record<string, number> = {};
      const seen = new Set<Mesh>();
      for (const slot of slots.current) {
        if (seen.has(slot.mesh)) continue;
        seen.add(slot.mesh);
        const box = partBox(slot);
        areas[slot.id] = 2 * (box.width * box.height + box.width * box.depth + box.height * box.depth);
      }
      // The footprint is the closed one: opening doors for a look does not move furniture around it.
      if (!open) onMeasured?.(item.instanceId, size, areas);
    });
    return () => {
      cancel = true;
    };
    // onParts / onMeasured are stable; item.instanceId does not change for this object
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [custom, object, open, item.materialEdits, item.partPoses, item.removedParts]);

  // eslint-disable-next-line react-hooks/refs -- slots is filled once the GLB loads; slotRev re-renders when it changes
  const picked = editing ? slots.current.find((slot) => slot.id === partId)?.mesh ?? null : null;
  // eslint-disable-next-line react-hooks/refs -- as `picked`: the slots exist once the GLB is prepared
  const others = editing && alsoParts?.length ? slots.current.filter((slot) => alsoParts.includes(slot.id)).map((slot) => slot.mesh) : [];
  void slotRev;

  useLayoutEffect(() => {
    if (!DEV || !placed.current) return;
    const world = new Box3().setFromObject(placed.current, true).getSize(new Vector3());
    console.debug("[furniture]", item.modelId, {
      original: report.originalSize,
      orientation: report.orientation,
      database: report.target,
      scale: report.scale,
      final: report.finalSize,
      rootTransform: report.rootTransform,
      nestedTransforms: report.nestedTransforms,
      rotationY: item.rotation_y,
      worldAabb: { x: world.x, y: world.y, z: world.z },
      warnings: report.warnings,
    });
  }, [report, item.modelId, item.rotation_y]);

  // Sizes off, or another piece selected: the next time starts from the whole model.
  useEffect(() => (sizesIn ? () => setMeshAt(null) : undefined), [sizesIn]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- slotRev: preparing the model may add meshes to it
  const clicked = useMemo(() => (measure && !editing && meshAt ? meshByKey(object, meshAt) : null), [measure, editing, meshAt, object, slotRev]);
  const sizedMesh = editing ? picked : clicked;

  const size = report.finalSize;
  return (
    <group
      ref={placed}
      name="placed-furniture"
      // y = 0: the normalised model already stands on its own floor plane.
      position={[item.x, item.y ?? 0, item.z]}
      rotation={[0, (item.rotation_y * Math.PI) / 180, 0]}
      // Not interactive (another tool owns the pointer): the model ignores clicks entirely.
      // Edit mode: the mesh click below selects a part and does not pick the item up.
      onClick={
        interactive && !editing
          ? (event) => {
              // Panning or turning the view across a model is not a click: it never selects it.
              if (event.delta > DRAG) return;
              const key = measure ? meshKey(object, event.object as Mesh) : null;
              if (key) {
                event.stopPropagation();
                setMeshAt(key === meshAt ? null : key);
                if (!selected) onSelect();
                return;
              }
              // The selected item: a click on a door, drawer or its handle opens / closes it instead.
              if (selected && toggleHit(animSlots, movable, event, (id) => onMovable?.({ toggle: id }))) return;
              event.stopPropagation();
              onSelect();
            }
          : undefined
      }
      onPointerMissed={measure ? (event) => { if (!dragged(event)) setMeshAt(null); } : undefined}
      // Only the selected model is moved by dragging it; a drag that starts on any other model pans / turns the view.
      onPointerDown={interactive && !editing && onPress && selected ? (event) => {
        if (event.button !== 0) return; // only the left button moves furniture
        if (selected && toggleHit(animSlots, movable, event, () => undefined)) return; // a door or drawer is clicked, not dragged
        event.stopPropagation();
        onPress();
      } : undefined}
      onPointerMove={selected && interactive && !editing && movable ? (event) => hoverHit(animSlots, movable, lit, event) : undefined}
      onPointerOut={movable ? () => hoverHit(animSlots, movable, lit, null) : undefined}
    >
      {/* Tilt about the model's own X through its base centre, lifted so no corner goes below the floor. */}
      <group position={[0, tilted(size, item.rotation_x, item.rotation_z).lift, 0]} rotation={[((item.rotation_x ?? 0) * Math.PI) / 180, 0, ((item.rotation_z ?? 0) * Math.PI) / 180]}>
        <primitive
          object={object}
          onClick={
            editing
              ? (event: Hit) => {
                  if (event.delta > DRAG) return; // turning the view is not a click
                  event.stopPropagation();
                  const hit = partAt(slots.current, event);
                  if (hit) onPickPart?.(hit, Boolean(event.ctrlKey || event.metaKey)); // only Ctrl / ⌘ adds a part
                }
              : undefined
          }
        />
        {animated && <Animator slots={animSlots} root={object} config={movable} target={item.animationOpen ?? movable?.state ?? {}} poses={item.partPoses} />}
        {/* One outline pass for every selected part (several passes would each paint over the last). */}
        {editing && <SelectionOutline meshes={[...(picked ? [picked] : []), ...others.filter((m) => m !== picked)]} />}
        {selected && (!picked || item.warnings.length > 0) ? (
          <SelectionFrame size={item.size ?? size} problem={item.warnings.length > 0} />
        ) : null}
        {/* One mesh's size, or the whole model's: never both. */}
        {sizedMesh && (editing ? showPartSizes : true)
          ? <MeshDimensions mesh={sizedMesh} rest={restOf(sizedMesh)} highlight={!editing} axes={sizeAxes} unit={sizeUnit} onSize={onMeasuredMesh} tint={measureTint} />
          : !editing && (sizesIn || (DEV && showDimensions)) && <DimensionLabels size={item.size ?? size} cm={sizesIn} axes={sizeAxes} unit={sizeUnit} />}
      </group>
    </group>
  );
}

/**
 * Selection highlight (editing or measuring): a bold box outline, handle dots on the 8 corners and a
 * soft footprint glow on the floor. Drawn on top (no depth test) so it stays visible inside the model;
 * red when the item has a placement problem.
 */
function SelectionFrame({ size, problem }: { size: Dimensions; problem: boolean }) {
  const ink = problem ? "#dc2626" : "#f2a33a";
  const { width: w, height: h, depth: d } = size;
  const corners: [number, number, number][] = [];
  for (const x of [-w / 2, w / 2]) for (const y of [0, h]) for (const z of [-d / 2, d / 2]) corners.push([x, y, z]);
  const dot = Math.max(0.025, Math.min(0.05, Math.max(w, d) * 0.02));
  return (
    <group renderOrder={10} raycast={() => undefined}>
      <mesh position={[0, h / 2, 0]} raycast={() => undefined}>
        <boxGeometry args={[w, h, d]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        <Edges color={ink} lineWidth={2.5} threshold={15} renderOrder={10} depthTest={false} transparent />
      </mesh>
      {/* Footprint glow just above the floor (or the surface the item stands on). */}
      <mesh position={[0, 0.006, 0]} rotation={[-Math.PI / 2, 0, 0]} raycast={() => undefined}>
        <planeGeometry args={[w + 0.08, d + 0.08]} />
        <meshBasicMaterial color={ink} transparent opacity={0.18} depthWrite={false} />
      </mesh>
      {corners.map((p, i) => (
        <group key={i} position={p}>
          <mesh renderOrder={11} raycast={() => undefined}>
            <sphereGeometry args={[dot * 1.35, 16, 12]} />
            <meshBasicMaterial color={ink} depthTest={false} transparent />
          </mesh>
          <mesh renderOrder={12} raycast={() => undefined}>
            <sphereGeometry args={[dot, 16, 12]} />
            <meshBasicMaterial color="#ffffff" depthTest={false} transparent />
          </mesh>
        </group>
      ))}
    </group>
  );
}
