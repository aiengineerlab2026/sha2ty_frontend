"use client";

/** Room Collections (أطقم الغرف): published furnished rooms by room type, the signed-in user's own collections, and
 * Add Room Collection (a name, a room type and the room's size; furniture is then added in the planner). */

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Eye, LayoutGrid, Loader2, Plus } from "lucide-react";
import { CARD_ICON, ManageRoom } from "./ManageRoom";
import { AddFurniture } from "./AddFurniture";
import { ADD_ROOM, Header } from "@/components/shatably/Header";
import { useT } from "@/lib/i18n";
import { authSession } from "@/lib/auth/client";
import { apiFetch } from "@/lib/api";
import { ROOM_TYPES, ROOM_TYPE_LABEL, myCollections, publicCollections, type Collection, type RoomType } from "@/lib/collections/api";

export function CollectionsPage() {
  const t = useT();
  const router = useRouter();
  const [type, setType] = useState<RoomType | null>(null);
  const [shown, setShown] = useState<Collection[] | null>(null);
  const [mine, setMine] = useState<Collection[]>([]);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  // Only admins add room collections (the backend refuses anyone else).
  const [admin, setAdmin] = useState(false);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    publicCollections(type ?? undefined).then((list) => live && setShown(list), (e: Error) => live && (setShown([]), setError(e.message)));
    return () => { live = false; };
  }, [type]);
  useEffect(() => {
    void apiFetch("/api/auth/admin-me").then((r) => (r.ok ? r.json() : null)).then((body) => setAdmin(Boolean(body?.admin))).catch(() => setAdmin(false));
  }, []);
  useEffect(() => {
    void authSession().then(({ data }) => {
      setSignedIn(Boolean(data.session));
      if (!data.session) return;
      setSignedIn(true);
      myCollections().then(setMine, () => undefined);
    });
  }, []);

  const addParam = useSearchParams().get("add") === "1";
  // A room belongs to an account: an admin signed in only to the console adds it as the Sha2ty catalogue account (a
  // full load, so every page reads that session). Sending them to /login would end the admin session.
  const startAdding = async () => {
    if (signedIn) return setAdding(true);
    if (!admin) return router.push("/login?next=/collections");
    const res = await apiFetch("/api/auth/admin-studio", { method: "POST" }).catch(() => null);
    if (res?.ok) window.location.assign(ADD_ROOM);
    else setError("Could not open the Sha2ty catalogue.");
  };
  // An admin signed in only to the console: the rooms they made belong to the Sha2ty catalogue account, so that
  // session is opened (as Add room does) and the page reloads with "My room collections" filled. Once only: a refusal
  // leaves the page as it is, with the error.
  useEffect(() => {
    if (!admin || signedIn !== false || addParam || sessionStorage.getItem("sha2ty.studioTried")) return;
    sessionStorage.setItem("sha2ty.studioTried", "1"); // one try per tab: never a reload loop
    void apiFetch("/api/auth/admin-studio", { method: "POST" })
      .then((res) => (res.ok ? window.location.reload() : setError("Could not open the Sha2ty catalogue.")))
      .catch(() => setError("Could not open the Sha2ty catalogue."));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [admin, signedIn]);
  // The header's Add room link (?add=1) opens the dialog once the session is known.
  useEffect(() => {
    if (!addParam || !admin || signedIn === null) return;
    router.replace("/collections");
    void Promise.resolve().then(startAdding); // after this render, not inside the effect
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addParam, admin, signedIn]);

  const removed = admin ? (id: string) => {
    setMine((list) => list.filter((x) => x.id !== id));
    setShown((list) => list?.filter((x) => x.id !== id) ?? list);
  } : undefined;

  return (
    <>
      <Header />
      <main className="mx-auto max-w-7xl px-4 pb-16 pt-8 sm:px-6 lg:pt-10">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-brand-navy">{t("Room collections")}</h1>
            <p className="mt-1 text-sm text-slate-500">{t("Complete furnished rooms: every piece customisable on its own.")}</p>
          </div>
          {admin && (
            <button type="button" onClick={() => void startAdding()}
              className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-xl bg-brand-amber px-4 text-sm font-semibold text-brand-navy hover:bg-[#e8952a]">
              <Plus className="size-4" aria-hidden />{t("Add room collection")}
            </button>
          )}
        </div>
        <div className="mt-6 flex flex-wrap gap-2" role="tablist">
          {[null, ...ROOM_TYPES].map((rt) => (
            <button key={rt ?? "all"} type="button" role="tab" aria-selected={type === rt} onClick={() => setType(rt)}
              className={`h-9 rounded-full px-4 text-sm font-semibold transition ${type === rt ? "bg-brand-navy text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:ring-slate-300"}`}>
              {t(rt ? ROOM_TYPE_LABEL[rt] : "All rooms")}
            </button>
          ))}
        </div>
        {error && <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{t(error)}</p>}
        {!shown ? <Loader2 className="mx-auto mt-16 size-6 animate-spin text-slate-400" /> : (
          <Grid list={shown && shown.filter((c) => !mine.some((m) => m.id === c.id))} empty={mine.length ? "" : t("No room collections here yet.")} editable={new Set(mine.map((c) => c.id))} onRemoved={removed} />
        )}
        {mine.length > 0 && (
          <section className="mt-12">
            <h2 className="text-lg font-bold text-brand-navy">{t("My room collections")}</h2>
            <Grid list={mine} empty="" editable={new Set(mine.map((c) => c.id))} onRemoved={removed} />
          </section>
        )}
      </main>
      {adding && <AddFurniture collection={null} onClose={() => setAdding(false)} />}
    </>
  );
}

/** `editable`: the user's own collections (an admin's, made as the Sha2ty account): a click opens the room in the
 * planner to edit, the eye its page (photos, publishing). Others open the room's page, where it is customised.
 * `onRemoved`: given to admins, who get Edit and Remove on every room. */
function Grid({ list, empty, editable, onRemoved }: { list: Collection[]; empty: string; editable?: Set<string>; onRemoved?: (id: string) => void }) {
  const t = useT();
  const editor = (c: Collection) => (editable?.has(c.id) && c.plan_id ? `/plan?plan=${c.plan_id}&collection=${c.id}` : null);
  if (!list.length) return empty ? <p className="mt-10 text-center text-sm text-slate-500">{empty}</p> : null;
  return (
    <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {list.map((c) => (
        <div key={c.id} className="relative grid">
        {onRemoved && (
          <ManageRoom room={c} onRemoved={() => onRemoved(c.id)}>
            {editor(c) && <Link href={`/collections/${c.id}`} aria-label={t("View collection")} title={t("View collection")} className={CARD_ICON}><Eye className="size-4" aria-hidden /></Link>}
          </ManageRoom>
        )}
        <Link href={editor(c) ?? `/collections/${c.id}`} className="group overflow-hidden rounded-2xl bg-white ring-1 ring-slate-200 transition hover:shadow-md">
          <div className="flex aspect-[4/3] items-center justify-center bg-slate-100">
            {c.thumbnail_url ? <img src={c.thumbnail_url} alt="" className="size-full object-cover" /> : <LayoutGrid className="size-10 text-slate-300" aria-hidden />}
          </div>
          <div className="p-4">
            <p className="font-semibold text-brand-navy">{c.name}</p>
            <p className="mt-1 text-xs text-slate-500">
              {t(ROOM_TYPE_LABEL[c.room_type as RoomType] ?? "Other rooms")}
              {c.room?.width && c.room?.depth ? ` · ${c.room.width} × ${c.room.depth} ${t("m")}` : ""}
              {c.status === "draft" ? ` · ${t("Draft")}` : ""}
            </p>
          </div>
        </Link>
        </div>
      ))}
    </div>
  );
}
