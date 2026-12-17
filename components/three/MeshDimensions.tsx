"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { Html, Line } from "@react-three/drei";
import { MeshBasicMaterial, Vector3, type Group, type Mesh } from "three";
import { useT } from "@/lib/i18n";
import { meshBox, meshPlace, sizeAsFurniture, sizeText, type Rest, type SizeUnit } from "@/lib/plan/meshDimensions";
import { separateScreenLabels } from "@/lib/plan/labelOverlap";
import type { Dimensions } from "@/lib/plan/modelNormalization";

/** One mesh of a model, lit up with its own width, height and depth (cm) on it. Put it beside the model, in a space in
 * metres. It follows the mesh: resized, restyled or swung open, the lines stay on it; nothing of the model is touched
 * (the light is a cover drawn over it, never in the saved file). */
export type SizeAxes = { width: boolean; height: boolean; depth: boolean };
export const ALL_AXES: SizeAxes = { width: true, height: true, depth: true };

/** Width, depth and height, each in its own colour: its line and label on the model, and its place in the SizeBar.
 * `tag`: the label's ground, dark enough for white text. */
export const AXES: { id: keyof SizeAxes; label: string; ink: string; tag: string }[] = [
  { id: "width", label: "Width", ink: "#C2700A", tag: "#A35E07" },
  { id: "depth", label: "Depth", ink: "#2F6FDB", tag: "#2F6FDB" },
  { id: "height", label: "Height", ink: "#0E8A6A", tag: "#0B7A5D" },
];

