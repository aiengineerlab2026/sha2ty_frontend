import { Box3, Color, Mesh, MeshStandardMaterial, Vector3, type Material } from "three";
import type { MaterialEdit } from "../vendor/parts";
import { offsetsOf, type AddedSpec, type Side } from "../vendor/parts3d";
import { arabicName, isFitting, isSoft, mainName } from "./partNames";
import { partSize } from "./measure";
import { paintOf } from "./materials";

/** One row of the request report's parts table (backend app/api/marketplace.py ViewPart): sizes in cm. */
export type ViewPart = {
  n: number;
  id: string;
  name: string;
  added: boolean;
  quantity: number;
  material: string | null;
  color: string | null;
  width: number;
  height: number;
  depth: number;
  thickness: number;
  /** Distances from the inside faces of the compartment it was fitted into (added parts). */
  offsets: Partial<Record<Side, number>> | null;
  /** Labelled in the opened picture (the parts worth pointing at; the small fittings on them are not). */
  shown: boolean;
  /** The name in Arabic (the vendor's, else translated), and both without position or number ("Wood grain door"). */
  name_ar: string;
  main_name: string;
  main_name_ar: string;
  /** A main furniture part (body, doors, shelves, drawers…): not hardware (handles, hinges, locks, slides…). */
  main: boolean;
  /** The material chosen for it (wood, paint, fabric…) and its finish from its roughness; null: not set. */
  kind: string | null;
  finish: "matte" | "satin" | "gloss" | null;
  /** The board chosen in the editor (wood_type: mdf, plywood, oak…), its thickness (mm), the surface on it (veneer,
   * melamine…: name and type), a paint's colour name, and the texture picture; null: not chosen. */
  board: string | null;
  board_mm: number | null;
  surface: string | null;
  surface_type: string | null;
  paint: string | null;
  texture: string | null;
  /** The report's section: the body, doors, drawers, shelves, then small fittings. */
  group: PartGroup;
  /** Its index among the main parts (older reports' parts sheet); null: not a main part. */
  pic: number | null;
};

export type PartGroup = "structure" | "doors" | "drawers" | "shelves" | "accessories";
const ADDED_GROUP: Record<string, PartGroup> = { shelf: "shelves", door: "doors", drawer: "drawers", divider: "structure", back: "structure", rod: "accessories", handle: "accessories", leg: "accessories", custom_piece: "structure", top_panel: "structure", bottom_panel: "structure", side_panel: "structure", support: "structure", strip: "structure" };

const cm = (m: number) => Math.round(m * 1000) / 10;

/** A flat board at the model's very top or bottom (the top cap, the bottom panel): the body's, not a shelf. */
function atTopOrBottom(meshes: Mesh[], bounds: Box3): boolean {
  const box = meshes.reduce((b, m) => b.union(new Box3().setFromObject(m)), new Box3());
  const near = 0.03 * (bounds.max.y - bounds.min.y);
  // Only where it sits: a shelf spans the whole inside width too.
  return box.max.y >= bounds.max.y - near || box.min.y <= bounds.min.y + near;
}


function colorOf(material: Material | Material[]): string | null {
  const m = (Array.isArray(material) ? material[0] : material) as MeshStandardMaterial;
  if (m?.map) return null; // a texture (wood grain, a pattern): its colour is the picture's, not the base colour
  return m?.color instanceof Color ? `#${m.color.getHexString()}` : null;
}

/** Every part of the saved model as the report lists it, measured from the real geometry (world matrices must be
 * up to date, the model at rest). Parts of several alike pieces are one row with a quantity. Added parts take their
 * exact saved size (`mpu`: metres per model unit on x, y, z) and their offsets in the compartment they were fitted
 * into; original parts have no compartment saved, so no offsets (never guessed). Numbered: added parts, and original
 * parts at least `minShare` of the model's largest side that are not accessories riding on another part. */
