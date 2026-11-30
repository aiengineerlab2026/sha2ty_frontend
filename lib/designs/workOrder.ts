/** The carpenter work order's measurement model (one page, backend services/work_order.py): pure, no WebGL.
 *
 * One source for every number the page shows — the dimensions drawn on the views, the component schedule and the
 * overall size — all from the saved design's real geometry (world boxes at rest, each part's own axes, and the
 * connected pieces a fused mesh is made of), never from a picture.
 *
 *   complexity   simple (one main view + one supporting) · medium (main + supporting) · complex (closed + opened)
 *   kind         board (length × width × thickness) · leg (length × cross-section) · glass · upholstery · hardware ·
 *                decorative · assembly (an envelope: width × height × depth, never a cutting size)
 *   dims         3D candidates per state: the measured value, the edges it may be drawn along, its priority (1 overall
 *                and compartments, 2 parts, 3 repeats and details), the lane chain it shares and its rank in it
 *                (individual parts nearest, overall outermost), outside the silhouette or on the part itself. */

import { mainName } from "./partNames";

export type V3 = [number, number, number];
export type Box = { min: V3; max: V3 };
export type Kind = "board" | "leg" | "glass" | "upholstery" | "hardware" | "decorative" | "assembly";
export type Complexity = "simple" | "medium" | "complex";
export type StateKey = "closed" | "open" | "interior" | "main" | "front" | "side" | "top";
export type Label = "width" | "height" | "depth" | "length" | "thickness" | "diameter" | "cross" | "seat_height" | "compartment_width" | "compartment_height" | "clear_depth";

/** One part as the work order sees it (metres, world, at rest). */
export type PartInput = {
  id: string;
  name: string;
  nameAr: string;
  box: Box;
  /** Its size along its own axes, put on the furniture's axes (orientedSize), and how many alike pieces it holds. */
  size: V3;
  /** The same piece measured on the axes of its geometry (a leaned leg's real length and section). Shape tests use
   * this; `size` stays the furniture's width, height and depth for an envelope. */
  shape?: V3;
  quantity: number;
  /** The connected pieces of its geometry (a fused "legs" mesh is four legs), each measured along its own principal
   * axis; null when it is one piece or could not be split. */
  pieces: Piece[] | null;
  moving: "rotation" | "translation" | null;
  added: boolean;
  addedType?: string;
  decorative: boolean;
  soft: boolean;
  fitting: boolean;
  /** The customer's material kind (wood, paint, fabric, glass, metal…) when chosen. */
  material: string | null;
  /** Colour and picture, so two parts of one size with different finishes are not one component. */
  finish?: string;
  /** Rides on a movable part (a mirror on its door, a handle): moves with it. */
  carried: boolean;
};

export type Piece = {
  length: number;
  cross: [number, number];
  center: V3;
  axis?: V3;
  /** Triangle corners: indices into the position array this piece was split from. The piece's own surface, not the group. */
  faces?: number[];
  /** Diametres in metres at the two ends of the long axis, when that end is round enough to call a diameter. */
  ends?: { upper: number; lower: number } | null;
};

export type ScheduleRow = {
  ref: string;
  ids: string[];
  name: string;
  name_ar: string;
  /** Every grouped part's own name (left side panel, right side panel): the row is named for all of them. */
  names: string[];
  names_ar: string[];
  kind: Kind;
  added: boolean;
  /** Per furniture unit. */
  quantity: number;
  /** cm (thickness and small hardware in mm), keyed by what they are for this kind. */
  dims: Partial<Record<"length" | "width" | "thickness" | "height" | "depth" | "cross_a" | "cross_b" | "diameter", number>>;
  /** Sizes not reliable enough to cut from (an envelope of fused pieces, an estimate). */
  verify: boolean;
  /** An overall envelope, not a cutting size. */
  envelope: boolean;
  group: "structure" | "doors" | "drawers" | "shelves" | "seating" | "legs" | "glass" | "fittings" | "other";
};

export type Dim3 = {
  id: string;
  ref: string | null;
  label: Label;
  /** The true 3D value (cm, or mm for a thickness): never measured off a picture. */
  value: number;
  unit: "cm" | "mm";
  /** Candidate edges (world): the capture draws it along the one that suits the view (the side of its chain). */
  edges: [V3, V3][];
  priority: 1 | 2 | 3;
  /** Parallel lanes: dims of one chain share a side; rank 0 nearest the model, overall outermost. */
  chain: "x:bottom" | "x:top" | "y:left" | "y:right" | "z:side" | "inside";
  rank: number;
  placement: "outside" | "inside";
  /** The straight envelope of a bend or a changing section, not a size to cut. */
  approximate?: boolean;
  /** A component number on the assembly (P3), not a cutting size. The size is on that component's own drawing. */
  marker?: boolean;
};

export type StatePlan = { key: StateKey; camera: "ortho" | "perspective"; dir: V3; aspect: number; title: { ar: string; en: string }; technical?: { ar: string; en: string } };
export type CapturePlan = { complexity: Complexity; states: StatePlan[] };

export const WORK_ORDER_VERSION = 23; // 23: a permanent upholstered part is drawn too (22: a grouped mesh is split before it is measured)
const cm = (m: number) => Math.round(m * 1000) / 10;
const mm = (m: number) => Math.round(m * 1000);
const size = (b: Box): V3 => [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]];

