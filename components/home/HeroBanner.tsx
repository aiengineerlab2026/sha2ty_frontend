"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowRight, Check, Download, Monitor, Palette, PencilRuler, Ruler, ScanLine, Smartphone, Sparkles, Store } from "lucide-react";
import { AppDownloadDialog } from "./AppDownload";
import { useT } from "@/lib/i18n";
import type { CatalogModel } from "@/lib/plan/types";
import { furnitureType } from "@/lib/plan/categories";

const WORDS = ["Design", "Customise", "Improve"];
const SWATCHES = ["#C8A27A", "#4B5563", "#9CA77D", "#B5654A", "#E8DCC8"];
// What a piece could become, shown as live "edits" over it (the shopper's own changes in the 3D editor).
const EDITS = [
  { icon: Ruler, label: "Width 180 → 200 cm" },
  { icon: Palette, label: "Walnut wood" },
  { icon: Sparkles, label: "Linen · Sand" },
];
const SLIDES = [
  { id: "web", icon: Monitor, label: "On the web" },
  { id: "app", icon: Smartphone, label: "In the app" },
] as const;
const AUTO_MS = 7000;

/** The public home banner, as two slides: the web (design or improve a piece in 3D, a showcase of real pieces being
 * customised) and the mobile app (see the piece in your own room with AR). It moves on by itself unless the person
 * hovers or focuses it, or asks for reduced motion; dots and arrows (mirrored in Arabic) move it by hand. */