export function partsTable({ slots, names, namesAr = new Map(), added, mpu, edits, accessories, whole, minShare = 0.12, moving = new Map(), bounds, decorative = new Set() }: {
  slots: { id: string; mesh: Mesh }[];
  names: Map<string, string>;
  /** The vendor's Arabic names, where there are some. */
  namesAr?: Map<string, string | null | undefined>;
  added: AddedSpec[];
  mpu: Vector3;
  edits: Record<string, MaterialEdit>;
  /** Parts that ride on a movable part (handles, locks, trim): listed, not numbered in the picture. */
  accessories: Set<string>;
  /** The whole model's size in metres. */
  whole: Vector3;
  minShare?: number;
  /** The moving parts (detected or set): a turning one is a door (or lid), a sliding one a drawer. */
  moving?: Map<string, "rotation" | "translation">;
  /** The whole model's box (world): a flat board at its very top or bottom is the body's, not a shelf. */
  bounds?: Box3;
  /** Parts classed decorative (pillows, throws, props): shown on the model, kept out of the carpenter's parts list. */
  decorative?: Set<string>;
}): ViewPart[] {
  const specs = new Map(added.map((a) => [a.id, a]));
  const groups = new Map<string, Mesh[]>();
  for (const { id, mesh } of slots) groups.set(id, [...(groups.get(id) ?? []), mesh]);
  const biggest = Math.max(whole.x, whole.y, whole.z);
  const rows: Omit<ViewPart, "n">[] = [];
  for (const [id, meshes] of groups) {
    const spec = specs.get(id);
    let size: Vector3;
    let quantity = 1;
    if (spec) size = new Vector3(...spec.size).multiply(mpu);
    else ({ size, quantity } = partSize(meshes)); // on the furniture's axes, whatever the piece's own turn
    const edit = edits[id];
    let offsets: ViewPart["offsets"] = null;
    if (spec?.space) {
      const raw = offsetsOf(spec, new Box3(new Vector3(...spec.space[0]), new Vector3(...spec.space[1])));
      const axis: Record<Side, number> = { top: mpu.y, bottom: mpu.y, left: mpu.x, right: mpu.x, front: mpu.z, back: mpu.z };
      offsets = Object.fromEntries((Object.keys(raw) as Side[]).map((side) => [side, cm(Math.max(0, raw[side]) * axis[side])]));
    }
    const name = names.get(id) ?? meshes[0].name ?? id;
    const nameAr = arabicName(name, namesAr.get(id));
    const soft = isSoft(name) || isSoft(nameAr) || decorative.has(id); // bedding and decor: not in the close-ups or the parts list
    const shown = !soft && (Boolean(spec) || (!accessories.has(id) && Math.max(size.x, size.y, size.z) >= minShare * biggest));
    const roughness = edit?.roughness;
    rows.push({
      id,
      name,
      name_ar: nameAr,
      main_name: mainName(name),
      main_name_ar: mainName(nameAr),
      main: shown && !isFitting(name) && !isFitting(nameAr),
      kind: edit?.material?.kind ?? null,
      board: edit?.material?.wood_type ?? null,
      board_mm: edit?.material?.thickness_mm ?? null,
      surface: edit?.material?.finish?.name ?? null,
      surface_type: edit?.material?.finish?.wood_type ?? null,
      paint: paintOf(edit?.material)?.color_name ?? null, // painted-only, or the coat over its board
      texture: edit?.mapUrl ?? null,
      group: spec ? ADDED_GROUP[spec.type] ?? "structure"
        : moving.has(id) ? (moving.get(id) === "rotation" ? "doors" : "drawers")
        : accessories.has(id) || Math.max(size.x, size.y, size.z) < minShare * biggest ? "accessories"
        : Math.min(size.x, size.y, size.z) <= 0.1 && size.y < Math.min(size.x, size.z) && !(bounds && atTopOrBottom(meshes, bounds)) ? "shelves" // a board lying flat inside
        : "structure",
      pic: null,
      finish: roughness == null ? null : roughness < 0.3 ? "gloss" : roughness < 0.6 ? "satin" : "matte",
      added: Boolean(spec),
      quantity,
      material: edit?.material?.name ?? (edit?.mapUrl ? "Texture" : null),
      color: edit?.color ?? colorOf(meshes[0].material),
      width: cm(size.x),
      height: cm(size.y),
      depth: cm(size.z),
      // A board's thickness (its thinnest side, up to 10 cm); 0 for solid parts, where it means nothing.
      thickness: Math.min(size.x, size.y, size.z) <= 0.1 ? cm(Math.min(size.x, size.y, size.z)) : 0,
      offsets,
      shown,
    });
  }
  // The labelled original parts first, then the rest of the originals, then what the customer added.
  const order = [...rows.filter((r) => !r.added && r.shown), ...rows.filter((r) => !r.added && !r.shown), ...rows.filter((r) => r.added)];
  // The main parts' pictures, in this order.
  let pic = 0;
  return order.map((r, i) => ({ n: i + 1, ...r, pic: r.main ? pic++ : null }));
}

export const fmt = (cm: number) => (Math.abs(cm - Math.round(cm)) < 0.05 ? String(Math.round(cm)) : cm.toFixed(1));
