"use client";

import { useT } from "@/lib/i18n";
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { Plus_Jakarta_Sans } from "next/font/google";
import { Logo } from "@/components/shatably/Logo";
import { LanguageSwitch } from "@/components/shatably/Header";
import { HeroBanner } from "@/components/home/HeroBanner";
import { fetchCatalog } from "@/lib/plan/api";
import { shopperReady } from "@/lib/plan/categories";
import type { CatalogModel } from "@/lib/plan/types";

const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], weight: ["400", "500", "600", "700", "800"], display: "swap" });

/** The same catalogue the home page banner shows, so the two banners move together. */
function useBannerPieces() {
  const [pieces, setPieces] = useState<CatalogModel[]>([]);
  useEffect(() => {
    let live = true;
    void fetchCatalog("", 0, false)
      .then((catalog) => {
        if (live) setPieces(catalog.companies.flatMap((c) => c.models).filter(shopperReady));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return pieces;
}

/**
 * Split-screen auth layout: the home page banner on the left, the form centred on the right.
 * Only the logo in the top bar — no app navigation while signing in.
 */
export function AuthShell({ title, subtitle, children, wide = false }: { title: ReactNode; subtitle: ReactNode; children: ReactNode; wide?: boolean }) {
  const t = useT();
  const pieces = useBannerPieces();
  return (
    // Large screens: exactly one viewport tall, no page scroll (the form column scrolls only if the
    // window is unusually short). Phones and tablets: a normal scrolling page.
    <div className={`grid min-h-dvh bg-white lg:h-dvh lg:grid-cols-2 lg:overflow-hidden ${jakarta.className}`}>
      <aside className="relative hidden min-h-0 lg:flex lg:flex-col">
        <HeroBanner pieces={pieces} total={pieces.length} panel />
        <Link href="/" aria-label={t("sha2ty home")} className="absolute start-8 top-8 z-20">
          <Logo size={44} tone="light" />
        </Link>
      </aside>

      <div className="flex min-h-dvh flex-col lg:min-h-0 lg:overflow-y-auto">
        {/* On large screens the banner carries the logo, so this one stays small; on phones it is the brand. */}
        <header className="flex h-14 shrink-0 items-center justify-between px-5 sm:h-20 sm:px-10 lg:h-16">
          <Link href="/" aria-label={t("sha2ty home")} className="lg:invisible">
            <Logo size={40} />
          </Link>
          <LanguageSwitch />
        </header>
        <main className="flex flex-1 items-center justify-center px-5 pb-5 sm:px-10 sm:pb-10 lg:py-8">
          <div className={`w-full ${wide ? "max-w-[560px]" : "max-w-[440px]"}`}>
            <h1 className={`font-bold leading-tight tracking-tight text-brand-navy ${wide ? "text-2xl xl:text-[28px]" : "text-[28px]"}`}>{typeof title === "string" ? t(title) : title}</h1>
            <p className={`mt-1.5 leading-relaxed text-slate-500 ${wide ? "text-sm" : "text-[15px]"}`}>{typeof subtitle === "string" ? t(subtitle) : subtitle}</p>
            <div className={wide ? "mt-4 sm:mt-6" : "mt-9"}>{children}</div>
          </div>
        </main>
      </div>
    </div>
  );
}
