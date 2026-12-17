"use client";

import { useT } from "@/lib/i18n";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Armchair, Building2, Copy, DoorOpen, LayoutGrid, Loader2, Pencil, Trash2 } from "lucide-react";
import { DesignThumb } from "./DesignThumb";
import { Header } from "@/components/shatably/Header";
import { authSession } from "@/lib/auth/client";
import { deleteDesign, duplicateDesign, listDesigns } from "@/lib/designs/api";
import { fetchCatalogModel } from "@/lib/plan/api";
import type { Design, DesignKind } from "@/lib/designs/schema";

const KINDS: { id: DesignKind | null; label: string; icon: typeof Armchair }[] = [
  { id: null, label: "All", icon: LayoutGrid },
  { id: "item", label: "Items", icon: Armchair },
  { id: "room", label: "Rooms", icon: DoorOpen },
  { id: "apartment", label: "Apartments", icon: Building2 },
];

const PAGE = 30;

/** My designs: the signed-in user's customised items, rooms and apartments. */
export function DesignLibrary() {
  const t = useT();
  const [kind, setKind] = useState<DesignKind | null>(null);
  const [rows, setRows] = useState<Design[] | null>(null);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const router = useRouter();
  const load = useCallback(
    (which: DesignKind | null, offset: number) =>
      authSession().then(async ({ data }) => {
        if (!data.session) {
          router.push(`/login?next=${encodeURIComponent("/designs")}`);
          return;
        }
        const page = await listDesigns(which ?? undefined, offset);
        setRows((current) => (offset ? [...(current ?? []), ...page.designs] : page.designs));
        setMore(page.designs.length === PAGE);
      }),
    [router],
  );

  useEffect(() => {
    void load(kind, 0).catch((caught: Error) => setError(caught.message));
  }, [kind, load]);

  const act = async (id: string, run: () => Promise<unknown>) => {
    setBusy(id);
    setError(null);
    try {
      await run();
      await load(kind, 0);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="min-h-full bg-[#F8F9FA]">
      <Header />
      <main className="mx-auto max-w-7xl px-4 pb-16 pt-8 sm:px-6 lg:pt-10">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#111827] sm:text-3xl">{t("My designs")}</h1>
            <p className="mt-1.5 text-sm text-slate-500">{t("Customised items, rooms and apartments, with every saved version.")}</p>
          </div>
          {/* Filter: one segmented control. */}
          <div role="tablist" aria-label={t("Filter")} className="inline-flex max-w-full gap-1 overflow-x-auto rounded-full bg-white p-1 max-sm:flex max-sm:w-full shadow-[0_1px_2px_rgba(27,34,48,0.05)] ring-1 ring-[#E5E7EB] [scrollbar-width:none]">
            {KINDS.map((k) => {
              const on = kind === k.id;
              const Icon = k.icon;
              return (
                <button
                  key={k.label}
                  type="button"
                  role="tab"
                  aria-selected={on}
                  onClick={() => {
                    if (on) return;
                    setKind(k.id);
                    setRows(null); // skeleton cards while that kind loads
                  }}
                  className={`inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-full px-4 text-sm font-semibold transition max-sm:flex-1 max-sm:gap-1 max-sm:px-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-amber/50 ${on ? "bg-brand-navy text-white shadow-[0_2px_8px_rgba(27,34,48,0.2)]" : "text-slate-600 hover:bg-slate-100 hover:text-brand-navy"}`}
                >
                  <Icon className={`size-4 ${on ? "text-brand-amber" : "text-slate-400"}`} aria-hidden />
                  {t(k.label)}
                </button>
              );
            })}
          </div>
        </div>

        {error && <p className="mt-6 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</p>}

        {rows?.length === 0 && (
          <div className="mt-10 flex flex-col items-center rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-14 text-center">
            <span className="flex size-14 items-center justify-center rounded-2xl bg-brand-amber-soft text-brand-amber"><Armchair className="size-7" aria-hidden /></span>
            <p className="mt-4 text-base font-bold text-[#111827]">{t("No designs yet.")}</p>
            <p className="mt-1 max-w-md text-sm text-slate-500">{t("Open a model in the catalogue and choose “Customise”, or save a plan from the plan builder to My designs.")}</p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              <Link href="/" className="inline-flex h-10 items-center rounded-full bg-brand-amber px-5 text-sm font-bold text-brand-navy shadow-[0_4px_14px_rgba(242,163,58,0.35)] transition hover:bg-[#e8952a]">{t("Explore models")}</Link>
              <Link href="/plan" className="inline-flex h-10 items-center rounded-full border border-[#E5E7EB] bg-white px-5 text-sm font-semibold text-brand-navy transition hover:bg-slate-50">{t("Plan builder")}</Link>
            </div>
          </div>
        )}

        <ul className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {rows === null && !error && Array.from({ length: 8 }, (_, i) => <CardSkeleton key={i} />)}
          {rows?.map((design) => (
            <DesignCard
              key={design.id}
              design={design}
              busy={busy === design.id}
              onDuplicate={design.kind === "item" ? undefined : () => void act(design.id, () => duplicateDesign(design.id))}
              onDelete={() => window.confirm(t("Delete “{title}”? It leaves My designs.", { title: design.title || t("Untitled design") })) && void act(design.id, () => deleteDesign(design.id))}
            />
          ))}
        </ul>
        {more && (
          <button type="button" onClick={() => void load(kind, rows?.length ?? 0).catch((caught: Error) => setError(caught.message))} className="mx-auto mt-10 flex h-10 items-center rounded-full border border-[#E5E7EB] bg-white px-6 text-sm font-semibold text-brand-navy shadow-sm transition hover:bg-slate-50">
            {t("Load more")}
          </button>
        )}
      </main>
    </div>
  );
}

const KIND_ICON = { item: Armchair, room: DoorOpen, apartment: Building2 };

// The catalogue model's own product photo (the first on its product page: its photo, else its first variant photo), one request per model, shared by every card.
// ponytail: one request per distinct source model; add an ids= filter to /api/plans/models if lists get long.
const photos = new Map<string, Promise<string | null>>();
function productPhoto(modelId: string) {
  if (!photos.has(modelId)) photos.set(modelId, fetchCatalogModel(modelId).then((m) => m?.thumbnail || m?.variants?.[0] || null, () => null));
  return photos.get(modelId)!;
}
function useProductPhoto(modelId: string | null) {
  const [photo, setPhoto] = useState<{ id: string; url: string | null } | null>(null);
  useEffect(() => {
    if (!modelId) return;
    let live = true;
    void productPhoto(modelId).then((url) => live && setPhoto({ id: modelId, url }));
    return () => {
      live = false;
    };
  }, [modelId]);
  return modelId && photo?.id === modelId ? photo.url : undefined; // undefined: still loading
}

/** One saved design: the product photo in a studio frame (draft / complete badge; "Open and edit" on hover), its title,
 * kind · date, then Duplicate and Delete. The picture and the title open the design. */
function DesignCard({ design, busy, onDuplicate, onDelete }: { design: Design; busy: boolean; onDuplicate?: () => void; onDelete: () => void }) {
  const t = useT();
  const Icon = KIND_ICON[design.kind];
  const title = design.title || t("Untitled design");
  const product = useProductPhoto(design.source_model_id);
  // The real product photo first; then the design's own 3D snapshot (rooms, apartments, models without a photo).
  const src = design.source_model_id && product === undefined ? undefined : product || design.thumbnail_url;
  return (
    <li className="group flex flex-col overflow-hidden rounded-2xl border border-gray-200/80 bg-white transition-all duration-200 hover:border-gray-300 hover:shadow-md focus-within:border-brand-amber focus-within:ring-2 focus-within:ring-brand-amber/30">
      <Link href={`/designs/${design.id}`} className="block outline-none" aria-label={`${title} · ${t("Open and edit")}`}>
        <div className="relative aspect-[4/3] overflow-hidden bg-[#F6F7F9]">
          <div className="size-full transition-transform duration-500 ease-out group-hover:scale-[1.03]">
            {src === undefined ? <span className="block size-full animate-pulse bg-[#EEF0F3]" aria-hidden /> : <DesignThumb src={src} kind={design.kind} frame="bg-[#F6F7F9]" fit="cover" />}
          </div>
          <span className={`absolute start-3 top-3 inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${design.draft ? "border-amber-200 bg-amber-50 text-amber-800" : "border-emerald-200 bg-emerald-50 text-emerald-700"}`}>
            <span className={`size-1.5 rounded-full ${design.draft ? "bg-amber-500" : "bg-emerald-500"}`} aria-hidden />
            {t(design.draft ? "Draft" : "Completed")}
          </span>
          {/* Hover / keyboard focus: what a click does, over a soft backdrop. */}
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-gray-900/0 opacity-0 transition-all duration-200 group-hover:bg-gray-900/10 group-hover:opacity-100 group-focus-within:bg-gray-900/10 group-focus-within:opacity-100">
            <span className="inline-flex scale-95 items-center gap-1.5 rounded-full bg-brand-navy px-4 py-2 text-xs font-semibold text-white shadow-lg transition-transform duration-200 group-hover:scale-100">
              <Pencil className="size-3.5" aria-hidden /> {t("Open and edit")}
            </span>
          </span>
        </div>
      </Link>
      <div className="flex flex-1 flex-col p-4">
        <Link href={`/designs/${design.id}`} tabIndex={-1} className="outline-none">
          {/* bdi: an English or mixed title keeps its own word order and punctuation, aligned with the page. */}
          <h3 className="line-clamp-2 text-start text-sm font-semibold leading-snug text-gray-900" title={title}><bdi>{title}</bdi></h3>
        </Link>
        <p className="mb-3 mt-1.5 flex items-center gap-1.5 text-xs text-gray-500">
          <Icon className="size-3.5 shrink-0 text-gray-400" aria-hidden />
          <span>{t({ item: "Item", room: "Room", apartment: "Apartment" }[design.kind])}</span>
          <span className="text-gray-300" aria-hidden>·</span>
          <time dateTime={design.updated_at} className="tabular-nums"><bdi>{new Date(design.updated_at).toLocaleDateString("en-GB")}</bdi></time>
        </p>
        <div className="mt-auto flex items-center justify-between gap-2 border-t border-gray-100 pt-3">
          {onDuplicate ? (
          <button type="button" disabled={busy} onClick={onDuplicate} className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-gray-600 transition hover:bg-amber-50 hover:text-amber-800 focus-visible:bg-amber-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-amber/40 active:scale-[0.97] disabled:opacity-50">
            <Copy className="size-3.5" aria-hidden /> {t("Duplicate")}
          </button>
          ) : <span />}
          <button type="button" disabled={busy} onClick={onDelete} className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-gray-500 transition hover:bg-rose-50 hover:text-rose-600 focus-visible:bg-rose-50 focus-visible:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200 active:scale-[0.97] disabled:opacity-50">
            {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <Trash2 className="size-3.5" aria-hidden />} {t("Delete")}
          </button>
        </div>
      </div>
    </li>
  );
}

function CardSkeleton() {
  return (
    <li className="overflow-hidden rounded-2xl border border-gray-200/80 bg-white" aria-hidden>
      <div className="aspect-[4/3] animate-pulse bg-[#F6F7F9]" />
      <div className="space-y-2 p-4">
        <div className="h-4 w-2/3 animate-pulse rounded bg-gray-100" />
        <div className="h-3 w-1/3 animate-pulse rounded bg-gray-100" />
        <div className="mt-3 h-11 border-t border-gray-100" />
      </div>
    </li>
  );
}
