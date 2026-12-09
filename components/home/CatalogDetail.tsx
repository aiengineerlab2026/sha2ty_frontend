"use client";

import { authSession } from "@/lib/auth/client";
import { useT } from "@/lib/i18n";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Box, Check, Images, Info, Paintbrush, PencilRuler, Share, ShoppingCart } from "lucide-react";
import { addToCart, type CartLine } from "@/lib/cart";
import { Header } from "@/components/shatably/Header";
import { safeHtml } from "@/components/plan/ModelDetails";
import { tileLabel } from "@/lib/plan/roomMaterials";
import { ModelViewer } from "@/components/vendor/ModelViewer";
import { StateToggle } from "@/components/vendor/StateToggle";
import { PaintSwatch } from "@/components/vendor/PaintLibrary";
import { fetchCatalogModel } from "@/lib/plan/api";
import { formatPrice, type PriceUnit } from "@/lib/plan/pricing";
import { catalogModelView } from "@/lib/plan/catalogView";
import type { CatalogModel } from "@/lib/plan/types";
import { supabase, supabaseConfigured } from "@/lib/supabase/client";
import type { Carpet, Paint, VendorProfile, WindowItem } from "@/lib/vendor/types";
import { ImageCarousel } from "@/components/shatably/ImageCarousel";
import { Reviews } from "@/components/shatably/Reviews";
import { useVariantUrls } from "@/lib/catalog/variants";
import { MatchButton } from "@/components/match/MatchWizard";
import { RequestCustomLink } from "@/components/tasks/CustomRequest";
import { furnitureType } from "@/lib/plan/categories";
import { cm } from "@/lib/designs/resize";

export type CatalogKind = "models" | "paints" | "carpets" | "windows";

type Item = { kind: "models"; data: CatalogModel } | { kind: "paints"; data: Paint } | { kind: "carpets"; data: Carpet } | { kind: "windows"; data: WindowItem };

/** Details page for one catalogue item (model, paint / floor finish, or carpet). */
export function CatalogDetail({ kind, id }: { kind: CatalogKind; id: string }) {
  const t = useT();
  const [vendor, setVendor] = useState<VendorProfile | null>(null);
  const [item, setItem] = useState<Item | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    if (!supabaseConfigured()) return;
    void authSession()
      .then(async ({ data }) => {
        // Public page: the item loads for everyone; the account only matters for the plan builder link.
        const user = data.session?.user;
        setSignedIn(Boolean(user));
        if (user) void supabase().from("vendors").select("*").eq("id", user.id).maybeSingle().then(({ data: v }) => setVendor(v));
        try {
          if (kind === "models") {
            const model = await fetchCatalogModel(id);
            if (!model) throw new Error(t("This model is not in the catalogue."));
            setItem({ kind, data: model });
          } else {
            const { data: row, error: next } = await supabase().from(kind).select("*").eq("id", id).maybeSingle();
            if (next) throw next;
            if (!row) throw new Error(t("This item is not in the catalogue."));
            setItem(kind === "paints" ? { kind, data: row as Paint } : kind === "windows" ? { kind, data: row as WindowItem } : { kind: "carpets", data: row as Carpet });
          }
        } catch (caught) {
          setError(caught instanceof Error ? caught.message : String(caught));
        }
      });
  }, [kind, id]);

  return (
    <div className="min-h-full bg-[#F5F6F8]">
      <Header vendor={vendor} />
      <main className="mx-auto w-full max-w-[1280px] px-4 pb-16 pt-6 sm:px-8">
        <BackLink />
        {error && <p className="mt-6 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>}
        {!item && !error && <p className="mt-6 text-sm text-slate-500">{t("Loading…")}</p>}
        {(() => {
          if (!item) return null;
          // Stars and comments from shoppers, for every kind of catalogue item: in the details column.
          const reviews = <Reviews kind={({ models: "model", paints: "paint", carpets: "carpet", windows: "window" } as const)[item.kind]} itemId={item.data.id} card />;
          if (item.kind === "models") return <ModelView model={item.data} signedIn={signedIn} reviews={reviews} />;
          if (item.kind === "paints") return <PaintView paint={item.data} signedIn={signedIn} reviews={reviews} />;
          if (item.kind === "carpets") return <CarpetView carpet={item.data} signedIn={signedIn} reviews={reviews} />;
          return <WindowView win={item.data} signedIn={signedIn} reviews={reviews} />;
        })()}
      </main>
    </div>
  );
}

