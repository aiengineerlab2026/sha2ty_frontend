"use client";

import { VendorRequestsPanel } from "@/components/tasks/VendorRequestsPanel";
import { CARPETS_ENABLED } from "@/lib/features";
import { apiFetch } from "@/lib/api";
import { authSession } from "@/lib/auth/client";
import { useT } from "@/lib/i18n";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Eye,
  LayoutGrid,
  ChevronLeft,
  ChevronRight,
  Plus,
  Ruler,
  Sofa,
  Settings,
  Trash2,
} from "lucide-react";
import { customisedModels, deleteDesign } from "@/lib/designs/api";
import { DesignThumb } from "@/components/designs/DesignThumb";
import { ROOM_TYPE_LABEL, publicCollections, type Collection, type RoomType } from "@/lib/collections/api";
import { Header } from "@/components/shatably/Header";
import { CategorySidebar, ModelTile, PathsHero } from "./HomePaths";
import { ManageRoom } from "@/components/collections/ManageRoom";
import { ManageModel } from "./ManageModel";
import { ModelsBrowser, Pagination } from "./ModelsBrowser";
import { fetchCatalog } from "@/lib/plan/api";
import { furnitureType, shopperReady } from "@/lib/plan/categories";
import { formatPrice } from "@/lib/plan/pricing";
import type { CatalogModel } from "@/lib/plan/types";
import { supabase, supabaseConfigured } from "@/lib/supabase/client";
import type {
  Carpet,
  VendorProfile,
  WindowItem,
} from "@/lib/vendor/types";
import type { CatalogKind } from "./CatalogDetail";
import { sizeLabel } from "@/lib/plan/modelNormalization";

const PAGE_TITLE: Record<CatalogKind, [string, string]> = {
  models: ["Models", "Furniture ready to place in a plan"],
  paints: ["Paints", "Wall and floor finishes"],
  carpets: ["Carpets", "Laid flat at their real size"],
  windows: ["Windows", "Placed on any wall at their real size"],
};

/**
 * Landing / dashboard: welcome banner with quick metrics, then the catalogue as one carousel per asset kind.
 * With `only` (the /catalog/[kind] pages): just that kind, as a full grid.
 */