const LEG = /\b(legs?|feet|foot|posts?|stiles?)\b|(?:^|[\s_])(?:ال)?(?:رجل|أرجل|ارجل|قائم|قوائم)(?=$|[\s_])/i;
const SEAT = /\b(seat|base|cushion)\b|مقعد|قاعدة/i;
const BACKREST = /\b(back ?rest|chair[\s_]?back|back)\b|ظهر/i;
const GLASS = /\b(mirrors?|mirrored|glass|glazing)\b|مرآة|مرايا|زجاج/i;
/** The wood around or behind a mirror is not glass ("mirror surround", "mirror door backing"). */
const SUPPORT = /\b(surrounds?|backing|frames?|doors?|panels?|backs?)\b|إطار|خلفية|ضلفة|باب|لوح/i;
const DOOR = /\b(doors?|leaf|leaves)\b|ضلفة|باب/i;
const DRAWER = /\b(drawers?)\b|درج|أدراج/i;
const SHELF = /\b(shel(f|ves))\b|رف|أرفف/i;
const DIVIDER = /\b(divider|partition)\b|فاصل/i;
const ROD = /\b(rods?|rails?|hanging)\b|ماسورة|شماعة/i;
const PLINTH = /\b(plinth|kick|skirting|base ?rail)\b|وزرة/i; // (قاعدة is also a chair's seat base: never a plinth)
const words = (p: PartInput) => `${p.name.replace(/[_\-.]+/g, " ")} ${p.nameAr}`;

/** A board: one side thin (≤ 9 cm), the next at least 2× it and the longest at least 4× it (a plinth strip
 * 118 × 8.7 × 3.8 cm is a 38 mm board; a 6.7 cm tabletop is a board; a 4 × 4 × 44 cm leg is not). */
export function isBoard(s: V3): boolean {
  const [a, b, c] = [...s].sort((x, y) => x - y);
  return a <= 0.09 && b >= 2 * a && c >= 4 * a;
}

/** What a part is for the carpenter, from its shape, its name and the material chosen for it. */
/** The size a carpenter cuts: the piece's own axes when they differ from the box it leans inside. */
const cutSize = (p: PartInput): V3 => p.shape ?? p.size;

export function kindOf(p: PartInput): Kind {
  const w = words(p);
  const shape = cutSize(p);
  if (p.fitting) return "hardware";
  if (p.decorative || p.soft) return "decorative";
  if (p.material === "glass" || p.material === "mirror" || (GLASS.test(w) && !SUPPORT.test(w))) return "glass";
  if (p.material === "fabric" || p.material === "leather") return "upholstery";
  if (p.addedType === "leg") return "leg"; // the customer added it as a leg
  // Disconnected pieces of one mesh are legs even when the mesh is not named "leg".
  if (legPieces(p)) return "leg";
  if (LEG.test(w)) return isLegShape(shape) ? "leg" : "assembly";
  if (p.pieces && p.pieces.length > 1 && !isBoard(shape)) return "assembly";
  if (isBoard(shape)) return "board";
  // an unnamed post is a leg only when it stands upright (a horizontal rail is not)
  return isLegShape(shape) && p.size[1] >= Math.max(p.size[0], p.size[2]) ? "leg" : "assembly";
}

/** One elongated post: its longest side at least 3× the next, the cross-section at most 15 cm. */
const isLegShape = (s: V3) => {
  const [a, b, c] = [...s].sort((x, y) => x - y);
  return c >= 3 * b - 1e-6 && b <= 0.15 && a > 0;
};

/** The legs a fused mesh is made of: every piece elongated, and at least two alike (to 1 cm). */
export function legPieces(p: PartInput): Piece[] | null {
  const ps = p.pieces;
  if (!ps || ps.length < 2) return null;
  const legs = ps.filter((x) => x.length >= 3 * Math.max(...x.cross) && Math.max(...x.cross) <= 0.15);
  if (legs.length < 2 || legs.length !== ps.length) return null; // rails or a seat frame fused in: not separable
  return legs;
}

/** Disconnected pieces of one mesh that are all the same kind of thing. Each is measured on its own.
 * A seat fused with its legs, or any mix of different pieces, stays one assembly. */
function repeatedPieces(p: PartInput): { piece: Piece; count: number; kind: Kind }[] | null {
  const ps = p.pieces;
  if (!ps || ps.length < 2) return null;
  const shapeOf = (x: Piece): V3 => [x.length, x.cross[0], x.cross[1]];
  const kindOfPiece = (x: Piece): "leg" | "board" | null => (isLegShape(shapeOf(x)) ? "leg" : isBoard(shapeOf(x)) ? "board" : null);
  const kinds = ps.map(kindOfPiece);
  const groups = alike(ps);
  if (kinds.every((k) => k === "leg")) return groups.map((g) => ({ ...g, kind: "leg" }));
  if (kinds.every((k) => k === "board")) return groups.map((g) => ({ ...g, kind: "board" }));
  if (groups.length === 1) return [{ piece: ps[0], count: ps.length, kind: kinds[0] ?? "assembly" }];
  return null;
}

/** Alike pieces (to 5 mm) as one row each: four legs of one length, four rails of another. */
export function alike(pieces: Piece[]): { piece: Piece; count: number }[] {
  const out: { piece: Piece; count: number }[] = [];
  for (const x of pieces) {
    const same = out.find((o) => Math.abs(o.piece.length - x.length) <= 0.005 && Math.abs(Math.max(...o.piece.cross) - Math.max(...x.cross)) <= 0.005);
    if (same) same.count++;
    else out.push({ piece: x, count: 1 });
  }
  return out;
}

function groupOf(p: PartInput, kind: Kind): ScheduleRow["group"] {
  const w = words(p);
  if (kind === "leg") return "legs";
  if (kind === "glass") return "glass";
  if (kind === "hardware") return "fittings";
  if (kind === "upholstery") return "seating";
  if (p.moving === "translation" || DRAWER.test(w)) return "drawers";
  if (p.moving === "rotation" || DOOR.test(w)) return "doors";
  if (SHELF.test(w) || p.addedType === "shelf") return "shelves";
  return kind === "board" || kind === "assembly" ? "structure" : "other";
}

/** The component schedule: identical parts (same name, kind, material, sizes to the millimetre) one row with their
 * count; a fused set of legs its legs (count from its pieces); anything not separable an envelope to verify. */
/** Hardware as the workshop orders it: a handle (its pull; the mounting feet are part of it), a lock set (escutcheon,
 * keyway, key, ring and blade are one lock), a hinge, a slide — one per owner (left door, upper drawer…). */
