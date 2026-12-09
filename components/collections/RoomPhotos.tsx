"use client";

/** A room collection's product-page photos, for its owner: add several at once, star the cover, remove. Used on the
 * room's page and in the room planner's collection bar. */

import { useRef, useState } from "react";
import { ImagePlus, Loader2, Star, X } from "lucide-react";
import { useT } from "@/lib/i18n";
import { uploadPublicFile } from "@/lib/vendor/storage";
import { updateCollection, type Collection } from "@/lib/collections/api";

export function RoomPhotos({ collection, onChange, onOpen }: {
  collection: Pick<Collection, "id" | "reference_images" | "thumbnail_url">;
  onChange: (next: Pick<Collection, "reference_images" | "thumbnail_url">) => void;
  /** A photo clicked (the room page shows it large). */
  onOpen?: (index: number) => void;
}) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const photos = [...new Set([collection.thumbnail_url, ...collection.reference_images].filter((u): u is string => Boolean(u)))];

  const save = async (reference_images: string[], thumbnail_url: string | null) => {
    setBusy(true);
    setError(null);
    try {
      await updateCollection(collection.id, { reference_images, ...(thumbnail_url ? { thumbnail_url } : {}) });
      onChange({ reference_images, thumbnail_url });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const add = async (files: File[]) => {
    setBusy(true);
    setError(null);
    try {
      const urls: string[] = [];
      for (const f of files) urls.push(await uploadPublicFile("", f, `collections/${collection.id}`));
      setBusy(false);
      await save([...collection.reference_images, ...urls], collection.thumbnail_url ?? urls[0]);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {photos.map((url, i) => (
          <div key={url} className="group relative size-16 overflow-hidden rounded-xl ring-1 ring-slate-200">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt="" className={`size-full object-cover ${onOpen ? "cursor-pointer" : ""}`} onClick={() => onOpen?.(i)} />
            <button type="button" onClick={() => void save(collection.reference_images.includes(url) ? collection.reference_images : [url, ...collection.reference_images], url)}
              title={t("Make it the cover")} aria-label={t("Make it the cover")}
              className={`absolute start-1 top-1 cursor-pointer rounded-full p-0.5 ${url === collection.thumbnail_url ? "bg-brand-amber text-brand-navy" : "bg-white/90 text-slate-500 opacity-0 group-hover:opacity-100"}`}>
              <Star className="size-3" aria-hidden />
            </button>
            <button type="button" aria-label={t("Remove")} title={t("Remove")}
              onClick={() => {
                const rest = collection.reference_images.filter((u) => u !== url);
                void save(rest, url === collection.thumbnail_url ? rest[0] ?? null : collection.thumbnail_url);
              }}
              className="absolute end-1 top-1 cursor-pointer rounded-full bg-white/90 p-0.5 text-red-600 opacity-0 group-hover:opacity-100">
              <X className="size-3" aria-hidden />
            </button>
          </div>
        ))}
        <button type="button" onClick={() => input.current?.click()} disabled={busy}
          className="flex size-16 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl border-2 border-dashed border-slate-300 bg-white text-[11px] font-semibold text-brand-navy hover:border-brand-amber disabled:cursor-not-allowed disabled:opacity-50">
          {busy ? <Loader2 className="size-4 animate-spin" /> : <ImagePlus className="size-4" aria-hidden />}{t("Photos")}
        </button>
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden
          onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; if (files.length) void add(files); }} />
        <span className="text-xs text-slate-500">{t("The product page's photos: the starred one is the cover.")}</span>
      </div>
      {error && <p className="text-xs text-red-700">{t(error)}</p>}
    </div>
  );
}
