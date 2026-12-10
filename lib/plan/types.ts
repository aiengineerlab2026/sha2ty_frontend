export type Vec2 = [number, number];

export interface PlanWall {
  id: string;
  start: Vec2;
  end: Vec2;
  height: number;
  /** Base height in metres: lintels above doors and window sills/headers sit above the floor. */
  elevation?: number;
  thickness: number;
  length: number;
}

/** Pixel-space structures edited in the correction view. Coordinates are original-image pixels. */
export interface WallPx {
  id: string;
  start: Vec2;
  end: Vec2;
  thickness: number;
  orientation: "h" | "v" | "d";
  confidence: number;
}

export interface OpeningPx {
  id: string;
  kind: "door" | "window" | "opening";
  start: Vec2;
  end: Vec2;
  thickness: number;
  length?: number;
  evidence: string;
  confidence: number;
}

export interface LabelPx {
  name: string;
  kind: string;
  x: number;
  y: number;
  box: [number, number, number, number];
  text: string;
  dims_m: [number, number] | null;
  dims_text: string | null;
  dims_uncertain: boolean;
}

export interface RoomPx {
  id: string;
  name: string;
  kind: string;
  polygon: Vec2[];
  holes: Vec2[][];
  label_point: Vec2;
  area_px: number;
  zone_ids: string[];
  uncertain: boolean;
  invalid: string[];
  confidence: number;
}

export interface ZonePx {
  id: string;
  room_id: string;
  name: string;
  kind: string;
  polygon: Vec2[];
  label_point: Vec2;
  boundary: "wall" | "drawn_line" | "inferred" | "user";
  label_index: number | null;
  dims_m: [number, number] | null;
  dims_text: string | null;
  measured_m: [number, number] | null;
  dims_error?: number;
  confidence: number;
}

export interface PlanScale {
  meters_per_pixel: number | null;
  px_per_ft?: number;
  confidence: number;
  uniform: boolean;
  confirmed: boolean;
  /** True when the scale came from doors / furniture / a heuristic rather than printed dimensions. */
  estimated?: boolean;
  source: string;
  warnings: string[];
  candidates: { zone_id: string; name: string; printed: string; mpp_x: number; mpp_y: number; inlier?: boolean }[];
}

export interface CorrectionState {
  image_size: { width: number; height: number };
  thickness_px: number;
  walls_px: WallPx[];
  openings_px: OpeningPx[];
  labels: LabelPx[];
  zone_lines: { start: Vec2; end: Vec2 }[];
  straight_lines?: string;
  drawing_unit?: string | null;
  meters_per_pixel?: number | null;
  scale_confirmed?: boolean;
  /** Furniture scale references measured on upload (backend scale_estimator). */
  scale_refs?: unknown[];
  height?: number;
  wall_thickness?: number;
}

export interface PlanZone {
  id: string;
  room_id: string;
  name: string;
  kind: string;
  polygon: Vec2[];
  label_point?: Vec2;
  /** Sizes from the analysis: printed = W × L read off the plan; printed_area = a floor area printed on it (m²), never a length. */
  dimensions?: { width: number; length: number; printed?: [number, number]; printed_area?: number; area_text?: string; area_source?: "printed" | "vision" };
  /** The outline's own area (m²): irregular rooms are never width × length. */
  area_m2?: number;
  /** calculated = from the outline at the plan's scale; printed/vision = a floor area printed on the plan. */
  area_source?: "printed" | "vision" | "calculated";
  printed_area_m2?: number | null;
  /** printed = read off the plan (OCR); measured = drawn size × the estimated scale. */
  dimension_source?: "printed" | "measured";
  confidence?: number | null;
}

export interface PlanRoom {
  id: string;
  name: string;
  kind?: string;
  polygon: Vec2[];
  width: number;
  depth: number;
  height: number;
  dimensions?: { width: number; length: number; printed?: [number, number]; printed_area?: number; area_text?: string; area_source?: "printed" | "vision" };
  area_m2?: number;
  confidence?: number;
}

/** Paint applied to one wall face; a snapshot so plans keep rendering if the vendor edits the library. */
export interface WallPaint {
  /** Library paint id (pricing and cart); older plans may not have it. */
  paint_id?: string;
  price?: number | null;
  price_unit?: "item" | "m2";
  name: string;
  color: string;
  texture_url: string | null;
  tile_m: number;
  /** Tile width × height in metres (texture repeat); falls back to tile_m on older plans. */
  tile_w?: number;
  tile_h?: number;
}

/** Carpet laid on the floor; rotation in degrees, same convention as furniture rotation_y. */
export interface PlacedRug {
  id: string;
  carpetId: string;
  price?: number | null;
  price_unit?: "item" | "m2";
  name: string;
  image_url: string;
  width: number;
  length: number;
  x: number;
  z: number;
  rotation: number;
  /** Tilt about the carpet's own X axis in degrees (−90…90), e.g. hung on a wall. */
  tilt?: number;
}

