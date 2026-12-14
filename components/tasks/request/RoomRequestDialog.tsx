"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle, Send } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/lib/i18n";
import { planCost } from "@/lib/plan/pricing";
import { publishRoomRequest } from "@/lib/tasks";
import type { PlacedItem, PlanGeometry } from "@/lib/plan/types";

/** "Request offers" for a customer's room: a few words, where, budget and date; then the room is saved and published
 * as an open request every approved vendor can bid on. `save` stores the room and returns its plan id. */
export function RoomRequestDialog({ open, onOpenChange, name, geometry, items, save }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  name: string;
  geometry: PlanGeometry;
  items: PlacedItem[];
  save: () => Promise<string>;
}) {
  const t = useT();
  const router = useRouter();
  const [description, setDescription] = useState("");
  const [location, setLocation] = useState("");
  const [budget, setBudget] = useState("");
  const [deadline, setDeadline] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pieces = items.filter((i) => i.category !== "door");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!location.trim()) return setError(t("Enter where the room is."));
    setBusy(true);
    setError(null);
    try {
      const planId = await save();
      const cost = planCost(geometry, items);
      const id = await publishRoomRequest({
        planId, title: name, description: description.trim(), location: location.trim(),
        budget_max: Number(budget) > 0 ? Number(budget) : null, deadline: deadline || null,
        spec: {
          lines: cost.lines.map(({ name: line, quantity, unit, price, total }) => ({ name: line, quantity, unit, price, total })),
          total: cost.total,
          furniture: pieces.map((i) => ({ instanceId: i.instanceId, modelId: i.modelId, title: i.title, dimensions: { width: i.width_m, height: i.height_m, depth: i.depth_m } })),
        },
      });
      router.push(`/tasks/${id}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      setBusy(false);
    }
  };

  const field = "mt-1 block h-10 w-full rounded-lg border border-slate-200 px-3 text-sm outline-none focus:border-brand-amber focus:ring-2 focus:ring-brand-amber/20";
  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("Request offers for this room")}</DialogTitle>
          <DialogDescription>{t("Vendors see the whole room and each of its {n} pieces, then send you their offers.", { n: pieces.length })}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          <label className="block text-sm text-slate-700">{t("What should vendors know?")}
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={2000} placeholder={t("Materials, colours, delivery, installation…")} className="mt-1 block w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-brand-amber focus:ring-2 focus:ring-brand-amber/20" />
          </label>
          <label className="block text-sm text-slate-700">{t("Location")}<input required value={location} maxLength={200} onChange={(e) => setLocation(e.target.value)} placeholder={t("e.g. New Cairo")} className={field} /></label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm text-slate-700">{t("Budget (EGP, optional)")}<input type="number" min="0" step="any" value={budget} onChange={(e) => setBudget(e.target.value)} className={field} /></label>
            <label className="block text-sm text-slate-700">{t("Needed by (optional)")}<input type="date" min={new Date().toISOString().slice(0, 10)} value={deadline} onChange={(e) => setDeadline(e.target.value)} className={field} /></label>
          </div>
          {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <button type="submit" disabled={busy || !pieces.length} className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand-navy text-sm font-semibold text-white disabled:opacity-60">
            {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <Send className="size-4" aria-hidden />} {t("Publish request")}
          </button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
