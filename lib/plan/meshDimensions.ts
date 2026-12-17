import { Box3, Matrix4, Vector3, type Mesh, type Object3D, type Quaternion } from "three";
import type { Dimensions } from "./modelNormalization";

/** One mesh of a model, named so it is found again when the model is rebuilt (resized, customised): the part id saved in
 * the file, else its name, and which one of that name it is. */
export function meshKey(root: Object3D, mesh: Mesh): string | null {
  for (const [key, m] of keyed(root)) if (m === mesh) return key;
  return null;
}
export const meshByKey = (root: Object3D, key: string): Mesh | null => keyed(root).get(key) ?? null;

function keyed(root: Object3D): Map<string, Mesh> {
  const count = new Map<string, number>();
  const out = new Map<string, Mesh>();
  root.traverse((node) => {
    const mesh = node as Mesh;
    if (!mesh.isMesh) return;
    const name = String(mesh.userData.partId ?? mesh.name);
    const n = count.get(name) ?? 0;
    count.set(name, n + 1);
    out.set(`${name}#${n}`, mesh);
  });
  return out;
}

export type Rest = { position: Vector3; quaternion: Quaternion; scale: Vector3 };

/** Where a mesh stands in `frame` (the world matrix of a space in metres): `still`, with its part shut (a door at
 * `rest`, at the size it has now), and `moved`, what opening it does on top. Measured on `still`, a door is as wide
 * open as shut; every scale above the mesh (the catalogue size, a customer's size, a stretched side) counts. */
export function meshPlace(mesh: Mesh, frame: Matrix4, rest?: Rest | null): { still: Matrix4; moved: Matrix4 } {
  mesh.updateWorldMatrix(true, false);
  const toFrame = frame.clone().invert();
  const now = toFrame.clone().multiply(mesh.matrixWorld);
  if (!rest || !mesh.parent) return { still: now, moved: new Matrix4() };
  const still = toFrame.multiply(mesh.parent.matrixWorld).multiply(new Matrix4().compose(rest.position, rest.quaternion, mesh.scale));
  return { still, moved: now.multiply(still.clone().invert()) };
}

/** The box of a mesh placed by `still`, vertex by vertex (a turned mesh's own box would come out too big). */
export function meshBox(mesh: Mesh, still: Matrix4): Box3 {
  const box = new Box3();
  const at = new Vector3();
  const points = mesh.geometry.getAttribute("position");
  for (let i = 0; i < (points?.count ?? 0); i++) box.expandByPoint(at.fromBufferAttribute(points, i).applyMatrix4(still));
  return box;
}

/** Metres as centimetres, to the millimetre: 0.018 → "1.8", 0.4 → "40". */
export const meshCm = (metres: number) => String(Math.round(metres * 1000) / 10);

export type SizeUnit = "cm" | "in";

/** Metres as a number in `unit`: centimetres whole (`fine`: to the millimetre), inches to a tenth. */
export const sizeText = (metres: number, unit: SizeUnit, fine = false) =>
  unit === "in" ? (metres / 0.0254).toFixed(1) : fine ? meshCm(metres) : String(Math.round(metres * 100));

/** Width along X, height along Y (up), depth along Z. Y is never depth: that line would sit on height. */
export function sizeAsFurniture(size: { x: number; y: number; z: number }): Dimensions {
  return { width: Math.abs(size.x), height: Math.abs(size.y), depth: Math.abs(size.z) };
}
