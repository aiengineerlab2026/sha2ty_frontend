"use client";

/** A room collection's product page, laid out exactly like a model's (components/home/CatalogDetail Layout): its
 * photos or the furnished 3D room, its name and facts, Customise room as the main action, then how it works beside
 * the furniture in the room. Its owner also manages the photos (add, cover, remove), adds furniture, edits the room
 * in the planner and publishes. */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Box, Camera, FilePenLine, Globe2, Images, Loader2, Pencil, Smartphone, Sofa, X } from "lucide-react";
import { Header } from "@/components/shatably/Header";
import { ImageCarousel } from "@/components/shatably/ImageCarousel";
import { Layout, OVER_TAB } from "@/components/home/CatalogDetail";
import { useT } from "@/lib/i18n";
import { authSession } from "@/lib/auth/client";
import {
  ROOM_TYPES, ROOM_TYPE_LABEL, collectionJobs, customiseCollection, getCollection, publishCollection, updateCollection, type CollectionDetail, type RoomType,
} from "@/lib/collections/api";
import type { SceneItem } from "@/lib/collections/scene";
import type { PlacedRug } from "@/lib/plan/types";
import { CollectionRoom } from "./CollectionRoom";
import { AddFurniture } from "./AddFurniture";
import { keepVersion } from "@/lib/sharedRequest";
import { RoomPhotos } from "./RoomPhotos";

const cm = (m: number) => Math.round(m * 100);
const secondary = "inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold text-brand-navy ring-1 ring-slate-200 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";

