"use client";

/** A collection's 3D room for the mobile app's browser view: the room, a Rotate button, and a tap on a piece (or its
 * chip) shows it alone. The app's furniture list picks a piece through the address fragment (#piece=<instance id>). */

import { useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { getCollection, type CollectionDetail } from "@/lib/collections/api";
import type { SceneItem } from "@/lib/collections/scene";
import { useAppLocale, useT } from "@/lib/i18n";
import { CollectionRoom } from "./CollectionRoom";

export function AppRoom({ id }: { id: string }) {
  const t = useT();
  useAppLocale();
  const [c, setC] = useState<CollectionDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  useEffect(() => {
    const read = () => {
      const piece = new URLSearchParams(window.location.hash.slice(1)).get("piece");
      if (piece) setSelected(piece);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  useEffect(() => {
    getCollection(id).then(setC, (e: Error) => setError(e.message));
  }, [id]);
  const items = useMemo(() => ((c?.version?.scene.items ?? []) as unknown as SceneItem[]), [c]);
  if (error) return <p className="p-6 text-center text-sm text-red-700">{t(error)}</p>;
  if (!c) return <Loader2 className="mx-auto mt-24 size-6 animate-spin text-slate-400" aria-label={t("Loading…")} />;
  return (
    <div className="h-dvh">
      <CollectionRoom compact geometry={(c.version?.scene.geometry ?? {}) as never} items={items} selected={selected} onSelect={setSelected} />
    </div>
  );
}
