/** Personalised text as 3D (browser only: a canvas draws the letters, three.js builds the meshes).
 *
 *   printed      the letters drawn on a decal that lies on the surface (a texture, no thickness)
 *   raised       the letters' outlines extruded out of the surface (real geometry)
 *   illuminated  raised letters in an emissive material: they glow when the product's light is on
 *   engraved     the letters cut into the part (a boolean subtraction of the extruded letters from the part's mesh),
 *                kept only when the result checks out; otherwise drawn as a recess and marked "visual" so neither
 *                the customer nor the vendor takes it for cut geometry
 *
 * Every text group is a child of its part's mesh, placed in the mesh's own space: it moves, turns and is resized with
 * the part, and goes into the exported GLB with it (marked in glTF extras, so a reader never takes it for a part). */

import {
  BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, ExtrudeGeometry, Group, Matrix4, Mesh, MeshStandardMaterial, Object3D, Quaternion,
  Raycaster, Shape, SphereGeometry, TubeGeometry, Vector2, Vector3,
} from "three";
import { neonStrokes } from "./neon";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Brush, Evaluator, SUBTRACTION } from "three-bvh-csg";
import { outlines, simplify, toMetres, traceLoops, type Outline } from "./glyphs";
import { DEFAULT_LIGHTING, TEXT_FINISHES, TEXT_FONTS, textDirection, textLines, type Lighting, type TextElement } from "./text";

const PX = 160; // drawing size of one em: fine enough to trace, small enough to be quick
const MARK = "sha2tyText";

/** The id of the text a node belongs to. */
export const textIdOf = (node: Object3D | null): string | null => {
  for (let n: Object3D | null = node; n; n = n.parent) if (n.userData?.[MARK]) return n.userData[MARK] as string;
  return null;
};

/** A text node (or inside one): never a part of the furniture. */
export const isTextNode = (node: Object3D | null): boolean => {
  for (let n: Object3D | null = node; n; n = n.parent) if (n.userData?.[MARK]) return true;
  return false;
};

/** The family the canvas asks for (next/font registers them under their own names). */
const family = (font: TextElement["font"]) => TEXT_FONTS.find((f) => f.id === font)?.family ?? "sans-serif";

type Drawn = { canvas: HTMLCanvasElement; alpha: Uint8ClampedArray; w: number; h: number };

/** The text drawn white on transparent by the browser: shaped, joined and ordered as on screen. Vertical text is one
 * letter per line. Waits for the font so the first drawing is never in a fallback face. */
