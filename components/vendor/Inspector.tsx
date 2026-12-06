"use client";

import { ArrowLeft, Check, ChevronLeft, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useT } from "@/lib/i18n";

/** One thing the customer can do: a card on the inspector's home, a view of its own when opened. */
export type InspectorAction = {
  id: string;
  icon: LucideIcon;
  label: string;
  /** What it is now (the fabric, colour, wood, size…), shown on the card. */
  value?: string | null;
  swatch?: { url?: string | null; color?: string | null } | null;
  /** Said once on the card, under the value (e.g. "All wooden parts"). */
  note?: string;
  body: ReactNode;
};

/** The selected part's header: its look, its name, what it is now. */
export type InspectorPart = { name: string; kind: string; value: string; swatch?: { url?: string | null; color?: string | null } };

function Swatch({ swatch, size = "size-9" }: { swatch?: InspectorAction["swatch"]; size?: string }) {
  if (!swatch || (!swatch.url && !swatch.color)) return null;
  return (
    <span className={`${size} shrink-0 overflow-hidden rounded-lg ring-1 ring-black/10`} style={swatch.color && !swatch.url ? { background: swatch.color } : undefined} aria-hidden>
      {/* eslint-disable-next-line @next/next/no-img-element -- a material swatch */}
      {swatch.url && <img src={swatch.url} alt="" className="size-full object-cover" />}
    </span>
  );
}

function Card({ action, onOpen }: { action: InspectorAction; onOpen: () => void }) {
  const t = useT();
  const Icon = action.icon;
  return (
    <button type="button" onClick={onOpen} className="group flex w-full items-center gap-3 rounded-2xl border border-[#E5E7EB] bg-white p-3 text-start transition hover:border-brand-amber/60 hover:bg-brand-amber-soft/30 hover:shadow-[0_4px_14px_rgba(27,34,48,0.06)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-amber/40">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-amber-soft text-brand-navy transition group-hover:bg-brand-amber" aria-hidden>
        <Icon className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[14px] font-semibold text-brand-navy">{t(action.label)}</span>
        {(action.value || action.note) && <span className="mt-0.5 block truncate text-xs text-slate-500">{[action.value, action.note && t(action.note)].filter(Boolean).join(" · ")}</span>}
      </span>
      <Swatch swatch={action.swatch} />
      <ChevronLeft className="size-4 shrink-0 text-slate-400 transition group-hover:text-brand-navy ltr:rotate-180" aria-hidden />
    </button>
  );
}

function Group({ title, actions, onView }: { title: string; actions: InspectorAction[]; onView: (id: string) => void }) {
  const t = useT();
  if (!actions.length) return null;
  return (
    <section aria-label={t(title)} className="space-y-2">
      <h3 className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{t(title)}</h3>
      <div className="space-y-2">{actions.map((a) => <Card key={a.id} action={a} onOpen={() => onView(a.id)} />)}</div>
    </section>
  );
}

/** The customer's inspector, by progressive disclosure: a home of action cards (the selected part's, then the whole
 * piece's, kept apart), and one action at a time in a view of its own with a Back button. `view` is the open action's
 * id (null: the home). */
export function Inspector({ part, partActions, pieceActions, view, onView, empty, top, partFooter }: {
  part: InspectorPart | null;
  partActions: InspectorAction[];
  pieceActions: InspectorAction[];
  view: string | null;
  onView: (id: string | null) => void;
  /** Nothing selected: how to pick a part. */
  empty: ReactNode;
  /** Above the part's actions (which parts the change goes to). */
  top?: ReactNode;
  /** Under the part's actions (back to its original look). */
  partFooter?: ReactNode;
}) {
  const t = useT();
  const open = [...partActions, ...pieceActions].find((a) => a.id === view);
  if (open) {
    const ofPart = partActions.includes(open);
    const back = t(part ? "Back to part" : "Back");
    return (
      // A subpage: its header (back, the action, the part) stays at the top and Done at the bottom while it scrolls.
      // The scroll box around it pads 1rem at the sides, 0.5rem on top and 1rem at the bottom: the bars reach its edges.
      <div key={open.id} className="-mx-4 -mb-4 -mt-2 flex min-h-full flex-col">
        <div className="sticky top-0 z-10 flex items-center gap-2.5 border-b border-slate-100 bg-white/95 px-4 py-2 backdrop-blur lg:py-2.5">
          <button type="button" onClick={() => onView(null)} aria-label={back} className="flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white pe-3 ps-2.5 text-[13px] font-semibold text-brand-navy shadow-[0_1px_2px_rgba(27,34,48,0.06)] transition hover:border-brand-amber hover:bg-brand-amber-soft/40">
            <ArrowLeft className="size-4 rtl:rotate-180" aria-hidden />
            <span className="max-[359px]:sr-only">{back}</span>
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[15px] font-bold leading-tight text-brand-navy">{t(open.label)}</p>
            <p className="truncate text-xs text-slate-500">{ofPart && part ? part.name : t("Whole piece")}</p>
          </div>
        </div>
        <div className="flex-1 space-y-4 px-4 py-4 motion-safe:animate-in fade-in slide-in-from-end-4 duration-200">{open.body}</div>
        <div className="sticky bottom-0 z-10 border-t border-slate-100 bg-white/95 px-4 py-2 backdrop-blur lg:py-3">
          <button type="button" onClick={() => onView(null)} className="flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-brand-navy lg:h-11 text-sm font-bold text-white shadow-[0_6px_16px_rgba(27,34,48,0.18)] transition hover:bg-brand-navy-hover">
            <Check className="size-4" strokeWidth={3} aria-hidden /> {t("Done")}
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-5 motion-safe:animate-in fade-in duration-200">
      {part ? (
        <>
          <div className="flex items-center gap-3 rounded-2xl border border-brand-amber/40 bg-brand-amber-soft/50 p-3">
            <Swatch swatch={part.swatch ?? { color: "#e5e7eb" }} size="size-14 rounded-xl" />
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
                <span className="size-1.5 rounded-full bg-brand-amber" aria-hidden />
                {t("Now editing")}
                <span className="rounded-full bg-white px-1.5 py-px text-[10px] text-slate-600 ring-1 ring-slate-200">{part.kind}</span>
              </p>
              <p className="mt-0.5 truncate text-base font-bold tracking-tight text-brand-navy">{part.name}</p>
              <p className="truncate text-xs text-slate-600">{part.value}</p>
            </div>
          </div>
          {top}
          <Group title="This part" actions={partActions} onView={onView} />
          {partFooter}
        </>
      ) : (
        empty
      )}
      <Group title="Whole piece" actions={pieceActions} onView={onView} />
    </div>
  );
}
