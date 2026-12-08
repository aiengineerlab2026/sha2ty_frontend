"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown, Maximize2 } from "lucide-react";
import { useT } from "@/lib/i18n";
import { formatPrice } from "@/lib/plan/pricing";
import type { DesignSpec, TaskRow } from "@/lib/tasks";
import { sizeCm } from "@/lib/designs/resize";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { DesignSpecFacts, DesignSpecView } from "../DesignSpecView";
import { BriefView } from "../CustomRequest";

export const panel = "rounded-2xl border border-slate-200 bg-white";

/** What is to be made, in one section: dimensions and material, the customer's notes, the files. */
export function SpecSection({ task, files, narrow = false, notes = true }: { task: TaskRow; files?: ReactNode; narrow?: boolean; notes?: boolean }) {
  const t = useT();
  const design = task.spec.design;
  const lines = task.spec.lines ?? [];
  return (
    <section className={`${panel} divide-y divide-slate-100`}>
      {design && (
        <div className="p-5">
          <h2 className="mb-3 text-sm font-bold text-brand-navy">{t("Dimensions and material")}</h2>
          <DesignSpecFacts spec={design} quantity={task.spec.quantity ?? 1} narrow={narrow} assets={false} />
        </div>
      )}
      {!design && task.spec.brief && <div className="p-5"><BriefView bare brief={task.spec.brief} quantity={task.spec.quantity ?? 1} /></div>}
      {lines.length > 0 && (
        <div className="p-5">
          <h2 className="mb-2 text-sm font-bold text-brand-navy">{t("Items")}</h2>
          <ul className="divide-y divide-slate-100">
            {lines.map((line) => (
              <li key={line.name + line.quantity} className="flex justify-between gap-3 py-2 text-sm">
                <span>{line.name}<span className="text-slate-400"> · {line.quantity} {line.unit === "m2" ? "m²" : ""}</span></span>
                <span className="font-semibold">{line.total == null ? "—" : formatPrice(line.total)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {notes && task.description && (
        <div className="p-5">
          <h2 className="text-sm font-bold text-brand-navy">{t("Customer notes")}</h2>
          <p dir="auto" className="mt-1.5 whitespace-pre-wrap break-words text-sm leading-relaxed text-slate-700">{task.description}</p>
        </div>
      )}
      {files && (
        <div className="p-5">
          <h2 className="mb-3 text-sm font-bold text-brand-navy">{t("Files")}</h2>
          {files}
        </div>
      )}
    </section>
  );
}

/** The model, small, beside the work in hand; "Expand model" opens it with every 3D control. */
export function ModelPreview({ spec, quantity, onDetails }: { spec: DesignSpec; quantity: number; onDetails: () => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const d = spec.dimensions;
  return (
    <section className={`${panel} overflow-hidden`}>
      <button type="button" onClick={() => setOpen(true)} className="group relative block w-full bg-[radial-gradient(ellipse_at_center,#ffffff_0%,#f1f3f6_100%)]" aria-label={t("Expand model")}>
        {spec.thumbnail_url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={spec.thumbnail_url} alt="" className="mx-auto h-44 w-full object-contain p-3 transition group-hover:scale-[1.02]" />
        ) : (
          <span className="flex h-44 items-center justify-center text-sm text-slate-400">{t("3D model")}</span>
        )}
        <span className="absolute bottom-2 end-2 inline-flex items-center gap-1.5 rounded-lg bg-white/90 px-2.5 py-1.5 text-xs font-semibold text-brand-navy shadow-sm ring-1 ring-slate-200">
          <Maximize2 className="size-3.5" aria-hidden /> {t("Expand model")}
        </span>
      </button>
      <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-4 py-3 text-sm">
        <div className="min-w-0">
          <p dir="auto" className="truncate font-semibold text-brand-navy">{spec.title}</p>
          <p className="text-xs tabular-nums text-slate-500">
            {d && <bdi dir="ltr">{sizeCm(d)} {t("cm")}</bdi>}{d ? " · " : ""}{t("{n} pieces", { n: quantity })}
          </p>
        </div>
        <button type="button" onClick={onDetails} className="shrink-0 text-xs font-semibold text-brand-navy underline-offset-4 hover:underline">{t("Specifications")}</button>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[94dvh] overflow-y-auto p-3 sm:max-w-5xl sm:p-4">
          <DialogTitle className="sr-only">{spec.title}</DialogTitle>
          {open && <DesignSpecView spec={spec} facts={false} tall />}
        </DialogContent>
      </Dialog>
    </section>
  );
}

/** A side block that folds on phones (secondary there) and is always open on wide screens. */
export function MobileFold({ title, children, defaultOpen = false }: { title: string; children: ReactNode; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className={`flex w-full items-center justify-between gap-2 ${panel} px-4 py-3 text-sm font-semibold text-brand-navy lg:hidden`}>
        {title} <ChevronDown className={`size-4 text-slate-400 transition ${open ? "rotate-180" : ""}`} aria-hidden />
      </button>
      <div className={`${open ? "max-lg:mt-2" : "max-lg:hidden"}`}>{children}</div>
    </div>
  );
}