export async function drawText(e: Pick<TextElement, "text" | "font" | "orientation" | "spacing">, color = "#ffffff"): Promise<Drawn | null> {
  const lines = textLines(e.text, e.orientation);
  if (!lines.length || typeof document === "undefined") return null;
  const font = `600 ${PX}px "${family(e.font)}", sans-serif`;
  await document.fonts?.load(font, lines.join("")).catch(() => undefined);
  const canvas = document.createElement("canvas");
  let ctx = canvas.getContext("2d")!;
  const setup = () => {
    ctx.font = font;
    ctx.direction = textDirection(e.text);
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    (ctx as unknown as { letterSpacing: string }).letterSpacing = `${e.orientation === "horizontal" ? e.spacing * PX : 0}px`;
  };
  setup();
  // Stacked letters need a full line each: Arabic letters reach well above and below the Latin x-height.
  const lineH = PX * (e.orientation === "vertical" ? 1.35 + e.spacing : 1.4);
  const width = Math.ceil(Math.max(...lines.map((l) => ctx.measureText(l).width)) + PX);
  const height = Math.ceil(lineH * lines.length + PX);
  canvas.width = width;
  canvas.height = height;
  ctx = canvas.getContext("2d")!;
  setup();
  ctx.fillStyle = color;
  lines.forEach((line, i) => ctx.fillText(line, width / 2, PX / 2 + lineH * (i + 0.5)));
  const data = ctx.getImageData(0, 0, width, height).data;
  const alpha = new Uint8ClampedArray(width * height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
  return { canvas, alpha, w: width, h: height };
}

/** The letters as outlines in metres (one em = `size`), centred on their ink. */
export async function textOutlines(e: TextElement): Promise<{ shapes: Outline[]; width: number; height: number; drawn: Drawn } | null> {
  const drawn = await drawText(e);
  if (!drawn) return null;
  const loops = traceLoops(drawn.alpha, drawn.w, drawn.h).map((l) => simplify(l, 0.6));
  return { ...toMetres(outlines(loops), PX, e.size), drawn };
}

export const toShapes = (shapes: Outline[]) =>
  shapes.map((s) => {
    const shape = new Shape(s.outer.map(([x, y]) => new Vector2(x, y)));
    shape.holes = s.holes.map((h) => new Shape(h.map(([x, y]) => new Vector2(x, y))));
    return shape;
  });

/** The material of glowing parts: its emission is the product's light, marked so the editor's selection glow and the
 * clean-up of old glow never take it for theirs. */
export function lightMaterial(color: string, light: { color: string; intensity: number }, lighting: Lighting) {
  const mat = new MeshStandardMaterial({ color, roughness: 0.4 });
  setLight(mat, light, lighting);
  return mat;
}
export function setLight(mat: MeshStandardMaterial, light: { color: string; intensity: number }, lighting: Lighting) {
  mat.userData.productLight = true;
  mat.emissive = new Color(light.color);
  mat.emissiveIntensity = lighting.on ? 0.4 + light.intensity * 2.6 : 0;
  mat.needsUpdate = true;
}

/** Turn every product light in a scene on or off (the editor's light switch, the report's lit / unlit pictures). */
export function switchLights(root: Object3D, lighting: Lighting) {
  root.traverse((node) => {
    const mats = (node as Mesh).isMesh ? ([] as MeshStandardMaterial[]).concat((node as Mesh).material as MeshStandardMaterial) : [];
    for (const mat of mats) if (mat?.userData?.productLight) setLight(mat, mat.userData.light ?? { color: lighting.color, intensity: lighting.intensity }, lighting);
  });
}

/** The group that holds one text: at its point on the surface, facing out along the normal, turned about it. */
function placed(e: TextElement): Group {
  const group = new Group();
  group.name = `Text: ${e.text}`;
  group.userData[MARK] = e.id;
  group.position.set(...e.position);
  const q = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(...e.normal).normalize());
  group.quaternion.copy(q).multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), (e.rotation * Math.PI) / 180));
  return group;
}

/** Put an existing text group where an element says (a drag previews by moving the built letters, without a rebuild). */
export function poseGroup(group: Group, e: Pick<TextElement, "position" | "normal" | "rotation">) {
  const p = placed({ ...(e as TextElement), text: "" });
  group.position.copy(p.position);
  group.quaternion.copy(p.quaternion);
}

/** How far the letters are shifted along their line so the point is their start, centre or end (in reading order). */
export function alignShift(e: Pick<TextElement, "align" | "text">, width: number): number {
  if (e.align === "center") return 0;
  const rtl = textDirection(e.text) === "rtl";
  return (e.align === "start") !== rtl ? width / 2 : -width / 2;
}

/** The letters' material: a copy of the part's own (its wood grain, texture and finish carry on into the letters), or
 * a finish of their own (a stain keeps the grain; paint and gold cover it). */
export function letterMaterial(part: Mesh | null, finish: TextElement["finish"], color?: string | null): MeshStandardMaterial {
  const own = part ? ([] as unknown[]).concat(part.material)[0] : null;
  const base = own instanceof MeshStandardMaterial ? own.clone() : new MeshStandardMaterial({ color: "#a0764b", roughness: 0.6 });
  const f = TEXT_FINISHES.find((x) => x.id === finish);
  if (f && f.color) {
    base.color = new Color(f.color);
    if (f.painted) base.map = null; // paint and gold leaf cover the grain
    base.roughness = f.roughness ?? base.roughness;
    base.metalness = f.id === "gold" ? 0.6 : 0;
  }
  // The customer's colour: a tint over the wood (its grain shows through), or the paint itself.
  if (color) base.color = new Color(color);
  base.emissive = new Color(0x000000); // never the editor's selection glow
  base.needsUpdate = true;
  return base;
}

