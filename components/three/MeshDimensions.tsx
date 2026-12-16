"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Html, Line } from "@react-three/drei";
import { MeshBasicMaterial, Vector3, type Group, type Mesh } from "three";
import { useT } from "@/lib/i18n";
import { meshBox, meshCm, meshPlace, sizeAsFurniture, type Rest } from "@/lib/plan/meshDimensions";
import { separateScreenLabels } from "@/lib/plan/labelOverlap";
import type { Dimensions } from "@/lib/plan/modelNormalization";

/** One mesh of a model, lit up with its own width, height and depth (cm) on it. Put it beside the model, in a space in
 * metres. It follows the mesh: resized, restyled or swung open, the lines stay on it; nothing of the model is touched
 * (the light is a cover drawn over it, never in the saved file). */
export type SizeAxes = { width: boolean; height: boolean; depth: boolean };
export const ALL_AXES: SizeAxes = { width: true, height: true, depth: true };

export function MeshDimensions({ mesh, rest, highlight = true, depth = true, axes, per = 1, tint = "#f2a33a" }: {
  mesh: Mesh;
  /** The mesh as it stands shut (a door measures the same open). */
  rest?: Rest | null;
  /** false: the viewer already outlines the part. */
  highlight?: boolean;
  /** false: width and height only (when `axes` is not set). */
  depth?: boolean;
  /** Which lines to draw. Unset: width and height, and depth when `depth`. */
  axes?: SizeAxes;
  /** Metres per unit of that space: 0.01 for a model whose catalogue size was saved in centimetres. */
  per?: number;
  /** Overlay colour on the measured mesh (transparent). */
  tint?: string;
}) {
  const t = useT();
  const own = useRef<Group>(null);
  const cover = useRef<Mesh>(null);
  const measured = useRef("");
  const [box, setBox] = useState<{ size: Dimensions; at: [number, number, number] } | null>(null);
  const paint = useMemo(
    () => new MeshBasicMaterial({ color: tint, transparent: true, opacity: 0.4, depthTest: false, depthWrite: false }),
    [tint],
  );
  useEffect(() => () => paint.dispose(), [paint]);
  useFrame(() => {
    const group = own.current;
    if (!group?.parent) return;
    group.parent.updateWorldMatrix(true, false);
    const { still, moved } = meshPlace(mesh, group.parent.matrixWorld, rest);
    group.visible = mesh.visible;
    group.matrix.copy(moved);
    group.matrixWorldNeedsUpdate = true;
    if (cover.current) {
      cover.current.geometry = mesh.geometry; // a new look may have given the mesh a new one
      cover.current.matrix.copy(still);
      cover.current.matrixWorldNeedsUpdate = true;
    }
    // Every vertex is read: only when the mesh or its size changed, never while the camera moves or a door swings.
    const key = `${mesh.uuid} ${mesh.geometry.uuid} ${still.elements.map((v) => v.toFixed(4)).join()}`;
    if (key === measured.current) return;
    measured.current = key;
    const b = meshBox(mesh, still);
    if (b.isEmpty()) return setBox(null);
    const size = b.getSize(new Vector3());
    const mid = b.getCenter(new Vector3());
    setBox({ size: sizeAsFurniture(size), at: [mid.x, b.min.y, mid.z] });
  });
  return (
    <group ref={own} matrixAutoUpdate={false} dispose={null}>
      {highlight && <mesh ref={cover} geometry={mesh.geometry} material={paint} matrixAutoUpdate={false} renderOrder={15} raycast={noRaycast} />}
      {box && <group position={box.at}><DimensionLabels size={box.size} cm={t("cm")} fine depth={depth} axes={axes} per={per} /></group>}
    </group>
  );
}

const INK = "#f2a33a";
type P3 = [number, number, number];
const noRaycast = () => undefined;
/** Labels never take a click or a drag from the view under them. */
const THROUGH = { pointerEvents: "none" } as const;

/** Dimension lines on the measured box (from the rendered model, not the catalogue), as on a drawing: width along
 * the front, depth along the right side on the floor, height up the **left**-front corner. Height stays on Y; depth
 * stays on the floor (Z) so the two never share a vertical edge (from a ¾ view that looked like depth on Y). */