export function HomePage({ only }: { only?: CatalogKind } = {}) {
  const t = useT();
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [vendor, setVendor] = useState<VendorProfile | null>(null);
  const [admin, setAdmin] = useState(false);
  // Who is signed in, for the welcome: the studio name for vendors, else the name given at sign-up (or the email).
  const [userName, setUserName] = useState<string | null>(null);
  const [ownModels, setOwnModels] = useState<number | null>(null);
  const [models, setModels] = useState<CatalogModel[]>([]);
  const [carpets, setCarpets] = useState<Carpet[]>([]);
  const [windows, setWindows] = useState<WindowItem[]>([]);
  const [rooms, setRooms] = useState<Collection[]>([]);
  const [loaded, setLoaded] = useState(false); // catalogue fetched: until then rows show placeholders, not "none yet"

  useEffect(() => {
    void apiFetch("/api/auth/admin-me").then((r) => r.json()).then((body) => setAdmin(Boolean(body?.admin))).catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!supabaseConfigured()) return;
    // Home shows furniture (paints have no catalogue page). Carpets and windows load on their own /catalog page.
    let live = true;
    // Loaded once every query of this page has answered, so no row says "none yet" early.
    let pending = (only && only !== "models" ? 1 : 0) + (!only || only === "models" ? 2 : 0);
    const finish = () => live && --pending <= 0 && setLoaded(true);
    if (!only || only === "models") {
      void fetchCatalog("", 0, false)
        .then((catalog) => live && setModels(catalog.companies.flatMap((c) => c.models)))
        .catch(() => live && setModels([]))
        .finally(finish);
      // Furnished rooms (published room collections) are listed with the models.
      void publicCollections()
        .then((list) => live && setRooms(list), () => live && setRooms([]))
        .finally(finish);
    }
    if (only && only !== "models") {
      void supabase()
        .from(only)
        .select("*")
        .order("name")
        // A Supabase query is only "then-able" (no .finally): finish on both outcomes.
        .then(({ data }) => {
          if (live) {
            if (only === "carpets") setCarpets((data ?? []) as Carpet[]);
            if (only === "windows") setWindows((data ?? []) as WindowItem[]);
          }
          finish();
        }, finish);
    }
    return () => {
      live = false;
    };
  }, [only]);


  useEffect(() => {
    if (!supabaseConfigured()) return;
    void authSession().then(async ({ data }) => {
      const user = data.session?.user;
      setSignedIn(Boolean(user));
      if (!user) return;
      const meta = user.user_metadata as { full_name?: string; name?: string } | undefined;
      setUserName(meta?.full_name?.trim() || meta?.name?.trim() || user.email?.split("@")[0] || "");
      const [profile, own] = await Promise.all([
        supabase().from("vendors").select("*").eq("id", user.id).maybeSingle(),
        supabase()
          .from("models")
          .select("id", { count: "exact", head: true })
          .eq("vendor_id", user.id),
      ]);
      setVendor(profile.data);
      setOwnModels(own.count ?? 0);
    });
  }, []);

  // The home page is the furniture; carpets and windows each have their own page (/catalog/<kind>).
  const show = (kind: CatalogKind) => (only ? only === kind : kind === "models");
  const grid = Boolean(only);
  // One carousel per model type that has models (all empty: a single "Models" row says so).
  // Shoppers see ready listings only (vendors see everything, their own drafts included), narrowed by the search
  // box and the type chips on the models page.
  const [type, setType] = useState<string | null>(null);
  // Shoppers see ready listings only (vendors see everything, their own drafts included).
  const ready = models.filter((m) => vendor || shopperReady(m));
  const listed = ready.filter((m) => !type || furnitureType(m) === type);
  // Pages instead of a sliding row: 6 pieces on home (two rows of three), 12 on the models page; a new filter starts at page 1.
  const perPage = 6;
  const signature = type ?? "";
  const [paging, setPaging] = useState({ signature, page: 0 });
  const pages = Math.max(1, Math.ceil(listed.length / perPage));
  const page = paging.signature === signature ? Math.min(paging.page, pages - 1) : 0;
  const pageItems = listed.slice(page * perPage, (page + 1) * perPage);
  const goTo = (n: number) => {
    setPaging({ signature, page: n });
    document.getElementById("models")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const changed = (id: string) => (next: CatalogModel | null) => setModels((list) => list.flatMap((m) => (m.id !== id ? [m] : next ? [next] : [])));
  const manage = admin || vendor ? (m: CatalogModel) => <ManageModel model={m} me={vendor?.id ?? null} admin={admin} onChange={changed(m.id)} /> : undefined;
  const metrics: [string, number | null, string][] = [
    ["Your models", ownModels, "/vendor"],
    ["Catalogue models", models.length, "#models"],
  ];

  return (
    <div className="min-h-full bg-slate-50">
      <Header vendor={vendor} />
      <main className="mx-auto max-w-7xl space-y-10 px-4 py-8 sm:px-6">
        {only === "models" ? (
          <ModelsBrowser models={ready} loaded={loaded} signedIn={signedIn} manage={manage} />
        ) : only ? (
          <div>
            <h1 className="text-3xl font-semibold tracking-tight text-brand-navy">
              {t(PAGE_TITLE[only][0])}
            </h1>
            <p className="mt-1 text-slate-500">{t(PAGE_TITLE[only][1])}</p>
          </div>
        ) : signedIn !== true ? (
          // Signed out (or still checking): the public banner; the dark account panel is only for a signed-in user.
          signedIn === false && <PathsHero pieces={ready} />
        ) : (
          <section className="overflow-hidden rounded-3xl bg-brand-navy text-white shadow-lg">
            <div className="flex flex-col gap-6 px-6 py-7 sm:px-8 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex items-center gap-4">
                {vendor?.logo_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={vendor.logo_url}
                    alt=""
                    className="size-14 rounded-2xl bg-white object-contain p-1"
                  />
                ) : (
                  <span className="flex size-14 items-center justify-center rounded-2xl bg-white/10 text-xl font-semibold">
                    {(vendor?.name || userName || "·").slice(0, 1).toUpperCase()}
                  </span>
                )}
                <div>
                  <p className="text-sm text-slate-300">{t("Welcome back,")}</p>
                  <h1 className="text-2xl font-semibold tracking-tight">
                    {vendor?.name || userName || "…"}
                  </h1>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Link
                  href="/catalog/models"
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-brand-amber px-4 text-sm font-semibold text-brand-navy shadow-sm hover:bg-[#e8952a]"
                >
                  <Sofa className="size-4" aria-hidden />{" "}
                  {t("Start designing")}
                </Link>
                {vendor ? (
                  <>
                    <Link
                      href="/vendor/new"
                      className="inline-flex h-10 items-center gap-2 rounded-xl bg-white/10 px-4 text-sm font-medium hover:bg-white/15"
                    >
                      <Plus className="size-4" aria-hidden /> {t("Add model")}
                    </Link>
                    <Link
                      href="/vendor/settings"
                      aria-label={t("Settings")}
                      className="inline-flex size-10 items-center justify-center rounded-xl bg-white/10 hover:bg-white/15"
                    >
                      <Settings className="size-4" />
                    </Link>
                  </>
                ) : (
                  <>
                    {/* Customers add their own furniture too: a private model (supabase/user_models.sql), never listed. */}
                    <Link
                      href="/vendor/new"
                      className="inline-flex h-10 items-center gap-2 rounded-xl bg-white/10 px-4 text-sm font-medium hover:bg-white/15"
                    >
                      <Plus className="size-4" aria-hidden /> {t("Add my model")}
                    </Link>
                    <Link href="/tasks" className="inline-flex h-10 items-center gap-2 rounded-xl bg-white/10 px-4 text-sm font-medium hover:bg-white/15">
                      {t("My requests")}
                    </Link>
                  </>
                )}
              </div>
            </div>
            {vendor && <dl className="grid grid-cols-2 border-t border-white/10">
              {metrics.map(([label, value, href], i) => (
                <Link
                  key={label}
                  href={href}
                  className={`px-6 py-4 transition-colors hover:bg-white/5 sm:px-8 ${i ? "sm:border-s sm:border-white/10" : ""} ${i % 2 ? "border-s border-white/10" : ""}`}
                >
                  <dt className="text-xs text-slate-400">{t(label)}</dt>
                  <dd className="mt-1 text-2xl font-semibold tabular-nums">
                    {value ?? "–"}
                  </dd>
                </Link>
              ))}
            </dl>}
          </section>
        )}
        {!only && signedIn === true && !vendor && <PathsHero pieces={ready} />}

        {
          <>
            {!only && vendor && <div className="mt-6"><VendorRequestsPanel /></div>}
            {!only && signedIn && <MyCustomisedRow grid={grid} />}
            {!only && signedIn && <MyUploadedRow grid={grid} />}
            {!only && (
              // Browse: the kinds of furniture at the side, the pieces of the chosen kind beside them.
              <section id="models" aria-label={t("Models")} className="flex scroll-mt-20 flex-col gap-6 lg:flex-row lg:items-start">
                <CategorySidebar pieces={ready} type={type} onType={setType} />
                <div className="min-w-0 flex-1 space-y-5">
                  <div className="flex h-9 items-center justify-between">
                    <span className="text-[15px] text-slate-500">{t("{n} pieces", { n: listed.length })}</span>
                    <Link href="/catalog/models" className="flex items-center gap-1.5 text-[15px] font-medium text-[#111827] hover:underline">
                      {t("View all")} <ArrowLeft className="size-[18px] ltr:rotate-180" aria-hidden />
                    </Link>
                  </div>
                  {!loaded ? (
                    <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3" aria-busy="true">
                      {Array.from({ length: perPage }, (_, i) => <div key={i} className="aspect-[4/3.9] animate-pulse rounded-[18px] bg-slate-200/60" />)}
                    </div>
                  ) : listed.length ? (
                    <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">{pageItems.map((m) => <div key={m.id} className="relative grid">{manage?.(m)}<ModelTile model={m} /></div>)}</div>
                  ) : (
                    <p className="rounded-[18px] border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">{t("No ready models yet.")}</p>
                  )}
                  {loaded && pages > 1 && <Pagination page={page} pages={pages} onPage={goTo} />}
                </div>
              </section>
            )}
            {(!only || only === "models") && (
              <Carousel
                loading={!loaded}
                grid={false}
                title={t("Room collections")}
                subtitle={t("Complete furnished rooms: every piece customisable on its own.")}
                count={rooms.length}
                empty={t("No room collections here yet.")}
                href="/collections"
              >
                {rooms.map((room) => (
                  <div key={room.id} className="relative grid snap-start">
                  {admin && <ManageRoom room={room} onRemoved={() => setRooms((list) => list.filter((r) => r.id !== room.id))} />}
                  <Card
                    href={`/collections/${room.id}`}
                    price={null}
                    tag={t(ROOM_TYPE_LABEL[room.room_type as RoomType] ?? "Room collection")}
                    title={room.name}
                    meta={room.room?.width && room.room?.depth ? `${room.room.width} × ${room.room.depth} m` : "—"}
                  >
                    {room.thumbnail_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={room.thumbnail_url} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
                    ) : (
                      <div className="flex size-full items-center justify-center"><LayoutGrid className="size-10 text-slate-300" aria-hidden /></div>
                    )}
                  </Card>
                  </div>
                ))}
              </Carousel>
            )}
            {CARPETS_ENABLED && show("carpets") && (
              <Carousel
                loading={!loaded}
                grid={grid}
                title={t("Carpets")}
                subtitle={t("Laid flat at their real size")}
                count={carpets.length}
                empty={t("No carpets yet.")}
              >
                {carpets.map((c) => (
                  <Card
                    key={c.id}
                    href={`/catalog/carpets/${c.id}`}
                    price={
                      c.price == null
                        ? null
                        : formatPrice(Number(c.price), c.price_unit ?? "item")
                    }
                    tag={t("Carpet")}
                    title={c.name}
                    meta={`${Number(c.width_m).toFixed(2)} × ${Number(c.length_m).toFixed(2)} m`}
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={c.image_url}
                      alt=""
                      loading="lazy"
                      decoding="async"
                      className="size-full object-cover"
                    />
                  </Card>
                ))}
              </Carousel>
            )}
            {show("windows") && (
              <Carousel
                loading={!loaded}
                grid={grid}
                title={t("Windows")}
                subtitle={t("Placed on any wall at their real size")}
                count={windows.length}
                empty={t("No windows yet.")}
              >
                {windows.map((w) => (
                  <Card
                    key={w.id}
                    href={`/catalog/windows/${w.id}`}
                    price={
                      w.price == null
                        ? null
                        : formatPrice(Number(w.price), w.price_unit ?? "item")
                    }
                    tag={t("Window")}
                    title={w.name}
                    meta={`${Number(w.width_m).toFixed(2)} × ${Number(w.height_m).toFixed(2)} m`}
                  >
                    {/* Cut-out images: checkerboard so transparent glass reads. */}
                    <div className="size-full bg-[conic-gradient(#f1f5f9_90deg,#fff_0_180deg,#f1f5f9_0_270deg,#fff_0)] bg-size-[16px_16px]">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={w.image_url}
                        alt=""
                        loading="lazy"
                        decoding="async"
                        className="size-full object-contain p-2"
                      />
                    </div>
                  </Card>
                ))}
              </Carousel>
            )}
          </>
        }
      </main>
    </div>
  );
}