export function MeshDimensions({ mesh, rest, highlight = true, depth = true, axes, per = 1, unit, onSize, tint = "#f2a33a" }: {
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
  unit?: SizeUnit;
  /** The mesh's size in metres, each time it is measured; null once it is measured no more. */
  onSize?: (size: Dimensions | null) => void;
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
  useEffect(() => {
    if (!box) return;
    onSize?.({ width: box.size.width * per, height: box.size.height * per, depth: box.size.depth * per });
    return () => onSize?.(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- told when the size changes, not when the callback does
  }, [box, per]);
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
      {box && <group position={box.at}><DimensionLabels size={box.size} cm={t("cm")} fine depth={depth} axes={axes} per={per} unit={unit} /></group>}
    </group>
  );
}

type P3 = [number, number, number];
const noRaycast = () => undefined;
/** Labels never take a click or a drag from the view under them. `left`: centred on their point in Arabic too (right to
 * left, a box with no side set hangs from its right edge). */
const THROUGH = { pointerEvents: "none", left: 0 } as const;

/** Dimension lines on the measured box (from the rendered model, not the catalogue), as on a drawing: width along
 * the front, depth along the right side on the floor, height up the **left**-front corner. Height stays on Y; depth
 * stays on the floor (Z) so the two never share a vertical edge (from a ¾ view that looked like depth on Y). */
export function DimensionLabels({ size, cm, fine = false, depth = true, axes, per = 1, unit = "cm" }: { unit?: SizeUnit; depth?: boolean; axes?: SizeAxes; per?: number; size: Dimensions; cm?: string; /** To the millimetre (one part: a board is 1.8 cm, not 2). */ fine?: boolean }) {
  const t = useT();
  const say = (m: number) => (cm ? `${sizeText(m * per, unit, fine)} ${unit === "in" ? t("in") : cm}` : `${(m * per).toFixed(2)} m`);
  const { width: w, height: h, depth: d } = size;
  const on = axes ?? { width: true, height: true, depth };
  if (!on.width && !on.height && !on.depth) return null;
  const gap = Math.max(0.05, Math.max(w, d, h) * 0.06); // how far the lines stand off the model
  const x = w / 2, z = d / 2, xo = x + gap, zo = z + gap, xl = -x - gap;
  // Each line with the thin ones that tie it to the model, and where its label sits.
  const lines: Record<keyof SizeAxes, { ends: [P3, P3]; ties: P3[]; at: P3; value: number }> = {
    // along the front, at the floor
    width: { ends: [[-x, 0, zo], [x, 0, zo]], ties: [[-x, 0, z], [-x, 0, zo], [x, 0, z], [x, 0, zo]], at: [0, 0, zo], value: w },
    // along the right side, at the floor (never up Y)
    depth: { ends: [[xo, 0, z], [xo, 0, -z]], ties: [[x, 0, -z], [xo, 0, -z], [x, 0, z], [xo, 0, z]], at: [xo, 0, 0], value: d },
    // up the front-left corner, opposite depth's right side
    height: { ends: [[xl, 0, zo], [xl, h, zo]], ties: [[-x, 0, z], [xl, 0, zo], [-x, h, z], [xl, h, zo]], at: [xl, h / 2, zo], value: h },
  };
  const drawn = AXES.filter(({ id }) => on[id]);
  return (
    <>
      {drawn.map(({ id, ink }) => (
        <group key={id}>
          <Line points={lines[id].ends} color={ink} lineWidth={2} depthTest={false} renderOrder={20} raycast={noRaycast} />
          <Line points={lines[id].ties} segments color={ink} lineWidth={1} dashed dashSize={gap * 0.12} gapSize={gap * 0.12} depthTest={false} renderOrder={20} raycast={noRaycast} />
          {lines[id].ends.map((at, i) => (
            <mesh key={i} position={at} renderOrder={21} raycast={noRaycast}>
              <sphereGeometry args={[gap * 0.13, 16, 12]} />
              <meshBasicMaterial color={ink} depthTest={false} transparent toneMapped={false} />
            </mesh>
          ))}
        </group>
      ))}
      <SizeTags tags={drawn.map(({ id, label, tag }) => ({ id, pos: lines[id].at, word: t(label), ground: tag, value: say(lines[id].value) }))} tight={!cm} />
    </>
  );
}

type Tag = { id: string; pos: P3; word: string; ground: string; value: string };

/** A label's width on screen (px), at its longest. */
const TAG_W = 130;

/** Keeps width / depth / height chips from covering each other: the farther one slides, then hides if it still sits on top. None is cut off at
 * the view's sides (phones). */
function SizeTags({ tags, tight }: { tags: Tag[]; tight: boolean }) {
  const { camera, size } = useThree();
  const anchors = useRef<(Group | null)[]>([]);
  const at = useRef(new Vector3());
  const last = useRef("");
  const [layout, setLayout] = useState<{ dx: number; dy: number; hide: boolean }[]>([]);
  useFrame(() => {
    camera.updateMatrixWorld();
    const pts = tags.map((tag, i) => {
      const node = anchors.current[i];
      if (node) node.getWorldPosition(at.current);
      else at.current.set(...tag.pos);
      const dist = at.current.distanceTo(camera.position);
      at.current.project(camera);
      return { x: (at.current.x * 0.5 + 0.5) * size.width, y: (-at.current.y * 0.5 + 0.5) * size.height, dist };
    });
    const half = TAG_W / 2 + 4;
    const next = separateScreenLabels(pts, TAG_W, 32).map((o, i) => {
      const { x } = pts[i];
      if (x < 0 || x > size.width) return o; // its line is out of view: so is the label
      return { ...o, dx: Math.min(Math.max(x + o.dx, half), size.width - half) - x }; // never cut off at the side
    });
    const key = next.map((o) => `${o.hide ? 1 : 0}:${o.dx.toFixed(0)},${o.dy.toFixed(0)}`).join("|");
    if (key === last.current) return;
    last.current = key;
    setLayout(next);
  });
  const chip = ({ word, ground, value }: Tag) => (
    <span className={`flex items-center gap-1.5 whitespace-nowrap rounded-full font-semibold text-white shadow-md ${tight ? "px-2 py-0.5 text-[11px]" : "px-3 py-1 text-sm"}`} style={{ background: ground }}>
      <span className={tight ? "text-[9px]" : "text-[11px]"}>{word}</span>
      <bdi className="tabular-nums">{value}</bdi>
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
                {chip(tag)}
              </div>
            </Html>
          </group>
        );
      })}
    </>
  );
}
