"use client";

import { authSession } from "@/lib/auth/client";
import { useT } from "@/lib/i18n";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, Box, ChevronDown, ClipboardPaste, Download, FileBox, FileText, Focus, ImagePlus, Loader2, RotateCw, Ruler, Save, Shapes, Square, Tag, Trees } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { Header } from "@/components/shatably/Header";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { supabase, supabaseConfigured } from "@/lib/supabase/client";
import type { CatalogModel, VendorProfile } from "@/lib/vendor/types";
import { Dimensions, metersToInput, numberOrNull } from "./Dimensions";
import { PriceField, priceOrNull } from "./PriceField";
import { WoodsField } from "./WoodsField";
import { CategoryPicker } from "./CategoryPicker";
import { clipboardImages, VariantsEditor } from "./VariantsEditor";
import { ShapeField, type ModelShape } from "./ShapeField";
import { categoryOf, FURNITURE_TYPES, furnitureType, LIGHTING_TYPES, type ModelCategory } from "@/lib/plan/categories";
import type { ModelStateName, ModelStates, PriceUnit } from "@/lib/vendor/types";
import { StateToggle } from "./StateToggle";
import { RichText } from "./RichText";
import { catalogDimensions } from "@/lib/plan/modelNormalization";
import { customizedModelFields, updateModel, type PartEditorApi } from "@/lib/vendor/parts";
import { uploadPublicFile } from "@/lib/vendor/storage";
import { ReplaceGlb } from "./ReplaceGlb";
import { GenerationDiagnostics } from "./GenerationDiagnostics";
import { linkedVisual, structuralEdits, structuralParts, visualModularity } from "@/lib/designs/structural";

const ModelViewer = dynamic(() => import("./ModelViewer").then((mod) => mod.ModelViewer), {
  ssr: false,
  loading: () => <LoadingViewer />,
});


function LoadingViewer() {
  const t = useT();
  return <div className="flex h-[min(70vh,640px)] items-center justify-center rounded-2xl bg-brand-navy text-sm text-slate-400">{t("Loading viewer…")}</div>;
}

/** The listing's main picture: the vendor's own, else the render of the 3D model. Put on the listing by Save changes. */
function MainImageField({ value, automatic, onChange, upload }: { value: string | null; automatic: string | null; onChange: (url: string | null) => void; upload: (file: File) => Promise<string> }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shown = value ?? automatic;
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      onChange(await upload(file));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };
  const paste = async () => {
    setError(null);
    let files: File[];
    try {
      files = await clipboardImages();
    } catch {
      setError(t("Browser blocked clipboard access. Use Upload image instead."));
      return;
    }
    if (files.length) await pick(files[0]);
    else setError(t("No image on the clipboard. Copy an image first."));
  };
  return (
    <div className="space-y-2">
      <span className="text-sm font-medium">{t("Main image")}</span>
      <div className="flex items-center gap-3">
        <div className="flex h-24 w-32 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-100 ring-1 ring-slate-200">
          {shown ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={shown} alt={t("Main image")} className="size-full object-cover" />
          ) : (
            <ImagePlus className="size-5 text-slate-400" aria-hidden />
          )}
        </div>
        <div className="min-w-0 space-y-1.5">
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-brand-navy hover:border-brand-amber has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand-amber">
            {busy ? <Loader2 className="size-3.5 animate-spin" aria-hidden /> : <ImagePlus className="size-3.5" aria-hidden />}
            {t(value ? "Replace image" : "Upload image")}
            <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={busy} onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
          </label>
          <button type="button" disabled={busy} onClick={() => void paste()} className="flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-brand-navy disabled:opacity-60">
            <ClipboardPaste className="size-3.5" aria-hidden /> {t("Paste image from clipboard")}
          </button>
          {value && <button type="button" disabled={busy} onClick={() => onChange(null)} className="block text-xs font-medium text-slate-500 hover:text-red-600">{t("Use the 3D model's picture")}</button>}
          <p className="text-xs text-slate-500">{t("Shown first in the model list and on the product page. Save changes to apply it.")}</p>
        </div>
      </div>
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
    </div>
  );
}