const FAMILIES: [string, string, RegExp][] = [
  ["handle", "مقبض", /\b(handles?|pulls?|knobs?)\b|مقبض|مقابض/i],
  ["lock", "كالون (قفل)", /\b(locks?|keys?|keyways?|keyholes?|escutcheons?|key ?rings?|blades?|tooth|teeth)\b|قفل|مفتاح/i],
  ["hinge", "مفصلة", /\b(hinges?)\b|مفصلة/i],
  ["slide", "مجرى درج", /\b(slides?|runners?)\b|مجرى/i],
];
const ownerOf = (name: string, family: RegExp) => name.replace(/[_\-.]+/g, " ").split(family)[0].trim().toLowerCase() || "?";

export function schedule(parts: PartInput[]): ScheduleRow[] {
  const rows: ScheduleRow[] = [];
  const keys: string[] = [];
  // Only truly identical parts share a row: the same name (without its number), kind, material, origin and sizes.
  const put = (p: PartInput, kind: Kind, dims: ScheduleRow["dims"], quantity: number, verify: boolean, envelope: boolean) => {
    const key = JSON.stringify([mainName(p.name), kind, p.material, p.finish ?? "", p.added, dims]);
    const at = keys.indexOf(key);
    if (at >= 0) {
      rows[at].quantity += quantity;
      rows[at].ids.push(p.id);
      if (!rows[at].names.includes(p.name)) rows[at].names.push(p.name);
      if (!rows[at].names_ar.includes(p.nameAr)) rows[at].names_ar.push(p.nameAr);
      return;
    }
    keys.push(key);
    rows.push({ ref: "", ids: [p.id], name: p.name, name_ar: p.nameAr, names: [p.name], names_ar: [p.nameAr], kind, added: p.added, quantity, dims, verify, envelope, group: groupOf(p, kind) });
  };
  const hardware = new Map<string, { family: [string, string, RegExp]; owners: Map<string, number>; ids: string[] }>();
  for (const p of parts) {
    const kind = kindOf(p);
    if (p.soft) continue; // bedding: shown on the model, never made
    if (kind === "decorative") {
      const [w, h, d] = p.size;
      put(p, "decorative", { width: cm(w), height: cm(h), depth: cm(d) }, p.quantity, true, true);
      continue;
    }
    const family = kind === "hardware" ? FAMILIES.find(([, , re]) => re.test(words(p))) : undefined;
    if (family) {
      const f = hardware.get(family[0]) ?? { family, owners: new Map<string, number>(), ids: [] };
      const owner = ownerOf(p.name, family[2]);
      f.owners.set(owner, Math.max(f.owners.get(owner) ?? 0, Math.max(...p.size)));
      f.ids.push(p.id);
      hardware.set(family[0], f);
      continue;
    }
    const split = repeatedPieces(p);
    if (split) {
      for (const { piece, count, kind: pieceKind } of split) {
        if (pieceKind === "leg") put(p, "leg", { length: cm(piece.length), cross_a: cm(piece.cross[0]), cross_b: cm(piece.cross[1]) }, count, false, false);
        else if (pieceKind === "board") {
          const [t, b, c] = [piece.length, piece.cross[0], piece.cross[1]].sort((x, y) => x - y);
          put(p, "board", { length: cm(c), width: cm(b), thickness: mm(t) }, count, false, false);
        } else put(p, "assembly", { length: cm(piece.length), width: cm(piece.cross[0]), depth: cm(piece.cross[1]) }, count, false, false);
      }
      continue;
    }
    const [w, h, d] = p.size;
    const cut = cutSize(p);
    if (kind === "leg") {
      const legs = legPieces(p);
      if (legs) {
        for (const { piece, count } of alike(legs)) put(p, "leg", { length: cm(piece.length), cross_a: cm(piece.cross[0]), cross_b: cm(piece.cross[1]) }, count, false, false);
      } else {
        const [a, b, c] = [...cut].sort((x, y) => x - y);
        put(p, "leg", { length: cm(c), cross_a: cm(b), cross_b: cm(a) }, p.quantity, false, false);
      }
    } else if (kind === "board") {
      const [t, b, c] = [...cut].sort((x, y) => x - y);
      put(p, "board", { length: cm(c), width: cm(b), thickness: mm(t) }, p.quantity, false, false);
    } else if (kind === "glass") {
      // its thin side the thickness; of the other two, the upright one (or the longer) its height
      const axes = [0, 1, 2].sort((i, j) => p.size[i] - p.size[j]);
      const up = axes.slice(1).includes(1) ? 1 : axes[2];
      const across = axes.slice(1).find((a) => a !== up)!;
      put(p, "glass", { width: cm(p.size[across]), height: cm(p.size[up]), thickness: mm(p.size[axes[0]]) }, p.quantity, false, false);
    } else if (kind === "hardware") {
      put(p, "hardware", { length: cm(Math.max(w, h, d)), diameter: mm(Math.min(w, h, d)) }, p.quantity, false, false);
    } else if (kind === "upholstery") {
      // The padded part's own width, height and depth. A thin side is its thickness, in centimetres, never a board to cut.
      put(p, "upholstery", upholsteryDimsOf(p.size), p.quantity, false, false);
    } else {
      // An assembly or upholstery: its envelope (W × H × D), never a cutting size; a fused one is checked first. A
      // customer's custom solid piece is exactly its own W × H × D (not an envelope).
      const custom = p.addedType === "custom_piece";
      put(p, kind, { width: cm(w), height: cm(h), depth: cm(d) }, p.quantity, kind === "assembly" && !custom && Boolean(p.pieces && p.pieces.length > 1), kind === "assembly" && !custom);
    }
  }
  for (const { family, owners, ids } of hardware.values()) {
    // owners of the same size are one row (three 13 cm handles); a different size is its own row
    const sizes = new Map<number, number>();
    for (const len of owners.values()) sizes.set(cm(len), (sizes.get(cm(len)) ?? 0) + 1);
    for (const [len, count] of sizes) {
      const name = family[0][0].toUpperCase() + family[0].slice(1);
      rows.push({ ref: "", ids, name, name_ar: family[1], names: [name], names_ar: [family[1]], kind: "hardware", added: false, quantity: count, dims: family[0] === "handle" ? { length: len } : {}, verify: false, envelope: false, group: "fittings" });
    }
  }
  const order: ScheduleRow["group"][] = ["structure", "doors", "drawers", "shelves", "seating", "legs", "glass", "fittings", "other"];
  rows.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group) || Number(a.added) - Number(b.added));
  rows.forEach((r, i) => (r.ref = `P${i + 1}`));
  return rows;
}

