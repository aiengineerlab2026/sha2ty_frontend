"use client";

import { useState } from "react";
import { FileDown, Loader2 } from "lucide-react";
import { useLocale, useT } from "@/lib/i18n";
import { roomReport } from "@/lib/designs/roomReport";

/** A room request's report (PDF): the whole room, then one page a model with its drawings, dimensions and materials. */
export function RoomReportButton({ taskId, planId, roomPicture, className = "" }: { taskId: string; planId: string; roomPicture?: () => Promise<Blob | null>; className?: string }) {
  const t = useT();
  const locale = useLocale();
  const [busy, setBusy] = useState<{ n: number; of: number } | "report" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const download = async () => {
    setError(null);
    try {
      const pdf = await roomReport(taskId, planId, locale === "ar" ? "ar" : "en", (n, of) => setBusy({ n, of }), roomPicture);
      setBusy("report");
      const url = URL.createObjectURL(pdf);
      Object.assign(document.createElement("a"), { href: url, download: `sha2ty-room-${taskId.slice(0, 8)}.pdf` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (caught) {
      setError(t(caught instanceof Error ? caught.message : String(caught)));
    } finally {
      setBusy(null);
    }
  };

  return (
    <span className={`flex flex-col gap-1 ${className}`}>
      <button type="button" disabled={Boolean(busy)} onClick={() => void download()}
        className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 text-sm font-semibold text-brand-navy hover:bg-slate-50 disabled:opacity-60">
        {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <FileDown className="size-4" aria-hidden />}
        {busy === "report" ? t("Preparing the report…") : busy ? t("Drawing piece {n} of {of}…", busy) : t("Download report (PDF)")}
      </button>
      {error && <span role="alert" className="text-xs text-red-600">{error}</span>}
    </span>
  );
}