export function ModelDetail({ id }: { id: string }) {
  const t = useT();
  const [vendor, setVendor] = useState<VendorProfile | null>(null);
  const [model, setModel] = useState<CatalogModel | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [resetView, setResetView] = useState(0);
  const [frontView, setFrontView] = useState(0);
  const [spin, setSpin] = useState(false);
  const [width, setWidth] = useState("");
  const [price, setPrice] = useState("");
  const [priceUnit, setPriceUnit] = useState<PriceUnit>("item");
  const [category, setCategory] = useState<ModelCategory>("furniture");
  // The catalogue's type filter and whether shoppers see it (supabase/models_listing.sql).
  const [kind, setKind] = useState<string>("other");
  const [lightKind, setLightKind] = useState<string>(""); // lights only: which kind (models.lighting_type)
  const [listed, setListed] = useState(true);
  const [days, setDays] = useState(""); // usual production time (supabase/custom_requests.sql)
  const [mainImage, setMainImage] = useState<string | null>(null); // supabase/model_main_image.sql
  const [woods, setWoods] = useState<string[] | null>(null);
  const [shape, setShape] = useState<ModelShape>("straight");
  const [length2, setLength2] = useState("");
  const [height, setHeight] = useState("");
  const [depth, setDepth] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const editor = useRef<PartEditorApi | null>(null);
  // Structural mode edits its own file (the carpenter model); the visual model is never changed by them.
  const structuralEditor = useRef<PartEditorApi | null>(null);
  // A new 3D file uploaded but not saved yet: Save puts it on the listing (a fresh part list, look and picture).
  const [replaced, setReplaced] = useState<string | null>(null);
  // A wardrobe with two states (supabase/model_states.sql): the one being edited. Each keeps its own edits and file.
  const [shownState, setShownState] = useState<ModelStateName>("closed");
  const [review, setReview] = useState(false);
  const openState = model?.states?.open ?? null;
  const showingOpen = shownState === "open" && Boolean(openState);
  const carpenter = !showingOpen && !replaced ? model?.components?.carpenter : null;
  const reviewing = Boolean(review && carpenter?.url);
  // Both representations come from one photo reading: a structural part names the visual parts of the same component.
  const links = carpenter ? linkedVisual(carpenter, model?.components) : {};
  const structuralStatus = model?.components?.structural;
  const modularity = visualModularity(model?.components);
  const cleaningRefused = model?.components?.cleaning?.rejected ? model.components.cleaning.check?.issues?.[0] ?? "" : null;

  /** The open state's edits exported into its own file (no thumbnail: the product's picture is its closed state). */
  const openFields = async (): Promise<ModelStates | null> => {
    if (!openState || !editor.current || !vendor || !model) return null;
    const { fields } = await customizedModelFields(vendor.id, `${model.id}/open`, openState.glb_url, null, editor.current, 1, false);
    return { open: { ...openState, glb_url: fields.glb_url ?? openState.glb_url, components: fields.components ?? openState.components, material_edits: fields.material_edits } };
  };

  /** Open ⇄ closed. Unsaved edits are saved first (the state's own file), so switching never loses them. */
  const switchState = async (next: ModelStateName) => {
    if (!model || !vendor) return;
    if (editor.current?.dirty()) {
      setBusy(true);
      setError(null);
      try {
        if (showingOpen) {
          const states = await openFields();
          const updated = await updateModel(model.id, { states });
          if (updated.error) throw new Error(updated.error.message);
          setModel({ ...model, states });
        } else if (model.glb_url) {
          const { fields } = await customizedModelFields(vendor.id, model.id, model.glb_url, model.source_glb_url ?? null, editor.current, model.version ?? 1);
          const updated = await updateModel(model.id, fields);
          if (updated.error) throw new Error(updated.error.message);
          setModel({ ...model, ...fields } as CatalogModel);
        }
        editor.current.markClean?.();
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : String(caught));
        return;
      } finally {
        setBusy(false);
      }
    }
    setShownState(next);
  };
  const [fileKey, setFileKey] = useState(0); // the viewer starts over on a new file

  useEffect(() => {
    if (!supabaseConfigured()) return; // shown below, from the same check
    void (async () => {
      const { data: session } = await authSession();
      if (!session.session) {
        window.location.href = "/login";
        return;
      }
      const userId = session.session.user.id;
      const profile = await supabase().from("vendors").select("*").eq("id", userId).maybeSingle();
      setVendor(profile.data);
      const row = await supabase()
        .from("models")
        .select("*, model_variants(*)")
        .eq("id", id)
        .eq("vendor_id", userId)
        .maybeSingle();
      if (row.error) setError(row.error.message);
      else if (!row.data) setError(t("Model not found."));
      else {
        const next = row.data as CatalogModel;
        setModel(next);
        setTitle(next.title ?? "");
        setDescription(next.description ?? "");
        setWidth(metersToInput(next.width_m));
        setHeight(metersToInput(next.height_m));
        setDepth(metersToInput(next.depth_m));
        setPrice(next.price == null ? "" : String(next.price));
        setPriceUnit(next.price_unit ?? "item");
        setCategory(categoryOf(next.category));
        setKind(furnitureType(next) ?? "other");
        setLightKind(next.lighting_type ?? "");
        setListed(next.listed !== false);
        setDays(next.production_days ? String(next.production_days) : "");
        setMainImage(next.main_image_url ?? null);
        setWoods(next.woods ?? null);
        setShape(next.shape ?? "straight");
        setLength2(metersToInput(next.length2_m));
      }
    })();
  }, [id]);

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!model) return;
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      // Variants customers would be offered must each open and look different (no "Curved back" that is the straight
      // one): checked before anything is published.
      const problems = !showingOpen ? (await editor.current?.checkVariants?.()) ?? [] : [];
      if (problems.length) {
        setError(t("Fix the part variants before saving: {problems}", { problems: problems.join(" · ") }));
        return;
      }
      // The open state on screen: its edits go into its own file; the closed one was saved when the vendor left it.
      const states = showingOpen ? await openFields() : null;
      const materials = !showingOpen && editor.current && vendor && model.glb_url
        ? await customizedModelFields(vendor.id, model.id, replaced ?? model.glb_url, replaced ? null : model.source_glb_url ?? null, editor.current, model.version ?? 1)
        : null;
      // Customers' designs keep the file they started from (their design stores it); new ones start from this file.
      const newFile = replaced ? { glb_url: replaced, source_glb_url: replaced, components: null, material_edits: {} } : {};
      // Structural mode: its edits and exported file replace the carpenter model only (glb_url is the visual model).
      const structural = reviewing && carpenter && vendor && model.components && structuralEditor.current?.dirty()
        ? await (async () => {
            const blob = await structuralEditor.current!.exportGlb();
            if (!blob) throw new Error(t("The 3D model could not be exported, so the previous file was not reused."));
            const url = await uploadPublicFile(vendor.id, new File([blob], "structural.glb", { type: "model/gltf-binary" }), `${model.id}/structural`);
            return { components: { ...model.components!, carpenter: { ...carpenter, url, material_edits: structuralEditor.current!.edits() } } };
          })()
        : null;
      const updated = await updateModel(model.id, {
          title: title.trim() || model.title,
          description,
          width_m: numberOrNull(width),
          height_m: numberOrNull(height),
          depth_m: numberOrNull(depth),
          price: priceOrNull(price),
          price_unit: priceUnit,
          category,
          // Only when changed: saving keeps working before models_listing.sql adds the columns.
          ...(kind !== (furnitureType(model) ?? "other") ? { furniture_type: kind } : {}),
          ...(listed !== (model.listed !== false) ? { listed } : {}),
          // A light's kind (only a light has one); cleared when the model is no longer a light.
          ...((kind === "lighting" ? lightKind || null : null) !== (model.lighting_type ?? null) ? { lighting_type: kind === "lighting" ? lightKind || null : null } : {}),
          // A draft with its 3D file is published on save (older models were held as drafts by their technical
          // checks; quality never holds a model back now). The shop listing stays the vendor's own choice.
          ...(model.status === "draft" && (model.glb_url || newFile.glb_url) ? { status: "ready" } : {}),
          // Only when changed: saving keeps working before custom_requests.sql adds the column.
          ...((Number(days) || null) !== (model.production_days ?? null) ? { production_days: Math.min(365, Math.max(1, Math.round(Number(days)))) || null } : {}),
          // Only when changed: saving keeps working before model_main_image.sql adds the column.
          ...(mainImage !== (model.main_image_url ?? null) ? { main_image_url: mainImage } : {}),
          shape,
          length2_m: shape === "straight" ? null : numberOrNull(length2),
          updated_at: new Date().toISOString(),
          ...newFile,
          ...(materials?.fields ?? {}),
          ...(structural ?? {}),
          ...(states ? { states } : {}),
          // Only when changed: saving keeps working before woods.sql adds the column.
          // Sha2ty's models are offered in every wood (an earlier pick is cleared); a vendor's keep their choice.
          ...(vendor?.platform ? (model.woods != null ? { woods: null } : {}) : JSON.stringify(woods) !== JSON.stringify(model.woods ?? null) ? { woods } : {}),
        });
      if (updated.error) {
        setError(updated.error.message);
        return;
      }
      if (structural) structuralEditor.current?.markClean?.();
      setModel({ ...model, ...(model.status === "draft" && (model.glb_url || replaced) ? { status: "ready" } : {}), furniture_type: kind, listed, main_image_url: mainImage, production_days: Number(days) || null, ...newFile, ...(materials?.fields ?? {}), ...(structural ?? {}), ...(states ? { states } : {}), woods: vendor?.platform ? null : woods, title: title.trim() || model.title } as CatalogModel);
      setReplaced(null);
      if (materials?.thumbnailError) {
        setError(t("Saved, but the model image could not be updated ({error}). The previous image is kept; save again to retry.", { error: materials.thumbnailError }));
        return;
      }
      setSaved(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  };

  const status = model?.status ?? null;
  const size = [numberOrNull(width), numberOrNull(height), numberOrNull(depth)];
  const form = model && (
    <form id="model-form" onSubmit={save} className="space-y-4">
      <Card title={t("General info")} icon={<FileText className="size-4" aria-hidden />}>
        <div className="space-y-1.5">
          <Label htmlFor="model-title">{t("Model name")}</Label>
          <Input id="model-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} />
        </div>
        <div className="space-y-1.5">
          <Label>{t("Description")}</Label>
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white focus-within:border-brand-amber focus-within:ring-2 focus-within:ring-brand-amber/20">
            <RichText key={model.id} value={description} onChange={setDescription} />
          </div>
        </div>
      </Card>
      <Card title={t("Classification")} icon={<Shapes className="size-4" aria-hidden />}>
        <CategoryPicker value={category} onChange={setCategory} />
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="model-kind">{t("Type")}</Label>
            <select id="model-kind" value={kind} onChange={(e) => setKind(e.target.value)} className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm">
              {[...FURNITURE_TYPES, { id: "other", label: "Other" }].map((option) => <option key={option.id} value={option.id}>{t(option.label)}</option>)}
            </select>
          </div>
          {kind === "lighting" && (
            <div className="space-y-1.5">
              <Label htmlFor="model-light">{t("Kind of light")}</Label>
              <select id="model-light" value={lightKind} onChange={(e) => setLightKind(e.target.value)} className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm">
                <option value="">{t("Choose…")}</option>
                {LIGHTING_TYPES.map((option) => <option key={option.id} value={option.id}>{t(option.label)}</option>)}
              </select>
            </div>
          )}
          <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-white p-3 text-sm">
            <input type="checkbox" checked={listed} onChange={(e) => setListed(e.target.checked)} className="mt-0.5 size-4 accent-brand-amber" />
            <span>
              <span className="block font-semibold text-brand-navy">{t("Show in the shop")}</span>
              <span className="block text-xs text-slate-500">{t("Untick for drafts and tests: shoppers do not see the listing; links to it still work.")}</span>
            </span>
          </label>
          <div className="space-y-1.5">
            <Label htmlFor="model-days">{t("Usual production time (days)")}</Label>
            <input id="model-days" type="number" inputMode="numeric" min={1} max={365} value={days} onChange={(e) => setDays(e.target.value)} placeholder={t("e.g. 21")} className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm" />
            <p className="text-xs text-slate-500">{t("Shown on the listing. Leave empty and customers see “Ask the vendor”.")}</p>
          </div>
        </div>
      </Card>
      <Card title={t("Shape & specs")} icon={<Ruler className="size-4" aria-hidden />}>
        <ShapeField shape={shape} onShape={setShape} length2={length2} onLength2={setLength2} />
        <Dimensions width={width} height={height} depth={depth} onWidth={setWidth} onHeight={setHeight} onDepth={setDepth} labels={shape === "straight" ? undefined : ["Length on wall A m", "Height m", "Arm depth m"]} />
        <p className="text-xs text-slate-500">{t("Dimensions are stored in meters.")}</p>
      </Card>
      <Card title={t("Price & variants")} icon={<Tag className="size-4" aria-hidden />}>
        <PriceField price={price} unit={priceUnit} onPrice={setPrice} onUnit={setPriceUnit} />
        {vendor && <MainImageField value={mainImage} automatic={model.thumbnail_url ?? null} onChange={setMainImage} upload={(file) => uploadPublicFile(vendor.id, file, `${model.id}/main`)} />}
        {/* Changes to variants save immediately (add / remove one / remove all). */}
        <VariantsEditor kind="model" itemId={model.id} vendorId={vendor?.id} />
      </Card>
      {/* Sha2ty's models (admins) come in every wood: the customer picks one when customising. */}
      {category === "furniture" && !vendor?.platform && (
        <Card title={t("Wood types")} icon={<Trees className="size-4" aria-hidden />}>
          <WoodsField vendorId={vendor?.id} platform={vendor?.platform} value={woods} onChange={setWoods} />
        </Card>
      )}
    </form>
  );
  // Icons only on phones (one compact row that does not cover the model), with labels from sm up.
  const tool = "inline-flex items-center gap-1.5 rounded-full p-2 transition hover:bg-slate-100 hover:text-brand-navy sm:px-3 sm:py-1.5";
  const label = "hidden sm:inline";
  return (
    // A fixed workspace the height of the window (the page never scrolls; the header and this bar stay put):
    // the same two columns as the customer's editor: a tabbed panel (Details, Parts, Materials & colours) beside the
    // 3D view (ModelViewer lays it out; on phones the panel is a bottom sheet).
    <div className="flex h-dvh flex-col overflow-hidden bg-slate-50 text-slate-900">
      <Header vendor={vendor} />
      <div className="flex h-12 shrink-0 items-center gap-3 border-b border-slate-200 bg-white px-3 sm:px-5">
        <Link href="/vendor" className="inline-flex shrink-0 items-center gap-1.5 text-sm text-slate-500 transition hover:text-brand-navy">
          <ArrowLeft className="size-4 rtl:-scale-x-100" aria-hidden /> <span className="sr-only sm:not-sr-only">{t("Models")}</span>
        </Link>
        <span className="hidden text-slate-300 sm:inline" aria-hidden>/</span>
        <h1 className="min-w-0 truncate text-[15px] font-semibold text-brand-navy">{title || model?.title || t("Model")}</h1>
        {status && (
          <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ${status === "ready" ? "bg-emerald-50 text-emerald-700 ring-emerald-200" : status === "failed" ? "bg-red-50 text-red-700 ring-red-200" : "bg-amber-50 text-amber-800 ring-amber-200"}`}>
            {t(status === "ready" ? "Ready" : status === "draft" ? "Draft" : status === "failed" ? "Failed" : status)}
          </span>
        )}
        <div className="ms-auto flex shrink-0 items-center gap-2">
          {saved && <span role="status" className="hidden text-sm text-emerald-700 sm:inline">{t("Saved.")}</span>}
          <button
            type="submit"
            form="model-form"
            disabled={busy || !model}
            className="inline-flex h-9 items-center gap-2 rounded-lg bg-brand-amber px-3 text-sm sm:px-4 font-semibold text-brand-navy shadow-sm shadow-brand-amber/30 transition hover:bg-[#e8952a] disabled:opacity-60"
          >
            {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Save className="size-4" aria-hidden />}
            {/* Phones: "Save" fits beside the name; wider screens: "Save changes". */}
            <span className="sm:hidden">{busy ? t("Saving…") : t("Save")}</span>
            <span className="hidden sm:inline">{busy ? t("Saving…") : t("Save changes")}</span>
          </button>
        </div>
      </div>
      {(error ?? (supabaseConfigured() ? null : t("Supabase is not configured."))) && <p className="shrink-0 border-b border-red-200 bg-red-50 px-4 py-2 text-sm text-red-700">{error ?? t("Supabase is not configured.")}</p>}
      {replaced && <p role="status" className="shrink-0 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">{t("New 3D file loaded. Save changes to put it on the listing.")}</p>}
      {cleaningRefused !== null && !replaced && (
        <p role="status" className="shrink-0 border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs text-slate-600">
          {t("The cleaned photo changed the furniture, so the original photo was used.")} {cleaningRefused && <span dir="ltr">({cleaningRefused})</span>}
        </p>
      )}
      {model?.glb_url && !replaced && !showingOpen && (model.components?.cleaning || model.components?.split) && (
        <div className="max-h-[40vh] shrink-0 overflow-auto border-b border-slate-200 px-4 py-2">
          <GenerationDiagnostics doc={model.components} glbUrl={model.glb_url} sourceGlbUrl={model.source_glb_url} originalUrl={model.source_image_url} />
        </div>
      )}
      {structuralStatus && !structuralStatus.built && !replaced && (
        <p role="status" className="shrink-0 border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs text-slate-600">
          {t("No structural model: the photo did not show enough of the structure.")} {structuralStatus.uncertain?.[0] && <span dir="ltr">({structuralStatus.uncertain[0]})</span>}
        </p>
      )}

      {model && !model.glb_url && (
        <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto p-4 md:grid-cols-[minmax(18rem,24rem)_1fr]">
          {form}
          <div className="flex min-h-[280px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-300 bg-gradient-to-b from-slate-50 to-slate-100 p-6 text-center text-sm text-slate-600">
            <Box className="size-8 text-slate-300" aria-hidden />
            {t("No 3D model: it is listed with its photos only and can't be placed in the plan builder.")}
          </div>
        </div>
      )}
      {model?.glb_url && (
        // The preview follows the fields as they are typed (the saved size until they form a valid one).
        <ModelViewer
          key={`${fileKey}-${reviewing ? "carpenter" : "visual"}`}
          edit
          fill
          details={form}
          parts={reviewing && carpenter ? structuralParts(carpenter) : showingOpen ? openState!.components ?? null : replaced ? null : model.components}
          edits={reviewing && carpenter ? structuralEdits(carpenter) : showingOpen ? null : replaced ? {} : model.material_edits}
          // Structural mode: only its saved edits are laid on the boards; otherwise the file's own materials show.
          replay={reviewing || (!showingOpen && (Boolean(replaced) || !model.source_glb_url || model.source_glb_url === model.glb_url))}
          onApi={(api) => {
            if (reviewing) structuralEditor.current = api;
            else editor.current = api;
          }}
          // One viewer for both states: the camera stays put; the open file is placed exactly like the closed one.
          url={reviewing && carpenter?.url ? carpenter.url : showingOpen ? openState!.glb_url : replaced ?? model.glb_url}
          frameUrl={showingOpen ? model.glb_url : undefined}
          woodVendor={vendor?.platform ? null : vendor?.id}
          woodModel={model.id}
          // Other shapes for a part, offered to customers (saved in the part list with the model).
          removedParts={reviewing ? undefined : []}
          removal={reviewing ? undefined : "everyone"}
          onUploadVariant={vendor ? (file) => uploadPublicFile(vendor.id, file, `${model.id}/part-variants`) : undefined}
          resetView={resetView}
          frontView={frontView}
          autoRotate={spin}
          onAutoRotateStop={() => setSpin(false)}
          exactSize
          dimensions={
            catalogDimensions({ width_m: numberOrNull(width), height_m: numberOrNull(height), depth_m: numberOrNull(depth), shape, length2_m: numberOrNull(length2) }) ??
            catalogDimensions(model)
          }
          overlay={
            <>
              {openState && !replaced && !reviewing && (
                <div className="absolute start-3 top-3 z-10">
                  <StateToggle value={shownState} onChange={(next) => void switchState(next)} disabled={busy} className="shadow-sm" />
                </div>
              )}
              {reviewing && carpenter && (
                <div className="absolute start-3 top-3 z-10 max-h-[55%] w-64 overflow-auto rounded-xl border border-amber-200 bg-white/95 p-2.5 text-[11px] leading-snug text-slate-700 shadow-lg">
                  <p className="font-medium text-amber-800">{t("Not fabrication-ready until dimensions, materials, structural design, and assembly are verified.")}</p>
                  <p className="mt-1 text-slate-500">{t("Built from the photo reading. Sizes and materials are estimates, not photographic matches.")}</p>
                  <ul className="mt-2 space-y-1">
                    {carpenter.components.map((part) => (
                      <li key={part.id}>
                        <span className="font-medium text-brand-navy">{part.name}</span>
                        {" · "}{part.sizeCm.width}×{part.sizeCm.height}×{part.sizeCm.depth} cm
                        {" · "}{t(part.source === "inferred" ? "Inferred" : "Observed")}
                        {links[part.id]?.length ? <span className="block text-slate-500">{t("Visual: {parts}", { parts: links[part.id].join("، ") })}</span> : null}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {!replaced && !showingOpen && (
                // Which representation this is, and whether the visual one really has separate parts.
                <div className="pointer-events-none absolute end-3 top-3 z-10 max-w-[14rem] rounded-xl border border-white/70 bg-white/90 px-2.5 py-1.5 text-[11px] leading-snug text-slate-600 shadow-sm backdrop-blur">
                  <p className="font-medium text-brand-navy">{t(reviewing ? "Structural model" : "Visual model")}</p>
                  <p>
                    {reviewing
                      ? t("{n} editable components, estimated", { n: carpenter?.components.length ?? 0 })
                      : modularity.modular
                        ? t("{n} separate meshes", { n: modularity.meshes })
                        : t("One fused mesh: not modular. Edit components in the structural model.")}
                  </p>
                  {!reviewing && modularity.splitRefused && <p className="mt-0.5 text-slate-500">{t("Auto Split not used:")} <span dir="ltr">{modularity.splitRefused}</span></p>}
                </div>
              )}
              {size.every((x) => x != null && x > 0) && (
                <div className="pointer-events-none absolute inset-x-0 top-3 flex justify-center">
                  <span className="rounded-full border border-white/70 bg-white/90 px-2.5 py-0.5 text-[11px] font-medium tabular-nums sm:px-3 sm:py-1 sm:text-xs text-brand-navy shadow-sm backdrop-blur">
                    {size.map((x) => x!.toFixed(2)).join(" × ")} m
                  </span>
                </div>
              )}
              <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center px-3">
                <div className="pointer-events-auto flex max-w-full items-center justify-center gap-0.5 rounded-full border border-white/70 bg-white/90 p-1 text-xs font-medium text-slate-600 shadow-lg shadow-slate-900/5 backdrop-blur">
                  <a href={model.glb_url} target="_blank" rel="noreferrer" className={tool} title={t("Download GLB")} aria-label={t("Download GLB")}>
                    <Download className="size-4 sm:size-3.5" aria-hidden /> <span className={label}>{t("Download GLB")}</span>
                  </a>
                  {model.source_glb_url && model.source_glb_url !== model.glb_url && (
                    <a href={model.source_glb_url} target="_blank" rel="noreferrer" className={tool} title={t("Original GLB")} aria-label={t("Original GLB")}>
                      <FileBox className="size-4 sm:size-3.5" aria-hidden /> <span className={label}>{t("Original GLB")}</span>
                    </a>
                  )}
                  {model.components?.raw_glb_url && (
                    <a href={model.components.raw_glb_url} target="_blank" rel="noreferrer" className={tool} title={t("Provider GLB (unprocessed)")} aria-label={t("Provider GLB (unprocessed)")}>
                      <FileBox className="size-4 sm:size-3.5" aria-hidden /> <span className={label}>{t("Provider GLB (unprocessed)")}</span>
                    </a>
                  )}
                  {carpenter?.url && (
                    <button type="button" aria-pressed={reviewing} onClick={() => { setReview((on) => !on); editor.current = null; structuralEditor.current = null; }} className={`${tool} ${reviewing ? "bg-brand-amber-soft text-brand-navy" : ""}`} title={t(reviewing ? "Visual model" : "Structural model")} aria-label={t(reviewing ? "Visual model" : "Structural model")}>
                      <Trees className="size-4 sm:size-3.5" aria-hidden /> <span className={label}>{t(reviewing ? "Visual model" : "Structural model")}</span>
                    </button>
                  )}
                  {reviewing && carpenter?.url && (
                    <a href={carpenter.url} target="_blank" rel="noreferrer" className={tool} title={t("Carpenter GLB")} aria-label={t("Carpenter GLB")}>
                      <Download className="size-4 sm:size-3.5" aria-hidden /> <span className={label}>{t("Carpenter GLB")}</span>
                    </a>
                  )}
                  {vendor && (
                    <ReplaceGlb
                      upload={(file) => uploadPublicFile(vendor.id, file, `${model.id}/model`)}
                      onReplaced={(url) => { setReplaced(url); setFileKey((k) => k + 1); editor.current = null; setSaved(false); setError(null); }}
                      onError={setError}
                      label={false}
                      className={tool}
                    />
                  )}
                  <span className="mx-0.5 h-5 w-px bg-slate-200" aria-hidden />
                  <button type="button" onClick={() => setResetView((n) => n + 1)} className={tool} title={t("Reset view")} aria-label={t("Reset view")}>
                    <Focus className="size-4 sm:size-3.5" aria-hidden /> <span className={label}>{t("Reset view")}</span>
                  </button>
                  <button type="button" onClick={() => setFrontView((n) => n + 1)} className={tool} title={t("Straight front")} aria-label={t("Straight front")}>
                    <Square className="size-4 sm:size-3.5" aria-hidden /> <span className={label}>{t("Straight front")}</span>
                  </button>
                  <button type="button" aria-pressed={spin} onClick={() => setSpin((on) => !on)} className={`${tool} ${spin ? "bg-brand-amber-soft text-brand-navy" : ""}`} title={t("Auto-rotate")} aria-label={t("Auto-rotate")}>
                    <RotateCw className="size-4 sm:size-3.5" aria-hidden /> <span className={label}>{t("Auto-rotate")}</span>
                  </button>
                </div>
              </div>
            </>
          }
        />
      )}
    </div>
  );
}

/** A collapsible form section (native <details>: keyboard and screen readers work as is). */
function Card({ title, icon, children, defaultOpen = true }: { title: string; icon: ReactNode; children: ReactNode; defaultOpen?: boolean }) {
  return (
    <details open={defaultOpen} className="group rounded-2xl border border-slate-200 bg-white shadow-sm">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-5 py-4 text-sm font-semibold text-brand-navy [&::-webkit-details-marker]:hidden">
        <span className="flex size-7 items-center justify-center rounded-lg bg-brand-amber-soft text-brand-navy">{icon}</span>
        <span className="flex-1">{title}</span>
        <ChevronDown className="size-4 text-slate-400 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="space-y-4 border-t border-slate-100 px-5 pb-5 pt-4">{children}</div>
    </details>
  );
}