/**
 * Native scroll-snap row (swipe works on touch). Prev / next arrows flank it and disable at either end;
 * edges fade only on the side that has more to scroll.
 */
function Carousel({
  id,
  href,
  title,
  subtitle,
  count,
  empty,
  grid = false,
  loading = false,
  compact = false,
  header,
  children,
}: {
  id?: string;
  /** In place of the title and subtitle (the title stays the section's accessible name). */
  header?: ReactNode;
  /** Swatch cards (paints, fabrics): more per row. */
  compact?: boolean;
  /** "View all": the section's own catalogue page. */
  href?: string;
  title: string;
  subtitle: string;
  count: number;
  empty: string;
  grid?: boolean;
  loading?: boolean;
  children: ReactNode;
}) {
  const t = useT();
  const track = useRef<HTMLDivElement>(null);
  const prev = useRef<HTMLButtonElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const controls = useRef<HTMLDivElement>(null);
  // Arrow state is written on the DOM. A React update here would repaint every card on each scroll tick.
  useEffect(() => {
    const el = track.current;
    if (!el || grid) return;
    let frame = 0;
    const apply = () => {
      frame = 0;
      const x = Math.abs(el.scrollLeft);
      const atStart = x <= 2;
      const atEnd = x + el.clientWidth >= el.scrollWidth - 2;
      if (prev.current) prev.current.disabled = atStart;
      if (next.current) next.current.disabled = atEnd;
      if (controls.current) controls.current.style.display = atStart && atEnd ? "none" : "flex";
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(apply);
    };
    apply();
    el.addEventListener("scroll", onScroll, { passive: true });
    const observer = new ResizeObserver(onScroll);
    observer.observe(el);
    return () => {
      el.removeEventListener("scroll", onScroll);
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [count, grid, loading]);
  const page = (dir: 1 | -1) => {
    const el = track.current;
    if (!el) return;
    const rtl = getComputedStyle(el).direction === "rtl" ? -1 : 1;
    // One page: the visible cards plus the gap after them (the track's 4px side padding is not part of a page).
    el.scrollBy({ left: rtl * dir * (el.clientWidth + 8), behavior: "smooth" });
  };

  return (
    <section id={id} aria-label={title} className="scroll-mt-20 [content-visibility:auto] [contain-intrinsic-size:auto_22rem]">
      {/* Header row: title, count and subtitle at the start; "View all" and the arrows grouped at the end, centred on it. */}
      <div className="mb-4 flex items-center justify-between gap-4 border-b border-[#EEF0F3] pb-3">
        {header ? <div className="min-w-0 flex-1">{header}</div> : <div className="min-w-0">
          <h2 className="flex items-center gap-2 whitespace-nowrap text-xl font-bold tracking-tight text-[#111827] max-sm:text-lg">
            {title}
            {!loading && (
              <span className="rounded-full border border-[#E5E7EB] bg-white px-2 py-0.5 text-[11px] font-semibold tabular-nums text-slate-500">
                {count}
              </span>
            )}
          </h2>
          <p className="mt-0.5 truncate text-sm text-slate-500">{subtitle}</p>
        </div>}
        <div className="flex shrink-0 items-center gap-2">
          {href && count > 0 && (
            <Link href={href} className="group/all inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-full px-3 text-sm max-sm:px-2 font-semibold text-brand-navy transition hover:bg-brand-amber-soft hover:text-amber-800">
              {t("View all")}
              <ArrowLeft className="size-4 transition-transform group-hover/all:-translate-x-0.5 ltr:rotate-180 ltr:group-hover/all:translate-x-0.5" aria-hidden />
            </Link>
          )}
          {!grid && !loading && count > 0 && (
            <div ref={controls} className="flex items-center gap-0.5 rounded-full border border-[#E5E7EB] bg-white p-0.5 shadow-[0_1px_2px_rgba(27,34,48,0.05)]">
              <PageButton buttonRef={prev} dir={-1} title={title} onClick={() => page(-1)} />
              <span className="h-5 w-px bg-[#E5E7EB]" aria-hidden />
              <PageButton buttonRef={next} dir={1} title={title} onClick={() => page(1)} />
            </div>
          )}
        </div>
      </div>
      {loading ? (
        <div className="flex gap-4 overflow-hidden pb-5 pt-2 *:shrink-0 *:w-[calc((100%-1rem)/2)] md:*:w-[calc((100%-2rem)/3)] lg:*:w-[calc((100%-3rem)/4)] 2xl:*:w-[calc((100%-4rem)/5)]" aria-busy="true">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="animate-pulse overflow-hidden rounded-2xl border border-gray-200/80 bg-white">
              <div className="aspect-4/3 bg-[#F7F8FA]" />
              <div className="space-y-2 p-3.5">
                <div className="h-3 w-1/3 rounded bg-slate-100" />
                <div className="h-4 w-2/3 rounded bg-slate-100" />
                <div className="h-3 w-1/2 rounded bg-slate-100" />
              </div>
            </div>
          ))}
        </div>
      ) : count === 0 ? (
        <p className="rounded-2xl border border-dashed border-slate-300 bg-white px-4 py-8 text-center text-sm text-slate-500">{empty}</p>
      ) : grid ? (
        <div className={`grid gap-4 pb-5 pt-2 ${compact ? "grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6" : "grid-cols-2 md:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5"}`}>{children}</div>
      ) : (
        // Every card is sized so a whole number fit the row (gap-4 = 1rem), and each snaps to the start: the visible
        // cards are always whole, never cut at either edge; the arrows move exactly one page.
        <div
          ref={track}
          className={`-mx-1 flex snap-x snap-mandatory scroll-px-1 gap-4 overflow-x-auto px-1 pb-5 pt-2 [scrollbar-width:none] *:shrink-0 [&::-webkit-scrollbar]:hidden ${
            compact
              ? "*:w-[calc((100%-1rem)/2)] sm:*:w-[calc((100%-2rem)/3)] md:*:w-[calc((100%-3rem)/4)] lg:*:w-[calc((100%-4rem)/5)] xl:*:w-[calc((100%-5rem)/6)]"
              : "*:w-[calc((100%-1rem)/2)] md:*:w-[calc((100%-2rem)/3)] lg:*:w-[calc((100%-3rem)/4)] 2xl:*:w-[calc((100%-4rem)/5)]"
          }`}
        >
          {children}
        </div>
      )}
    </section>
  );
}

