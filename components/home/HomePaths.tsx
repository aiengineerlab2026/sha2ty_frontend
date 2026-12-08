"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, Check, Menu, PencilRuler, Ruler, Sofa, Store, X } from "lucide-react";
import { useT } from "@/lib/i18n";
import { cm } from "@/lib/designs/resize";
import { FURNITURE_TYPES, furnitureType } from "@/lib/plan/categories";
import type { CatalogModel } from "@/lib/plan/types";
import { RequestCustomLink } from "@/components/tasks/CustomRequest";

const forward = "size-[18px] shrink-0 ltr:rotate-180"; // an arrow pointing the way the page reads

/** The main page's opening: one line on what Sha2ty is, then its two clear paths side by side (customise a piece in
 * 3D, or describe one and take offers), and what makes either safe to try. */
export function PathsHero({ pieces }: { pieces: CatalogModel[] }) {
  const t = useT();
  const steps: [string, string][] = [
    ["Describe the piece", "Sizes, material and a picture of what you have in mind"],
    ["Receive offers", "Makers send their price and how long it takes"],
    ["Compare and choose", "Nothing is decided until you choose an offer"],
  ];
  return (
    <section aria-labelledby="home-title" className="space-y-6">
      <div className="flex flex-col items-center gap-3.5 text-center">
        <span className="rounded-full bg-[#FFF3DC] px-3.5 py-1.5 text-sm text-[#92400E]">{t("Free 3D furniture designer")}</span>
        <h1 id="home-title" className="text-4xl font-bold leading-tight text-[#111827] sm:text-5xl">{t("The furniture you love")}</h1>
        <p className="max-w-xl text-[17px] leading-relaxed text-slate-600">{t("Two ways to get it from local makers: choose what suits you.")}</p>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Path 1: customise a piece that exists. */}
        <div className="flex flex-col gap-[18px] overflow-hidden rounded-[28px] border border-[#F5E2BF] bg-[#FFF6E6] p-6 sm:p-7">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-2xl font-bold text-[#111827] sm:text-[28px]">{t("Customise a piece")}</h2>
              <p className="mt-2 text-[15px] leading-relaxed text-slate-600">{t("Pick a design from local makers and change its size, materials and colours in 3D.")}</p>
            </div>
            <span className="flex size-[52px] shrink-0 items-center justify-center rounded-2xl bg-brand-amber text-brand-navy"><Sofa className="size-[22px]" aria-hidden /></span>
          </div>
          <div className="relative h-[260px] overflow-hidden rounded-[22px] sm:h-[320px]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/home/customise.jpg" alt={t("Corner wardrobe with glass doors and warm lights")} loading="lazy" decoding="async" className="size-full object-cover object-[50%_40%]" />
            <span className="absolute start-3.5 top-3.5 flex items-center gap-1.5 rounded-full bg-brand-navy px-3 py-[7px] text-[13px] text-white">
              <Ruler className="size-4" aria-hidden />{t("Width")} <bdi dir="ltr">180 → 200</bdi> {t("cm")}
            </span>
            <span className="absolute start-3.5 top-14 rounded-full bg-white/95 px-3 py-[7px] text-[13px]">{t("Smoked glass · warm light")}</span>
            <span className="absolute bottom-3.5 end-3.5 flex gap-1.5 rounded-full bg-brand-navy/70 p-1.5" aria-hidden>
              {["#3a3a3a", "#7a6a55", "#c9b79c", "#e9e4dc"].map((c, i) => (
                <span key={c} className={`size-[30px] rounded-full ${i === 1 ? "border-[3px] border-brand-amber" : "border-2 border-white"}`} style={{ background: c }} />
              ))}
            </span>
          </div>
          <Link href="/catalog/models" className="flex h-[52px] items-center gap-2.5 self-start rounded-[14px] bg-brand-amber px-6 text-base font-semibold text-brand-navy transition hover:bg-[#e8952a]">
            {t("Start designing")} <ArrowLeft className={forward} aria-hidden />
          </Link>
        </div>

        {/* Path 2: have a new piece made from a description. */}
        <div className="flex flex-col gap-[18px] rounded-[28px] bg-brand-navy p-6 sm:p-7">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-2xl font-bold text-white sm:text-[28px]">{t("Order custom-made furniture")}</h2>
              <p className="mt-2 text-[15px] leading-relaxed text-slate-300">{t("Describe the piece you want; makers send offers and you choose one.")}</p>
            </div>
            <span className="flex size-[52px] shrink-0 items-center justify-center rounded-2xl bg-white/10 text-brand-amber"><PencilRuler className="size-5" aria-hidden /></span>
          </div>
          <div className="flex flex-col gap-[18px] sm:h-[320px] sm:flex-row sm:items-stretch">
            <div className="relative h-56 shrink-0 overflow-hidden rounded-[22px] sm:h-auto sm:basis-[46%]">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/home/request.jpg" alt={t("Walk-in wardrobe with glass doors")} loading="lazy" decoding="async" className="size-full object-cover" />
              <span className="absolute bottom-3 start-3 rounded-full bg-white/95 px-2.5 py-1 text-xs text-[#1f2937]">{t("A picture of what you have in mind")}</span>
            </div>
          <ol className="flex flex-1 flex-col justify-center gap-[18px]">
              {steps.map(([title, text], i) => (
                <li key={title} className="flex items-start gap-3.5">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-amber/15 font-semibold text-brand-amber">{i + 1}</span>
                  <span>
                    <span className="block text-base font-semibold text-white">{t(title)}</span>
                    <span className="text-sm text-slate-300">{t(text)}</span>
                  </span>
                </li>
              ))}
            </ol>
          </div>
          <Link href="/tasks/new" className="flex h-[52px] items-center gap-2.5 self-start rounded-[14px] bg-white px-6 text-base font-semibold text-brand-navy transition hover:bg-slate-100">
            {t("Request a custom piece")} <ArrowLeft className={forward} aria-hidden />
          </Link>
        </div>
      </div>

      <ul className="flex flex-wrap justify-center gap-x-7 gap-y-2 text-sm text-slate-700">
        <li className="flex items-center gap-1.5"><Store className="size-[18px] text-[#B45309]" aria-hidden />{t("{n} pieces from local makers", { n: pieces.length })}</li>
        <li className="flex items-center gap-1.5"><Check className="size-[18px] text-green-600" aria-hidden />{t("Designing is free")}</li>
        <li className="flex items-center gap-1.5"><Check className="size-[18px] text-green-600" aria-hidden />{t("Offers from real makers")}</li>
      </ul>
    </section>
  );
}

