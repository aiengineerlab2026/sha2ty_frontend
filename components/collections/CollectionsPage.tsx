"use client";

/** Room Collections (أطقم الغرف): published furnished rooms by room type, the signed-in user's own collections, and
 * Add Room Collection (a name, a room type and the room's size; furniture is then added in the planner). */

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Eye, LayoutGrid, Loader2, Plus } from "lucide-react";
import { CARD_ICON, ManageRoom } from "./ManageRoom";
import { AddFurniture } from "./AddFurniture";
import { Header } from "@/components/shatably/Header";
import { useT } from "@/lib/i18n";
import { authSession, isAdmin, openStudio } from "@/lib/auth/client";
import { takeAddLink } from "@/lib/collections/addRoom";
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
    let live = true;
    void isAdmin().then((yes) => live && setAdmin(yes));
    void authSession().then(({ data }) => {
      if (!live) return;
      setSignedIn(Boolean(data.session));
      if (data.session) myCollections().then((list) => live && setMine(list), () => undefined);
    });
    return () => { live = false; };
  }, []);
  // The page is kept, hidden, when another one opens (cacheComponents): its dialog is closed then, so coming back
  // never shows it again.
  useLayoutEffect(() => () => setAdding(false), []);

  const asked = useSearchParams().get("add") === "1";
  // A room belongs to an account: an admin signed in only to the console works as the Sha2ty catalogue account, whose
  // session is opened here (sending them to /login would end the admin session). One request at a time.
  const opening = useRef<Promise<boolean> | null>(null);
  const studio = () => (opening.current ??= openStudio().then(async (ok) => {
    if (ok) {
      setSignedIn(true);
      setMine(await myCollections().catch(() => []));
    } else setError("Could not open the Sha2ty catalogue.");
    return ok;
  }).finally(() => { opening.current = null; }));
  const startAdding = async () => {
    if (signedIn) return setAdding(true);
    if (!admin) return router.push("/login?next=/collections");
    if (await studio()) setAdding(true);
  };
  // The header's Add room link (?add=1) opens the dialog once the session is known, and leaves the address at once (in
  // place: no navigation, and Back never finds it again).
  const taken = useRef(false);
  useEffect(() => {
    if (!takeAddLink(taken, { asked, admin, signedIn })) return;
    window.history.replaceState(null, "", "/collections");
    void Promise.resolve().then(startAdding); // after this render, not inside the effect
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked, admin, signedIn]);
  // The rooms such an admin made are that account's: its session fills "My room collections". Once only: a refusal
  // leaves the page as it is, with the error.
  const tried = useRef(false);
  useEffect(() => {
    if (!admin || signedIn !== false || asked || tried.current) return;
    tried.current = true;
    void studio();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [admin, signedIn, asked]);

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