export function DimensionLabels({ size, cm, fine = false, depth = true, axes, per = 1 }: { depth?: boolean; axes?: SizeAxes; per?: number; size: Dimensions; cm?: string; /** To the millimetre (one part: a board is 1.8 cm, not 2). */ fine?: boolean }) {
  const t = useT();
  const say = (m: number) => (cm ? `${fine ? meshCm(m * per) : Math.round(m * per * 100)} ${cm}` : `${(m * per).toFixed(2)} m`);
  const { width: w, height: h, depth: d } = size;
  const on = axes ?? { width: true, height: true, depth };
  if (!on.width && !on.height && !on.depth) return null;
  const gap = Math.max(0.05, Math.max(w, d, h) * 0.06); // how far the lines stand off the model
  const x = w / 2, z = d / 2, xo = x + gap, zo = z + gap, xl = -x - gap;
  const segments: P3[] = [
    // width: along the front, at the floor
    ...(on.width ? [
      ...dimension([-x, 0, zo], [x, 0, zo], [0, 0, 1], gap),
      [-x, 0, z], [-x, 0, zo + gap * 0.4], [x, 0, z], [x, 0, zo + gap * 0.4],
    ] as P3[] : []),
    // depth: along the right side, at the floor (never up Y)
    ...(on.depth ? [
      ...dimension([xo, 0, z], [xo, 0, -z], [1, 0, 0], gap),
      [x, 0, -z], [xo + gap * 0.4, 0, -z], [x, 0, z], [xo + gap * 0.4, 0, z],
    ] as P3[] : []),
    // height: up the front-left corner, opposite depth's right side
    ...(on.height ? [
      ...dimension([xl, 0, zo], [xl, h, zo], [-1, 0, 1], gap),
      [-x, 0, z], [xl - gap * 0.3, 0, zo + gap * 0.3], [-x, h, z], [xl - gap * 0.3, h, zo + gap * 0.3],
    ] as P3[] : []),
  ];
  const tags = [
    ...(on.width ? [{ id: "width" as const, pos: [0, 0, zo + gap * 0.9] as P3, axis: t("Width"), value: say(w) }] : []),
    ...(on.depth ? [{ id: "depth" as const, pos: [xo + gap * 0.9, 0, 0] as P3, axis: t("Depth"), value: say(d) }] : []),
    ...(on.height ? [{ id: "height" as const, pos: [xl - gap * 0.4, h / 2, zo + gap * 0.4] as P3, axis: t("Height"), value: say(h) }] : []),
  ];
  return (
    <>
      {segments.length >= 2 && <Line points={segments} segments color={INK} lineWidth={2} depthTest={false} renderOrder={20} raycast={noRaycast} />}
      <SizeTags tags={tags} tight={!cm} />
    </>
  );
}

type Tag = { id: string; pos: P3; axis: string; value: string };

/** Keeps width / depth / height chips from covering each other: the farther one slides, then hides if it still sits on top. */
function SizeTags({ tags, tight }: { tags: Tag[]; tight: boolean }) {
  const { camera, size } = useThree();
  const anchors = useRef<(Group | null)[]>([]);
  const at = useRef(new Vector3());
  const last = useRef("");
  const [layout, setLayout] = useState<{ dx: number; dy: number; hide: boolean }[]>([]);
  useFrame(() => {
    if (tags.length < 2) {
      if (last.current) {
        last.current = "";
        setLayout([]);
      }
      return;
    }
    camera.updateMatrixWorld();
    const pts = tags.map((tag, i) => {
      const node = anchors.current[i];
      if (node) node.getWorldPosition(at.current);
      else at.current.set(...tag.pos);
      const dist = at.current.distanceTo(camera.position);
      at.current.project(camera);
      return { x: (at.current.x * 0.5 + 0.5) * size.width, y: (-at.current.y * 0.5 + 0.5) * size.height, dist };
    });
    const next = separateScreenLabels(pts);
    const key = next.map((o) => `${o.hide ? 1 : 0}:${o.dx.toFixed(0)},${o.dy.toFixed(0)}`).join("|");
    if (key === last.current) return;
    last.current = key;
    setLayout(next);
  });
  const chip = (axis: string, value: string) => (
    <span className={`flex flex-col items-center rounded-lg bg-white/95 font-semibold shadow-md ring-1 ring-brand-amber/50 ${tight ? "px-1.5 py-0.5" : "px-2 py-1"}`}>
      <span className="text-[10px] font-bold uppercase tracking-wide text-brand-amber">{axis}</span>
      <span className={`tabular-nums text-brand-navy ${tight ? "text-[11px]" : "text-[13px]"}`} dir="ltr">{value}</span>
    </span>
  );
  return (
    <>
      {tags.map((tag, i) => {
        const slot = layout[i];
        return (
          <group key={tag.id} ref={(node) => { anchors.current[i] = node; }} position={tag.pos}>
            <Html center zIndexRange={[20, 0]} style={THROUGH}>
              <div
                className={slot?.hide ? "invisible" : undefined}
                style={slot && !slot.hide ? { transform: `translate(${slot.dx}px, ${slot.dy}px)` } : undefined}
              >
                {chip(tag.axis, tag.value)}
              </div>
            </Html>
          </group>
        );
      })}
    </>
  );
}

/** A dimension line from `a` to `b` with an arrowhead at each end, as segment pairs; `side` is the direction the
 * arrowheads open towards (away from the model). */
function dimension(a: P3, b: P3, side: P3, gap: number): P3[] {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1;
  const dir = [(b[0] - a[0]) / len, (b[1] - a[1]) / len, (b[2] - a[2]) / len];
  const sl = Math.hypot(...side) || 1;
  const n = side.map((v) => v / sl);
  const head = Math.min(gap * 0.7, len / 4);
  const wing = (p: P3, back: number, out: number): P3 => [p[0] + dir[0] * back + n[0] * out, p[1] + dir[1] * back + n[1] * out, p[2] + dir[2] * back + n[2] * out];
  return [
    a, b,
    a, wing(a, head, head * 0.35), a, wing(a, head, -head * 0.35),
    b, wing(b, -head, head * 0.35), b, wing(b, -head, -head * 0.35),
  ];
}