export function CollectionDetailPage({ id }: { id: string }) {
  const t = useT();
  const router = useRouter();
  const [c, setC] = useState<CollectionDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const viewer = useRef<HTMLDivElement>(null); // the pictures / 3D room: a piece picked in the list is shown there
  const [notice, setNotice] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  const [shown, setShown] = useState<"3d" | number | null>(null);
  // Furniture still being reviewed or made from photos: one click back to it.
  const [open, setOpen] = useState<{ id: string; status: string } | null>(null);

  useEffect(() => {
    let live = true;
    getCollection(id).then((got) => {
      if (!live) return;
      setC((shown) => keepVersion(shown, got));
      if (got.can_edit) collectionJobs(id).then((jobs) => live && setOpen(jobs.find((j) => j.status === "review" || j.status === "generating") ?? null), () => undefined);
    }, (e: Error) => live && setError(e.message));
    return () => { live = false; };
  }, [id]);
  // The page is kept, hidden, when another one opens: its dialogs are closed then, so Back never shows them again.
  useLayoutEffect(() => () => { setAdding(false); setEditing(false); }, []);
  // By the saved version, not by `c`: a change of name or photos gives the 3D room nothing new to draw.
  const scene = c?.version?.scene;
  const items = useMemo(() => ((scene?.items ?? []) as unknown as SceneItem[]), [scene]);
  const geometry = useMemo(() => (scene?.geometry ?? {}) as { rugs?: PlacedRug[] }, [scene]);
  const rugs = useMemo(() => geometry.rugs ?? [], [geometry]);
  const photos = useMemo(() => [...new Set([c?.thumbnail_url, ...(c?.reference_images ?? [])].filter((u): u is string => Boolean(u)))], [c]);
  const view = shown ?? (photos.length ? 0 : "3d");
  const picked = items.find((i) => i.instanceId === selected) ?? null;

  const act = async (what: string, work: () => Promise<void>) => {
    setBusy(what);
    setError(null);
    try { await work(); } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  };
  const customise = () => act("customise", async () => {
    const { data } = await authSession();
    if (!data.session) return router.push(`/login?next=/collections/${id}`);
    if (c?.my_copy) return router.push(`/plan?plan=${c.my_copy.plan_id}`);
    // A second click (or another tab) while the copy is being made gets 409: the same copy is fetched once it exists.
    for (let tries = 0; ; tries++) {
      try {
        const copy = await customiseCollection(id);
        return router.push(`/plan?plan=${copy.plan_id}`);
      } catch (e) {
        if (tries >= 4 || !/being prepared/.test((e as Error).message)) throw e;
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
    }
  });
  const publish = () => act("publish", async () => {
    await publishCollection(id, c?.status === "published" ? "private" : "public");
    const got = await getCollection(id);
    setC((shown) => keepVersion(shown, got));
  });

  if (error && !c) return (<><Header /><p className="mx-auto mt-16 max-w-md text-center text-sm text-red-700">{t(error)}</p></>);
  if (!c) return (<><Header /><Loader2 className="mx-auto mt-24 size-6 animate-spin text-slate-400" /></>);
  const pieces = c.inventory.reduce((n, r) => n + r.quantity, 0);
  const room = c.room ?? {};
  const typeLabel = t(ROOM_TYPE_LABEL[c.room_type as RoomType] ?? "Other rooms");

  const media = (
    <div className="flex h-full flex-col gap-3">
      <div ref={viewer} className="relative h-[60vh] min-h-[22rem] scroll-mt-24 lg:h-auto lg:min-h-[540px] lg:flex-1">
        {view === "3d" ? (
          items.length || rugs.length ? (
            <CollectionRoom geometry={geometry as never} items={items} selected={selected} onSelect={setSelected} />
          ) : (
            <div className="flex h-full items-center justify-center rounded-3xl bg-[#eceef2] p-6 text-center text-sm text-slate-500">
              {c.can_edit ? t("No furniture yet: add furniture, then save the room to the collection.") : t("No furniture yet.")}
            </div>
          )
        ) : (
          <ImageCarousel fill images={photos} alt={c.name} className="aspect-4/3 rounded-3xl bg-[#eceef2] ring-0 lg:aspect-auto" />
        )}
        {/* The choice of view and sharing sit on the picture, as on a model's page. */}
        <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex items-start justify-between gap-2 sm:inset-x-4 sm:top-4">
          {photos.length > 0 ? (
            <div className="pointer-events-auto flex gap-1 rounded-[14px] bg-white/95 p-1 shadow-sm" role="tablist" aria-label={t("View")}>
              <button type="button" role="tab" aria-selected={view !== "3d"} onClick={() => setShown(0)} className={`${OVER_TAB(view !== "3d")} cursor-pointer`}>
                <Images className="size-[18px] shrink-0" aria-hidden /> {t("Photos · {n}", { n: photos.length })}
              </button>
              <button type="button" role="tab" aria-selected={view === "3d"} onClick={() => setShown("3d")} className={`${OVER_TAB(view === "3d")} cursor-pointer`}>
                <Box className="size-[18px] shrink-0" aria-hidden /> {t("3D room")}
              </button>
            </div>
          ) : <span />}

        </div>
      </div>
      {/* The owner's photos of the room: add, pick the cover, remove. */}
      {c.can_edit && (
        <div className="border-t border-gray-200/70 pt-3">
          <RoomPhotos collection={c} onChange={(next) => setC({ ...c, ...next })} onOpen={(i) => setShown(i)} />
        </div>
      )}
    </div>
  );

  const inventory = (
    <section className="flex h-full flex-col gap-3 rounded-[22px] border border-[#e8eaee] bg-white p-6">
      <h2 className="text-[22px] font-bold text-[#111827]">{t("Furniture in this room")}</h2>
      {picked && (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <span className="font-semibold">{picked.title}</span> · {cm(picked.width_m)} × {cm(picked.depth_m)} × {cm(picked.height_m)} {t("cm")}
        </p>
      )}
      <ul className="space-y-1">
        {c.inventory.map((r) => (
          <li key={r.instances[0]}>
            <button type="button" onClick={() => { setSelected(r.instances[0]); setShown("3d"); viewer.current?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); }}
              className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-xl px-2 py-2 text-start hover:bg-slate-50">
              <span className="min-w-0">
                <span className="block truncate text-[15px] font-semibold text-brand-navy">{r.title}</span>
                <span className="block text-sm text-slate-500">{cm(r.width_m)} × {cm(r.depth_m)} × {cm(r.height_m)} {t("cm")}{r.measurement === "estimated" ? ` · ${t("estimated size")}` : ""}</span>
              </span>
              <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-0.5 text-sm font-semibold text-slate-700">× {r.quantity}</span>
            </button>
          </li>
        ))}
        {!c.inventory.length && !rugs.length && <li className="text-sm text-slate-400">{t("No furniture yet.")}</li>}
      </ul>
      {rugs.length > 0 && (
        <>
          <h3 className="mt-2 text-base font-bold text-[#111827]">{t("Carpets")}</h3>
          <ul className="space-y-1">
            {rugs.map((rug) => (
              <li key={rug.id} className="flex items-center gap-3 rounded-xl px-2 py-2">
                {rug.image_url && <img src={rug.image_url} alt="" className="size-10 shrink-0 rounded-lg object-cover ring-1 ring-slate-200" />}
                <span className="min-w-0">
                  <span className="block truncate text-[15px] font-semibold text-brand-navy">{rug.name}</span>
                  <span className="block text-sm text-slate-500">{cm(rug.width)} × {cm(rug.length)} {t("cm")}</span>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );

  return (
    <>
      <Header />
      <main className="mx-auto w-full max-w-[1280px] px-4 pb-16 pt-6 sm:px-8">
        <Link href="/collections" className="group inline-flex items-center gap-1.5 text-sm font-medium text-gray-500 transition hover:text-brand-navy">
          <ArrowLeft className="size-4 transition-transform rtl:-scale-x-100" aria-hidden /> {t("Room collections")}
        </Link>
        {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{t(error)}</p>}
        {notice && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{notice}</p>}
        {open && (
          <Link href={`/collections/${id}/build?job=${open.id}`} className="mt-3 block rounded-lg bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900 hover:underline">
            {t(open.status === "review" ? "Furniture found in your photo is waiting for your review →" : "Furniture is being made from your photo: see its progress →")}
          </Link>
        )}
        <Layout
          media={media}
          tag={typeLabel}
          tagPlace={c.status === "draft" ? t("Draft") : undefined}
          title={c.name}
          price={null}
          facts={[
            ["Room size", room.width && room.depth ? `${room.width} × ${room.depth} ${t("m")}` : t("Not set")],
            ["Pieces", String(pieces)],
            ["Room height", room.height ? `${room.height} ${t("m")}` : t("Not set")],
            ["Room type", typeLabel],
          ]}
          note={t("Customising copies this room into your designs: change each piece's size, wood and fabric, move them, then request offers. The collection itself stays as it is.")}
          primary={
            <div className="flex flex-col gap-2">
              <button type="button" onClick={() => void customise()} disabled={busy !== null || !items.length}
                className="inline-flex h-14 cursor-pointer items-center justify-center gap-2 rounded-2xl bg-brand-amber text-base font-semibold text-brand-navy transition hover:bg-[#e8952a] disabled:cursor-not-allowed disabled:opacity-50">
                {busy === "customise" ? <Loader2 className="size-5 animate-spin" /> : <Sofa className="size-5" aria-hidden />}{t(c.my_copy ? "Continue editing my room" : "Customise room")}
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button type="button" className={secondary}
                  onClick={() => setNotice(c.my_copy
                    // The customer's own arrangement (their saved copy), never the original's.
                    ? t("Open your room in the Sha2ty app on an Android phone: My designs → {name} → View entire room in AR.", { name: c.name })
                    : t("Open this collection in the Sha2ty app on an Android phone: Room collections → {name} → View entire room in AR.", { name: c.name }))}>
                  <Smartphone className="size-4" aria-hidden />{t("View in AR")}
                </button>
                {c.can_edit && c.plan_id && (
                  <Link href={`/plan?plan=${c.plan_id}&collection=${c.id}`} className={secondary}><Pencil className="size-4" aria-hidden />{t("Edit room")}</Link>
                )}
                {c.can_edit && (
                  <button type="button" onClick={() => setAdding(true)} className={secondary}><Camera className="size-4" aria-hidden />{t("Add furniture")}</button>
                )}
                {c.can_edit && (
                  <button type="button" onClick={() => setEditing(true)} className={secondary}><FilePenLine className="size-4" aria-hidden />{t("Edit details")}</button>
                )}
                {c.can_edit && (
                  <button type="button" onClick={() => void publish()} disabled={busy !== null} className={secondary}>
                    {busy === "publish" ? <Loader2 className="size-4 animate-spin" /> : <Globe2 className="size-4" aria-hidden />}{t(c.status === "published" ? "Unpublish" : "Publish")}
                  </button>
                )}
              </div>
            </div>
          }
          reviews={inventory}
        >
          {c.description ? <p className="whitespace-pre-line">{c.description}</p> : <p className="text-sm text-slate-400">{t("No description.")}</p>}
        </Layout>
      </main>
      {adding && <AddFurniture collection={{ id: c.id, plan_id: c.plan_id }} onClose={() => setAdding(false)} />}
      {editing && <EditDetails collection={c} onClose={() => setEditing(false)} onSaved={(next) => { setC({ ...c, ...next }); setEditing(false); }} />}
    </>
  );
}

const field = "w-full rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none focus:border-brand-amber focus:ring-2 focus:ring-brand-amber/20";

/** The owner's name, room type and description. The room itself (walls, furniture) is edited in the planner. */
function EditDetails({ collection, onClose, onSaved }: { collection: CollectionDetail; onClose: () => void; onSaved: (next: Partial<CollectionDetail>) => void }) {
  const t = useT();
  const [name, setName] = useState(collection.name);
  const [type, setType] = useState(collection.room_type);
  const [description, setDescription] = useState(collection.description ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const saved = await updateCollection(collection.id, { name: name.trim(), room_type: type, description });
      onSaved({ name: saved.name, room_type: saved.room_type, description: saved.description });
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  };
  return (
    <div role="dialog" aria-modal="true" aria-label={t("Edit details")} className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-0 sm:items-center sm:p-4">
      <div className="w-full max-w-lg space-y-3 rounded-t-2xl bg-white p-5 text-sm shadow-xl sm:rounded-2xl">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-brand-navy">{t("Edit details")}</h2>
          <button type="button" onClick={onClose} aria-label={t("Close")} className="cursor-pointer rounded-full p-1 text-slate-500 hover:bg-slate-100"><X className="size-5" /></button>
        </div>
        <label className="block space-y-1">
          <span className="text-xs text-slate-500">{t("Name")}</span>
          <input dir="auto" value={name} onChange={(e) => setName(e.target.value)} maxLength={200} className={`${field} h-10`} autoFocus />
        </label>
        <label className="block space-y-1">
          <span className="text-xs text-slate-500">{t("Room type")}</span>
          <select value={type} onChange={(e) => setType(e.target.value)} className={`${field} h-10`}>
            {ROOM_TYPES.map((rt) => <option key={rt} value={rt}>{t(ROOM_TYPE_LABEL[rt])}</option>)}
          </select>
        </label>
        <label className="block space-y-1">
          <span className="text-xs text-slate-500">{t("Description")}</span>
          <textarea dir="auto" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={4000} rows={5} className={`${field} py-2`} />
        </label>
        {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-red-700">{t(error)}</p>}
        <button type="button" disabled={busy || !name.trim()} onClick={() => void save()}
          className="inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-brand-navy font-semibold text-white disabled:opacity-50">
          {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}{t("Save")}
        </button>
      </div>
    </div>
  );
}