function ModelView({ model, signedIn, reviews }: { model: CatalogModel; signedIn: boolean; reviews: ReactNode }) {
  const t = useT();
  const photos = useMemo(() => [...new Set([model.thumbnail, ...(model.variants ?? [])].filter((u): u is string => Boolean(u)))], [model]);
  const [shown, setShown] = useState<"3d" | number>(photos.length || !model.glb_url ? 0 : "3d");
  const [state, setState] = useState<"closed" | "open">("closed"); // a wardrobe with two states: shown closed first
  const [pose, setPose] = useState<"open" | "closed" | null>(null); // unset until chosen, so a door modelled open stays open
  const description = useMemo(() => safeHtml(model.description ?? ""), [model.description]);
  const dims = model.width_m && model.height_m ? { width: model.width_m, height: model.height_m, ...(model.depth_m ? { depth: model.depth_m } : {}) } : null;
  const view = catalogModelView(model, state);

  return (
    <Layout
      signedIn={signedIn}
      reviews={reviews}
      media={
        <div className="flex h-full flex-col gap-3">
          <div className="relative lg:min-h-[540px] lg:flex-1">
          {shown === "3d" ? (
            <ModelViewer
              url={view.url}
              frameUrl={view.legacy ? model.glb_url : undefined}
              dimensions={dims}
              parts={view.legacy ? null : model.components ?? null}
              pose={view.interactive ? pose : null}
              studio
            />
          ) : (
            <ImageCarousel fill images={photos} alt={model.title} className="aspect-4/3 rounded-3xl bg-[#eceef2] ring-0 lg:aspect-auto" />
          )}
            {/* The choice of view and sharing sit on the picture. */}
            <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex items-start justify-between gap-2 sm:inset-x-4 sm:top-4">
              {model.glb_url && photos.length > 0 ? (
                <div className="pointer-events-auto flex gap-1 rounded-[14px] bg-white/95 p-1 shadow-sm" role="tablist" aria-label={t("View")}>
                  <button type="button" role="tab" aria-selected={shown !== "3d"} onClick={() => setShown(0)} className={OVER_TAB(shown !== "3d")}>
                    <Images className="size-[18px] shrink-0" aria-hidden /> {t("Photos · {n}", { n: photos.length })}
                  </button>
                  <button type="button" role="tab" aria-selected={shown === "3d"} onClick={() => setShown("3d")} className={OVER_TAB(shown === "3d")}>
                    <Box className="size-[18px] shrink-0" aria-hidden /> {t("3D view")}
                  </button>
                </div>
              ) : <span />}
              <ShareButton title={model.title} />
            </div>
          </div>
          {shown === "3d" && view.legacy && (
            <p className="rounded-xl bg-slate-50 px-3.5 py-2.5 text-sm text-slate-600 ring-1 ring-slate-200">{t("This open view is a fixed preview, so these doors cannot be opened or closed.")}</p>
          )}
          {/* One toolbar under the viewer: photos / 3D (only when there is a choice), open / closed, and "see it with others". */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200/70 pt-3">
            <div className="flex flex-wrap items-center gap-2">
              {shown === "3d" && (view.interactive || model.open_glb_url) && (
                <StateToggle value={state} allowReselect={view.interactive} onChange={(next) => { setState(next); if (view.interactive) setPose(next); }} />
              )}
            </div>
            {/* Signed-in shoppers only (it saves a room of their pieces). */}
            {signedIn && <span className="[&_button]:h-9 [&_button]:rounded-full [&_button]:px-3.5 [&_button]:text-[13px]"><MatchButton model={model} /></span>}
          </div>
        </div>
      }
      tag={model.company}
      tagLogo={model.company_logo}
      tagHref={model.company_id && model.company_id !== "unknown" ? `/vendors/${model.company_id}` : undefined}
      tagPlace={model.company_location}
      note={model.glb_url ? t("Customising lets you change the size, the wood and fabric of each part, and the parts this vendor allows. Nothing is ordered: your request goes to vendors, they send offers, and you choose one.") : undefined}
      custom={<RequestCustomLink type={furnitureType(model)} size={model} className="inline-flex items-center gap-1.5 text-[15px] font-semibold text-brand-navy hover:underline" />}
      price={model.price == null ? null : formatPrice(model.price, model.price_unit ?? "item")}
      title={model.title}
      cart={line("model", model.id, model.title, model.price, model.price_unit ?? "item", model.width_m && model.depth_m ? model.width_m * model.depth_m : null)}
      // Made to order: customising and asking vendors for bids is the main action; the cart only for a priced piece as listed.
      primary={model.glb_url ? <CustomiseButton modelId={model.id} /> : undefined}
      secondaryCart={model.glb_url ? model.price != null : undefined}
      facts={[
        ...(dims ? [["Width", `${cm(dims.width)} ${t("cm")}`], ["Height", `${cm(dims.height)} ${t("cm")}`], ...(dims.depth ? [["Depth", `${cm(dims.depth)} ${t("cm")}`] as [string, string]] : [])] as [string, string][] : [["Size", t("Not set")] as [string, string]]),
        ["Production time", model.production_days ? t("About {n} days", { n: model.production_days }) : t("Ask the vendor")],
      ]}
    >
      {description ? (
        <div className="text-sm leading-relaxed text-slate-600 [&_h3]:mb-1 [&_h3]:mt-3 [&_h3]:text-base [&_h3]:font-semibold [&_h3]:text-brand-navy [&_li]:ms-5 [&_ol]:list-decimal [&_ul]:list-disc" dangerouslySetInnerHTML={{ __html: description }} />
      ) : (
        <p className="text-sm text-slate-400">{t("No description.")}</p>
      )}
    </Layout>
  );
}

function PaintView({ paint, signedIn, reviews }: { paint: Paint; signedIn: boolean; reviews: ReactNode }) {
  const t = useT();
  const floor = paint.surface === "floor";
  return (
    <Layout
      signedIn={signedIn}
      reviews={reviews}
      media={<PaintMedia paint={paint} />}
      price={paint.price == null ? null : formatPrice(Number(paint.price), paint.price_unit ?? "m2")}
      tag={floor ? t("Floor finish") : paint.kind === "color" ? t("Wall paint") : t("Wall texture")}
      title={paint.name}
      cart={line(floor ? "floor" : "wall", paint.id, paint.name, paint.price, paint.price_unit ?? "m2", null)}
      facts={[
        ["For", floor ? t("Floors") : t("Walls")],
        ["Type", paint.kind === "color" ? t("Colour") : t("Texture")],
        ["Colour", paint.color.toUpperCase()],
        ...(paint.kind === "texture" ? ([["Tile size", tileLabel(paint).replace(" tile", "")]] as [string, string][]) : []),
      ]}
    >
      <p className="text-sm text-slate-600">In the plan builder, open the Paint tab, click {paint.name}, then click a {floor ? "floor" : "wall face"} to apply it.</p>
    </Layout>
  );
}

function CarpetView({ carpet, signedIn, reviews }: { carpet: Carpet; signedIn: boolean; reviews: ReactNode }) {
  const t = useT();
  return (
    <Layout
      signedIn={signedIn}
      reviews={reviews}
      media={<CutoutMedia kind="carpet" id={carpet.id} image={carpet.image_url} name={carpet.name} />}
      tag={t("Carpet")}
      price={carpet.price == null ? null : formatPrice(Number(carpet.price), carpet.price_unit ?? "item")}
      title={carpet.name}
      cart={line("carpet", carpet.id, carpet.name, carpet.price, carpet.price_unit ?? "item", Number(carpet.width_m) * Number(carpet.length_m))}
      facts={[
        ["Width", `${Number(carpet.width_m).toFixed(2)} m`],
        ["Length", `${Number(carpet.length_m).toFixed(2)} m`],
        ["Area", `${(Number(carpet.width_m) * Number(carpet.length_m)).toFixed(2)} m²`],
      ]}
    >
      <p className="text-sm text-slate-600">In the plan builder, open the Carpets tab, click {carpet.name}, then click the floor to lay it at its real size.</p>
    </Layout>
  );
}

function WindowView({ win, signedIn, reviews }: { win: WindowItem; signedIn: boolean; reviews: ReactNode }) {
  const t = useT();
  return (
    <Layout
      signedIn={signedIn}
      reviews={reviews}
      media={<CutoutMedia kind="window" id={win.id} image={win.image_url} name={win.name} />}
      tag={t("Window")}
      price={win.price == null ? null : formatPrice(Number(win.price), win.price_unit ?? "item")}
      title={win.name}
      cart={line("window", win.id, win.name, win.price, win.price_unit ?? "item", Number(win.width_m) * Number(win.height_m))}
      facts={[
        ["Width", `${Number(win.width_m).toFixed(2)} m`],
        ["Height", `${Number(win.height_m).toFixed(2)} m`],
        ["Area", `${(Number(win.width_m) * Number(win.height_m)).toFixed(2)} m²`],
      ]}
    >
      <p className="text-sm text-slate-600">In the plan builder, open Windows, click {win.name}, then click a wall to place it at its real size.</p>
    </Layout>
  );
}

/** Paint: the swatch / texture, then any variant photos in a carousel. */
function PaintMedia({ paint }: { paint: Paint }) {
  const variants = useVariantUrls("paint", paint.id);
  if (paint.kind === "texture") return <ImageCarousel images={[paint.texture_url!, ...variants]} alt={paint.name} className="aspect-4/3" />;
  return (
    <div className="space-y-3">
      <PaintSwatch paint={paint} className="aspect-4/3 w-full rounded-2xl shadow-sm ring-1 ring-slate-200" />
      {variants.length > 0 && <ImageCarousel images={variants} alt={paint.name} className="aspect-video" />}
    </div>
  );
}

/** Carpet / window: the cut-out (on a checkerboard) and its variant photos as one carousel. */
function CutoutMedia({ kind, id, image, name }: { kind: "carpet" | "window"; id: string; image: string; name: string }) {
  const variants = useVariantUrls(kind, id);
  return <ImageCarousel images={[image, ...variants]} alt={name} className="aspect-4/3" checker />;
}

/** The product page's layout (models, finishes, room collections): picture and details, then how it works and reviews. */
export function Layout({
  media,
  tag,
  tagLogo,
  tagHref,
  tagPlace,
  title,
  price,
  facts,
  cart,
  primary,
  secondaryCart,
  note,
  custom,
  reviews,
  children,
}: {
  /** Shoppers' stars and comments, at the end of the details column. */
  reviews?: ReactNode;
  /** The vendor's public page and city, beside their name. */
  tagHref?: string;
  tagPlace?: string;
  /** Under the main action: what customising changes. */
  note?: string;
  /** "Need something different?": the custom request link. */
  custom?: ReactNode;
  /** Kept for callers; the plan builder link is the same for guests and members. */
  signedIn?: boolean;
  media: ReactNode;
  tag: string;
  /** The vendor's logo beside its name (Sha2ty's own models show the brand mark). */
  tagLogo?: string | null;
  title: string;
  /** Formatted price, or null for "Price on request". */
  price: string | null;
  facts: [string, string][];
  /** The line "Add to cart" adds (guests are sent to log in by addToCart); none: no cart (a room collection). */
  cart?: CartLine;
  /** The main action instead of "Add to cart" (a customisable model: customise and request bids). */
  primary?: ReactNode;
  /** With `primary`: also offer the listed piece in the cart, as a secondary button. */
  secondaryCart?: boolean;
  children: ReactNode;
}) {
  const t = useT();
  return (
    // Two rows of equal-height cards on wide screens: the picture beside the details (the main action at the bottom of
    // its column), then how it works beside the reviews. Narrow screens: one column, the page scrolls.
    <>
    <div className="mt-5 grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-stretch">
      <div className="min-w-0">{media}</div>
      <section className="flex min-w-0 flex-col gap-5">
        <div>
          {/* Who makes it, then the name and the price cue. */}
          <span className="inline-flex items-center gap-2 text-sm text-gray-500">
            {tagLogo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={tagLogo} alt="" className="size-[30px] rounded-full bg-white object-contain ring-1 ring-gray-200" />
            ) : null}
            {tagHref ? <Link href={tagHref} className="font-semibold text-[#111827] underline-offset-2 hover:underline"><bdi>{tag}</bdi></Link> : <bdi className="font-semibold text-[#111827]">{tag}</bdi>}
            {tagPlace && <span>· {tagPlace}</span>}
          </span>
          <h1 className="mt-2.5 text-[28px] font-bold leading-tight text-[#111827] lg:text-[44px]"><bdi>{title}</bdi></h1>
          {/* A listed price when there is one; otherwise nothing (vendors price it in their offers). */}
          {price && <p className="mt-3 text-2xl font-bold tabular-nums text-[#111827]"><bdi>{price}</bdi></p>}
          <div className="mt-3 text-[15px] leading-7 text-gray-600">{children}</div>
        </div>

        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-[18px] border border-[#e8eaee] bg-[#eef0f3]">
          {facts.map(([label, value]) => (
            <div key={label} className="bg-white px-5 py-4">
              <dt className="text-[13px] text-gray-500">{t(label)}</dt>
              <dd className="mt-0.5 truncate text-xl font-semibold tabular-nums text-[#111827]"><bdi>{value}</bdi></dd>
            </div>
          ))}
        </dl>

        {/* The main action, at the bottom of the column (level with the bottom of the picture). */}
        <div className="flex flex-col gap-3 lg:mt-auto">
          {primary ?? (cart && <AddToCart line={cart} />)}
          {primary && secondaryCart && cart && <AddToCart line={cart} secondary />}
          {note && (
            <p className="flex gap-2 text-sm leading-relaxed text-gray-500">
              <Info className="mt-1 size-[18px] shrink-0" aria-hidden />{note}
            </p>
          )}
        </div>
      </section>
    </div>

    <div className="mt-6 grid gap-6 lg:grid-cols-2 lg:items-stretch">
      {primary && (
        <section className="flex flex-col gap-[18px] rounded-[22px] border border-[#e8eaee] bg-white p-6" aria-labelledby="how-it-works">
          <h2 id="how-it-works" className="text-[22px] font-bold text-[#111827]">{t("How it works")}</h2>
          <StepsGrid />
          {custom && (
            <div className="mt-auto flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-2xl border border-dashed border-[#d8dce3] bg-white px-[18px] py-3.5">
              <span className="flex items-center gap-2.5 text-[15px] text-gray-700">
                <PencilRuler className="size-5 text-[#B45309]" aria-hidden />
                {t("Need something different?")}
              </span>
              {custom}
            </div>
          )}
        </section>
      )}
      <div className={primary ? "" : "lg:col-span-2"}>{reviews}</div>
    </div>
    </>
  );
}

export const OVER_TAB = (on: boolean) =>
  `flex h-10 items-center gap-1.5 whitespace-nowrap rounded-[10px] px-3 text-[13px] font-medium transition ${on ? "bg-brand-navy text-white" : "text-[#111827] hover:bg-slate-100"}`;

/** How made-to-order works: four tiles, the first (where the customer starts) in amber. */
function StepsGrid() {
  const t = useT();
  const steps: [string, string][] = [
    ["Customise", "Change size, wood and fabric in 3D"],
    ["Publish a request", "Your design goes to vendors"],
    ["Receive bids", "Vendors send price and timing"],
    ["Choose a vendor", "Nothing is ordered until you pick"],
  ];
  return (
    <ol className="grid gap-3 sm:grid-cols-2">
      {steps.map(([title, text], i) => (
        <li key={title} className={`flex items-start gap-3 rounded-2xl p-4 ${i === 0 ? "bg-[#FFF9EF]" : "bg-[#f7f8fa]"}`}>
          <span className={`flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${i === 0 ? "bg-brand-amber text-brand-navy" : "border border-[#d8dce3] bg-white text-gray-700"}`}>{i + 1}</span>
          <span className="flex flex-col gap-0.5">
            <span className="text-base font-semibold text-[#111827]">{t(title)}</span>
            <span className="text-sm text-gray-500">{t(text)}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Share the piece: the phone's share sheet, or the link copied where there is none. */
export function ShareButton({ title }: { title: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const share = async () => {
    const url = window.location.href;
    if (navigator.share) return void navigator.share({ title, url }).catch(() => undefined);
    await navigator.clipboard?.writeText(url).catch(() => undefined);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };
  return (
    <button type="button" onClick={() => void share()} aria-label={copied ? t("Link copied") : t("Share")} className="pointer-events-auto flex size-12 items-center justify-center rounded-[14px] bg-white/95 text-gray-700 shadow-sm hover:text-brand-navy">
      {copied ? <Check className="size-5 text-green-600" aria-hidden /> : <Share className="size-5" aria-hidden />}
    </button>
  );
}

function BackLink() {
  const t = useT();
  return (
    <Link href="/" className="group inline-flex items-center gap-1.5 text-sm font-medium text-gray-500 transition hover:text-brand-navy">
      <ArrowLeft className="size-4 transition-transform rtl:-scale-x-100 group-hover:translate-x-0.5 rtl:group-hover:-translate-x-0.5" aria-hidden /> {t("Back to catalogue")}
    </Link>
  );
}

/** Customise this listing: the editor saves a draft of the customer's own copy as it opens, then they can request
 * bids. The vendor's model stays as it is. */
function CustomiseButton({ modelId }: { modelId: string }) {
  const t = useT();
  const router = useRouter();
  const target = `/designs/new?model=${encodeURIComponent(modelId)}`;
  return (
    <button
      type="button"
      onClick={() =>
        void authSession().then(({ data }) => router.push(data.session ? target : `/login?next=${encodeURIComponent(target)}`))
      }
      className="inline-flex h-[58px] w-full items-center justify-center gap-2.5 whitespace-nowrap rounded-2xl bg-brand-amber px-6 text-lg font-semibold text-brand-navy shadow-[0_6px_18px_rgba(242,163,58,0.4)] transition hover:-translate-y-px hover:bg-[#e8952a] hover:shadow-[0_10px_24px_rgba(242,163,58,0.45)]"
    >
      <Paintbrush className="size-4" aria-hidden /> {t("Design it your way")}
    </button>
  );
}

function AddToCart({ line, secondary = false }: { line: CartLine; secondary?: boolean }) {
  const t = useT();
  const [added, setAdded] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void addToCart([line]).then(() => {
          setAdded(true);
          setTimeout(() => setAdded(false), 1500);
        });
      }}
      className={secondary ? "inline-flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-gray-200 bg-white px-5 text-sm font-semibold text-brand-navy shadow-xs transition-colors hover:bg-gray-50" : "inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-brand-amber px-6 text-[15px] font-bold text-brand-navy shadow-[0_6px_18px_rgba(242,163,58,0.4)] transition hover:-translate-y-px hover:bg-[#e8952a]"}
    >
      {added ? <Check className="size-4" aria-hidden /> : <ShoppingCart className="size-4" aria-hidden />}
      {added ? t("Added to cart") : secondary ? t("Add to cart as listed") : t("Add to cart")}
    </button>
  );
}

/** One cart line; area-priced items start at their own size in m² (the cart can change it). */
function line(kind: CartLine["kind"], refId: string, name: string, price: number | null | undefined, unit: PriceUnit, area: number | null): CartLine {
  return { key: `${kind}:${refId}`, kind, refId, name, unit, price: price == null ? null : Number(price), quantity: unit === "m2" && area ? area : 1 };
}