/** The upholstered part's own sides (cm). The thin side, when it is padding rather than a span, is its thickness. */
export function upholsteryDimsOf(size: V3): ScheduleRow["dims"] {
  const named = ([["width", size[0]], ["height", size[1]], ["depth", size[2]]] as const).filter(([, metres]) => metres > 1e-4);
  const dims: ScheduleRow["dims"] = {};
  for (const [key, metres] of named) dims[key] = cm(metres);
  const sorted = [...named].sort((a, b) => a[1] - b[1]);
  const thin = sorted[0], mid = sorted[1];
  if (thin && mid && thin[1] <= 0.12 && thin[1] <= mid[1] * 0.5) {
    delete dims[thin[0]];
    dims.thickness = cm(thin[1]);
  }
  return dims;
}

/** Every permanent physical component the report draws, whatever it is made of. Not hardware, and not soft
 * bedding (that never reaches the schedule). An assembly is included with its envelope, which is not a cutting
 * size. Upholstery is included with its own width, height, depth and thickness. The backend `manufacturing_rows` matches this. */
/** Refs of the reportable components that have no picture drawn in place on the model (captured or uploaded). */
export function missingComponents(schedule: ScheduleRow[], components: { ref: string; url?: string; image?: unknown; views?: { url?: string; image?: unknown }[] }[] | undefined): string[] {
  const drawn = new Set((components ?? []).filter((c) => c.url || c.image || c.views?.some((v) => v.url || v.image)).map((c) => c.ref));
  return cutRows(schedule).map((r) => r.ref).filter((ref) => !drawn.has(ref));
}

export function cutRows(rows: ScheduleRow[]): ScheduleRow[] {
  return rows.filter((r) => {
    if (r.kind === "hardware" || r.group === "fittings") return false;
    return r.kind === "board" || r.kind === "glass" || r.kind === "leg" || r.kind === "assembly" || r.kind === "decorative" || r.kind === "upholstery";
  });
}

// ---- complexity and the capture plan ----

export function complexity(parts: PartInput[], movers: number): Complexity {
  const made = parts.filter((p) => !p.soft && !p.decorative && !p.fitting && !p.carried);
  const inside = made.filter((p) => {
    const w = words(p);
    return SHELF.test(w) || DIVIDER.test(w) || ROD.test(w) || p.addedType === "shelf" || p.addedType === "divider" || p.addedType === "rod";
  });
  const biggest = Math.max(...parts.map((p) => Math.max(...size(p.box))), 0);
  if (movers >= 2 || (movers >= 1 && inside.length >= 1) || made.length >= 14) return "complex";
  if (movers === 0 && made.length <= 4 && biggest <= 1.2) return "simple";
  return "medium";
}

const T = {
  closed: { ar: "المنظر المغلق — المقاسات الخارجية", en: "Closed view — exterior dimensions" },
  open: { ar: "المنظر المفتوح — المقاسات الداخلية", en: "Opened view — interior dimensions" },
  interior: { ar: "المنظر الداخلي — بدون الأبواب للتوضيح", en: "Interior view — doors hidden for clarity" },
  main: { ar: "المقاسات الأساسية", en: "Main dimensions" },
  front: { ar: "منظر أمامي", en: "Front view" },
  side: { ar: "منظر جانبي", en: "Side view" },
  top: { ar: "منظر علوي", en: "Top view" },
};

/** Which states the page draws and how. A sliding door cannot open to show everything at once: its interior is
 * drawn with the doors taken off, labelled as such. A third view is added only when an inside stays hidden. */
export function capturePlan(kind: Complexity, opts: { sliding: boolean; category?: string; tall: boolean; storage?: boolean }): CapturePlan {
  const technical = { ar: "تمثيل فني: الضلف وواجهات الأدراج مخفية، وليست حالة تشغيل", en: "Technical representation: doors and drawer fronts hidden, not an operating state" };
  // From the front-right and above, so the roof, a side, the shelves, the dividers, the back and the drawer boxes
  // all read. The closed view stays straight on: its lengths are true.
  const interior: StatePlan = { key: "interior", camera: "perspective", dir: [0.78, 0.92, 1.05], aspect: 0.92, title: T.interior, technical };
  if (kind === "complex") {
    const inner: StatePlan = opts.storage === false && !opts.sliding
      ? { key: "open", camera: "perspective", dir: [0.78, 0.72, 1.2], aspect: 0.95, title: T.open }
      : interior;
    return { complexity: kind, states: [{ key: "closed", camera: "ortho", dir: [0, 0, 1], aspect: 0.8, title: T.closed }, inner] };
  }
  const support: StatePlan = /chair|seat|sofa|كرسي|كنبة/i.test(opts.category ?? "") || opts.tall
    ? { key: "side", camera: "ortho", dir: [1, 0, 0], aspect: 0.75, title: T.side }
    : { key: "front", camera: "ortho", dir: [0, 0, 1], aspect: 1.3, title: T.front };
  const main: StatePlan = { key: "main", camera: "perspective", dir: [0.82, 0.78, 1.2], aspect: 1.05, title: T.main };
  // Two large views. A compact interior only when this piece has an inside the exterior views cannot show.
  if (kind === "medium" && opts.storage) return { complexity: kind, states: [main, support, { ...interior, aspect: 0.72 }] };
  return { complexity: kind, states: [main, support] };
}

// ---- dimensions per state ----