function PageButton({
  buttonRef,
  dir,
  title,
  onClick,
}: {
  buttonRef?: Ref<HTMLButtonElement>;
  dir: 1 | -1;
  title: string;
  onClick: () => void;
}) {
  const t = useT();
  return (
    <button
      ref={buttonRef}
      type="button"
      aria-label={t(dir < 0 ? "Previous: {title}" : "Next: {title}", { title })}
      onClick={onClick}
      className="flex size-8 items-center justify-center rounded-full text-slate-700 transition duration-150 hover:bg-brand-navy hover:text-white active:scale-95 disabled:pointer-events-none disabled:opacity-30"
    >
      {dir < 0 ? (
        <ChevronLeft className="rtl:-scale-x-100 size-4" />
      ) : (
        <ChevronRight className="rtl:-scale-x-100 size-4" />
      )}
    </button>
  );
}

type UploadedModel = { id: string; title: string; width_m: number | null; height_m: number | null; depth_m: number | null; thumbnail_url?: string | null; source_image_url: string | null };

/** The signed-in customer's own models (made from their photos in the app, supabase/user_models.sql): private, so only
 * they see this row. A card opens it in the design editor: sizes, parts, materials and "Have it made" (open to all vendors). */
function MyUploadedRow({ grid }: { grid: boolean }) {
  const t = useT();
  const [rows, setRows] = useState<UploadedModel[] | null>(null);
  // Its customisation is the same model: the card shows the latest saved picture of its design.
  const [pictures, setPictures] = useState<Map<string, string>>(() => new Map());
  useEffect(() => {
    customisedModels().then(
      (list) => setPictures(new Map(list.flatMap((d) => { const item = d.current?.data.item; const image = d.current?.thumbnail_url || d.thumbnail_url; return item?.source.source_type === "user" && image ? [[item.source.model_id, image] as const] : []; }))),
      () => undefined,
    );
    if (!supabaseConfigured()) return;
    void supabase()
      .from("user_models")
      .select("*") // all columns: thumbnail_url only exists once user_models.sql has been rerun
      .eq("status", "ready")
      .not("glb_url", "is", null)
      .order("created_at", { ascending: false })
      .then(({ data }) => setRows((data ?? []) as UploadedModel[])); // before user_models.sql: none
  }, []);
  if (!rows?.length) return null;
  return (
    <Carousel loading={false} grid={grid} title={t("My uploaded models")} subtitle={t("Your own furniture, made from your photos. Only you see these.")} count={rows.length} empty="">
      {rows.map((m) => {
        const image = pictures.get(m.id) || m.thumbnail_url || m.source_image_url;
        return (
          <Card key={m.id} href={`/designs/mine/${m.id}`} title={m.title || t("Model")} meta={sizeLabel(m) ?? t("Size not set")}>
            {image ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={image} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
            ) : (
              <span className="flex size-full items-center justify-center text-xs text-slate-400">{t("No preview")}</span>
            )}
          </Card>
        );
      })}
    </Carousel>
  );
}

