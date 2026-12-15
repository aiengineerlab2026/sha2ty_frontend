"use client";

import { useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Pencil, Trash2 } from "lucide-react";
import { authSession } from "@/lib/auth/client";
import { deleteCollection, getCollection, type Collection } from "@/lib/collections/api";
import { useT } from "@/lib/i18n";

/** A round button over a card's corner. */
export const CARD_ICON = "flex size-9 cursor-pointer items-center justify-center rounded-full bg-white/95 text-brand-navy shadow ring-1 ring-slate-200 transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-amber disabled:opacity-60";

/** Edit and remove on a room's card. Shown to admins only: nobody else owns or changes rooms (the server refuses them).
 * Beside the card's link, never inside it. `children`: more buttons before these. */
export function ManageRoom({ room, onRemoved, children }: { room: Collection; onRemoved: () => void; children?: ReactNode }) {
  const t = useT();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (caught) {
      window.alert(t((caught as Error).message));
    } finally {
      setBusy(false);
    }
  };
  // The public list leaves out the working plan, so it is asked for here. Only its owner can open it in the planner:
  // any other admin gets the room's page, with its details, photos and publishing.
  const edit = () => run(async () => {
    const [full, { data }] = await Promise.all([getCollection(room.id), authSession()]);
    const own = full.plan_id && full.owner_id === data.session?.user.id;
    router.push(own ? `/plan?plan=${full.plan_id}&collection=${room.id}` : `/collections/${room.id}`);
  });
  const remove = () => {
    if (!window.confirm(t("Remove “{name}”? It leaves your room collections (published, it leaves the catalogue too).", { name: room.name }))) return;
    void run(async () => {
      await deleteCollection(room.id);
      onRemoved();
    });
  };
  return (
    <div className="absolute end-2.5 top-2.5 z-10 flex gap-1.5">
      {children}
      <button type="button" disabled={busy} onClick={() => void edit()} title={t("Edit")} aria-label={t("Edit {title}", { title: room.name })} className={CARD_ICON}>
        <Pencil className="size-4" aria-hidden />
      </button>
      <button type="button" disabled={busy} onClick={remove} title={t("Remove")} aria-label={t("Remove {name}", { name: room.name })} className={`${CARD_ICON} hover:text-red-600`}>
        {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Trash2 className="size-4" aria-hidden />}
      </button>
    </div>
  );
}