/** The kinds of furniture with how many of each, as a side list (a row of chips on phones), and a way out when the
 * piece is not there: describe it and take offers. */
export function CategorySidebar({ pieces, type, onType }: { pieces: CatalogModel[]; type: string | null; onType: (type: string | null) => void }) {
  const t = useT();
  const types = FURNITURE_TYPES.map((o) => ({ ...o, n: pieces.filter((m) => furnitureType(m) === o.id).length })).filter((o) => o.n > 0);
  const [open, setOpen] = useState(true); // the list folds away (its heading stays, with the chosen kind)
  const chosen = type ? FURNITURE_TYPES.find((o) => o.id === type)?.label : null;
  return (
    <aside className="flex min-w-0 flex-col gap-4 lg:w-60 lg:shrink-0">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-controls="home-categories" className="flex items-center justify-between gap-2 text-start">
        <span>
          <span className="block text-2xl font-bold text-[#111827]">{t("Browse models")}</span>
          {!open && chosen && <span className="text-sm text-slate-500">{t(chosen)}</span>}
        </span>
        <span className={`flex size-10 shrink-0 items-center justify-center rounded-xl border transition ${open ? "border-[#e8eaee] bg-white text-slate-600" : "border-brand-navy bg-brand-navy text-white"}`}>
          {open ? <X className="size-[18px]" aria-hidden /> : <Menu className="size-[18px]" aria-hidden />}
          <span className="sr-only">{open ? t("Hide categories") : t("Show categories")}</span>
        </span>
      </button>
      <div id="home-categories" className={`flex flex-col gap-4 ${open ? "" : "hidden"}`}>
      <nav aria-label={t("Categories")} className="flex gap-1 overflow-x-auto rounded-[18px] border border-[#e8eaee] bg-white p-2 [scrollbar-width:none] lg:flex-col">
        {[{ id: null as string | null, label: "All", n: pieces.length }, ...types].map((o) => (
          <button key={o.label} type="button" aria-pressed={type === o.id} onClick={() => onType(o.id)}
            className={`flex h-11 shrink-0 items-center justify-between gap-4 rounded-xl px-3.5 text-[15px] transition ${type === o.id ? "bg-brand-navy font-medium text-white" : "text-[#111827] hover:bg-slate-50"}`}>
            <span>{t(o.label)}</span>
            <span className={`text-[13px] tabular-nums ${type === o.id ? "text-slate-300" : "text-slate-500"}`}>{o.n}</span>
          </button>
        ))}
      </nav>
      <div className="hidden flex-col gap-2.5 rounded-[18px] border border-dashed border-[#d8dce3] bg-white p-[18px] lg:flex">
        <span className="text-[15px] font-semibold">{t("Can’t find what you want?")}</span>
        <span className="text-sm leading-relaxed text-slate-500">{t("Describe the piece and let makers send their offers.")}</span>
        <RequestCustomLink type={type} className="flex items-center gap-1.5 text-sm font-semibold text-[#B45309] hover:underline">
          {t("Request it custom-made")}
        </RequestCustomLink>
      </div>
      </div>
    </aside>
  );
}