/** The 3D letters for one element, as a child of its part (the incision itself is cut into the part: engrave()). The
 * part's world scale is undone on the group so letters keep their real size on a resized part. */
export async function buildText(e: TextElement, part: Mesh | null, partScale = new Vector3(1, 1, 1), cut = false): Promise<Group | null> {
  if (e.replaces && e.geometry === "neon") return buildNeon(e, partScale);
  const out = await textOutlines(e);
  if (!out || !out.shapes.length) return null;
  const group = placed(e);
  group.scale.set(1 / partScale.x, 1 / partScale.y, 1 / partScale.z);
  group.userData.textSize = { width: out.width, height: out.height };
  const shift = alignShift(e, out.width);
  if (e.style === "incised") {
    // Shown only when the cut could not be made in the part: a darker recess at the surface, marked "visual".
    const recess = new Mesh(new ExtrudeGeometry(toShapes(out.shapes), { depth: 0.0005, bevelEnabled: false, curveSegments: 1 }), letterMaterial(part, "match", e.color));
    if (!e.color) (recess.material as MeshStandardMaterial).color.multiplyScalar(0.45);
    // Cut for real: the paint lies at the bottom of the cut; only drawn: a recess at the surface.
    recess.position.set(shift, 0, cut ? -e.depth + 0.0002 : 0.0002);
    recess.name = group.name;
    group.add(recess);
  } else {
    // Carved: bevelled, rounded edges (a sculpted relief); raised: straight sides.
    const carved = e.style === "carved";
    const bevel = carved ? Math.min(e.depth * 0.45, e.size * 0.035) : 0;
    const geometry = new ExtrudeGeometry(toShapes(out.shapes), {
      depth: Math.max(0.0005, e.depth - bevel), bevelEnabled: carved, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: carved ? 4 : 1, curveSegments: carved ? 3 : 1,
    });
    geometry.translate(shift, 0, bevel); // the bevel's base on the surface, never inside it
    const mesh = new Mesh(geometry, letterMaterial(part, e.finish, e.color));
    mesh.name = group.name;
    group.add(mesh);
  }
  group.traverse((n) => (n.userData[MARK] = e.id));
  return group;
}

export const NEON_COLOR = "#ff4fd8";

/** Neon lettering: a glass tube (its diameter the text's depth) along one line through each letter, round at its ends,
 * lying on the surface. It glows with the product's light (switchLights), in the text's colour. */
async function buildNeon(e: TextElement, partScale: Vector3): Promise<Group | null> {
  const drawn = await drawText(e);
  if (!drawn) return null;
  const neon = neonStrokes(drawn.alpha, drawn.w, drawn.h, PX, e.size);
  if (!neon.strokes.length) return null;
  const group = placed(e);
  group.scale.set(1 / partScale.x, 1 / partScale.y, 1 / partScale.z);
  const r = Math.max(0.001, e.depth / 2);
  group.userData.textSize = { width: neon.width + 2 * r, height: neon.height + 2 * r };
  const color = e.color ?? NEON_COLOR;
  const glow = lightMaterial(color, { color, intensity: 1 }, DEFAULT_LIGHTING);
  glow.userData.light = { color, intensity: 1 };
  for (const s of neon.strokes) {
    if (s.points.length < 2) continue;
    const pts = s.points.map(([x, y]) => new Vector3(x, y, r));
    const curve = new CatmullRomCurve3(pts, s.closed, "centripetal");
    const tube = new Mesh(new TubeGeometry(curve, Math.min(400, Math.max(8, pts.length * 8)), r, 10, s.closed), glow);
    tube.name = group.name;
    group.add(tube);
    if (!s.closed) for (const end of [pts[0], pts[pts.length - 1]]) {
      const cap = new Mesh(new SphereGeometry(r, 10, 8), glow);
      cap.position.copy(end);
      group.add(cap);
    }
  }
  group.traverse((n) => (n.userData[MARK] = e.id));
  return group;
}

