"use client";

import { useT } from "@/lib/i18n";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Check, Eraser, ExternalLink, Search } from "lucide-react";
import { supabase, supabaseConfigured } from "@/lib/supabase/client";
import { vendorBrands } from "@/lib/tasks";
import { formatPrice } from "@/lib/plan/pricing";
import { PAINT_COATS, paintOf, quote, UNIT_LABEL, woodType, type PartMaterial, type PartMaterialOption } from "@/lib/designs/materials";
import { fabricQuote, ROLL_WIDTH_M, shopUrl } from "@/lib/designs/fabric";
import type { MaterialEdit } from "@/lib/vendor/parts";
import { Section } from "./PartEditor";
import { ColorPicker } from "./ColorPicker";
import { paintedWood, PaintPalette } from "./PaintPalette";
import { muted, shadeName, sheenOf } from "@/lib/designs/paintCatalog";

type Row = {
  id: string; kind: "fabric" | "wood" | "paint"; name: string; texture_url: string | null; paint_color_id?: string | null; coverage_m2?: number | null; tile_m: number; price_per_m: number | null; price: number | null; price_unit: PartMaterialOption["unit"];
  wood_type: string | null; description: string | null; thicknesses_mm: number[] | null; sheet_w_m: number | null; sheet_h_m: number | null; normal_url: string | null; roughness: number | null;
  vendor_id: string;
  product_url?: string | null;
  vendors: { name: string; logo_url: string | null; platform?: boolean } | null;
};

export type PaintColor = { id: string; name: string; hex: string };
type WallPaint = { id: string; name: string; color: string | null; price: number | null; price_unit: PartMaterialOption["unit"] | null; vendor_id: string };

const option = (row: Row, colors: Map<string, PaintColor>): PartMaterialOption => ({
  id: row.id,
  kind: row.kind ?? "fabric",
  name: row.name,
  url: row.texture_url ?? "",
  tile: Number(row.tile_m),
  price: row.kind !== "fabric" ? (row.price == null ? null : Number(row.price)) : row.price_per_m == null ? null : Number(row.price_per_m),
  unit: row.kind !== "fabric" ? row.price_unit : "m",
  color: row.paint_color_id ? colors.get(row.paint_color_id) ?? null : null,
  coverage_m2: row.coverage_m2 == null ? null : Number(row.coverage_m2),
  wood_type: row.wood_type,
  description: row.description,
  thicknesses_mm: row.thicknesses_mm?.map(Number) ?? null,
  sheet: row.sheet_w_m && row.sheet_h_m ? [Number(row.sheet_w_m), Number(row.sheet_h_m)] : null,
  normal_url: row.normal_url,
  roughness: row.roughness == null ? null : Number(row.roughness),
  vendor: row.vendors ?? null,
  product_url: shopUrl(row.product_url || row.description),
});

/** The look a material choice gives a part: the finish's pattern when there is one (MDF shows its veneer), with its
 * surface and relief; the saved choice goes with it. */
function patch(material: PartMaterial, shown: PartMaterialOption): MaterialEdit {
  return { mapUrl: shown.url, tile: shown.tile, roughness: shown.roughness ?? (shown.kind === "fabric" ? 0.88 : 0.5), metalness: 0, normalUrl: shown.normal_url ?? undefined, material };
}

/** From the vendors' library (supabase/fabrics.sql), with what it takes at the size shown: "fabric", upholstery for
 * the selected part; "wood", what the whole model is made of (`area`: the surface of all its wooden parts); "paint",
 * a shade of the furniture paint catalogue (lib/designs/paintCatalog.ts) for the selected part, or a vendor's paint.
 * Picking calls `onPick` with the material edit. */
/** Common upholstery colours: a fabric is dyed to any colour, paint comes from the catalogue. */
const PRESETS: [string, string][] = [
  ["#FFFFFF", "White"], ["#F4F1EA", "Off-white"], ["#EFE6D2", "Cream"], ["#D9CBB0", "Beige"], ["#BDB5A6", "Greige"],
  ["#C8CCCF", "Light grey"], ["#8A8F93", "Grey"], ["#3B3F44", "Charcoal"], ["#1C1C1C", "Black"], ["#22344F", "Navy"],
  ["#8E9D84", "Sage"], ["#B5654A", "Terracotta"], ["#6B4A33", "Walnut brown"], ["#C89B3C", "Mustard"],
];