/** A model in the browse grid: the picture with its size on it, the name, its kind and maker, and an arrow. */
export function ModelTile({ model }: { model: CatalogModel }) {
  const t = useT();
  const kind = FURNITURE_TYPES.find((o) => o.id === furnitureType(model))?.label;
  const size = model.width_m && model.height_m ? [model.width_m, model.height_m, model.depth_m].filter(Boolean).map(cm).join(" × ") : null;
  return (
    <Link href={`/catalog/models/${model.id}`} className="group flex flex-col overflow-hidden rounded-[18px] border border-[#e8eaee] bg-white text-[#111827] outline-none transition hover:-translate-y-0.5 hover:shadow-md focus-visible:ring-2 focus-visible:ring-brand-amber">
      <span className="relative block aspect-[4/3] overflow-hidden bg-[#f4f5f7]">
        {model.thumbnail ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={model.thumbnail} alt="" loading="lazy" decoding="async" className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.04]" />
        ) : (
          <span className="flex size-full items-center justify-center text-xs text-slate-400">{t("No preview")}</span>
        )}
        {size && (
          <span className="absolute bottom-2.5 start-2.5 flex items-center gap-1.5 rounded-full bg-white/90 px-2.5 py-1 text-xs text-slate-700">
            <Ruler className="size-4" aria-hidden /><bdi dir="ltr" className="tabular-nums">{size}</bdi> {t("cm")}
          </span>
        )}
      </span>
      <span className="flex items-center justify-between gap-3 px-4 py-3.5">
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate text-base font-semibold"><bdi>{model.title}</bdi></span>
          <span className="truncate text-[13px] text-slate-500">{[kind ? t(kind) : null, model.company].filter(Boolean).join(" · ")}</span>
        </span>
        <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-[#FFF3DC] text-[#92400E] transition group-hover:bg-brand-amber group-hover:text-brand-navy">
          <ArrowLeft className={forward} aria-hidden />
        </span>
      </span>
    </Link>
  );
}
