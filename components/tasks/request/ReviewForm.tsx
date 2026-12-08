"use client";

import { useState } from "react";
import { Star } from "lucide-react";
import { useT } from "@/lib/i18n";

export function ReviewForm({ name, busy, onSubmit }: { name: string; busy: boolean; onSubmit: (rating: number, comment: string) => void }) {
  const t = useT();
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(rating, comment.trim());
      }}
      className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5"
    >
      <h2 className="font-semibold text-brand-navy">{t("How was {name}?", { name })}</h2>
      <div className="flex gap-1" role="radiogroup" aria-label={t("Rating")}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={rating === n} onClick={() => setRating(n)} className="p-0.5">
            <Star className={`size-6 ${n <= rating ? "fill-brand-amber text-brand-amber" : "text-slate-300"}`} aria-hidden />
          </button>
        ))}
      </div>
      <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={3} maxLength={2000} placeholder={t("Quality, timing, communication…")} className="w-full rounded-lg border px-2 py-1.5 text-sm" />
      <button type="submit" disabled={busy} className="rounded-lg bg-brand-amber px-4 py-2 text-sm font-semibold text-brand-navy disabled:opacity-60">{t("Publish review")}</button>
      <p className="text-xs text-slate-500">{t("Reviews are public on the vendor's page and cannot be edited by the vendor.")}</p>
    </form>
  );
}