/** Vendor door fitted into one of the plan's door openings (`doors[].id`), filling it from the floor. */
export interface PlacedDoor {
  id: string;
  doorId: string;
  name: string;
  image_url: string;
  width: number;
  height: number;
  opening_id: string;
  price?: number | null;
  price_unit?: "item" | "m2";
}

/** Window applied to a wall face: centred `along` metres from the wall's start, centre `y` above the floor. */
export interface PlacedWindow {
  id: string;
  windowId: string;
  name: string;
  image_url: string;
  width: number;
  height: number;
  wall_id: string;
  side: "L" | "R";
  along: number;
  y: number;
  price?: number | null;
  price_unit?: "item" | "m2";
}

export interface PlanGeometry {
  /** Set on a customer's copy of a room set: low walls, no catalogue panel. */
  room_set?: boolean;
  rooms: PlanRoom[];
  walls: PlanWall[];
  openings: unknown[];
  doors?: unknown[];
  windows?: unknown[];
  warnings: string[];
  scale_confidence: number;
  source: "image" | "dimensions";
  wall_thickness: number;
  height: number;
  extents?: { width: number; depth: number; height: number };
  ocr_measurements?: { text: string; meters: number }[];
  preview_image?: string;
  debug_images?: Record<string, string>;
  unit?: string;
  zones?: PlanZone[];
  /** `${wallId}:L` / `${wallId}:R` → paint on that face (L = left of start→end seen from above). */
  wall_paints?: Record<string, WallPaint>;
  /** Zone/room id → floor paint. */
  floor_paints?: Record<string, WallPaint>;
  rugs?: PlacedRug[];
  /** Vendor windows on wall faces (not the detected window openings in `windows`). */
  placed_windows?: PlacedWindow[];
  /** Vendor doors fitted into door openings. */
  placed_doors?: PlacedDoor[];
  floors?: Vec2[][];
  /** Furniture the vision model found, as simple boxes: position [x, z] and size [w, d, h] in metres. */
  fixtures?: { id: string; type: string; position: Vec2; size: [number, number, number]; rotation_deg: number }[];
  /** "vision" when the layout came from the vision model (refined by OpenCV), else "opencv". */
  geometry_source?: "vision" | "opencv";
  /** Downloads written by POST /api/plans/convert-to-3d (backend paths, served through the proxy). */
  glb_url?: string;
  dxf_url?: string;
  meters_per_pixel?: number | null;
  // Pixel-space plan (present on image imports) — see CorrectionState.
  image_size?: { width: number; height: number };
  thickness_px?: number;
  walls_px?: WallPx[];
  openings_px?: OpeningPx[];
  labels?: LabelPx[];
  zone_lines?: { start: Vec2; end: Vec2 }[];
  straight_lines?: string;
  drawing_unit?: string | null;
  scale_refs?: unknown[];
  rooms_px?: RoomPx[];
  zones_px?: ZonePx[];
  footprint_px?: Vec2[];
  scale?: PlanScale;
  validation?: { ok: boolean; errors: string[]; warnings: string[] };
}

export interface CatalogModel {
  id: string;
  title: string;
  /** Only when one model is fetched (fetchCatalogModel): its part list, with each part's variants. */
  components?: import("@/lib/vendor/parts").PartDocument | null;
  /** Models with movable parts (catalogue list): the animation and the part list its ids refer to. */
  animation?: import("@/lib/vendor/animation").AnimationConfig | null;
  parts?: import("@/lib/vendor/parts").PartInfo[] | null;
  /** Vendor's rich-text HTML: sanitise before rendering. */
  description?: string;
  price?: number | null;
  price_unit?: "item" | "m2";
  /** furniture | tv | lighting | ceiling_light | air_conditioner (lib/plan/categories). */
  category?: string;
  /** chairs | sofas | beds | tables | storage | doors | other (supabase/models_listing.sql; the catalogue's type filter). */
  furniture_type?: string | null;
  /** Lights: table_lamp | floor_lamp | night_light | letter_lamp | sign (supabase/models_listing.sql). */
  lighting_type?: string | null;
  /** false: hidden from the shop by its vendor (a draft or test). */
  listed?: boolean;
  /** "straight" (default) or an L-shaped corner unit, corner at the back-left / back-right seen from the front. */
  shape?: "straight" | "l_left" | "l_right";
  /** L-shaped: length along the second wall (width_m is the first wall, depth_m the arm depth). */
  length2_m?: number | null;
  /** Variant photo URLs, in the vendor's order. */
  variants?: string[];
  width_m: number | null;
  height_m: number | null;
  depth_m: number | null;
  glb_url: string;
  /** A wardrobe's open state (supabase/model_states.sql); glb_url is its closed state. */
  open_glb_url?: string | null;
  thumbnail: string | null;
  /** The saved 3D model's own render, on a transparent background (null: only photos). */
  render_url?: string | null;
  company_id: string;
  company: string;
  company_logo?: string | null;
  /** The vendor's city / area (vendors.location) and the listing's usual production time (supabase/custom_requests.sql). */
  company_location?: string;
  production_days?: number | null;
  /** A customised model from My designs (placed with this version's size and edits; the listing is unchanged). */
  design?: {
    id: string;
    version: number;
    materialEdits: NonNullable<PlacedItem["materialEdits"]>;
    partPoses?: PlacedItem["partPoses"];
    partDocument?: import("@/lib/vendor/parts").PartDocument;
    removedParts?: string[];
  };
}

