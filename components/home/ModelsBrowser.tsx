"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronDown, ChevronLeft, ChevronRight, Eye, LayoutGrid, List, Menu, PencilRuler, Ruler, Search } from "lucide-react";
import { useT } from "@/lib/i18n";
import { cm } from "@/lib/designs/resize";
import { FURNITURE_TYPES, furnitureType } from "@/lib/plan/categories";
import { formatPrice } from "@/lib/plan/pricing";
import type { CatalogModel } from "@/lib/plan/types";
import { RequestCustomLink } from "@/components/tasks/CustomRequest";

type Sort = "default" | "price_up" | "price_down" | "name";
const PER_PAGE = 12;

/** The models page: search, a filter panel (the kind of furniture) beside the results, sorted and shown as a
 * grid or a list; each piece opens in the editor ("Customise") or on its page ("Details"). */
export function ModelsBrowser({ models, loaded, signedIn, manage }: { models: CatalogModel[]; loaded: boolean; signedIn: boolean | null;
  /** Edit / remove, over the card's corner, for who may (ManageModel). */
  manage?: (model: CatalogModel) => ReactNode }) {
  const t = useT();
  const [query, setQuery] = useState("");
  const [type, setType] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort>("default");
  const [view, setView] = useState<"grid" | "list">("grid");
  // The filter panel folds: null is its default, open on wide screens and folded on phones.
  const [filtersOpen, setFiltersOpen] = useState<boolean | null>(null);
  const toggleFilters = () => setFiltersOpen((v) => !(v ?? window.matchMedia("(min-width: 1024px)").matches));
  const [paging, setPaging] = useState({ key: "", page: 0 });

  const words = query.trim().toLowerCase();
  // A word naming a kind of furniture finds it in either language ("chair" finds "كرسي …").
  const wordType = words ? FURNITURE_TYPES.find((option) => option.words.test(words))?.id : undefined;
  const matches = (m: CatalogModel) => !words || `${m.title} ${m.company ?? ""}`.toLowerCase().includes(words) || (wordType != null && furnitureType(m) === wordType);
  const listed = models.filter((m) => matches(m) && (!type || furnitureType(m) === type));
  // Unpriced pieces (quote on request) go last when sorting by price.
  const price = (m: CatalogModel, dir: 1 | -1) => (m.price == null ? Infinity : dir * m.price);
  const sorted = sort === "default" ? listed : [...listed].sort((a, b) =>
    sort === "name" ? a.title.localeCompare(b.title) : price(a, sort === "price_up" ? 1 : -1) - price(b, sort === "price_up" ? 1 : -1));
  const filtering = Boolean(words || type);
  // A new filter or order starts at page 1.
  const key = [words, type, sort].join("|");
  const pages = Math.max(1, Math.ceil(sorted.length / PER_PAGE));
  const page = paging.key === key ? Math.min(paging.page, pages - 1) : 0;
  const shown = sorted.slice(page * PER_PAGE, (page + 1) * PER_PAGE);
  const clear = () => { setQuery(""); setType(null); };
  const goTo = (n: number) => {
    setPaging({ key, page: n });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const counts = (id: string) => models.filter((m) => furnitureType(m) === id).length;
  const editor = (id: string) => { const target = `/designs/new?model=${encodeURIComponent(id)}`; return signedIn === false ? `/login?next=${encodeURIComponent(target)}` : target; };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-4xl font-bold text-[#111827]">{t("Models")}</h1>
          <p className="mt-1.5 text-base text-slate-500">{t("Furniture ready to place in your plan")}</p>
        </div>
        <label className="flex h-12 w-full max-w-[420px] items-center gap-2 rounded-[14px] border border-slate-200 bg-white px-3.5 text-slate-500 focus-within:border-brand-amber focus-within:ring-2 focus-within:ring-brand-amber/20">
          <Search className="size-5 shrink-0" aria-hidden />
          <span className="sr-only">{t("Search models")}</span>
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("Search models, e.g. chair")} className="min-w-0 flex-1 bg-transparent text-[15px] text-[#111827] outline-none" />
        </label>
      </div>

      <div className="flex flex-col gap-6 lg:flex-row lg:items-start">
        <aside className="flex flex-col gap-4 lg:w-[260px] lg:shrink-0">
          <div className="rounded-[18px] border border-[#e8eaee] bg-white px-[18px] py-1">
            <div className="flex h-[52px] items-center justify-between">
              <button type="button" onClick={toggleFilters} aria-expanded={filtersOpen ?? undefined} aria-controls="model-filters" className="flex items-center gap-2.5 text-base font-semibold">
                <span className={`flex size-9 items-center justify-center rounded-xl border transition ${filtersOpen === false || filtersOpen === null ? "max-lg:border-brand-navy max-lg:bg-brand-navy max-lg:text-white" : ""} ${filtersOpen === false ? "border-brand-navy bg-brand-navy text-white" : "border-[#e8eaee] text-slate-600"}`}><Menu className="size-[18px]" aria-hidden /></span>
                {t("Filters")}
                {filtering && <span className="size-2 rounded-full bg-brand-amber" aria-hidden />}
                
              </button>
              {filtering && <button type="button" onClick={clear} className="text-[13px] text-[#B45309] hover:underline">{t("Clear all")}</button>}
            </div>
            <div id="model-filters" className={filtersOpen === null ? "max-lg:hidden" : filtersOpen ? "" : "hidden"}>
<details open className="group border-t border-[#f0f1f4]">
              <summary className="flex h-12 cursor-pointer list-none items-center justify-between text-sm font-semibold [&::-webkit-details-marker]:hidden">{t("Category")}<ChevronDown className="size-4 text-slate-400 transition group-open:rotate-180" aria-hidden /></summary>
              <div className="flex flex-col gap-1 pb-3">
              <div role="radiogroup" aria-label={t("Category")}>
              {[{ id: null as string | null, label: "All" }, ...FURNITURE_TYPES].filter((o) => o.id !== "other").map((o) => (
                <label key={o.label} className="flex h-10 cursor-pointer items-center gap-2.5 text-[15px]">
                  <input type="radio" name="category" checked={type === o.id} onChange={() => setType(o.id)} className="size-[18px] accent-brand-navy" />
                  <span className="flex-1">{t(o.label)}</span>
                  {o.id && counts(o.id) > 0 && <span className="text-[13px] tabular-nums text-slate-500">{counts(o.id)}</span>}
                </label>
              ))}
              </div>
              </div>
            </details>
            </div>
          </div>
          <div className="hidden flex-col gap-2.5 rounded-[18px] bg-brand-navy p-5 text-white lg:flex">
            <span className="flex size-11 items-center justify-center rounded-xl bg-brand-amber/15 text-brand-amber"><PencilRuler className="size-5" aria-hidden /></span>
            <span className="text-[17px] font-semibold">{t("Can’t find what you need, or need a different size?")}</span>
            <RequestCustomLink type={type} className="flex h-11 items-center justify-center gap-2 rounded-xl bg-brand-amber text-[15px] font-semibold text-brand-navy hover:bg-[#e8952a]">
              {t("Request a custom piece")}
            </RequestCustomLink>
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col gap-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-[15px] text-slate-700">{t("{n} models", { n: sorted.length })}</span>
            <div className="flex items-center gap-2">
              <label className="relative flex h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white ps-3.5 pe-9 text-sm">
                <span className="text-slate-500">{t("Sort:")}</span>
                <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="appearance-none bg-transparent text-[#111827] outline-none">
                  <option value="default">{t("Recommended")}</option>
                  <option value="price_up">{t("Price: low to high")}</option>
                  <option value="price_down">{t("Price: high to low")}</option>
                  <option value="name">{t("Name")}</option>
                </select>
                <ChevronDown className="pointer-events-none absolute end-3 size-4 text-slate-500" aria-hidden />
              </label>
              <div className="flex overflow-hidden rounded-xl border border-slate-200 bg-white" role="group" aria-label={t("View")}>
                {([["grid", LayoutGrid, "Grid view"], ["list", List, "List view"]] as const).map(([v, Icon, label]) => (
                  <button key={v} type="button" aria-pressed={view === v} aria-label={t(label)} onClick={() => setView(v)} className={`flex h-[42px] w-11 items-center justify-center transition ${view === v ? "bg-slate-100 text-brand-navy" : "text-slate-500 hover:text-brand-navy"}`}>
                    <Icon className="size-[18px]" aria-hidden />
                  </button>
                ))}
              </div>
            </div>
          </div>

          {!loaded ? (
            <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true">
              {Array.from({ length: 6 }, (_, i) => <div key={i} className="aspect-[4/4.4] animate-pulse rounded-[18px] bg-slate-200/60" />)}
            </div>
          ) : !shown.length ? (
            <p className="rounded-[18px] border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
              {filtering ? t("No models match these filters. Clear a filter, or request a custom piece above.") : t("No ready models yet.")}
            </p>
          ) : (
            <div className={view === "grid" ? "grid gap-5 sm:grid-cols-2 xl:grid-cols-3" : "flex flex-col gap-3"}>
              {shown.map((m) => <ModelCard key={m.id} model={m} list={view === "list"} customise={editor(m.id)} manage={manage?.(m)} />)}
            </div>
          )}
          {loaded && pages > 1 && <Pagination page={page} pages={pages} onPage={goTo} />}
        </div>
      </div>
    </div>
  );
}

