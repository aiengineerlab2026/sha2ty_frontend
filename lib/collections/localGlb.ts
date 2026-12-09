/** A GLB chosen from the computer, shown in the room before anything is uploaded: its size read in the browser
 * (glTF units are metres) and a local link to it. The file goes to the cloud only when the room is saved. */
import { Box3, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

/** `centre` / `bottom`: where the piece sits in its own file (pieces exported from one assembled room share an
 * origin, so these give back the room's arrangement). */
export type LocalGlb = { url: string; title: string; width: number; height: number; depth: number; centre: [number, number]; bottom: number };

export async function readLocalGlb(file: File): Promise<LocalGlb> {
  const data = await file.arrayBuffer();
  const gltf = await new GLTFLoader().parseAsync(data, "");
  const box = new Box3().setFromObject(gltf.scene);
  const size = box.getSize(new Vector3());
  const centre = box.getCenter(new Vector3());
  if (![size.x, size.y, size.z].every((v) => Number.isFinite(v)) || Math.max(size.x, size.y, size.z) <= 0) throw new Error("The file has no measurable size.");
  // A file in centimetres or millimetres reads as tens of metres: the user sets its real size in the item panel.
  const r = (v: number) => Math.round(Math.max(0.02, v) * 1000) / 1000;
  return { url: URL.createObjectURL(file), title: file.name.replace(/\.glb$/i, ""), width: r(size.x), height: r(size.y), depth: r(size.z), centre: [centre.x, centre.z], bottom: box.min.y };
}

export const isLocal = (url: string | undefined | null) => Boolean(url?.startsWith("blob:"));

type Piece = { width: number; depth: number; height: number; centre: [number, number]; bottom: number };

/** Were these pieces cut from one assembled room? Their centres are spread out (not all at their file's origin). */
export function sharesOrigin(pieces: Piece[]): boolean {
  if (pieces.length < 2) return false;
  const xs = pieces.map((p) => p.centre[0]), zs = pieces.map((p) => p.centre[1]);
  return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) > 0.6;
}

/** The pieces' own arrangement in a room just big enough for it: each piece's place (x, z: footprint centre; y: its
 * bottom above the lowest piece, so a vase stays on its table) and the room's size, with `margin` all round. */
export function arrangement(pieces: Piece[], margin = 0.6) {
  const minX = Math.min(...pieces.map((p) => p.centre[0] - p.width / 2));
  const maxX = Math.max(...pieces.map((p) => p.centre[0] + p.width / 2));
  const minZ = Math.min(...pieces.map((p) => p.centre[1] - p.depth / 2));
  const maxZ = Math.max(...pieces.map((p) => p.centre[1] + p.depth / 2));
  const floor = Math.min(...pieces.map((p) => p.bottom));
  const top = Math.max(...pieces.map((p) => p.bottom - floor + p.height));
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return {
    width: r(maxX - minX + 2 * margin), depth: r(maxZ - minZ + 2 * margin), height: r(Math.max(2.6, top + 0.3)),
    places: pieces.map((p) => ({ x: r(p.centre[0] - minX + margin), z: r(p.centre[1] - minZ + margin), y: r(Math.max(0, p.bottom - floor)) })),
  };
}

/** A room big enough for loose pieces to find free spots: about 2.5 times their floor area, never narrower than the
 * widest piece plus a walkway. Null: the room is big enough already. */
export function roomFor(pieces: { width: number; depth: number }[], current: { width: number; depth: number }): { width: number; depth: number } | null {
  const area = pieces.reduce((a, p) => a + p.width * p.depth, 0) * 2.5;
  const widest = Math.max(0, ...pieces.map((p) => Math.max(p.width, p.depth))) + 1;
  if (current.width * current.depth >= area && Math.min(current.width, current.depth) >= widest) return null;
  const ratio = current.width / Math.max(0.1, current.depth);
  const depth = Math.max(widest, Math.sqrt(area / ratio), current.depth);
  const width = Math.max(widest, area / depth, current.width);
  return { width: Math.round(width * 10) / 10, depth: Math.round(depth * 10) / 10 };
}