/** The signed-in customer's saved customised models, as their own row above the catalogue. */
function MyCustomisedRow({ grid }: { grid: boolean }) {
  const t = useT();
  const [rows, setRows] = useState<Awaited<ReturnType<typeof customisedModels>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(
    () =>
      customisedModels().then(
        (list) => setRows(list.filter((d) => d.current?.data.item?.source.source_type !== "user")), // those are shown as the uploaded model itself
        (e: Error) => setError(e.message),
      ),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);
  if (error || rows?.length === 0) return null; // nothing saved yet (or designs not set up): no empty row
  return (
    <Carousel loading={rows === null} grid={grid} title={t("My customised models")} subtitle={t("Your saved versions of catalogue models")} count={rows?.length ?? 0} empty="">
      {(rows ?? []).map((d) => {
        const size = d.current?.data.item?.dimensions;
        return (
          <div key={d.id} className="group relative snap-start overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
            <Link href={`/designs/${d.id}`} className="block outline-none focus-visible:ring-2 focus-visible:ring-brand-amber">
              <div className="aspect-4/3 overflow-hidden">
                <DesignThumb src={d.thumbnail_url} />
              </div>
              <div className="space-y-1 p-3.5">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold text-brand-navy">
                  {d.draft && <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">{t("Draft")}</span>}
                  <span className="truncate">{d.title || t("Untitled design")}</span>
                </h3>
                <p className="truncate text-xs tabular-nums text-slate-500">
                  <bdi>{size ? `${size.width.toFixed(2)} × ${size.height.toFixed(2)} × ${size.depth.toFixed(2)} m` : t("Size not set")}</bdi>
                </p>
                {d.current?.data.item?.source.title && <p className="truncate text-xs text-slate-400">{t("from {title}", { title: d.current.data.item.source.title })}</p>}
              </div>
            </Link>
            <button
              type="button"
              title={t("Delete")}
              onClick={() => {
                if (!window.confirm(t("Delete “{title}”? It leaves My designs.", { title: d.title || t("Untitled design") }))) return;
                void deleteDesign(d.id).then(load, (e: Error) => setError(e.message));
              }}
              className="absolute end-2 top-2 rounded-full bg-white/90 p-1.5 text-red-600 opacity-0 shadow-sm transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
            >
              <Trash2 className="size-4" aria-hidden />
              <span className="sr-only">{t("Delete")}</span>
            </button>
          </div>
        );
      })}
    </Carousel>
  );
}

type Owner = { name: string; logo_url: string | null };

/** A catalogue card (its width comes from the row or grid around it). Default (furniture, carpets, windows): a 4:3
 * picture, the title, the seller and the size on one line, then a full-width "Details" / price button.
 * `compact` (paints, fabrics): a smaller swatch card with its kind as a chip. */
function Card({
  href,
  tag,
  title,
  meta,
  price,
  compact = false,
  owner,
  children,
}: {
  href: string;
  /** Type chip (models skip it: their row already says the type). */
  tag?: string;
  title: string;
  meta: string;
  /** Formatted price, null for "Details" (no price yet), or left out (private models: no price line). */
  price?: string | null;
  /** The vendor who sells it: logo and name under the title. */
  owner?: Owner | null;
  compact?: boolean;
  children: ReactNode;
}) {
  const t = useT();
  const seller = owner && (
    <span className="flex min-w-0 items-center gap-1.5">
      <span className="flex size-5 shrink-0 items-center justify-center overflow-hidden rounded-full border border-gray-200 bg-white text-[11px] font-semibold text-brand-navy">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {owner.logo_url ? <img src={owner.logo_url} alt="" className="size-full object-cover" loading="lazy" /> : owner.name.slice(0, 1).toUpperCase()}
      </span>
      <bdi className="truncate font-medium text-gray-600">{owner.name}</bdi>
    </span>
  );
  // Sizes and hex codes are Latin: isolated so RTL never moves "cm" before the numbers; kept on one line.
  const size = (
    <span className="flex shrink-0 items-center gap-1 whitespace-nowrap tabular-nums">
      {!compact && <Ruler className="size-3.5 text-gray-400" aria-hidden />}
      <bdi dir="auto">{meta}</bdi>
    </span>
  );
  return (
    <Link
      href={href}
      className="group @container flex snap-start flex-col overflow-hidden rounded-2xl border border-gray-200/80 bg-white shadow-xs outline-none transition-all duration-200 hover:-translate-y-0.5 hover:border-gray-300 hover:shadow-md focus-visible:ring-2 focus-visible:ring-brand-amber"
    >
      <div className={`relative overflow-hidden bg-[#F7F8FA] ${compact ? "aspect-[5/4]" : "aspect-[4/3]"}`}>
        <div className="size-full transition-transform duration-500 ease-out group-hover:scale-[1.04]">{children}</div>
        {tag && !compact && (
          <span className="absolute start-3 top-3 max-w-[80%] truncate rounded-md border border-white/70 bg-white/90 px-2 py-0.5 text-[11px] font-semibold text-gray-700 backdrop-blur">{tag}</span>
        )}
      </div>
      {/* Narrow cards (two across a phone): container queries tighten the padding and stack the seller and size. */}
      <div className={`flex flex-1 flex-col ${compact ? "gap-1.5 p-3" : "gap-2.5 p-4 @max-[13rem]:gap-2 @max-[13rem]:p-3"}`}>
        {tag && compact && <span className="w-fit rounded-md bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800 ring-1 ring-amber-200/70">{tag}</span>}
        {/* bdi: an English title ("dining table") keeps its own word order and still lines up with the Arabic ones. */}
        <h3 className={`line-clamp-1 text-start font-bold text-gray-900 ${compact ? "text-[13px]" : "text-[15px]"}`} title={title}><bdi>{title}</bdi></h3>
        {compact ? (
          <div className="space-y-1 text-xs text-gray-500">
            {seller}
            {size}
          </div>
        ) : (
          <p className="flex min-w-0 items-center justify-between gap-3 text-xs text-gray-500 @max-[13rem]:flex-col @max-[13rem]:items-start @max-[13rem]:gap-1">
            {seller ?? <span />}
            {size}
          </p>
        )}
        {price !== undefined && (
          // The card is the link: this is its call to action, styled as a button (a real one cannot sit inside a link).
          <span
            className={`mt-auto flex w-full items-center justify-between gap-2 rounded-xl border font-semibold transition-colors ${compact ? "px-2.5 py-1.5 text-[11px]" : "px-3 py-2 text-xs"} ${
              price
                ? "border-gray-200 bg-gray-50 text-gray-900 group-hover:border-brand-navy group-hover:bg-brand-navy group-hover:text-white"
                : "border-amber-200/80 bg-amber-50 text-amber-900 group-hover:border-amber-500 group-hover:bg-amber-500 group-hover:text-white"
            }`}
          >
            <span className="flex min-w-0 items-center gap-1.5">
              {!price && <Eye className="size-4 shrink-0 @max-[13rem]:hidden" aria-hidden />}
              {price ? <bdi className="truncate text-[13px] font-bold tabular-nums">{price}</bdi> : <span className="truncate">{t("Details")}</span>}
            </span>
            <ArrowLeft className="size-4 shrink-0 transition-transform group-hover:-translate-x-0.5 ltr:rotate-180 ltr:group-hover:translate-x-0.5" aria-hidden />
          </span>
        )}
      </div>
    </Link>
  );
}