export function HeroBanner({ pieces, total, panel = false }: { pieces: CatalogModel[]; total: number; panel?: boolean }) {
  const t = useT();
  const shown = pieces.filter((m) => m.thumbnail).slice(0, 6);
  const [slide, setSlide] = useState(0);
  const [i, setI] = useState(0); // the showcase's turn (cards, swatches, the AR piece)
  const [word, setWord] = useState(0);
  const [app, setApp] = useState(false);
  const held = useRef(false); // hovered or focused: no automatic move
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    // The sign-in panel keeps one piece on screen; only the home banner cycles them.
    const cards = panel ? null : setInterval(() => setI((n) => n + 1), 3200);
    const words = setInterval(() => setWord((n) => (n + 1) % WORDS.length), 2600);
    return () => {
      if (cards) clearInterval(cards);
      clearInterval(words);
    };
  }, [panel]);
  // The next slide after a full pause on this one (restarted by every change, by hand or not).
  // The sign-in panel is one fixed slide: it does not advance.
  useEffect(() => {
    if (panel || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const next = setInterval(() => !held.current && setSlide((n) => (n + 1) % SLIDES.length), AUTO_MS);
    return () => clearInterval(next);
  }, [slide, panel]);
  const at = (k: number) => (shown.length ? shown[(i + k) % shown.length] : null);
  // The AR view: real 3D renders (transparent, no room around them), beds and wardrobes first; photos otherwise.
  const withRender = pieces.filter((m) => m.render_url);
  const roomPieces = withRender.filter((m) => ["beds", "storage"].includes(furnitureType(m) ?? ""));
  const renders = roomPieces.length ? roomPieces : withRender;
  const arPiece = renders.length ? { url: renders[i % renders.length].render_url!, cutout: true } : at(0)?.thumbnail ? { url: at(0)!.thumbnail!, cutout: false } : null;
  const go = (n: number) => setSlide((n + SLIDES.length) % SLIDES.length);

  return (
    <section
      aria-roledescription={panel ? undefined : "carousel"}
      aria-label={t("Sha2ty on the web and in the app")}
      onMouseEnter={() => (held.current = true)}
      onMouseLeave={() => (held.current = false)}
      onFocus={() => (held.current = true)}
      onBlur={() => (held.current = false)}
      className={`relative isolate overflow-hidden bg-[#0f1626] text-white ${panel ? "h-full min-h-0 flex-1" : "rounded-3xl shadow-[0_30px_80px_-30px_rgba(15,22,38,0.7)]"}`}
    >
      {/* Light: two slow glows and a faint grid, shared by both slides. */}
      <div aria-hidden className="absolute -end-32 -top-40 -z-10 size-[34rem] rounded-full bg-brand-amber/30 blur-[110px] motion-safe:animate-[sha2ty-glow_12s_ease-in-out_infinite]" />
      <div aria-hidden className="absolute -bottom-48 start-[20%] -z-10 size-[30rem] rounded-full bg-sky-500/20 blur-[110px] motion-safe:animate-[sha2ty-glow_15s_ease-in-out_infinite_reverse]" />
      <div aria-hidden className="absolute inset-0 -z-10 opacity-[0.07] [background-image:linear-gradient(#fff_1px,transparent_1px),linear-gradient(90deg,#fff_1px,transparent_1px)] [background-size:44px_44px] [mask-image:radial-gradient(ellipse_at_70%_40%,#000_10%,transparent_70%)]" />

      {/* Both slides in one grid cell: the taller sets the height, so nothing jumps when they change. */}
      <div className={panel ? "grid h-full min-h-0" : "grid"}>
        <Slide on={slide === 0} panel={panel} label={panel ? t("Free 3D furniture designer") : t("Slide {n} of {m}", { n: 1, m: SLIDES.length })}>
          <div className="max-w-xl">
            <Eyebrow icon={Monitor}>{t("Free 3D furniture designer")}</Eyebrow>
            <h1 className={`mt-3 font-bold leading-[1.1] tracking-tight ${panel ? "text-[2rem] xl:text-4xl" : "text-2xl sm:text-3xl lg:text-[2.1rem]"}`}>
              <span key={word} className="inline-block bg-gradient-to-r from-brand-amber via-[#ffd08a] to-[#f59e0b] bg-clip-text pb-1 text-transparent motion-safe:animate-[sha2ty-word_2.6s_ease-in-out_both]">{t(WORDS[word])}</span>{" "}
              {t("the furniture you love")}
            </h1>
            <p className={`max-w-lg leading-relaxed text-slate-300 ${panel ? "mt-4 text-[15px]" : "mt-2 text-sm sm:text-[15px]"}`}>
              {t("Start from a piece by a local maker and make it yours in 3D: its size, wood, fabric and colours. Or describe a new one and makers send you offers.")}
            </p>
            {!panel && (
              <div className="mt-5 flex flex-wrap gap-2.5">
                <Link href="/catalog/models" tabIndex={slide === 0 ? 0 : -1} className="group inline-flex h-11 items-center gap-2 rounded-xl bg-brand-amber px-5 text-sm font-bold text-brand-navy shadow-[0_12px_30px_-8px_rgba(242,163,58,0.7)] transition hover:-translate-y-0.5 hover:bg-[#f5b04f]">
                  <PencilRuler className="size-4" aria-hidden /> {t("Start designing")}
                  <ArrowRight className="size-4 transition group-hover:translate-x-0.5 rtl:-scale-x-100 rtl:group-hover:-translate-x-0.5" aria-hidden />
                </Link>
                <Link href="/tasks/new" tabIndex={slide === 0 ? 0 : -1} className="inline-flex h-11 items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-5 text-sm font-semibold text-white backdrop-blur transition hover:-translate-y-0.5 hover:bg-white/10">
                  {t("Request a custom piece")}
                </Link>
              </div>
            )}
            <ul className={`text-slate-300 ${panel ? "mt-6 flex flex-col gap-2.5 text-sm" : "mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-xs sm:text-[13px]"}`}>
              {total > 0 && <li className="inline-flex items-center gap-2"><Store className="size-4 text-brand-amber" aria-hidden />{t("{n} pieces from local makers", { n: total })}</li>}
              <li className="inline-flex items-center gap-2"><Check className="size-4 text-emerald-400" aria-hidden />{t("Free to design")}</li>
              <li className="inline-flex items-center gap-2"><Check className="size-4 text-emerald-400" aria-hidden />{t("Offers from real makers")}</li>
            </ul>
          </div>
          {/* Real pieces in floating cards, cycling; edits and colour swatches over the front one. */}
          <div aria-hidden className={`relative mx-auto hidden w-full lg:block [perspective:1200px] ${panel ? "h-full max-h-72 min-h-0 max-w-md" : "h-60 max-w-sm"}`}>
            {panel && <span className="absolute start-1/2 top-8 z-0 size-64 -translate-x-1/2 rounded-full bg-brand-amber/25 blur-3xl rtl:translate-x-1/2" />}
            {shown.length > 0 && (
              <>
                {[2, 1, 0].map((depth) => {
                  const m = at(depth);
                  if (!m) return null;
                  const tilt = ["rotate-0", "-rotate-6 -translate-x-10 rtl:translate-x-10 translate-y-4", "rotate-6 translate-x-10 rtl:-translate-x-10 translate-y-8"][depth];
                  return (
                    <div key={`${m.id}-${depth}`} className={`absolute top-3 transition-all duration-700 ease-out ${panel ? "inset-x-8" : "inset-x-16"} ${tilt} ${depth === 0 ? "z-20" : depth === 1 ? "z-10 opacity-70 blur-[1px]" : "opacity-40 blur-[2px]"}`}>
                      <div className={`overflow-hidden rounded-3xl border border-white/10 bg-white shadow-2xl ${depth === 0 ? "motion-safe:animate-[sha2ty-float_6s_ease-in-out_infinite]" : ""}`}>
                        <div className="relative aspect-[16/10] bg-[#f4f1ec]">
                          {/* eslint-disable-next-line @next/next/no-img-element -- catalogue pictures from the platform's storage */}
                          <img src={m.thumbnail!} alt="" className="size-full object-cover" />
                          {depth === 0 && <span className="absolute inset-0 mix-blend-multiply transition-colors duration-700" style={{ background: `${SWATCHES[i % SWATCHES.length]}1f` }} />}
                        </div>
                        <div className="flex items-center justify-between gap-2 px-3 py-2 text-brand-navy">
                          <span className="truncate text-sm font-semibold">{m.title}</span>
                          <span className="shrink-0 rounded-full bg-brand-amber/15 px-2 py-0.5 text-[11px] font-bold text-[#b8731d]">{t("Customise")}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
                <div className="absolute start-0 top-16 z-30 space-y-1.5">
                  {EDITS.map((e, k) => (
                    <div key={`${e.label}-${i}`} style={{ animationDelay: `${k * 180}ms` }} className="flex w-max items-center gap-1.5 rounded-lg border border-white/10 bg-[#0f1626]/90 px-2.5 py-1.5 text-[11px] font-semibold text-white shadow-lg backdrop-blur motion-safe:animate-[sha2ty-rise_0.6s_ease-out_both]">
                      <e.icon className="size-3.5 text-brand-amber" />
                      {t(e.label)}
                    </div>
                  ))}
                </div>
                <div className="absolute end-6 -top-1 z-30 flex items-center gap-1 rounded-full border border-white/10 bg-[#0f1626]/90 p-1 shadow-lg backdrop-blur">
                  {SWATCHES.map((c, k) => (
                    <span key={c} className={`size-5 rounded-full ring-2 transition-all duration-500 ${k === i % SWATCHES.length ? "scale-110 ring-brand-amber" : "ring-transparent"}`} style={{ background: c }} />
                  ))}
                </div>
              </>
            )}
          </div>
        </Slide>

        {!panel && <Slide on={slide === 1} label={t("Slide {n} of {m}", { n: 2, m: SLIDES.length })}>
          <div className="max-w-xl">
            <Eyebrow icon={Smartphone}>{t("The Sha2ty app")}</Eyebrow>
            <h2 className="mt-3 text-2xl font-bold leading-tight tracking-tight sm:text-3xl lg:text-[2.1rem]">
              <span className="bg-gradient-to-r from-brand-amber via-[#ffd08a] to-[#f59e0b] bg-clip-text text-transparent">{t("See it in your room")}</span>{" "}
              {t("before it is made")}
            </h2>
            <p className="mt-2 max-w-lg text-sm leading-relaxed text-slate-300 sm:text-[15px]">
              {t("Point your phone's camera at the floor and place any piece at its real size with AR. Walk around it, try your colours, then send your request.")}
            </p>
            <div className="mt-5 flex flex-wrap gap-2.5">
              <button type="button" tabIndex={slide === 1 ? 0 : -1} onClick={() => setApp(true)} className="inline-flex h-11 items-center gap-2 rounded-xl bg-brand-amber px-5 text-sm font-bold text-brand-navy shadow-[0_12px_30px_-8px_rgba(242,163,58,0.7)] transition hover:-translate-y-0.5 hover:bg-[#f5b04f]">
                <Download className="size-4" aria-hidden /> {t("Get the app")}
              </button>
              <Link href="/catalog/models" tabIndex={slide === 1 ? 0 : -1} className="inline-flex h-11 items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-5 text-sm font-semibold text-white backdrop-blur transition hover:-translate-y-0.5 hover:bg-white/10">
                {t("Browse furniture")}
              </Link>
            </div>
            <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-slate-300 sm:text-[13px]">
              <li className="inline-flex items-center gap-2"><ScanLine className="size-4 text-brand-amber" aria-hidden />{t("Real size with AR")}</li>
              <li className="inline-flex items-center gap-2"><Check className="size-4 text-emerald-400" aria-hidden />{t("Customise on the go")}</li>
              <li className="inline-flex items-center gap-2"><Check className="size-4 text-emerald-400" aria-hidden />{t("Follow your requests")}</li>
            </ul>
          </div>
          {/* The AR camera: a room, the piece set down on the floor, scanning corners and line. */}
          <div aria-hidden className="relative mx-auto hidden h-60 w-full max-w-sm items-center justify-center lg:flex">
            <span className="absolute size-52 rounded-full border border-white/10 motion-safe:animate-[sha2ty-glow_6s_ease-in-out_infinite]" />
            <span className="absolute size-72 rounded-full border border-white/5" />
            <div className="relative w-[8.5rem] -rotate-3 motion-safe:animate-[sha2ty-float_6s_ease-in-out_infinite]">
              <Phone piece={arPiece} turn={i} />
              {/* Loaded ahead, so each piece appears the moment it is set down. */}
              <span className="hidden">{renders.map((m) => <link key={m.id} rel="preload" as="image" href={m.render_url!} />)}</span>
            </div>
            <div className="absolute bottom-6 start-4 flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#0f1626]/90 px-2.5 py-1.5 text-[11px] font-semibold shadow-lg backdrop-blur">
              <Ruler className="size-3.5 text-brand-amber" /> {t("Real size · 160 × 200 cm")}
            </div>
          </div>
        </Slide>}
      </div>

      {/* Which slide: one dot each (the active one stretched). The sign-in panel has one slide, so no dots. */}
      {!panel && <div className="absolute bottom-4 start-1/2 z-10 flex -translate-x-1/2 items-center gap-2 rtl:translate-x-1/2">
        {SLIDES.map((s, k) => (
          <button key={s.id} type="button" onClick={() => go(k)} aria-label={t(s.label)} aria-current={slide === k} className={`h-2 rounded-full transition-all duration-300 ${slide === k ? "w-7 bg-brand-amber" : "w-2 bg-white/35 hover:bg-white/60"}`} />
        ))}
      </div>}
      <AppDownloadDialog open={app} onOpenChange={setApp} />
    </section>
  );
}

/** One slide: shown, or faded out (and hidden from assistive tech and the keyboard). */
function Slide({ on, label, panel = false, children }: { on: boolean; label: string; panel?: boolean; children: ReactNode }) {
  return (
    <div
      role={panel ? undefined : "group"}
      aria-roledescription={panel ? undefined : "slide"}
      aria-label={panel ? undefined : label}
      aria-hidden={!on}
      inert={!on}
      className={`col-start-1 row-start-1 grid items-center gap-6 px-6 transition-all duration-700 ease-out sm:px-8 ${panel ? "h-full min-h-0 grid-rows-[auto_minmax(0,1fr)] content-center overflow-hidden pb-8 pt-24" : "pb-14 pt-6 sm:pb-12 sm:pt-7 lg:grid-cols-[1.4fr_1fr] lg:gap-4"} ${on ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-3 opacity-0"}`}
    >
      {children}
    </div>
  );
}

function Eyebrow({ icon: Icon, children }: { icon: typeof Monitor; children: ReactNode }) {
  return (
    <p className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs font-semibold text-brand-amber backdrop-blur">
      <Icon className="size-3.5" aria-hidden /> {children}
    </p>
  );
}

/** A phone showing the app's AR camera: a room (wall, floor, window), the piece dropping onto the floor where a
 * ring marks the spot, framing corners and a scanning line. */
function Phone({ piece, turn }: { piece: { url: string; cutout: boolean } | null; turn: number }) {
  return (
    <div className="rounded-[1.6rem] border-[3px] border-[#2a3347] bg-[#0b111d] p-1 shadow-[0_24px_50px_-14px_rgba(0,0,0,0.75)]">
      <div className="relative aspect-[9/17] overflow-hidden rounded-[1.25rem] bg-gradient-to-b from-[#e9e2d6] from-55% to-[#c9b79c] to-55%">
        <span className="absolute start-1/2 top-1 h-1.5 w-8 -translate-x-1/2 rounded-full bg-black/60 rtl:translate-x-1/2" />
        <span className="absolute inset-x-0 top-[55%] h-1 bg-[#d6cbb8]" />
        <span className="absolute inset-x-0 bottom-0 top-[56%] opacity-30 [background-image:repeating-linear-gradient(100deg,transparent_0_18px,rgba(120,90,60,0.35)_18px_19px)]" />
        <span className="absolute end-2 top-4 h-10 w-7 rounded-sm bg-white/70 shadow-inner" />
        <span className="absolute start-1/2 top-[76%] h-3 w-20 -translate-x-1/2 rounded-[50%] border border-brand-amber/80 motion-safe:animate-ping rtl:translate-x-1/2" />
        {piece?.cutout ? (
          // The 3D render standing on the camera's floor, with its contact shadow.
          <span key={turn} className="absolute inset-x-1 bottom-[12%] top-[22%] motion-safe:animate-[sha2ty-place_0.9s_ease-out_both]">
            <span className="absolute bottom-[3%] start-1/2 h-[9%] w-[78%] -translate-x-1/2 rounded-[50%] bg-black/35 blur-[5px] rtl:translate-x-1/2" />
            {/* Renders have wide transparent margins: scaled up from the floor line. */}
            {/* eslint-disable-next-line @next/next/no-img-element -- the piece in the AR view */}
            <img src={piece.url} alt="" className="relative size-full origin-bottom scale-[1.45] object-contain object-bottom drop-shadow-[0_6px_6px_rgba(0,0,0,0.35)]" />
          </span>
        ) : piece ? (
          // eslint-disable-next-line @next/next/no-img-element -- the piece in the AR view (a photo: no render yet)
          <img key={turn} src={piece.url} alt="" className="absolute inset-x-2.5 top-[30%] h-[48%] w-[calc(100%-1.25rem)] rounded-md object-cover shadow-[0_10px_14px_-4px_rgba(0,0,0,0.45)] motion-safe:animate-[sha2ty-place_0.9s_ease-out_both]" />
        ) : null}
        {["start-2 top-3 border-s-2 border-t-2", "end-2 top-3 border-e-2 border-t-2", "start-2 bottom-2 border-b-2 border-s-2", "end-2 bottom-2 border-b-2 border-e-2"].map((c) => (
          <span key={c} className={`absolute size-3.5 rounded-[3px] border-white ${c}`} />
        ))}
        <span className="absolute inset-x-2 h-0.5 rounded bg-brand-amber/80 shadow-[0_0_8px_#f2a33a] motion-safe:animate-[sha2ty-scan_3.2s_ease-in-out_infinite]" />
        <span className="absolute start-2 top-7 rounded bg-brand-amber px-1 text-[9px] font-black text-brand-navy">AR</span>
      </div>
    </div>
  );
}
