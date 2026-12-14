import { apiFetch } from "@/lib/api";
import { supabase } from "@/lib/supabase/client";
import { uploadPublicFile } from "@/lib/vendor/storage";
import { makeRequestViews } from "@/lib/designs/requestViews";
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

/** The room request's report: the whole room's picture (`roomPicture`, when the page can take one), each piece drawn
 * in the browser (one after another: `onPiece(n, of)`), then the backend's PDF: the room's page, then each piece's
 * full work order (assembly, schedule and specifications, component drawings). */
export async function roomReport(taskId: string, planId: string, lang: "ar" | "en", onPiece: (n: number, of: number) => void, roomPicture?: () => Promise<Blob | null>): Promise<Blob> {
  const { data, error } = await supabase().from("floor_plans").select("items").eq("id", planId).maybeSingle();
  if (error || !data) throw new Error("The room of this request could not be read.");
  const pieces = roomPieces((data.items ?? []) as PlacedItem[]);
  if (!pieces.length) throw new Error("This room has no pieces with a 3D file.");
  const views: Record<string, RequestViews> = {};
  for (const [i, piece] of pieces.entries()) {
    onPiece(i + 1, pieces.length);
    views[piece.ids[0]] = await makeRequestViews(piece.item.glbUrl, pieceItem(piece.item), lang, `tasks/${taskId}/report/${piece.ids[0]}`, { category: piece.item.category });
  }
  const shot = await roomPicture?.().catch(() => null);
  const room_url = shot ? await uploadPublicFile("", new File([shot], "room.jpg", { type: "image/jpeg" }), `tasks/${taskId}/report`).catch(() => null) : null;
  const page = encodeURIComponent(`${window.location.origin}/tasks/${taskId}`);
  const res = await apiFetch(`/api/tasks/${taskId}/room-report?lang=${lang}&page=${page}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ views, room_url }),
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(typeof body.detail === "string" ? body.detail : body.detail?.message ?? "Could not download the report.");
  }
  return res.blob();
}
