import { apiFetch } from "@/lib/api";
import { supabase } from "@/lib/supabase/client";
import { uploadPublicFile } from "@/lib/vendor/storage";
import { makeRequestViews } from "@/lib/designs/requestViews";
import { mapLimit, viewsKey } from "@/lib/designs/reportCache";
import type { ItemDesign } from "@/lib/designs/schema";
import type { MaterialEdit } from "@/lib/vendor/parts";
import type { PlacedItem } from "@/lib/plan/types";
import type { RequestViews } from "@/lib/tasks";

/** A room's placed piece as a design item, as the backend reads it for the work order (api/reports.py piece_item):
 * its file, its size in the room, its parts and the customer's materials on them. */
export function pieceItem(p: PlacedItem): ItemDesign {
  const names = p.partNames ?? {};
  return {
    source: { model_id: p.modelId, title: p.title, glb_url: p.glbUrl, width_m: p.catalogSize?.width ?? null, height_m: p.catalogSize?.height ?? null, depth_m: p.catalogSize?.depth ?? null },
    dimensions: { width: p.width_m, height: p.height_m, depth: p.depth_m },
    components: p.partDocument ?? { components: Object.entries(names).map(([id, name]) => ({ id, name, editable: false })) },
    material_edits: (p.materialEdits ?? {}) as Record<string, MaterialEdit>,
    removed_parts: p.removedParts ?? [],
  };
}

// Not the carpenter's (as the backend leaves them out, api/reports.py NOT_MADE / LIGHT_WORDS): doors, lights, appliances.
const NOT_MADE = new Set(["door", "lighting", "ceiling_light", "air_conditioner", "tv"]);
const LIGHT_WORDS = /lamp|light|lantern|neon|chandelier|pendant|أباجورة|اباجورة|ابجورة|أباجوره|مصباح|لمبة|إضاءة|اضاءة|كشاف|فانوس|نيون|نجفة/i;

/** The room's pieces a carpenter makes, identical ones together (same model, file, size and materials), as the
 * backend groups them (room_pieces); doors, lights, appliances and pieces without a 3D file are left out. */
export function roomPieces(items: PlacedItem[]): { ids: string[]; item: PlacedItem }[] {
  const groups = new Map<string, { ids: string[]; item: PlacedItem }>();
  for (const p of items) {
    if (NOT_MADE.has(p.category ?? "") || LIGHT_WORDS.test(p.title ?? "") || !p.glbUrl || !p.instanceId) continue;
    const key = JSON.stringify([p.modelId, p.glbUrl, p.width_m, p.height_m, p.depth_m, p.materialEdits ?? {}, p.removedParts ?? []]);
    const g = groups.get(key) ?? { ids: [], item: p };
    g.ids.push(p.instanceId);
    groups.set(key, g);
  }
  return [...groups.values()];
}

const CACHE = "sha2ty:room-views:";
const AT_ONCE = 2; // pieces drawn at once: their downloads and uploads overlap the other's rendering

/** A piece's uploaded drawings: made again only when its model, size, materials or parts changed (or the drawing
 * version did); kept in this browser across downloads and both languages. */
async function pieceViews(taskId: string, item: PlacedItem, fresh: boolean): Promise<RequestViews> {
  const design = pieceItem(item);
  const key = await viewsKey(design, item.category);
  const kept = fresh ? null : localStorage.getItem(CACHE + key);
  if (kept) return JSON.parse(kept) as RequestViews;
  const views = await makeRequestViews(item.glbUrl, design, "en", `tasks/${taskId}/report/${key}`, { category: item.category }, true);
  try {
    localStorage.setItem(CACHE + key, JSON.stringify(views));
  } catch {
    // storage full: the drawings are made again next time
  }
  return views;
}

/** The room request's report: the whole room's picture (`roomPicture`, when the page can take one), each piece drawn
 * in the browser (AT_ONCE at a time, reused when unchanged: `onPiece(done, of)`), then the backend's PDF: the room's
 * page, then one page for every placed piece. */
export async function roomReport(taskId: string, planId: string, lang: "ar" | "en", onPiece: (n: number, of: number) => void, roomPicture?: () => Promise<Blob | null>): Promise<Blob> {
  const { data, error } = await supabase().from("floor_plans").select("items").eq("id", planId).maybeSingle();
  if (error || !data) throw new Error("The room of this request could not be read.");
  const pieces = roomPieces((data.items ?? []) as PlacedItem[]);
  if (!pieces.length) throw new Error("This room has no pieces with a 3D file.");
  const shot = await roomPicture?.().catch(() => null);
  const room = shot ? uploadPublicFile("", new File([shot], "room.jpg", { type: "image/jpeg" }), `tasks/${taskId}/report`).catch(() => null) : Promise.resolve(null);
  const send = async (fresh: boolean) => {
    let done = 0;
    onPiece(1, pieces.length);
    const made = await mapLimit(pieces, AT_ONCE, async (piece) => {
      const views = await pieceViews(taskId, piece.item, fresh);
      onPiece(Math.min(++done + 1, pieces.length), pieces.length);
      return [piece.ids[0], views] as const;
    });
    const page = encodeURIComponent(`${window.location.origin}/tasks/${taskId}`);
    return apiFetch(`/api/tasks/${taskId}/room-report?lang=${lang}&page=${page}`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ views: Object.fromEntries(made), room_url: await room }),
    });
  };
  let res = await send(false);
  // kept drawings the server can no longer read (removed from storage): made again once
  if (res.status === 502) res = await send(true);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(typeof body.detail === "string" ? body.detail : body.detail?.message ?? "Could not download the report.");
  }
  return res.blob();
}