/** One piece: its picture, name, kind and size (and price when listed); "Customise" opens it in the editor. */
function ModelCard({ model, list, customise, manage }: { model: CatalogModel; list: boolean; customise: string; manage?: ReactNode }) {
  const t = useT();
  const kind = FURNITURE_TYPES.find((o) => o.id === furnitureType(model))?.label;
  const size = model.width_m && model.height_m ? [model.width_m, model.height_m, model.depth_m].filter(Boolean).map(cm).join(" × ") : null;
  const details = `/catalog/models/${model.id}`;
  const picture = model.thumbnail ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={model.thumbnail} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
  ) : <span className="flex size-full items-center justify-center text-xs text-slate-400">{t("No preview")}</span>;
  return (
    <article className={`relative overflow-hidden rounded-[18px] border border-[#e8eaee] bg-white ${list ? "flex gap-4 p-3" : "flex flex-col"}`}>
      {manage}
      <Link href={details} tabIndex={-1} aria-hidden className={`block shrink-0 overflow-hidden bg-[#f4f5f7] ${list ? "aspect-[4/3] w-32 rounded-xl sm:w-44" : "aspect-[4/3]"}`}>{picture}</Link>
      <div className={`flex min-w-0 flex-1 flex-col gap-2 ${list ? "justify-center" : "px-4 pb-4 pt-3.5"}`}>
        <h3 className={`truncate text-base font-semibold text-[#111827] ${list && manage ? "pe-20" : ""}`}><Link href={details} className="hover:underline"><bdi>{model.title}</bdi></Link></h3>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[13px] text-slate-500">
          <span className="truncate">{[kind ? t(kind) : null, model.company].filter(Boolean).join(" · ")}</span>
          {size && <span className="flex items-center gap-1.5"><Ruler className="size-4" aria-hidden /><bdi dir="ltr" className="tabular-nums">{size}</bdi> {t("cm")}</span>}
        </div>
        {model.price != null && <p className="text-sm font-semibold tabular-nums text-[#111827]"><bdi>{formatPrice(model.price, model.price_unit ?? "item")}</bdi></p>}
        <div className={`mt-1 flex gap-2 ${list ? "sm:max-w-xs" : ""}`}>
          <Link href={customise} className="flex h-[42px] flex-1 items-center justify-center rounded-xl bg-brand-navy text-sm font-medium text-white transition hover:bg-brand-navy/90">{t("Customise")}</Link>
          <Link href={details} className="flex h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 text-sm text-[#111827] transition hover:border-brand-navy/40"><Eye className="size-4" aria-hidden />{t("Details")}</Link>
        </div>
      </div>
    </article>
  );
}

