import { captureViews, type FamilyHints } from "@/lib/designs/captureViews";
import type { ItemDesign, SourceModel } from "@/lib/designs/schema";
import { missingComponents, WORK_ORDER_VERSION } from "@/lib/designs/workOrder";
import { apiFetch } from "@/lib/api";
import type { DesignSpec, RequestViews } from "@/lib/tasks";
import { uploadPublicFile } from "@/lib/vendor/storage";
import type { MaterialEdit } from "@/lib/vendor/parts";

/** The work order's drawings of a saved model (lib/designs/captureViews.ts): each view clean, with its dimensions
 * as data, the appearance reference, and the component schedule; the pictures uploaded under `folder`. `room`: a
 * room report's one page per piece, without the per-component drawings. */
export async function makeRequestViews(glbUrl: string, item: ItemDesign, lang: "ar" | "en", folder: string, hints?: FamilyHints, room = false): Promise<RequestViews> {
  // Every cut component needs its picture in place on the model; a capture that missed one is made once more.
  let wo = await captureViews({ glbUrl, item, lang, hints, room });
  if (!room && missingComponents(wo.schedule, wo.components).length) wo = await captureViews({ glbUrl, item, lang, hints });
  const missing = room ? [] : missingComponents(wo.schedule, wo.components);
  if (missing.length) throw new Error(`The component drawings could not be made (${missing.join(", ")}).`);
  const up = async (blob: Blob, name: string) => {
    const file = new File([blob], name, { type: blob.type || "image/png" });
    try {
      return await uploadPublicFile("", file, folder);
    } catch {
      return uploadPublicFile("", file, folder);
    }
  };
  const pieces = wo.components;
  const seen = new Map<string, number>();
  const names = pieces.flatMap((c) => c.views.map((v) => {
    const key = `${c.ref}-${v.role}`;
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    return n ? `${key}-${n}.png` : `${key}.png`;
  }));
  const [appearance_url, ...urls] = await Promise.all([
    up(wo.appearance, "appearance.png"),
    ...wo.views.map((v) => up(v.image, `${v.key}.png`)),
    ...pieces.flatMap((c) => c.views.map((v) => v.image)).map((image, i) => up(image, names[i])),
  ]);
  const views = wo.views.map((v, i) => ({ key: v.key, width: v.width, height: v.height, camera: v.camera, title: v.title, technical: v.technical, dims: v.dims, blocks: v.blocks, ...(v.parts ? { parts: v.parts } : {}), url: urls[i] }));
  let at = wo.views.length;
  const components = pieces.map((c) => ({
    ref: c.ref, room: c.room, detail: c.detail,
    views: c.views.map((v) => ({ role: v.role, width: v.width, height: v.height, dims: v.dims, summary: v.summary, mark: v.mark, url: urls[at++] })),
  }));
  return {
    version: wo.version, closed_url: urls[0], open_url: urls[1] ?? urls[0], detail_urls: [], overall: wo.overall, scale_known: wo.scaleKnown,
    opened: wo.opened, parts: wo.parts, checks: wo.checks,
    work_order: { complexity: wo.complexity, family: wo.family, validation: wo.validation, views, appearance_url, schedule: wo.schedule, specs: wo.specs, components },
  };
}

/** Drawings to make again: none, older than the work order, or without every component drawn in place (whatever
 * version they claim: a save to a server that did not know a field yet dropped it). */
export const outdatedViews = (spec: DesignSpec | undefined) => {
  if (!spec?.glb_url) return false;
  const wo = spec.views?.work_order;
  if (!spec.views || (spec.views.version ?? 1) < WORK_ORDER_VERSION || !wo) return true;
  return missingComponents(wo.schedule ?? [], wo.components).length > 0;
};

/** The model as the request froze it, in the shape the pictures are made from (the editor's saved item). */
export function itemOfSpec(spec: DesignSpec): ItemDesign {
  const s = spec.source;
  return {
    source: { model_id: s.model_id, title: s.title, vendor_id: s.vendor_id ?? null, width_m: s.width_m ?? null, height_m: s.height_m ?? null, depth_m: s.depth_m ?? null, glb_url: spec.catalogue_glb_url ?? spec.glb_url } as SourceModel,
    dimensions: spec.dimensions ?? undefined,
    components: spec.part_document ?? { components: spec.parts.map((p) => ({ id: p.id, name: p.name, editable: false })) },
    material_edits: Object.fromEntries(spec.materials.map(({ part_id, ...edit }) => [part_id, edit as MaterialEdit])),
  };
}

/** The customer's own request: its pictures made again from the request's frozen model and stored with it. */
export async function refreshTaskViews(taskId: string, spec: DesignSpec, lang: "ar" | "en"): Promise<RequestViews> {
  const views = await makeRequestViews(spec.glb_url!, itemOfSpec(spec), lang, `tasks/${taskId}/views`);
  const res = await apiFetch(`/api/tasks/${taskId}/views`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(views) });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { detail?: string }).detail || `Could not update the request's pictures (${res.status}).`);
  return views;
}