/** The text's corners on its surface (in the part's own space, metres scaled to the part): for the checks. */
export function textCorners(e: TextElement, width: number, height: number, partScale = new Vector3(1, 1, 1)): Vector3[] {
  const g = placed(e);
  g.scale.set(1 / partScale.x, 1 / partScale.y, 1 / partScale.z);
  g.updateMatrix();
  const shift = alignShift(e, width);
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => new Vector3(shift + (x * width) / 2, (y * height) / 2, 0).applyMatrix4(g.matrix));
}

/** Does the text stay on its part, clear of the other texts there, and how thick is the wood under it? Measured in the
 * part's own space: every corner must lie on the part (a ray down the normal from just above it meets the part close
 * to the surface), the boxes of two texts on one part must not meet, and the thickness is how far a ray goes through
 * the part from the text's point. */
export function fitOnPart(e: TextElement, size: { width: number; height: number }, part: Mesh, others: { e: TextElement; width: number; height: number }[], partScale = new Vector3(1, 1, 1)): { inside: boolean; overlaps: boolean; thickness: number | null } {
  const ray = new Raycaster();
  const n = new Vector3(...e.normal).normalize();
  part.updateMatrixWorld();
  const toWorld = (v: Vector3) => v.clone().applyMatrix4(part.matrixWorld);
  const lift = 0.01 / Math.max(1e-6, partScale.length() / Math.sqrt(3)); // 1 cm, in the part's units
  const hits = (from: Vector3, dir: Vector3) => {
    const o = toWorld(from);
    const d = toWorld(from.clone().add(dir)).sub(o).normalize();
    ray.set(o, d);
    return ray.intersectObject(part, false);
  };
  const corners = textCorners(e, size.width, size.height, partScale);
  const inside = corners.every((c) => {
    const h = hits(c.clone().addScaledVector(n, lift), n.clone().negate());
    return h.length > 0 && Math.abs(h[0].distance - toWorld(c.clone().addScaledVector(n, lift)).distanceTo(toWorld(c))) < 0.004;
  });
  // The wood under the point: from well behind the part towards the face, the first face met is the back of the
  // board (a ray from inside would miss it: faces are seen from outside), and its distance to the point is the thickness.
  const point = new Vector3(...e.position);
  const behind = point.clone().addScaledVector(n, -lift * 100);
  const back = hits(behind, n).find((h) => h.distance < toWorld(behind).distanceTo(toWorld(point)) - 1e-6);
  const thickness = back ? back.point.distanceTo(toWorld(point)) : null;
  const box = (x: { e: TextElement; width: number; height: number }) => {
    const pts = textCorners(x.e, x.width, x.height, partScale);
    return { min: pts.reduce((a, b) => a.clone().min(b)), max: pts.reduce((a, b) => a.clone().max(b)) };
  };
  const mine = box({ e, width: size.width, height: size.height });
  const overlaps = others.some((o) => {
    if (o.e.id === e.id || o.e.target !== e.target) return false;
    const b = box(o);
    return mine.min.x < b.max.x && b.min.x < mine.max.x && mine.min.y < b.max.y && b.min.y < mine.max.y && mine.min.z < b.max.z + 1e-4 && b.min.z < mine.max.z + 1e-4;
  });
  return { inside, overlaps, thickness };
}

