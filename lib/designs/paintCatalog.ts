/** The paint colours offered for furniture: muted shades a workshop can order by code (RAL Classic, or NCS notation for
 * the soft tones RAL has none of). The code is what the carpenter matches; `hex` is only its look on a screen
 * (approximate: neither standard is defined in sRGB), used the same in the editor, the planner and the saved 3D file
 * (so in AR). No library imports: the Arabic dictionary takes the names from here. */
export type PaintFamily = "white" | "ivory" | "beige" | "cream" | "gray" | "brown" | "black" | "green" | "navy" | "pastel";
export type PaintShade = { code: string; hex: string; name: string; ar: string; family: PaintFamily };

export const PAINT_FAMILIES: { id: PaintFamily; name: string; ar: string }[] = [
  { id: "white", name: "Whites", ar: "أبيض" },
  { id: "ivory", name: "Ivories", ar: "عاجي" },
  { id: "cream", name: "Creams", ar: "كريمي" },
  { id: "beige", name: "Beiges", ar: "بيج" },
  { id: "gray", name: "Greys", ar: "رمادي" },
  { id: "brown", name: "Browns", ar: "بني" },
  { id: "black", name: "Blacks", ar: "أسود" },
  { id: "green", name: "Muted greens", ar: "أخضر هادئ" },
  { id: "navy", name: "Navy blues", ar: "كحلي" },
  { id: "pastel", name: "Pastels", ar: "ألوان باستيل" },
];

const shades = (family: PaintFamily, rows: [code: string, hex: string, name: string, ar: string][]): PaintShade[] =>
  rows.map(([code, hex, name, ar]) => ({ code, hex, name, ar, family }));

export const PAINT_SHADES: PaintShade[] = [
  ...shades("white", [
    ["RAL 9016", "#f1f0ea", "Bright white", "أبيض ناصع"],
    ["RAL 9003", "#ecece7", "Signal white", "أبيض صافي"],
    ["RAL 9010", "#f1ece1", "Pure white", "أبيض دافئ"],
    ["RAL 9002", "#d7d5cb", "Grey white", "أبيض رمادي"],
    ["RAL 9018", "#c8cbc4", "Papyrus white", "أبيض بردي"],
  ]),
  ...shades("ivory", [
    ["RAL 1013", "#e3d9c6", "Oyster ivory", "عاجي صدفي"],
    ["RAL 1015", "#e6d2b5", "Light ivory", "عاجي فاتح"],
    ["RAL 1014", "#ddc49a", "Classic ivory", "عاجي كلاسيك"],
    ["NCS S 1005-Y20R", "#e3dbcd", "Soft ivory", "عاجي ناعم"],
  ]),
  ...shades("cream", [
    ["RAL 9001", "#e9e0d2", "Cream white", "أبيض كريمي"],
    ["NCS S 0907-Y10R", "#eee3ca", "Milk cream", "كريمي حليبي"],
    ["NCS S 1010-Y10R", "#e9dbbc", "Vanilla cream", "كريمي فانيليا"],
    ["NCS S 1510-Y30R", "#dfcbb0", "Warm cream", "كريمي دافئ"],
  ]),
  ...shades("beige", [
    ["RAL 1001", "#d0b084", "Classic beige", "بيج كلاسيك"],
    ["RAL 1019", "#a48f7a", "Grey beige", "بيج رمادي"],
    ["NCS S 2005-Y30R", "#cbc1b3", "Linen beige", "بيج كتاني"],
    ["NCS S 2010-Y30R", "#cdb99f", "Sand beige", "بيج رملي"],
    ["NCS S 3010-Y30R", "#b5a088", "Camel beige", "بيج جملي"],
  ]),
  ...shades("gray", [
    ["RAL 7035", "#c5c7c4", "Light grey", "رمادي فاتح"],
    ["RAL 7044", "#b7b3a8", "Silk grey", "رمادي حريري"],
    ["RAL 7038", "#b0b0a9", "Agate grey", "رمادي عقيقي"],
    ["RAL 7030", "#928e85", "Stone grey", "رمادي حجري"],
    ["RAL 7042", "#8e9291", "Mid grey", "رمادي متوسط"],
    ["RAL 7037", "#7a7b7a", "Dust grey", "رمادي ترابي"],
    ["RAL 7039", "#6b665e", "Quartz grey", "رمادي كوارتز"],
    ["RAL 7024", "#45494e", "Graphite grey", "رمادي جرافيت"],
    ["RAL 7016", "#383e42", "Anthracite grey", "رمادي أنثراسايت"],
  ]),
  ...shades("brown", [
    ["RAL 8025", "#755847", "Pale brown", "بني فاتح"],
    ["RAL 8024", "#795038", "Hazel brown", "بني بندقي"],
    ["RAL 8007", "#70452a", "Tan brown", "بني عسلي"],
    ["RAL 8011", "#5a3a29", "Nut brown", "بني جوزي"],
    ["RAL 8028", "#4e3b31", "Earth brown", "بني ترابي"],
    ["RAL 8014", "#4a3526", "Sepia brown", "بني سيبيا"],
    ["RAL 8017", "#442f29", "Chocolate brown", "بني شوكولاتة"],
    ["RAL 8019", "#3d3635", "Grey brown", "بني رمادي"],
  ]),
  ...shades("black", [
    ["RAL 7021", "#2f3234", "Black grey", "أسود رمادي"],
    ["RAL 9011", "#292c2f", "Graphite black", "أسود جرافيت"],
    ["RAL 8022", "#1a1718", "Black brown", "أسود بني"],
    ["RAL 9005", "#0e0e10", "Jet black", "أسود فاحم"],
  ]),
  ...shades("green", [
    ["NCS S 2010-G30Y", "#bcc7b0", "Pistachio sage", "أخضر فستقي هادئ"],
    ["NCS S 3010-G30Y", "#a3ad98", "Sage green", "أخضر مريمية"],
    ["RAL 6021", "#8a9977", "Pale green", "أخضر باهت"],
    ["RAL 7033", "#7f8274", "Cement green", "أخضر أسمنتي"],
    ["RAL 6011", "#6c7c59", "Reseda green", "أخضر ريزيدا"],
    ["RAL 6003", "#50533c", "Olive green", "أخضر زيتوني"],
    ["RAL 6020", "#37422f", "Forest green", "أخضر غابات"],
    ["RAL 6009", "#27352a", "Fir green", "أخضر داكن"],
  ]),
  ...shades("navy", [
    ["NCS S 6010-R90B", "#58687a", "Slate blue", "أزرق أردوازي"],
    ["RAL 5000", "#354d73", "Denim navy", "كحلي جينز"],
    ["RAL 5003", "#2a3756", "Sapphire navy", "كحلي ياقوتي"],
    ["RAL 5011", "#232c3f", "Deep navy", "كحلي داكن"],
    ["RAL 5008", "#313c48", "Grey navy", "كحلي رمادي"],
  ]),
  ...shades("pastel", [
    ["NCS S 1010-R", "#e8d2cf", "Blush pink", "وردي هادئ"],
    ["NCS S 2010-Y90R", "#d1b6ae", "Dusty rose", "وردي مطفي"],
    ["NCS S 1515-Y60R", "#e2c2a9", "Soft peach", "خوخي ناعم"],
    ["NCS S 1015-Y", "#e8deb0", "Pale lemon", "أصفر ليموني هادئ"],
    ["NCS S 1010-G", "#cfe0d5", "Mint", "نعناعي"],
    ["NCS S 1510-B", "#bfd2d9", "Powder blue", "أزرق بودرة"],
    ["NCS S 2010-R80B", "#b3bfcd", "Misty blue", "أزرق ضبابي"],
    ["NCS S 1510-R50B", "#d0c6d3", "Soft lilac", "ليلكي ناعم"],
  ]),
];

