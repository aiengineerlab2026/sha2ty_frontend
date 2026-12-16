"use client";

import { useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { Html, Line } from "@react-three/drei";
import { MeshBasicMaterial, Vector3, type Group, type Mesh } from "three";
import { useT } from "@/lib/i18n";
import { meshBox, meshCm, meshPlace, type Rest } from "@/lib/plan/meshDimensions";
import type { Dimensions } from "@/lib/plan/modelNormalization";

const COVER = new MeshBasicMaterial({ color: "#f2a33a", transparent: true, opacity: 0.4, depthTest: false, depthWrite: false });

/** One mesh of a model, lit up with its own width, height and depth (cm) on it. Put it beside the model, in a space in
 * metres. It follows the mesh: resized, restyled or swung open, the lines stay on it; nothing of the model is touched
 * (the light is a cover drawn over it, never in the saved file). */
export type SizeAxes = { width: boolean; height: boolean; depth: boolean };
export const ALL_AXES: SizeAxes = { width: true, height: true, depth: true };

export function MeshDimensions({ mesh, rest, highlight = true, depth = true, axes, per = 1 }: {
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
}) {
  const t = useT();
  const own = useRef<Group>(null);
  const cover = useRef<Mesh>(null);
  const measured = useRef("");
  const [box, setBox] = useState<{ size: Dimensions; at: [number, number, number] } | null>(null);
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
    setBox({ size: { width: size.x, height: size.y, depth: size.z }, at: [mid.x, b.min.y, mid.z] });
  });
  return (
    <group ref={own} matrixAutoUpdate={false} dispose={null}>
      {highlight && <mesh ref={cover} geometry={mesh.geometry} material={COVER} matrixAutoUpdate={false} renderOrder={15} raycast={noRaycast} />}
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
 * the front, depth along the right side, height up the front-right corner. Each has extension lines from the model,
 * an arrowhead at both ends and its length in the middle. Drawn over the model (no depth test), in brand amber. */
export function DimensionLabels({ size, cm, fine = false, depth = true, axes, per = 1 }: { depth?: boolean; axes?: SizeAxes; per?: number; size: Dimensions; cm?: string; /** To the millimetre (one part: a board is 1.8 cm, not 2). */ fine?: boolean }) {
  const t = useT();
  const say = (m: number) => (cm ? `${fine ? meshCm(m * per) : Math.round(m * per * 100)} ${cm}` : `${(m * per).toFixed(2)} m`);
  const { width: w, height: h, depth: d } = size;
  const on = axes ?? { width: true, height: true, depth };
  if (!on.width && !on.height && !on.depth) return null;
  const gap = Math.max(0.05, Math.max(w, d, h) * 0.06); // how far the lines stand off the model
  const x = w / 2, z = d / 2, xo = x + gap, zo = z + gap;
  const segments: P3[] = [
    // width: along the front, at the floor
    ...(on.width ? [
      ...dimension([-x, 0, zo], [x, 0, zo], [0, 0, 1], gap),
      [-x, 0, z], [-x, 0, zo + gap * 0.4], [x, 0, z], [x, 0, zo + gap * 0.4],
    ] as P3[] : []),
    // depth: along the right side, at the floor
    ...(on.depth ? [
      ...dimension([xo, 0, z], [xo, 0, -z], [1, 0, 0], gap),
      [x, 0, -z], [xo + gap * 0.4, 0, -z], [x, 0, z], [xo + gap * 0.4, 0, z],
    ] as P3[] : []),
    // height: up the front-right corner, out from it
    ...(on.height ? [
      ...dimension([xo, 0, zo], [xo, h, zo], [1, 0, 1], gap),
      [x, 0, z], [xo + gap * 0.3, 0, zo + gap * 0.3], [x, h, z], [xo + gap * 0.3, h, zo + gap * 0.3],
    ] as P3[] : []),
  ];
  const tag = (axis: string, value: string) => (
    <span className={`flex flex-col items-center rounded-lg bg-white/95 font-semibold shadow-md ring-1 ring-brand-amber/50 ${cm ? "px-2 py-1" : "px-1.5 py-0.5"}`}>
      <span className="text-[10px] font-bold uppercase tracking-wide text-brand-amber">{axis}</span>
      <span className={`tabular-nums text-brand-navy ${cm ? "text-[13px]" : "text-[11px]"}`} dir="ltr">{value}</span>
    </span>
  );
  return (
    <>
      {segments.length >= 2 && <Line points={segments} segments color={INK} lineWidth={2} depthTest={false} renderOrder={20} raycast={noRaycast} />}
      {on.width && <Html position={[0, 0, zo + gap * 0.9]} center zIndexRange={[20, 0]} style={THROUGH}>{tag(t("Width"), say(w))}</Html>}
      {on.depth && <Html position={[xo + gap * 0.9, 0, 0]} center zIndexRange={[20, 0]} style={THROUGH}>{tag(t("Depth"), say(d))}</Html>}
      {on.height && <Html position={[xo + gap * 0.7, h / 2, zo + gap * 0.7]} center zIndexRange={[20, 0]} style={THROUGH}>{tag(t("Height"), say(h))}</Html>}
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
