"use client";

import { useT } from "@/lib/i18n";
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { Logo } from "@/components/shatably/Logo";
import { LanguageSwitch } from "@/components/shatably/Header";

/**
 * Auth layout: the form on a warm side (logo and language on top), a full photo of real furniture with a glass caption
 * on the other (wide screens only). No app navigation while signing in.
 */
export function AuthShell({ title, subtitle, children, wide = false }: { title: ReactNode; subtitle: ReactNode; children: ReactNode; wide?: boolean }) {
  const t = useT();
  return (
    // Large screens: exactly one viewport tall (the form side scrolls only if the window is short). Phones: a page.
    <div className="flex min-h-dvh bg-[#F6F3EE] lg:h-dvh lg:overflow-hidden">
      <section className="flex min-h-dvh flex-1 flex-col px-5 py-5 sm:px-10 lg:min-h-0 lg:overflow-y-auto lg:px-14 lg:py-7">
        <header className="flex shrink-0 items-center justify-between">
          <Link href="/" aria-label={t("sha2ty home")}><Logo size={40} /></Link>
          <LanguageSwitch />
        </header>
        <main className="flex flex-1 items-center justify-center py-8">
          <div className={`flex w-full flex-col gap-6 ${wide ? "max-w-[560px]" : "max-w-[420px]"}`}>
            <div className="space-y-2">
              <h1 className="text-[28px] font-bold leading-tight text-[#111827] sm:text-[32px]">{typeof title === "string" ? t(title) : title}</h1>
              <p className="text-base leading-relaxed text-slate-500">{typeof subtitle === "string" ? t(subtitle) : subtitle}</p>
            </div>
            <div>{children}</div>
          </div>
        </main>
        <p className="shrink-0 text-center text-[13px] text-slate-500">© sha2ty · {t("Furniture from local makers")}</p>
      </section>
      <PhotoPanel />
    </div>
  );
}

/** Wait for the page to finish loading and the browser to be idle, so the large photo never competes with the form for
 * the first paint; the panel shows its warm backdrop until then. */
function useAfterLoad() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let cancel = () => {};
    const go = () => {
      const idle = window.requestIdleCallback ? window.requestIdleCallback(() => setReady(true), { timeout: 1500 }) : window.setTimeout(() => setReady(true), 200);
      cancel = () => (window.cancelIdleCallback ? window.cancelIdleCallback(idle) : window.clearTimeout(idle));
    };
    if (document.readyState === "complete") go();
    else window.addEventListener("load", go, { once: true });
    return () => {
      window.removeEventListener("load", go);
      cancel();
    };
  }, []);
  return ready;
}

// The photos (public/auth): the room in full, and a small picture for each kind of furniture to start from.
const KINDS = [["Beds", "/auth/bed-thumb.jpg"], ["Tables", "/auth/table-thumb.jpg"], ["Wardrobes & storage", "/auth/wardrobe-thumb.jpg"]] as const;

/** A furnished room in full, with what Sha2ty does on glass over it and the kinds of furniture to start from. */
function PhotoPanel() {
  const t = useT();
  const ready = useAfterLoad();
  const [shown, setShown] = useState(false); // the photo fades in once decoded
  return (
    <aside className="hidden flex-1 p-4 lg:flex">
      <div className="relative flex-1 overflow-hidden rounded-[32px] bg-[radial-gradient(ellipse_at_60%_40%,#3a4658_0%,#0f1b2d_75%)]">
        {ready && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src="/auth/wardrobe.jpg" alt="" decoding="async" fetchPriority="low" onLoad={() => setShown(true)}
            className={`absolute inset-0 size-full object-cover object-[60%_40%] transition-opacity duration-700 ${shown ? "opacity-100" : "opacity-0"}`} />
        )}
        <span className="absolute start-6 top-6 rounded-full border border-white/20 bg-brand-navy/55 px-3.5 py-[7px] text-[13px] font-medium text-white backdrop-blur-md">{t("Free 3D furniture designer")}</span>
        <div className="absolute inset-x-6 bottom-6 flex flex-col gap-4 rounded-3xl border border-white/15 bg-brand-navy/60 px-7 py-[26px] text-white backdrop-blur-xl">
          <h2 className="text-[34px] font-bold leading-tight"><span className="text-brand-amber">{t("Customise")}</span> {t("the furniture you love")}</h2>
          <p className="text-[15px] leading-relaxed text-slate-200">{t("Choose the size, wood, fabric and colours in 3D, then receive offers from makers.")}</p>
          <div className="flex flex-wrap gap-2.5">
            {KINDS.map(([label, src]) => (
              <Link key={label} href="/catalog/models" className="flex items-center gap-2.5 rounded-[14px] border border-white/20 bg-white/10 p-1.5 pe-3.5 text-white transition hover:bg-white/20">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={src} alt="" width={52} height={52} decoding="async" className="size-[52px] rounded-[10px] object-cover" />
                <span className="text-sm font-medium">{t(label)}</span>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </aside>
  );
}