/** A shade as saved on a part and printed for the vendor (`color_name`): its name with its code. */
export const shadeName = (s: PaintShade) => `${s.name} · ${s.code}`;

export const PAINT_AR: Record<string, string> = Object.fromEntries([
  ...PAINT_FAMILIES.map((f) => [f.name, f.ar]),
  ...PAINT_SHADES.flatMap((s) => [[s.name, s.ar], [shadeName(s), `${s.ar} · ${s.code}`]]),
]);

/** The sheen, saved as the surface's roughness: what every viewer (and the saved file, in AR) draws it with, and what
 * the request reads it back from (viewParts.ts: under 0.3 gloss, under 0.6 satin, else matte). */
export const SHEENS = [
  { id: "matte", name: "Matte", roughness: 0.85 },
  { id: "satin", name: "Satin", roughness: 0.45 },
  { id: "gloss", name: "Glossy", roughness: 0.15 },
] as const;
export type Sheen = (typeof SHEENS)[number];
export const sheenOf = (roughness: number | null | undefined): Sheen =>
  roughness == null || (roughness >= 0.3 && roughness < 0.6) ? SHEENS[1] : roughness < 0.3 ? SHEENS[2] : SHEENS[0];

/** Letters written either way match: أ/إ/آ, ة/ه, ى/ي, and the case. */
const plain = (s: string) => s.toLowerCase().replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/gray/g, "grey");

/** The shades of a family (all without one) whose name, code or family holds every word typed, in either language. */
export function findShades(query: string, family: PaintFamily | null): PaintShade[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return PAINT_SHADES.filter((s) => {
    if (family && s.family !== family) return false;
    const f = PAINT_FAMILIES.find((x) => x.id === s.family)!;
    const text = plain(`${s.name} ${s.ar} ${s.code} ${s.code.replace(/\s/g, "")} ${s.family} ${f.name} ${f.ar}`);
    return words.every((w) => text.includes(w));
  });
}

/** A colour furniture is really painted in: no pure, strongly saturated screen colour (a vendor's neon wall paint). */
export function muted(hex: string): boolean {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return Math.max(...c) - Math.min(...c) <= 0.45;
}