export interface CompanyGroup {
  id: string;
  name: string;
  logo_url: string | null;
  models: CatalogModel[];
}

export interface PlacedItem {
  instanceId: string;
  modelId: string;
  title: string;
  company: string;
  glbUrl: string;
  /** The open state's file of a product with two (a wardrobe); glbUrl is the closed one. */
  openGlbUrl?: string;
  /** Which state is shown: closed when absent (a wardrobe is placed closed). Edits are by part id, the same in both. */
  state?: "open" | "closed";
  width_m: number;
  height_m: number;
  depth_m: number;
  x: number;
  y: number;
  z: number;
  rotation_y: number;
  /** Tilt about the item's own X axis in degrees (−90…90), applied after rotation_y. */
  rotation_x?: number;
  /** Tilt about the item's own Z axis in degrees (−90…90), with rotation_x (three.js Euler XYZ). */
  rotation_z?: number;
  category?: string;
  /** L-shaped corner unit: width_m × depth_m is its bounding box, arm_m how deep each arm is. */
  shape?: "straight" | "l_left" | "l_right";
  arm_m?: number;
  /** "ceiling": hangs from the ceiling (y = ceiling − height); "wall": wall art centred at eye level.
   * Items only collide with others at the same mount. */
  mount?: "floor" | "ceiling" | "wall";
  /** Legacy field from saved plans; ignored. */
  scale?: [number, number, number];
  /** Door model: the plan doorway it is fitted into (one door per doorway; it is never carried around). */
  opening_id?: string;
  /** Rendered size in metres (GLB proportions kept, fitted inside width_m/height_m/depth_m). Collision uses this. */
  size?: { width: number; height: number; depth: number };
  /** Catalogue size at placement. Reset restores it. The catalogue row is never written. */
  catalogSize?: { width: number; height: number; depth: number };
  /** Customer names for mesh ids. */
  partNames?: Record<string, string>;
  /** Customer material overrides, keyed by mesh id. */
  materialEdits?: Record<string, { color?: string; mapUrl?: string | null; repeat?: [number, number]; rotation?: number; offset?: [number, number]; roughness?: number; metalness?: number; tile?: number; mapping?: "uv" | "box" | "upholstery" | "cylinder"; fit?: "tile" | "stretch" }>;
  /** Per-mesh move / turn / scale. Absent means the mesh stays as authored. */
  partPoses?: Record<string, { scale?: [number, number, number]; position?: [number, number, number]; rotation?: [number, number, number] }>;
  /** Paid textures applied to parts. Area is the part's box surface, updated when the model is resized. */
  surfaceMaterials?: { partId: string; refId: string; name: string; price: number | null; price_unit: "item" | "m2"; area_m2: number }[];
  /** The customer set the size. A bad fit is shown in red and is not slid into a free spot. */
  sizedByUser?: boolean;
  /** Keep proportions off: width, height and depth are set separately and the model is stretched to exactly that size
   * (catalogue models default to one factor on every axis, never stretched). */
  stretch?: boolean;
  designId?: string;
  /** The customised model's version this placement uses (fixed: later saves of the design do not change it; the
   * planner offers an explicit update). */
  designVersion?: number;
  /** The design's part list: its part ids key materialEdits / partPoses (as in the design editor). */
  partDocument?: import("@/lib/vendor/parts").PartDocument;
  /** Parts the customer removed from this customised model (not drawn). */
  removedParts?: string[];
  /** Movable parts left open in this plan (animation id → 0..1); the animations are in partDocument. */
  animationOpen?: Record<string, number>;
  price?: number | null;
  price_unit?: "item" | "m2";
  warnings: string[];
}

export interface SavedPlan {
  id: string;
  name: string;
  source: "image" | "dimensions";
  source_image_url: string | null;
  geometry: PlanGeometry;
  items: PlacedItem[];
  camera: unknown;
  warnings: string[];
}
