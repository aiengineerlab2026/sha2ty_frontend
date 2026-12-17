"use client";

import { useState } from "react";
import { ClipboardList, FileDown, Loader2, Printer } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useLocale, useT } from "@/lib/i18n";
import { itemOfSpec, makeRequestViews, outdatedViews } from "@/lib/designs/requestViews";
import type { ItemDesign } from "@/lib/designs/schema";
import type { DesignSpec, RequestViews } from "@/lib/tasks";

/** Download the request's one-page PDF report (the backend checks who may see it: customer, vendor or admin).
 * Fetched from the page, not opened as a link: the session cookies are only sent with the site's own requests
 * (a link opens the API as its own page, where the partitioned cookies are not sent). */
/** `spec`: the request's model: when its pictures are older than this app's (no part pictures…), they are made again
 * here, in the browser, before the report is asked for, and sent with it (whoever downloads gets every picture).
 * `before`: how the customer's own page makes them (it also stores them on the request). */
export function ReportButton({ taskId, className = "", spec, before, compact = false }: { taskId: string; className?: string; spec?: DesignSpec; before?: () => Promise<RequestViews | null>; compact?: boolean }) {
  const t = useT();
  const locale = useLocale();
  const [busy, setBusy] = useState<false | "pictures" | "report">(false);
  const [error, setError] = useState<string | null>(null);

  const download = async () => {
    setError(null);
    try {
      const lang = locale === "ar" ? "ar" : "en";
      const make = async (): Promise<RequestViews | null> => {
        if (!spec?.glb_url) return null;
        setBusy("pictures");
        try {
          return (before ? await before() : null) ?? (await makeRequestViews(spec.glb_url, itemOfSpec(spec), lang, `tasks/${taskId}/report`));
        } catch (caught) {
          throw new Error(t("Could not make the pictures of the model for the report: {error}", { error: caught instanceof Error ? caught.message : String(caught) }));
        }
      };
      // The request's own page (QR on the work order): opening it still needs the reader's own sign-in.
      const path = `/api/tasks/${taskId}/report?lang=${lang}&page=${encodeURIComponent(`${window.location.origin}/tasks/${taskId}`)}`;
      const send = (views: RequestViews | null) => {
        setBusy("report");
        return views ? apiFetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ views }) }) : apiFetch(path);
      };
      const fresh = spec?.glb_url && outdatedViews(spec) ? await make() : null;
      let res = await send(fresh);
      // The stored drawings lack some component pictures: made again from the request's saved model, once.
      if (res.status === 409 && !fresh && spec?.glb_url) res = await send(await make());
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(typeof body.detail === "string" ? body.detail : t("Could not download the report."));
      }
      const url = URL.createObjectURL(await res.blob());
      const link = Object.assign(document.createElement("a"), { href: url, download: `sha2ty-request-${taskId.slice(0, 8)}.pdf` });
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className={`inline-flex flex-col gap-1 ${compact ? "items-stretch" : "items-end"} ${className}`}>
      <button
        type="button"
        disabled={Boolean(busy)}
        onClick={() => void download()}
        className={compact
          ? "inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-brand-navy shadow-sm transition hover:bg-slate-50 disabled:opacity-60"
          : "inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-brand-navy shadow-sm transition hover:bg-slate-50 disabled:opacity-60"}
      >
        {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : compact ? <Printer className="size-4" aria-hidden /> : <FileDown className="size-4" aria-hidden />} {busy === "pictures" ? t("Preparing the model pictures…") : compact ? t("Print request") : t("Download report (PDF)")}
      </button>
      {error && <span role="alert" className="text-xs text-red-600">{error}</span>}
    </span>
  );
}

/** In the 3D editor: save if needed, then the carpenter work order, styled like “See how it looks with other items”. */
export function DesignReportButton({
  compact = false, disabled = false, ensureSaved,
}: {
  compact?: boolean;
  disabled?: boolean;
  ensureSaved: () => Promise<{ designId: string; glbUrl: string; item: ItemDesign } | null>;
}) {
  const t = useT();
  const locale = useLocale();
  const [busy, setBusy] = useState<false | "save" | "pictures" | "report">(false);
  const [error, setError] = useState<string | null>(null);
  const label = t("Generate report for carpenter");

  const download = async () => {
    setError(null);
    try {
      const lang = locale === "ar" ? "ar" : "en";
      setBusy("save");
      const saved = await ensureSaved();
      if (!saved) return;
      const { designId, glbUrl, item } = saved;
      setBusy("pictures");
      const views = await makeRequestViews(glbUrl, item, lang, `designs/${designId}/report`);
      setBusy("report");
      const res = await apiFetch(`/api/designs/${designId}/report?lang=${lang}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ views }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(typeof body.detail === "string" ? body.detail : t("Could not download the report."));
      }
      const url = URL.createObjectURL(await res.blob());
      const link = Object.assign(document.createElement("a"), { href: url, download: `sha2ty-carpenter-${designId.slice(0, 8)}.pdf` });
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className={`inline-flex flex-col gap-1 ${compact ? "shrink-0" : "items-stretch"}`}>
      <button
        type="button"
        disabled={disabled || Boolean(busy)}
        onClick={() => void download()}
        aria-label={label}
        title={compact ? label : undefined}
        className={compact
          ? "inline-flex size-10 items-center justify-center rounded-xl bg-brand-navy text-white shadow-sm transition hover:bg-brand-navy-hover disabled:opacity-60"
          : "inline-flex h-10 items-center gap-2 rounded-xl bg-brand-navy px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-navy-hover disabled:opacity-60"}
      >
        {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <ClipboardList className="size-4 text-brand-amber" aria-hidden />}
        {!compact && (busy === "save" ? t("Saving…") : busy === "pictures" ? t("Preparing the model pictures…") : busy === "report" ? t("Preparing the report…") : label)}
      </button>
      {error && <span role="alert" className="max-w-xs text-center text-xs text-red-600">{error}</span>}
    </span>
  );
}