/** Is the mesh closed (every edge shared by exactly two triangles)? Only a closed mesh can be cut reliably. */
export function closed(geometry: BufferGeometry): boolean {
  // Positions only: a box's faces have their own normals and UVs, but its corners are shared.
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  const bare = new BufferGeometry();
  bare.setAttribute("position", flat.getAttribute("position"));
  const g = mergeVertices(bare, 1e-5);
  const idx = g.index!;
  const edges = new Map<string, number>();
  for (let i = 0; i < idx.count; i += 3) {
    const t = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)];
    for (let k = 0; k < 3; k++) {
      const a = t[k], b = t[(k + 1) % 3];
      const key = a < b ? `${a}_${b}` : `${b}_${a}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  }
  for (const n of edges.values()) if (n !== 2) return false;
  return edges.size > 0;
}

/** Enclosed volume of a closed mesh (signed tetrahedra). */
export function volume(geometry: BufferGeometry): number {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const p = g.getAttribute("position") as BufferAttribute;
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  let v = 0;
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
    v += a.dot(b.cross(c)) / 6;
  }
  return Math.abs(v);
}

/** Cut the incised texts into a part's mesh (from its uncut geometry, kept on the mesh), each to its depth. Each
 * text reports whether it was cut ("geometry") or only drawn ("visual"): see cutInto. */
export async function engrave(mesh: Mesh, texts: TextElement[], partScale = new Vector3(1, 1, 1)): Promise<Record<string, "geometry" | "visual">> {
  const uncut: BufferGeometry = mesh.userData.uncutGeometry ?? mesh.geometry;
  if (!texts.length) {
    if (mesh.userData.uncutGeometry) {
      mesh.geometry = uncut;
      delete mesh.userData.uncutGeometry;
    }
    return {};
  }
  mesh.userData.uncutGeometry = uncut;
  const cutters: Cutter[] = [];
  for (const e of texts) {
    const out = await textOutlines(e);
    // The letters as a solid from a little above the face down to the depth, in the part's own space.
    const solid = out?.shapes.length ? new ExtrudeGeometry(toShapes(out.shapes), { depth: e.depth + LIP, bevelEnabled: false, curveSegments: 1 }) : null;
    if (solid && out) {
      solid.translate(alignShift(e, out.width), 0, -e.depth);
      const g = placed(e);
      g.scale.set(1 / partScale.x, 1 / partScale.y, 1 / partScale.z); // letters in metres on a part in its own units
      g.updateMatrix();
      solid.applyMatrix4(new Matrix4().copy(g.matrix));
    }
    cutters.push({ id: e.id, solid, depth: e.depth });
  }
  const { geometry, result } = cutInto(uncut, cutters);
  mesh.geometry = geometry;
  mesh.geometry.computeBoundingBox();
  mesh.geometry.computeBoundingSphere();
  return result;
}

const LIP = 0.002; // how far a cutter starts above the face, so the cut is open
export type Cutter = { id: string; solid: BufferGeometry | null; depth: number };

/** Subtract each cutter from the part. A cut is kept only when the part is a closed mesh and the result lost about the
 * cutter's volume below the face (within a quarter) without growing: anything else is "visual". */
export function cutInto(uncut: BufferGeometry, cutters: Cutter[]): { geometry: BufferGeometry; result: Record<string, "geometry" | "visual"> } {
  const result: Record<string, "geometry" | "visual"> = {};
  if (!closed(uncut)) {
    for (const c of cutters) result[c.id] = "visual";
    return { geometry: uncut, result };
  }
  const evaluator = new Evaluator();
  evaluator.attributes = ["position", "normal"].filter((a) => uncut.getAttribute(a));
  let current = new Brush(uncut.index ? uncut : mergeVertices(uncut));
  current.updateMatrixWorld();
  for (const c of cutters) {
    if (!c.solid) { result[c.id] = "visual"; continue; }
    const cutter = new Brush(c.solid);
    cutter.updateMatrixWorld();
    try {
      const before = volume(current.geometry);
      const next = evaluator.evaluate(current, cutter, SUBTRACTION);
      const lost = before - volume(next.geometry);
      const expected = volume(c.solid) * (c.depth / (c.depth + LIP));
      // The cut's own edges meet in T-junctions (normal for a boolean result), so it is checked by what it removed:
      // about the cutter's volume below the face, and nothing outside the part's box.
      next.geometry.computeBoundingBox();
      current.geometry.computeBoundingBox();
      const same = next.geometry.boundingBox!.min.distanceTo(current.geometry.boundingBox!.min) < 1e-4 && next.geometry.boundingBox!.max.distanceTo(current.geometry.boundingBox!.max) < 1e-4;
      const ok = next.geometry.getAttribute("position").count > 0 && same && lost > expected * 0.75 && lost < expected * 1.25;
      if (ok) current = next;
      result[c.id] = ok ? "geometry" : "visual";
    } catch {
      result[c.id] = "visual";
    }
  }
  return { geometry: Object.values(result).includes("geometry") ? current.geometry : uncut, result };
}
