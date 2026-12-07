import { TV_ENABLED } from "../features";

/** Catalogue model categories. Ceiling lights hang from the ceiling, wall art hangs on a wall at eye
 * level; everything else stands on the floor. */
export type ModelCategory = "furniture" | "table" | "wardrobe" | "door" | "tv" | "lighting" | "ceiling_light" | "air_conditioner" | "wall_art";

export const CATEGORIES: { id: ModelCategory; label: string; hint: string }[] = [
  { id: "furniture", label: "Furniture", hint: "Sofas, beds, chairs, tables, storage" },
  { id: "table", label: "Tables", hint: "Dining, coffee and side tables, desks" },
  { id: "wardrobe", label: "Wardrobes", hint: "Wardrobes and closets" },
  { id: "door", label: "Doors", hint: "Interior and entrance doors, fitted into a doorway of the plan" },
  { id: "tv", label: "TV & AV", hint: "TVs, screens, sound systems" },
  { id: "lighting", label: "Lights", hint: "Floor and table lamps" },
  { id: "ceiling_light", label: "Ceiling lights", hint: "Pendants and chandeliers, hung from the ceiling" },
  { id: "air_conditioner", label: "Air conditioners", hint: "Split and standing units" },
  { id: "wall_art", label: "Wall art & images", hint: "Framed pictures, paintings, prints and mirrors, hung at eye level" },
];

/** The categories offered (pickers, catalogue rows, planner groups): TV & AV is switched off for now (lib/features). */
export const SHOWN_CATEGORIES = CATEGORIES.filter((c) => TV_ENABLED || c.id !== "tv");

/** The catalogue's rows and the planner's groups: tables are shown with the furniture (they keep their own category,
 * which decides how they behave in a plan, e.g. a TV standing on one). */
export const CATALOG_GROUPS = SHOWN_CATEGORIES.filter((c) => c.id !== "table");
export const groupOf = (c: string | null | undefined): ModelCategory => {
  const cat = categoryOf(c);
  return cat === "table" ? "furniture" : cat;
};

export const categoryOf = (c: string | null | undefined): ModelCategory => (CATEGORIES.some((x) => x.id === c) ? (c as ModelCategory) : "furniture");

export const categoryLabel = (c: string | null | undefined) => CATEGORIES.find((x) => x.id === categoryOf(c))!.label;

export type Mount = "floor" | "ceiling" | "wall";
export const mountFor = (c: string | null | undefined): Mount => {
  const cat = categoryOf(c);
  return cat === "ceiling_light" ? "ceiling" : cat === "wall_art" ? "wall" : "floor";
};

/** Picture-hanging height: the centre of wall art sits at eye level. */
export const EYE_LEVEL = 1.5;

/** Base height (metres) of an item: 0 on the floor; a ceiling item's top touches the ceiling; wall art is
 * centred at eye level (never below the floor or through the ceiling). */
export function baseHeight(mount: Mount | undefined, ceiling: number, itemHeight: number) {
  if (mount === "ceiling") return Math.max(0, ceiling - itemHeight);
  if (mount === "wall") return Math.max(0, Math.min(ceiling - itemHeight, EYE_LEVEL - itemHeight / 2));
  return 0;
}

/** The kinds of furniture (models.furniture_type, supabase/models_listing.sql); the words find one in a search or
 * a listing saved before the column. */
export const FURNITURE_TYPES: { id: string; label: string; words: RegExp }[] = [
  { id: "chairs", label: "Chairs", words: /chair|stool|كرسي|كراسي|كرسى/i },
  { id: "sofas", label: "Sofas", words: /sofa|couch|كنبة|كنب|أريكة|اريكة|ركنة/i },
  { id: "beds", label: "Beds", words: /\bbed|سرير|bedroom/i },
  { id: "tables", label: "Tables", words: /table|desk|طاولة|ترابيزة|سفرة|مكتب/i },
  { id: "storage", label: "Wardrobes & storage", words: /wardrobe|cupboard|closet|cabinet|خزانة|دولاب|نيش/i },
  { id: "doors", label: "Doors", words: /door|باب/i },
];
/** A listing's type: the vendor's (models.furniture_type), else read from its name ("other" says nothing either:
 * a wardrobe filed as "other" is still found under wardrobes). */
export const furnitureType = (m: string | { title: string; furniture_type?: string | null }) => {
  const given = typeof m === "string" ? null : m.furniture_type;
  return (given && given !== "other" ? given : null) ?? FURNITURE_TYPES.find((type) => type.words.test(typeof m === "string" ? m : m.title))?.id ?? given ?? null;
};

/** What shoppers see: a listing its vendor did not hide (models.listed, also applied by the backend), with a name,
 * a picture and a full, plausible size (every side set, the longest at least 35 cm). */
export function shopperReady(m: { title: string; listed?: boolean; thumbnail?: string | null; width_m: number | null; height_m: number | null; depth_m: number | null }) {
  const sizes = [m.width_m, m.height_m, m.depth_m].map(Number);
  return m.listed !== false && Boolean(m.title.trim()) && Boolean(m.thumbnail) && sizes.every((v) => v > 0.02) && Math.max(...sizes) >= 0.35;
}