/** Numbered pages with previous / next (arrows mirror in Arabic). Long runs collapse to 1 … 4 5 6 … 12. */
export function Pagination({ page, pages, onPage }: { page: number; pages: number; onPage: (page: number) => void }) {
  const t = useT();
  const near = [...new Set([0, page - 1, page, page + 1, pages - 1])].filter((n) => n >= 0 && n < pages).sort((a, b) => a - b);
  const items: (number | "gap")[] = near.flatMap((n, k) => (k && n - near[k - 1] > 1 ? ["gap" as const, n] : [n]));
  const step = "flex size-10 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 transition hover:border-brand-amber hover:text-brand-navy disabled:pointer-events-none disabled:opacity-40";
  return (
    <nav aria-label={t("Pages")} className="flex items-center justify-center gap-1.5 pt-2">
      <button type="button" disabled={page === 0} onClick={() => onPage(page - 1)} aria-label={t("Previous page")} className={step}><ChevronLeft className="size-4 rtl:-scale-x-100" aria-hidden /></button>
      {items.map((n, k) => n === "gap" ? (
        <span key={`gap${k}`} className="px-1 text-slate-400" aria-hidden>…</span>
      ) : (
        <button key={n} type="button" onClick={() => onPage(n)} aria-current={n === page ? "page" : undefined} aria-label={t("Page {n}", { n: n + 1 })}
          className={`size-10 rounded-full text-sm font-semibold tabular-nums transition ${n === page ? "bg-brand-navy text-white shadow" : "border border-slate-200 bg-white text-slate-600 hover:border-brand-amber hover:text-brand-navy"}`}>
          {n + 1}
        </button>
      ))}
      <button type="button" disabled={page === pages - 1} onClick={() => onPage(page + 1)} aria-label={t("Next page")} className={step}><ChevronRight className="size-4 rtl:-scale-x-100" aria-hidden /></button>
    </nav>
  );
}