function Plain({ children }: { title: string; defaultOpen?: boolean; children: ReactNode }) {
  return <div className="space-y-3.5">{children}</div>;
}

const CATEGORY_LABEL: Record<string, string> = { other: "Other", natural: "Solid wood", engineered: "Engineered wood" };
const categoryOf = (m: PartMaterialOption) => woodType(m.wood_type)?.class ?? "other";

/** "#abc", "abc", "#AABBCC" → "#aabbcc"; anything else → null. */
export function hexColour(raw: string): string | null {
  const v = raw.trim().replace(/^#/, "").toLowerCase();
  if (/^[0-9a-f]{6}$/.test(v)) return `#${v}`;
  if (/^[0-9a-f]{3}$/.test(v)) return `#${v.split("").map((c) => c + c).join("")}`;
  return null;
}

export function MaterialPicker({ mode, edit, area, woodVendor, woodModel, onPick, onUnpaint, plain = false, terms = "paint", onLive, upload }: { /** In a view of its own (the inspector): no folding section around it. */ plain?: boolean; /** Upholstery speaks of fabric colour, not paint (and offers no paint products). */ terms?: "fabric" | "paint"; /** A colour being picked, shown on the part (not recorded). */ onLive?: (hex: string) => void; /** The fabric view's own upload (your own texture). */ upload?: ReactNode; mode: "fabric" | "wood" | "paint"; edit: MaterialEdit | null; area?: number | null; woodVendor?: string | null; woodModel?: string | null; onPick: (patch: MaterialEdit) => void; /** The chosen fabric tapped again: back to the part's own material. */ onClear?: () => void; /** Paint taken off: the part shows its board (the look of the wood it is made of) again. */ onUnpaint?: (look: MaterialEdit) => void }) {
  const t = useT();
  const [library, setLibrary] = useState<PartMaterialOption[] | null>(() => (supabaseConfigured() ? null : []));
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<string | null>(null);
  const [colors, setColors] = useState<PaintColor[] | null>(() => (supabaseConfigured() ? null : []));
  useEffect(() => {
    if (!supabaseConfigured()) return;
    // The vendor's name and logo come from the backend (customers cannot read the vendors table); the library shows
    // without them if that fails.
    void supabase()
      .from("fabrics")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200)
      .then(async ({ data }) => {
        const rows = (data ?? []) as Row[];
        // The palette (model_paints.sql; empty until that has been run) and the vendors' wall paint colours, which can
        // paint furniture too (priced per m² of painted surface).
        const [palette, walls] = await Promise.all([
          supabase().from("paint_colors").select("id, name, hex").order("created_at").then(({ data: list }) => (list ?? []) as PaintColor[]),
          supabase().from("paints").select("id, name, color, price, price_unit, vendor_id").eq("kind", "color").order("name").then(({ data: list }) => (list ?? []) as WallPaint[]),
        ]);
        const brands = await vendorBrands([...new Set([...rows, ...walls].map((r) => r.vendor_id))]).catch(() => []);
        const of = new Map(brands.map((b) => [b.id, b]));
        // Paints are the vendors' own: Sha2ty's studio (the admins') sells none here.
        const vendors = (r: { vendor_id: string }) => !of.get(r.vendor_id)?.platform;
        // A wall paint in a palette colour is listed under that colour; another colour gets its own swatch.
        const byHex = new Map(palette.map((c) => [c.hex.toLowerCase(), c]));
        const extra: PaintColor[] = [];
        const wallOptions = walls.filter((w) => vendors(w) && /^#[0-9a-f]{6}$/i.test(w.color ?? "")).map((w): PartMaterialOption => {
          const hex = w.color!.toLowerCase();
          let color = byHex.get(hex);
          if (!color) {
            color = { id: `wall-${hex}`, name: w.name, hex };
            byHex.set(hex, color);
            extra.push(color);
          }
          return { id: w.id, kind: "paint", name: w.name, url: "", tile: 1, price: w.price == null ? null : Number(w.price), unit: "m2", color, coverage_m2: 1, vendor: of.get(w.vendor_id) ?? null };
        });
        setColors([...palette, ...extra]);
        setLibrary([...rows.filter((r) => r.kind !== "paint" || vendors(r)).map((r) => option({ ...r, vendors: of.get(r.vendor_id) ?? null }, new Map(palette.map((c) => [c.id, c])))), ...wallOptions]);
      });
  }, []);
  // A vendor's own model: only the woods that vendor works with (supabase/woods.sql vendor_woods). Sha2ty's models
  // (no vendor here): every default wood.
  const [allowed, setAllowed] = useState<Set<string> | null>(null);
  useEffect(() => {
    if (!woodVendor || !supabaseConfigured()) return;
    let live = true;
    void supabase()
      .from("vendor_woods")
      .select("wood_id")
      .eq("vendor_id", woodVendor)
      .then(({ data }) => live && setAllowed(new Set((data ?? []).map((r) => r.wood_id as string))));
    return () => {
      live = false;
    };
  }, [woodVendor]);
  // The model's own choice (models.woods) narrows it further; null there: all of the above.
  const [modelWoods, setModelWoods] = useState<Set<string> | null>(null);
  useEffect(() => {
    if (!woodModel || !supabaseConfigured()) return;
    let live = true;
    void supabase()
      .from("models")
      .select("woods")
      .eq("id", woodModel)
      .maybeSingle()
      .then(({ data, error }) => live && !error && setModelWoods(Array.isArray(data?.woods) ? new Set(data.woods as string[]) : null));
    return () => {
      live = false;
    };
  }, [woodModel]);
  const byVendor = woodVendor ? allowed : null;
  const offered = useMemo(() => (byVendor && modelWoods ? new Set([...modelWoods].filter((id) => byVendor.has(id))) : modelWoods ?? byVendor), [byVendor, modelWoods]);

  const chosen = edit?.material;
  const fabrics = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (library ?? [])
      .filter((m) => m.kind === "fabric" && m.url && (!q || [m.name, m.vendor?.name].some((x) => x?.toLowerCase().includes(q))))
      .sort((a, b) => Number(!!b.vendor?.platform) - Number(!!a.vendor?.platform) || a.name.localeCompare(b.name));
  }, [library, search]);
  const catalogue = fabrics.filter((m) => m.vendor?.platform);
  const makerFabrics = fabrics.filter((m) => !m.vendor?.platform);
  const pickFabric = (m: PartMaterialOption) => {
    onPick(patch({ id: m.id, kind: "fabric", name: m.name, price: m.price, unit: "m", product_url: m.product_url ?? undefined }, m));
  };
  const woods = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (library ?? []).filter((m) => m.kind === "wood" && (!offered || offered.has(m.id)) && (!q || [m.name, m.description, t(woodType(m.wood_type)?.name ?? ""), woodType(m.wood_type)?.name].some((x) => x?.toLowerCase().includes(q))));
  }, [library, search, t, offered]);
  // Surface finishes (veneers) and thicknesses are not offered to customers: the material only, at its default thickness.
  const structural = woods.filter((m) => woodType(m.wood_type)?.class !== "finish");
  const byId = (id?: string) => library?.find((m) => m.id === id);
  const base = chosen?.kind === "wood" ? byId(chosen.id) : undefined;

  // Paint: the colour comes from the palette (or a vendor's wall paint); the paint (who sells it, per kg, litre or m²)
  // from the vendors in it.
  const paintsIn = (c: PaintColor) => (library ?? []).filter((m) => m.kind === "paint" && m.color?.id === c.id).sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));
  // Only colours someone sells (a vendor's paint), none of them a raw, saturated one.
  const sold = library === null ? null : colors?.filter((c) => muted(c.hex) && paintsIn(c).length) ?? null;
  const coat = paintOf(chosen); // painted-only, or the paint over the part's board
  // The sheen of the paint on the part; before there is one, the sheen the next colour is put on with.
  const [nextSheen, setNextSheen] = useState(() => sheenOf(null));
  const sheen = coat ? sheenOf(edit?.roughness) : nextSheen;
  const paintColor = coat ? colors?.find((c) => c.hex === coat.color) : undefined;
  const pickPaint = (c: PaintColor, m?: PartMaterialOption) => {
    const product = m ?? paintsIn(c)[0];
    if (!product) return;
    // A wall paint is priced per m² of painted surface: one "coat" of one m² per m² (the area itself).
    const perArea = product.unit === "m2";
    const material: PartMaterial = { id: product.id, kind: "paint", name: product.name, price: product.price, unit: product.unit, color: c.hex, color_name: c.name, coverage_m2: perArea ? 1 : product.coverage_m2 ?? undefined, ...(perArea ? { coats: 1 } : {}) };
    onPick({ color: c.hex, roughness: sheen.roughness, metalness: 0, material });
  };

  // A colour of no vendor's own: priced as the cheapest paint on offer (a vendor mixes it to order), or on request when none is listed.
  const pickCustom = (hex: string, label = hex.toUpperCase()) => {
    const base = (library ?? []).filter((m) => m.kind === "paint").sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity))[0];
    const perArea = base?.unit === "m2";
    const paintName = label === hex.toUpperCase() ? "Custom colour" : "Furniture paint"; // only the price is that product's
    const material: PartMaterial = base
      ? { id: base.id, kind: "paint", name: paintName, price: base.price, unit: base.unit, color: hex, color_name: label, coverage_m2: perArea ? 1 : base.coverage_m2 ?? undefined, ...(perArea ? { coats: 1 } : {}) }
      : { id: `custom-${hex.slice(1)}`, kind: "paint", name: paintName, price: null, unit: "l", color: hex, color_name: label };
    onPick({ color: hex, roughness: terms === "fabric" ? 0.45 : sheen.roughness, metalness: 0, material });
  };
  // Paint off: the board under it (the wood the part is made of, kept current by the whole-piece wood choice) is
  // what shows again, laid out as that wood is.
  const board = chosen?.kind === "wood" && coat ? (({ paint: _p, ...rest }) => rest)(chosen) : null; // eslint-disable-line @typescript-eslint/no-unused-vars
  const boardLook = board ? byId(board.finish && board.finish.wood_type !== "lacquer" ? board.finish.id : board.id) ?? byId(board.id) : undefined;
  const unpaint = () => {
    if (board && boardLook && onUnpaint) onUnpaint(patch(board, boardLook));
  };
  // A structural wood keeps a finish already chosen; a finish needs a board under it (the part's current one).
  const pickWood = (m: PartMaterialOption, thickness?: number, finish?: PartMaterialOption | null) => {
    const keep = finish === undefined ? (chosen?.finish ? byId(chosen.finish.id) : undefined) : finish ?? undefined;
    const material: PartMaterial = {
      id: m.id, kind: "wood", name: m.name, wood_type: m.wood_type ?? undefined, price: m.price, unit: m.unit,
      thickness_mm: thickness ?? (chosen?.id === m.id ? chosen.thickness_mm : undefined) ?? m.thicknesses_mm?.[0],
      ...(m.sheet ? { sheet: m.sheet } : {}),
      ...(keep ? { finish: { id: keep.id, name: keep.name, wood_type: keep.wood_type ?? undefined, price: keep.price, unit: keep.unit } } : {}),
    };
    // An opaque finish (veneer, melamine, laminate) is the surface you see; clear lacquer shows the board's own grain,
    // only glossier (its roughness). The board and the finish are both saved in `material` either way.
    const clear = keep?.wood_type === "lacquer";
    const look = patch(material, keep && !clear ? keep : m);
    onPick(clear ? { ...look, roughness: keep.roughness ?? 0.22 } : look);
  };

  // Materials as cards (a large preview, the name, the price, a tick when chosen), two to a row.
  const card = (m: PartMaterialOption, active: boolean, onClick: () => void) => (
    <button
      key={m.id}
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`group relative flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-white text-start transition ${active ? "border-brand-amber ring-2 ring-brand-amber/60" : "border-slate-200 hover:border-slate-300 hover:shadow-[0_6px_16px_rgba(27,34,48,0.08)]"}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- a material's texture */}
      <img src={m.url} alt="" loading="lazy" className="aspect-[4/3] w-full bg-slate-100 object-cover" />
      {active && (
        <span className="absolute end-2 top-2 flex items-center gap-1 rounded-full bg-brand-amber px-2 py-0.5 text-[11px] font-bold text-brand-navy shadow" aria-hidden>
          <Check className="size-3" strokeWidth={3} /> {t("Selected")}
        </span>
      )}
      <span className="block px-2.5 pb-2.5 pt-2">
        <span className={`block truncate text-[13px] ${active ? "font-bold text-brand-navy" : "font-semibold text-slate-800"}`}>{t(m.name)}</span>
        <span className="mt-0.5 block truncate text-[11px] tabular-nums text-slate-500">{m.price == null ? t("Price on request") : `${formatPrice(m.price)} / ${t(UNIT_LABEL[m.unit])}`}</span>
        {m.kind === "fabric" && shopUrl(m.product_url) && (
          <a href={shopUrl(m.product_url)!} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-brand-navy hover:underline">
            <ExternalLink className="size-3" aria-hidden /> {t("View in shop")}
          </a>
        )}
      </span>
    </button>
  );
  // What the part (or the wooden parts) has now, at the top of the view.
  const hero = (image: string | null | undefined, color: string | null | undefined, label: string, name: string, sub?: ReactNode) => (
    // On a phone the paint's own card is left out, so the shades (the chosen one is ticked) show without scrolling.
    <div className={`flex items-center gap-3 rounded-2xl border border-slate-200 bg-slate-50/70 p-3 ${mode === "paint" && terms !== "fabric" ? "max-lg:hidden" : ""}`}>
      <span className="size-16 shrink-0 overflow-hidden rounded-xl ring-1 ring-black/10" style={color && !image ? (mode === "paint" && terms !== "fabric" ? paintedWood(color, coat ? sheen.id : "matte") : { background: color }) : undefined} aria-hidden>
        {/* eslint-disable-next-line @next/next/no-img-element -- the current material */}
        {image && <img src={image} alt="" className="size-full object-cover" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[11px] font-semibold uppercase tracking-wide text-slate-500">{t(label)}</span>
        <span className="mt-0.5 block truncate text-[15px] font-bold text-brand-navy">{name}</span>
        {sub && <span className="mt-0.5 block truncate text-xs text-slate-500">{sub}</span>}
      </span>
    </div>
  );
  const priceOf = (m?: PartMaterialOption) => (m ? (m.price == null ? t("Price on request") : `${formatPrice(m.price)} / ${t(UNIT_LABEL[m.unit])}`) : undefined);
  const list = structural;
  const kinds = [...new Set(list.map((m) => categoryOf(m)))];
  const shownList = list.filter((m) => !category || categoryOf(m) === category);
  // Search and filters only when there are enough to need them.
  const finder = (
    <>
      {(list.length > 6 || search) && (
        <label className="relative block">
          <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("Search oak, MDF, veneer…")} aria-label={t("Search woods")} className="h-10 w-full rounded-xl border border-[#E5E7EB] bg-[#F8F9FA] pe-3 ps-9 text-sm outline-none transition placeholder:text-slate-400 focus:border-brand-amber focus:bg-white focus:ring-2 focus:ring-brand-amber/20" />
        </label>
      )}
      {kinds.length > 1 && list.length >= 4 && (
        <div role="radiogroup" aria-label={t("Filter")} className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none]">
          {[null, ...kinds].map((k) => (
            <button key={k ?? "all"} type="button" role="radio" aria-checked={category === k} onClick={() => setCategory(k)} className={`h-8 shrink-0 rounded-full px-3 text-xs font-semibold transition ${category === k ? "bg-brand-navy text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>
              {t(k ? CATEGORY_LABEL[k] ?? k : "All")}
            </button>
          ))}
        </div>
      )}
    </>
  );

  const Wrap = plain ? Plain : Section;
  // Paint mode prices the paint only (a painted board's board is priced with the model's wood). Fabric need is
  // shown in the fabric view itself (catalogue or an uploaded photo, from the selected mesh's area).
  const estimate = !chosen || !area || mode === "fabric" ? null : mode === "paint" ? (coat ? quote({ ...coat, kind: "paint" }, area) : null) : chosen.kind === mode ? quote(chosen, area) : null;
  const need = mode === "fabric" && area && area > 0 ? fabricQuote(area, chosen?.kind === "fabric" ? chosen.price ?? null : null) : null;
  const fabricGroup = (title: string, list: PartMaterialOption[]) =>
    list.length ? (
      <div className="space-y-2">
        <p className="text-xs font-semibold text-slate-600">{t(title)}</p>
        <div className="grid grid-cols-2 gap-2.5">{list.map((m) => card(m, chosen?.kind === "fabric" && chosen.id === m.id, () => pickFabric(m)))}</div>
      </div>
    ) : null;
  return (
    <>
      {mode === "fabric" && <Wrap title={t("Upholstery fabric")}>
        {(() => {
          const picked = chosen?.kind === "fabric" ? byId(chosen.id) : undefined;
          const href = shopUrl(picked?.product_url || chosen?.product_url);
          if (picked) {
            return (
              <div className="space-y-2">
                {hero(picked.url, null, "Applied now", t(picked.name), [picked.vendor?.platform ? t("Sha2ty fabrics") : picked.vendor?.name, priceOf(picked)].filter(Boolean).join(" · "))}
                {href && (
                  <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-navy hover:underline">
                    <ExternalLink className="size-3.5" aria-hidden /> {t("View in shop")}
                  </a>
                )}
              </div>
            );
          }
          if (edit?.fit && edit.mapUrl) return hero(edit.mapUrl, null, "Applied now", t("Your own texture"), edit.origin === "ai" ? t("AI approximation") : undefined);
          return hero(null, edit?.color ?? "#e5e7eb", "Applied now", t("Original fabric"));
        })()}
        {need && (
          <div className="rounded-2xl border border-brand-amber/40 bg-gradient-to-br from-brand-amber-soft/70 to-white px-3.5 py-3 text-xs text-slate-600">
            <p className="flex items-baseline justify-between gap-2">
              <span className="font-semibold text-brand-navy">{t("Fabric for this part")}</span>
              {need.total != null && <span className="text-sm font-semibold tabular-nums text-brand-navy">{formatPrice(need.total)}</span>}
            </p>
            <p className="mt-1 tabular-nums text-[13px] leading-snug text-slate-700">
              {t("{area} m² of this part ≈ {metres} m of fabric", { area: need.area_m2.toFixed(2), metres: need.metres.toFixed(1) })}
            </p>
            <p className="mt-0.5 text-[11px] leading-snug text-slate-500">{t("Estimate for a {width} m wide roll, with 10% for seams.", { width: ROLL_WIDTH_M })}</p>
          </div>
        )}
        {library === null && <p className="text-xs text-slate-500">{t("Loading…")}</p>}
        {(fabrics.length > 6 || search) && (
          <label className="relative block">
            <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("Search fabrics")} aria-label={t("Search fabrics")} className="h-10 w-full rounded-xl border border-[#E5E7EB] bg-[#F8F9FA] pe-3 ps-9 text-sm outline-none transition placeholder:text-slate-400 focus:border-brand-amber focus:bg-white focus:ring-2 focus:ring-brand-amber/20" />
          </label>
        )}
        {library && !fabrics.length && <p className="text-xs text-slate-500">{search ? t("No fabrics match.") : t("No upholstery fabrics yet.")}</p>}
        {fabricGroup("Sha2ty fabrics", catalogue)}
        {fabricGroup("Upholstery fabrics from our vendors", makerFabrics)}
        {upload && (
          <div className="space-y-2 border-t border-slate-100 pt-3">
            <p className="text-xs font-semibold text-slate-600">{t("Or upload your own")}</p>
            {upload}
          </div>
        )}
      </Wrap>}

      {mode === "paint" && <Wrap title={t(terms === "fabric" ? "Fabric colour" : "Paint")} defaultOpen={chosen?.kind === "paint"}>
        {hero(coat ? null : edit?.mapUrl, coat?.color ?? edit?.color ?? "#e5e7eb", terms === "fabric" ? "Fabric colour" : "Paint colour", coat ? (coat.color_name && coat.color_name.toUpperCase() !== coat.color?.toUpperCase() ? t(coat.color_name) : t("Custom colour")) : t(terms === "fabric" ? "The fabric's own colour" : "No paint"), coat?.color ? (terms === "fabric" ? <bdi dir="ltr" className="font-mono">{coat.color.toUpperCase()}</bdi> : t(sheen.name)) : undefined)}
        {terms === "fabric" ? (
          <div className="space-y-2.5">
            <p className="text-xs font-semibold text-slate-600">{t("Custom colour")}</p>
            <ColorPicker value={coat?.color ?? null} swatches={PRESETS} onInput={(c) => onLive?.(c)} onCommit={(c) => pickCustom(c)} />
            <p className="text-[11px] leading-snug text-slate-500">{t("A colour not in the range is dyed or matched to order by the vendor.")}</p>
          </div>
        ) : (
          <PaintPalette value={coat?.color_name ?? null} sheen={sheen} onShade={(s) => pickCustom(s.hex, shadeName(s))}
            onSheen={(s) => {
              setNextSheen(s);
              if (coat) onPick({ color: coat.color, roughness: s.roughness, metalness: 0, material: { ...coat, kind: "paint" } });
            }} />
        )}
        {terms !== "fabric" && sold?.length !== 0 && (
          <div className="space-y-2.5 border-t border-slate-100 pt-3">
            <p className="text-xs font-semibold text-slate-600">{t("Vendor paints")}</p>
            {sold === null && <p className="text-xs text-slate-500">{t("Loading…")}</p>}
            {!!sold?.length && (
              <div role="radiogroup" aria-label={t("Paint colour")} className="grid grid-cols-2 gap-2">
                {sold.map((c) => {
                  const on = paintColor?.id === c.id;
                  return (
                    <button key={c.id} type="button" role="radio" aria-checked={on} onClick={() => pickPaint(c)} className={`flex min-w-0 items-center gap-2 rounded-xl border p-2 text-start transition ${on ? "border-brand-amber bg-brand-amber-soft/40 ring-1 ring-brand-amber/50" : "border-slate-200 hover:bg-slate-50"}`}>
                      <span className="size-7 shrink-0 rounded-full ring-1 ring-black/10" style={{ background: c.hex }} aria-hidden />
                      <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-slate-800">{t(c.name)}</span>
                      {on && <Check className="size-4 shrink-0 text-brand-amber" strokeWidth={3} aria-hidden />}
                    </button>
                  );
                })}
              </div>
            )}
            {paintColor && (
              <div className="space-y-1.5">
                <p className="text-[11px] text-slate-500">{t("{color}: paints from vendors", { color: t(paintColor.name) })}</p>
                {paintsIn(paintColor).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => pickPaint(paintColor, m)}
                    className={`flex w-full items-center gap-2 rounded-xl border p-2 text-start transition ${chosen?.id === m.id ? "border-brand-amber bg-brand-amber-soft/40 ring-1 ring-brand-amber/40" : "border-slate-200 hover:bg-slate-50"}`}
                  >
                    {m.vendor?.logo_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={m.vendor.logo_url} alt="" className="size-9 shrink-0 rounded-full bg-white object-cover ring-1 ring-slate-200" />
                    ) : (
                      <span className="flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white ring-1 ring-slate-200" style={{ background: paintColor.hex }}>{(m.vendor?.name ?? m.name).slice(0, 1).toUpperCase()}</span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-brand-navy">{m.name}</span>
                      <span className="block truncate text-[11px] text-slate-500">{[m.vendor?.name, m.coverage_m2 && m.unit !== "m2" ? t("{m2} m² per {unit}", { m2: String(m.coverage_m2), unit: t(UNIT_LABEL[m.unit]) }) : null].filter(Boolean).join(" · ")}</span>
                    </span>
                    <span className="shrink-0 text-[12px] font-semibold tabular-nums text-brand-navy">{m.price == null ? t("Price on request") : `${formatPrice(m.price)} / ${t(UNIT_LABEL[m.unit])}`}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        {boardLook && onUnpaint && (
          <button type="button" onClick={unpaint} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 hover:text-brand-navy">
            <Eraser className="size-3.5" aria-hidden /> {t("Remove paint (show the wood)")}
          </button>
        )}
      </Wrap>}

      {mode === "wood" && <Wrap title={t("Wood type")}>
        {base ? hero(base.url, null, "Applied now", t(base.name), priceOf(base)) : hero(null, "#a0764a", "Applied now", t("As made"))}
        <div className="space-y-2.5">
          <p className="text-xs leading-snug text-slate-500">{t("Changes the frame and every wooden part.")}</p>
          {finder}
          {library === null && <p className="text-xs text-slate-500">{t("Loading…")}</p>}
          {library && !shownList.length && <p className="text-xs text-slate-500">{search ? t("No woods match.") : woodVendor || woodModel ? t("No woods are offered for this model yet.") : t("No woods yet.")}</p>}
          <div className="grid grid-cols-2 gap-2.5">{shownList.map((m) => card(m, base?.id === m.id, () => pickWood(m)))}</div>
          {base?.description && <p className="rounded-lg bg-slate-50 px-2.5 py-2 text-[11px] leading-snug text-slate-500">{t(base.description)}</p>}
        </div>
      </Wrap>}

      {estimate && (
        <div className="rounded-xl border border-brand-amber/40 bg-brand-amber-soft/40 px-3 py-2 text-xs text-slate-600">
          <p className="flex items-baseline justify-between gap-2">
            <span className="font-medium text-brand-navy">{[estimate.name, estimate.thickness_mm ? `${estimate.thickness_mm} ${t("mm")}` : null, estimate.finish?.name].filter(Boolean).join(" · ")}</span>
            <span className="text-sm font-semibold tabular-nums text-brand-navy">{estimate.total == null ? t("Price on request") : formatPrice(estimate.total)}</span>
          </p>
          <p className="mt-0.5 tabular-nums">
            {estimate.kind === "fabric"
              ? t("{area} m² of this part ≈ {metres} m of fabric", { area: area!.toFixed(2), metres: (estimate.quantity ?? 0).toFixed(1) })
              : estimate.kind === "paint"
              ? t("{area} m² of this part ≈ {qty} {unit} of paint", { area: area!.toFixed(2), qty: String(estimate.quantity), unit: t(UNIT_LABEL[estimate.unit]) })
              : t("{area} m² of wooden parts · {qty} {unit} of {name}", { area: area!.toFixed(2), qty: String(estimate.quantity), unit: t(UNIT_LABEL[estimate.unit]), name: estimate.name })}
            {estimate.finish && ` · ${t("{qty} m² of {name}", { qty: String(estimate.finish_quantity), name: estimate.finish.name })}`}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-400">
            {estimate.kind === "fabric" ? t("Estimate for a {width} m wide roll, with 10% for seams.", { width: ROLL_WIDTH_M }) : estimate.kind === "paint" ? t("Estimate for {coats} coats.", { coats: estimate.coats ?? PAINT_COATS }) : t("Estimate: boards from half the wooden parts' surface, with 15% for cutting waste.")}
          </p>
        </div>
      )}
    </>
  );
}
