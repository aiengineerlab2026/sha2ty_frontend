"use client";

import Link from "next/link";
import { ArrowLeft, MoreHorizontal } from "lucide-react";
import type { ReactNode } from "react";
import { useT } from "@/lib/i18n";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

export type MenuItem = { label: string; icon: typeof ArrowLeft; run?: () => void; href?: string; danger?: boolean };
export type TabItem<T extends string> = { id: T; label: string; badge?: number; alert?: boolean };

/** The request in one band: back, title and status, the essentials under them; the sections (tabs) and "More" opposite. */
export function RequestHeader<T extends string>({ back, title, status, badges, facts, tabs, current, onTab, more }: {
  back: string;
  title: string;
  status: { label: string; tone: string };
  badges?: ReactNode;
  facts: { label: string; value: string; note?: string }[];
  tabs: TabItem<T>[];
  current: T;
  onTab: (tab: T) => void;
  more: MenuItem[];
}) {
  const t = useT();
  return (
    <header className="flex flex-wrap items-end gap-x-6 gap-y-3">
      <div className="min-w-0 flex-1 space-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <Link href={back} aria-label={t("Back to requests")} className="flex size-9 shrink-0 items-center justify-center rounded-[10px] border border-slate-200 bg-white text-slate-600 transition hover:border-brand-navy/30 hover:text-brand-navy">
            <ArrowLeft className="size-[18px] rtl:-scale-x-100" aria-hidden />
          </Link>
          <h1 className="text-[1.75rem] font-extrabold leading-tight tracking-tight text-[#1C2333] sm:text-[2.5rem]"><bdi>{title}</bdi></h1>
          <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[13px] font-medium ring-1 ${status.tone}`}>
            <span className="size-[7px] rounded-full bg-current" aria-hidden /> {status.label}
          </span>
          {badges}
        </div>
        <dl className="flex flex-wrap gap-2 text-sm sm:ps-12">
          {facts.map((f) => (
            <div key={f.label} className="flex gap-1.5 rounded-[10px] border border-[#E1E4E9] bg-white px-3 py-2">
              <dt className="text-slate-500">{f.label}</dt>
              <dd className="font-semibold tabular-nums text-[#1C2333]"><bdi>{f.value}</bdi></dd>
              {f.note && <dd className="font-semibold text-[#9A4F06]">· {f.note}</dd>}
            </div>
          ))}
        </dl>
      </div>
      <div className="flex w-full items-center gap-2 sm:w-auto">
        {tabs.length > 1 && (
          <nav role="tablist" aria-label={t("Request sections")} className="flex min-w-0 flex-1 gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1 [scrollbar-width:none] sm:flex-none">
            {tabs.map((tb) => (
              <button key={tb.id} type="button" role="tab" aria-selected={current === tb.id} onClick={() => onTab(tb.id)}
                className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition ${current === tb.id ? "bg-brand-navy text-white" : "text-slate-600 hover:bg-slate-50 hover:text-brand-navy"}`}>
                {tb.label}
                {tb.badge != null && <span className={`rounded-full px-2 py-px text-xs tabular-nums ${tb.alert ? "bg-brand-amber text-brand-navy" : current === tb.id ? "bg-white/15" : "bg-slate-100"}`}>{tb.badge}</span>}
                {tb.badge == null && tb.alert && <span className="size-2 rounded-full bg-brand-amber" aria-label={t("Action needed")} />}
              </button>
            ))}
          </nav>
        )}
        {more.length > 0 && <MoreMenu items={more} />}
      </div>
    </header>
  );
}

/** Secondary and destructive actions. */
function MoreMenu({ items }: { items: MenuItem[] }) {
  const t = useT();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" aria-label={t("More")} className="flex size-11 shrink-0 items-center justify-center rounded-[10px] border border-slate-200 bg-white text-slate-600 transition hover:border-brand-navy/30 hover:text-brand-navy">
          <MoreHorizontal className="size-[18px]" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-52">
        {items.map((item) => item.href ? (
          <DropdownMenuItem key={item.label} asChild><Link href={item.href} className="flex items-center gap-2"><item.icon className="size-4" aria-hidden />{item.label}</Link></DropdownMenuItem>
        ) : (
          <DropdownMenuItem key={item.label} onSelect={() => item.run?.()} className={`flex items-center gap-2 ${item.danger ? "text-red-600 focus:text-red-700" : ""}`}><item.icon className="size-4" aria-hidden />{item.label}</DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
