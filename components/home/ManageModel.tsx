"use client";

import { useState } from "react";
import Link from "next/link";
import { Loader2, Pencil, Trash2 } from "lucide-react";
import { deleteListing, EditModel } from "@/components/admin/AdminModels";
import { CARD_ICON } from "@/components/collections/ManageRoom";
import { apiFetch } from "@/lib/api";
import { useT } from "@/lib/i18n";
import type { CatalogModel } from "@/lib/plan/types";
import { supabase } from "@/lib/supabase/client";

async function adminCall(path: string, init?: RequestInit): Promise<Record<string, unknown>> {
  const res = await apiFetch(`/api/admin${path}`, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(typeof body.detail === "string" ? body.detail : `Request failed (${res.status}).`);
  return body;
}

/** Edit and remove on a model's card: on every model for an admin, on their own for a vendor (nobody else sees them;
 * the server checks both again). An own model opens in the full editor, another vendor's in the admin's details form. */
export function ManageModel({ model, me, admin, onChange }: {
  model: CatalogModel;
  me: string | null;
  admin: boolean;
  /** The model as edited, or null once it is gone from the list. */
  onChange: (next: CatalogModel | null) => void;
}) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const own = Boolean(me && model.company_id === me);
  if (!admin && !own) return null;

  const remove = async () => {
    setBusy(true);
    try {
      if (admin) {
        if (await deleteListing(adminCall, model.id, model.title, t)) onChange(null);
      } else if (window.confirm(t("Delete “{title}” permanently? This cannot be undone.", { title: model.title }))) {
        // Row-level security lets a vendor delete their own only: nothing deleted means it was not theirs, or is gone.
        const { data, error } = await supabase().from("models").delete().eq("id", model.id).select("id");
        if (error || !data?.length) throw new Error(error?.message ?? "Could not delete the model.");
        onChange(null);
      }
    } catch (caught) {
      window.alert(t((caught as Error).message));
    } finally {
      setBusy(false);
    }
  };

  const edit = t("Edit {title}", { title: model.title });
  return (
    <div className="absolute end-2.5 top-2.5 z-10 flex gap-1.5">
      {own ? (
        <Link href={`/vendor/models/${model.id}`} title={t("Edit")} aria-label={edit} className={CARD_ICON}><Pencil className="size-4" aria-hidden /></Link>
      ) : (
        <button type="button" disabled={busy} onClick={() => setEditing(true)} title={t("Edit")} aria-label={edit} className={CARD_ICON}><Pencil className="size-4" aria-hidden /></button>
      )}
      <button type="button" disabled={busy} onClick={() => void remove()} title={t("Delete")} aria-label={t("Delete {title}", { title: model.title })} className={`${CARD_ICON} hover:text-red-600`}>
        {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Trash2 className="size-4" aria-hidden />}
      </button>
      {editing && (
        <EditModel
          row={{ ...model, kind: "vendor", owner: { name: model.company } }}
          onClose={() => setEditing(false)}
          onSave={async ({ main_image_url, title, ...changes }) => {
            const body = { ...changes, ...(title != null ? { title } : {}), ...(main_image_url ? { main_image_url } : {}) };
            await adminCall(`/models/${model.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
            onChange(changes.listed === false ? null : { ...model, ...changes, title: title ?? model.title, thumbnail: main_image_url || model.thumbnail });
          }}
        />
      )}
    </div>
  );
}