const C = (b: Box): V3[] => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [i & 1 ? b.max[0] : b.min[0], i & 2 ? b.max[1] : b.min[1], i & 4 ? b.max[2] : b.min[2]]);
/** The four edges of a box (corners in the box's own order) along axis `axis`. */
export const edgesAlong = (corners: V3[], axis: 0 | 1 | 2): [V3, V3][] => {
  const bit = 1 << axis;
  return [0, 1, 2, 3, 4, 5, 6, 7].filter((i) => !(i & bit)).map((i) => [corners[i], corners[i | bit]]);
};

/** The dimensions of one state. `cornersOf(id)`: the part's 8 world corners in this state's pose along its own axes
 * (corner i at the max of own axis k when bit k is set); `axesOf(id)`: own axis → furniture axis. */
export function stateDims(state: StateKey, parts: PartInput[], rows: ScheduleRow[], whole: Box, cornersOf: (id: string) => V3[] | null, axesOf: (id: string) => [number, number, number], view: V3 = [0.9, 0.55, 1.5]): Dim3[] {
  const out: Dim3[] = [];
  const refOf = new Map(rows.flatMap((r) => r.ids.map((id) => [id, r] as const)));
  const seen = new Set<string>();
  const S = size(whole);
  const W = C(whole);
  const overall = (axis: 0 | 1 | 2, chain: Dim3["chain"]) => out.push({ id: `overall:${axis}`, ref: null, label: (["width", "height", "depth"] as const)[axis], value: cm(S[axis]), unit: "cm", edges: edgesAlong(W, axis), priority: 1, chain, rank: 9, placement: "outside" });
  /** A part's side along furniture axis `axis` (its own edge lying along it). */
  const along = (p: PartInput, axis: 0 | 1 | 2, label: Label, chain: Dim3["chain"], rank: number, placement: Dim3["placement"], priority: Dim3["priority"]) => {
    const corners = cornersOf(p.id);
    if (!corners) return;
    const own = axesOf(p.id).indexOf(axis) as 0 | 1 | 2;
    if (own < 0) return;
    const row = refOf.get(p.id);
    const value = label === "thickness" ? mm(p.size[axis]) : cm(p.size[axis]);
    // A horizontal chain keeps every part's width (doors side by side are a chain); an equal height on a vertical
    // lane, or an identical part's size inside, is drawn once (the count is in the schedule).
    // (a depth inside is the same for every shelf of a carcass: once per value)
    const key = chain === "x:top" || chain === "x:bottom" ? `${p.id}:${label}` : chain === "inside" ? (label === "depth" ? `inside:depth:${value}` : `${row?.ref ?? p.id}:${label}`) : `${chain}:${label}:${value}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ id: `${p.id}:${label}:${axis}`, ref: row?.ref ?? null, label, value, unit: label === "thickness" ? "mm" : "cm", edges: edgesAlong(corners, own), priority, chain, rank, placement });
  };
  const made = parts.filter((p) => !p.soft && !p.decorative && !p.fitting);
  const fronts = made.filter((p) => p.moving && !p.carried);
  const w = (p: PartInput) => words(p);
  // One number per manufacturing component, on the view that shows it. The cutting size is not drawn here.
  const mark = (list: PartInput[]) => {
    for (const p of list) {
      const row = refOf.get(p.id);
      if (!row || row.envelope || row.kind === "hardware" || row.kind === "decorative" || row.kind === "upholstery" || row.group === "fittings") continue;
      if (seen.has(`mark:${row.ref}`)) continue;
      seen.add(`mark:${row.ref}`);
      const b = p.box;
      const c: V3 = [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
      out.push({ id: `marker:${row.ref}`, ref: row.ref, label: "width", value: 0, unit: "cm", marker: true, edges: [[c, [c[0] + 0.15, c[1], c[2]]]], priority: 3, chain: "inside", rank: 0, placement: "inside" });
    }
  };

  if (state === "closed") {
    overall(0, "x:bottom");
    overall(1, "y:right");
    for (const p of made.filter((x) => PLINTH.test(w(x)) && size(x.box)[1] < 0.25 * S[1] && !x.moving)) along(p, 1, "height", "y:right", 0, "outside", 2);
    mark([...fronts, ...made.filter((x) => kindOf(x) === "glass" || x.addedType === "custom_piece" || (PLINTH.test(w(x)) && !x.moving))]);
    return out;
  }
  if (state === "open" || state === "interior") {
    overall(2, "z:side");
    const boards = made.filter((p) => kindOf(p) === "board" && !p.moving && !p.carried);
    // Compartments: the clear spaces between the vertical boards (sides, dividers) and, in each, between the
    // horizontal ones (base, shelves, top) — the carpenter's inside sizes, measured face to face.
    const vertical = boards.filter((p) => p.size[0] <= 0.06 && p.size[1] >= 0.5 * S[1]).sort((a, b) => a.box.min[0] - b.box.min[0]);
    const flat = boards.filter((p) => p.size[1] <= 0.06 && p.size[0] >= 0.2 * S[0]);
    const front = Math.max(...boards.map((p) => p.box.max[2]), whole.min[2]) - 0.005;
    let n = 0;
    for (let i = 0; i + 1 < vertical.length; i++) {
      const x0 = vertical[i].box.max[0], x1 = vertical[i + 1].box.min[0];
      if (x1 - x0 < 0.1) continue;
      const mid = (x0 + x1) / 2;
      const levels = flat.filter((f) => f.box.min[0] <= mid && f.box.max[0] >= mid).sort((a, b) => a.box.min[1] - b.box.min[1]);
      const floor = levels[0]?.box.max[1] ?? whole.min[1];
      n++;
      out.push({ id: `compartment:${n}:w`, ref: null, label: "compartment_width", value: cm(x1 - x0), unit: "cm", edges: [[[x0, floor + 0.02, front], [x1, floor + 0.02, front]]], priority: 1, chain: "inside", rank: 0, placement: "inside" });
      for (let k = 0; k + 1 < levels.length; k++) {
        const y0 = levels[k].box.max[1], y1 = levels[k + 1].box.min[1];
        if (y1 - y0 < 0.12) continue;
        out.push({ id: `compartment:${n}:h${k}`, ref: null, label: "compartment_height", value: cm(y1 - y0), unit: "cm", edges: [[[mid, y0, front], [mid, y1, front]]], priority: 1, chain: "inside", rank: 0, placement: "inside" });
      }
    }
    for (const p of made.filter((x) => ROD.test(w(x)) || x.addedType === "rod")) {
      const floor = whole.min[1];
      const c: V3 = [(p.box.min[0] + p.box.max[0]) / 2, (p.box.min[1] + p.box.max[1]) / 2, (p.box.min[2] + p.box.max[2]) / 2];
      out.push({ id: `${p.id}:rod`, ref: refOf.get(p.id)?.ref ?? null, label: "height", value: cm(c[1] - floor), unit: "cm", edges: [[[c[0], floor, c[2]], c]], priority: 3, chain: "inside", rank: 0, placement: "inside" });
    }
    mark(made.filter((x) => !x.moving && !x.carried && (kindOf(x) === "board" || kindOf(x) === "glass" || x.addedType === "custom_piece" || /box|صندوق/i.test(w(x)))));
    return out;
  }
  // Simple and medium furniture: the overall sizes on the main view, the parts that define it on the supporting ones.
  if (state === "main") {
    overall(0, "x:bottom");
    overall(1, "y:right");
    overall(2, "z:side");
    for (const p of made) {
      const k = kindOf(p);
      if (k === "leg") {
        const legs = legPieces(p);
        // the leg nearest the camera: the outermost on the drawing, with room beside it
        const toward = (x: { center: V3 }) => x.center[0] * view[0] + x.center[2] * view[2];
        const leg = legs?.filter((x) => x.axis).sort((a, b) => toward(b) - toward(a))[0] ?? null;
        if (leg?.axis) {
          // one leg of the set, along its own axis (a splayed leg measured along itself, not upright)
          const h = leg.length / 2;
          const e: [V3, V3] = [[leg.center[0] - leg.axis[0] * h, leg.center[1] - leg.axis[1] * h, leg.center[2] - leg.axis[2] * h], [leg.center[0] + leg.axis[0] * h, leg.center[1] + leg.axis[1] * h, leg.center[2] + leg.axis[2] * h]];
          out.push({ id: `${p.id}:leg`, ref: refOf.get(p.id)?.ref ?? null, label: "length", value: cm(leg.length), unit: "cm", edges: [e], priority: 2, chain: "inside", rank: 0, placement: "inside" });
        } else if (!legs) along(p, 1, "length", "inside", 0, "inside", p.added ? 1 : 2);
        continue;
      }
      if (k === "upholstery" || k === "assembly" || k === "board") {
        if (SEAT.test(w(p)) && p.size[1] < 0.3 * S[1]) {
          along(p, 0, "width", "inside", 0, "inside", 2);
          along(p, 2, "depth", "inside", 0, "inside", 2);
        } else if (BACKREST.test(w(p))) {
          along(p, 0, "width", "inside", 0, "inside", 2);
          along(p, 1, "height", "inside", 0, "inside", 2);
        } else if (p.added) {
          along(p, 0, "width", "inside", 0, "inside", 1);
          along(p, 1, "height", "inside", 0, "inside", 1);
        }
      }
    }
    return out;
  }
  // Orthographic supports: the sizes they show true to length.
  // (the overall sizes are on the main view: a supporting view shows what defines the piece, true to length)
  const shows: Record<string, [0 | 1 | 2, 0 | 1 | 2]> = { front: [0, 1], side: [2, 1], top: [0, 2] };
  const [ha, va] = shows[state];
  if (va === 1) {
    const seat = made.find((p) => SEAT.test(w(p)) && p.size[1] < 0.3 * S[1]);
    if (seat) {
      const x = ha === 0 ? seat.box.min[0] : seat.box.max[2];
      const at = (y: number): V3 => (ha === 0 ? [x, y, seat.box.max[2]] : [seat.box.max[0], y, x]);
      out.push({ id: "seat_height", ref: refOf.get(seat.id)?.ref ?? null, label: "seat_height", value: cm(seat.box.max[1] - whole.min[1]), unit: "cm", edges: [[at(whole.min[1]), at(seat.box.max[1])]], priority: 1, chain: "y:left", rank: 0, placement: "outside" });
    }
    for (const p of made.filter((x) => BACKREST.test(w(x)) && !SEAT.test(w(x)))) along(p, 1, "height", "y:left", 1, "outside", 2);
    for (const p of made.filter((x) => /\b(headboard|footboard)\b|لوح الرأس|لوح القدم/i.test(w(x)))) along(p, 1, "height", "y:left", 0, "outside", 2);
    for (const p of made.filter((x) => /\b(table ?top|tabletop|top)\b|سطح/i.test(w(x)) && isBoard(x.size))) along(p, 1, "thickness", "y:left", 0, "outside", 2);
    for (const p of made.filter((x) => kindOf(x) === "leg" && !legPieces(x))) along(p, 1, "length", "y:left", 1, "outside", 2);
  }
  return out;
}

// ---- connected pieces of a mesh (pure: positions and triangle indices) ----

/** The connected pieces of a triangle mesh (vertices welded to 0.1 mm, so split UV seams stay one piece). Pieces
 * that merely touch are one physical piece. Each one carries its own triangles (`faces`, indices into `positions`)
 * and is measured along its own axis, never from the box around the whole group. At most `max` pieces; more, or
 * one, is null (not separable). */
export function connectedPieces(positions: ArrayLike<number>, index: ArrayLike<number> | null, max = 24): Piece[] | null {
  const n = positions.length / 3;
  const key = (i: number) => `${Math.round(positions[3 * i] * 1e4)},${Math.round(positions[3 * i + 1] * 1e4)},${Math.round(positions[3 * i + 2] * 1e4)}`;
  const weld = new Map<string, number>();
  const id = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const k = key(i);
    if (!weld.has(k)) weld.set(k, weld.size);
    id[i] = weld.get(k)!;
  }
  const parent = Array.from({ length: weld.size }, (_, i) => i);
  const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  const tri = index ?? Array.from({ length: n }, (_, i) => i);
  for (let t = 0; t + 2 < tri.length; t += 3) {
    const a = find(id[tri[t]]), b = find(id[tri[t + 1]]), c = find(id[tri[t + 2]]);
    parent[b] = a;
    parent[find(c)] = a;
  }
  const groups = new Map<number, number[]>();
  const faces = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const r = find(id[i]);
    const g = groups.get(r);
    if (g) g.push(i);
    else groups.set(r, [i]);
  }
  for (let t = 0; t + 2 < tri.length; t += 3) {
    const r = find(id[tri[t]]);
    const f = faces.get(r);
    const tri3 = [tri[t], tri[t + 1], tri[t + 2]];
    if (f) f.push(...tri3);
    else faces.set(r, [...tri3]);
  }
  if (groups.size < 2 || groups.size > max) return null;
  const raw = [...groups.keys()].map((r) => ({
    ...principal((groups.get(r) ?? []).map((i) => [positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]] as V3)),
    faces: faces.get(r) ?? [],
  }));
  const merged = mergeTouching(raw, positions);
  return merged.length >= 2 && merged.length <= max ? merged : null;
}

/** Shells that touch or overlap are one piece (a foot on its shaft). Shells with a gap between them stay separate. */
function mergeTouching(pieces: Piece[], positions: ArrayLike<number>, gap = 0.003): Piece[] {
  const bounds = pieces.map((p) => faceBounds(positions, p.faces ?? []));
  const parent = pieces.map((_, i) => i);
  const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  const near = (a: { min: V3; max: V3 }, b: { min: V3; max: V3 }) => [0, 1, 2].every((k) => a.min[k] - gap <= b.max[k] && b.min[k] - gap <= a.max[k]);
  for (let i = 0; i < pieces.length; i++) for (let j = i + 1; j < pieces.length; j++) if (near(bounds[i], bounds[j])) parent[find(j)] = find(i);
  const groups = new Map<number, Piece[]>();
  pieces.forEach((p, i) => {
    const r = find(i);
    const g = groups.get(r);
    if (g) g.push(p);
    else groups.set(r, [p]);
  });
  return [...groups.values()].map((ps) => {
    if (ps.length === 1) return ps[0];
    const faces = ps.flatMap((p) => p.faces ?? []);
    const seen = new Set<number>();
    const points: V3[] = [];
    for (const i of faces) {
      if (seen.has(i)) continue;
      seen.add(i);
      points.push([positions[3 * i], positions[3 * i + 1], positions[3 * i + 2]]);
    }
    return { ...principal(points), faces };
  });
}

function faceBounds(positions: ArrayLike<number>, faces: number[]): { min: V3; max: V3 } {
  const min: V3 = [Infinity, Infinity, Infinity];
  const max: V3 = [-Infinity, -Infinity, -Infinity];
  for (const i of faces) for (let k = 0; k < 3; k++) {
    const v = positions[3 * i + k];
    if (v < min[k]) min[k] = v;
    if (v > max[k]) max[k] = v;
  }
  return { min, max };
}

/** A piece's length along its principal axis and its two cross sizes (extents along the axes perpendicular to it). */
export function principal(points: V3[]): Piece {
  const c: V3 = [0, 1, 2].map((k) => points.reduce((s, p) => s + p[k], 0) / points.length) as V3;
  const m = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const p of points) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m[i][j] += (p[i] - c[i]) * (p[j] - c[j]);
  // The dominant axis by power iteration; the other two from the plane across it.
  const mul = (v: V3): V3 => [0, 1, 2].map((i) => m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2]) as V3;
  const unit = (v: V3): V3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  let a: V3 = [0.3, 0.9, 0.2];
  for (let k = 0; k < 40; k++) a = unit(mul(a));
  const helper: V3 = Math.abs(a[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
  const cross = (u: V3, v: V3): V3 => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  let b = unit(cross(a, helper));
  // the second axis: the dominant one within the plane across a
  for (let k = 0; k < 30; k++) {
    const mb = mul(b);
    const along = mb[0] * a[0] + mb[1] * a[1] + mb[2] * a[2];
    b = unit([mb[0] - along * a[0], mb[1] - along * a[1], mb[2] - along * a[2]]);
  }
  const d = cross(a, b);
  const extent = (u: V3) => {
    const t = points.map((p) => (p[0] - c[0]) * u[0] + (p[1] - c[1]) * u[1] + (p[2] - c[2]) * u[2]);
    return Math.max(...t) - Math.min(...t);
  };
  const [x, y] = [extent(b), extent(d)].sort((p, q) => q - p);
  const length = extent(a);
  return { length, cross: [x, y], center: c, axis: a, ends: endDiameters(points, a, c, length, b, d) };
}

/** A diameter at each end of the long axis, when that end is round. A square or rectangular end is not a diameter. */
export function endDiameters(points: V3[], axis: V3, center: V3, length: number, across: V3, other: V3): { upper: number; lower: number } | null {
  if (length < 1e-4) return null;
  const ends: { x: number; y: number }[][] = [[], []];
  for (const p of points) {
    const dx = p[0] - center[0], dy = p[1] - center[1], dz = p[2] - center[2];
    const t = dx * axis[0] + dy * axis[1] + dz * axis[2];
    const u = t / (length / 2);
    if (Math.abs(u) < 0.72) continue;
    const rx = dx - t * axis[0], ry = dy - t * axis[1], rz = dz - t * axis[2];
    ends[u > 0 ? 1 : 0].push({ x: rx * across[0] + ry * across[1] + rz * across[2], y: rx * other[0] + ry * other[1] + rz * other[2] });
  }
  const dia = (samples: { x: number; y: number }[]) => {
    if (samples.length < 8) return null;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const s of samples) {
      if (s.x < x0) x0 = s.x;
      if (s.x > x1) x1 = s.x;
      if (s.y < y0) y0 = s.y;
      if (s.y > y1) y1 = s.y;
    }
    const wx = x1 - x0, wy = y1 - y0;
    if (wx < 1e-4 || wy < 1e-4 || wx / wy > 1.18 || wy / wx > 1.18) return null;
    // A square's corners sit in the box corners. A circle's nearest point is only about 0.7 of the way there.
    const mx = wx * 0.08, my = wy * 0.08;
    let corners = 0;
    for (const s of samples) if ((s.x <= x0 + mx || s.x >= x1 - mx) && (s.y <= y0 + my || s.y >= y1 - my)) corners++;
    if (corners >= 2) return null;
    let r = 0;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    for (const s of samples) r = Math.max(r, Math.hypot(s.x - cx, s.y - cy));
    return 2 * r;
  };
  const low = dia(ends[0]), high = dia(ends[1]);
  if (low == null || high == null) return null;
  const highEnd = center[1] + axis[1] * length / 2;
  const lowEnd = center[1] - axis[1] * length / 2;
  return highEnd >= lowEnd ? { upper: high, lower: low } : { upper: low, lower: high };
}

// ---- construction facts (only what the saved design states; the rest "to be specified" on the page) ----

export type Spec = { key: "hinged_doors" | "sliding_doors" | "hinge_side" | "drawers" | "drawer_box" | "handles" | "locks" | "plinth" | "back_panel" | "shelves" | "compartment" | "open_clearance" | "drawer_clearance" | "runners" | "edge_banding" | "hinge_count";
  value: number | string | null; ref?: string | null; extra?: number | null };

/** The facts a carpenter quotes from, each from the design itself: door and drawer counts and how they open
 * (hinge side per door), handles and locks (schedule rows), the plinth height and back panel thickness, shelves,
 * each compartment's clear size, and how much room opening the doors and pulling the drawers needs in front of the
 * cabinet (`openDepth` / `drawerDepth`: the envelope's depth with them open, m; null when nothing opens). What
 * the model cannot tell (runners, edge banding, hinge count) is listed as to be specified (value null). */
export function constructionSpecs(parts: PartInput[], movers: { component: string; type: "rotation" | "translation"; axis: string; hinge?: string }[], rows: ScheduleRow[],
  whole: Box, openDepth: number | null, drawerDepth: number | null, compartments: Dim3[]): Spec[] {
  const out: Spec[] = [];
  const refOf = new Map(rows.flatMap((r) => r.ids.map((id) => [id, r.ref] as const)));
  const hinged = movers.filter((m) => m.type === "rotation");
  const sliding = movers.filter((m) => m.type === "translation" && m.axis === "x");
  const drawers = movers.filter((m) => m.type === "translation" && m.axis !== "x");
  if (hinged.length) {
    out.push({ key: "hinged_doors", value: hinged.length });
    for (const m of hinged) if (m.hinge) out.push({ key: "hinge_side", value: m.hinge, ref: refOf.get(m.component) ?? null });
    out.push({ key: "hinge_count", value: null });
  }
  if (sliding.length) out.push({ key: "sliding_doors", value: sliding.length });
  if (drawers.length) {
    out.push({ key: "drawers", value: drawers.length });
    // a drawer the design builds as a box (front, sides, back, bottom): its overall box size, once per size
    const seen = new Set<string>();
    for (const m of drawers) {
      const p = parts.find((x) => x.id === m.component);
      if (!p || isBoard(p.size)) continue; // a front alone: no box to give
      const v = `${cm(p.size[0])} × ${cm(p.size[2])} × ${cm(p.size[1])}`;
      if (seen.has(v)) continue;
      seen.add(v);
      out.push({ key: "drawer_box", value: v, ref: refOf.get(p.id) ?? null, extra: drawers.filter((x) => { const q = parts.find((y) => y.id === x.component); return q && `${cm(q.size[0])} × ${cm(q.size[2])} × ${cm(q.size[1])}` === v; }).length });
    }
    out.push({ key: "runners", value: null });
  }
  for (const r of rows.filter((x) => x.kind === "hardware")) out.push({ key: r.name === "Lock" ? "locks" : "handles", value: r.quantity, extra: r.dims.length ?? null, ref: r.ref });
  const made = parts.filter((p) => !p.soft && !p.decorative && !p.fitting);
  const plinth = made.find((p) => PLINTH.test(words(p)) && !p.moving && size(p.box)[1] < 0.25 * size(whole)[1]);
  if (plinth) out.push({ key: "plinth", value: cm(size(plinth.box)[1]), ref: refOf.get(plinth.id) ?? null });
  const back = made.find((p) => /\bback\b|ظهر|خلفي/i.test(words(p)) && isBoard(p.size) && p.size[2] <= 0.03);
  if (back) out.push({ key: "back_panel", value: mm(p3min(back.size)), ref: refOf.get(back.id) ?? null });
  const shelves = made.filter((p) => SHELF.test(words(p)) || p.addedType === "shelf").length;
  if (shelves) out.push({ key: "shelves", value: shelves });
  // compartments: width × height per bay, from the same clear sizes the drawing shows
  const bays = new Map<string, { w?: number; h: number[] }>();
  for (const d of compartments) {
    const bay = d.id.split(":")[1];
    const b = bays.get(bay) ?? { h: [] };
    if (d.label === "compartment_width") b.w = d.value;
    else b.h.push(d.value);
    bays.set(bay, b);
  }
  for (const [bay, b] of bays) if (b.w) out.push({ key: "compartment", value: `${bay}`, extra: b.w, ref: b.h.map(String).join(" + ") || null });
  const depth = size(whole)[2];
  if (openDepth && openDepth > depth + 0.02) out.push({ key: "open_clearance", value: cm(openDepth - depth), extra: cm(openDepth) });
  if (drawerDepth && drawerDepth > depth + 0.02) out.push({ key: "drawer_clearance", value: cm(drawerDepth - depth), extra: cm(drawerDepth) });
  if (made.some((p) => kindOf(p) === "board")) out.push({ key: "edge_banding", value: null });
  return out;
}
const p3min = (s: V3) => Math.min(s[0], s[1], s[2]);
