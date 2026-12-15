/** Rooms listed with the models: one list, one filter panel, one search. */
import { ROOM_TYPES, ROOM_TYPE_LABEL, type Collection, type RoomType } from "@/lib/collections/api";
import { cm } from "@/lib/designs/resize";
import { FURNITURE_TYPES, furnitureType } from "@/lib/plan/categories";
import type { CatalogModel } from "@/lib/plan/types";

/** What the browse lists show: a model, or a furnished room. */
export type Piece = CatalogModel & { room?: Collection };

/** The filter panel's kinds: the furniture types, then rooms. */
export const BROWSE_TYPES = [...FURNITURE_TYPES, { id: "rooms", label: "Rooms", words: /^(rooms?|غرف|غرفة|أطقم|طقم)$/i }];

/** Is this piece of the chosen kind? "rooms:salon" is one type of room, "rooms" all of them. */
export const ofType = (p: Piece, type: string) => (type.startsWith("rooms:") ? p.room?.room_type === type.slice(6) : furnitureType(p) === type);

/** The filter panel's rows with how many pieces each has; the types of room (those with any) come under Rooms. */
export const filterRows = (pieces: Piece[]) => [
  ...BROWSE_TYPES.map(({ id, label }) => ({ id, label, sub: false })),
  ...ROOM_TYPES.map((r) => ({ id: `rooms:${r}`, label: ROOM_TYPE_LABEL[r], sub: true })),
].map((row) => ({ ...row, n: pieces.filter((p) => ofType(p, row.id)).length })).filter((row) => !row.sub || row.n > 0);

/** A room in a model's shape, of the type "rooms" (so furnitureType files it there). Its size is its floor, on `room`. */
export const roomPiece = (room: Collection): Piece => ({
  id: room.id, title: room.name, furniture_type: "rooms", thumbnail: room.thumbnail_url, price: null,
  width_m: null, height_m: null, depth_m: null, glb_url: "", company_id: "", company: "", room,
});

/** What a card shows: its page, its kind (an i18n key) and its size, with the unit. */
export function pieceFacts(p: Piece, kind: string | undefined): { href: string; kind?: string; size: string | null; unit: "cm" | "m" } {
  if (p.room) {
    const { width, depth } = p.room.room ?? {};
    return { href: `/collections/${p.id}`, kind: ROOM_TYPE_LABEL[p.room.room_type as RoomType] ?? "Room collection", size: width && depth ? [width, depth].map((v) => Math.round(v * 10) / 10).join(" × ") : null, unit: "m" };
  }
  const size = p.width_m && p.height_m ? [p.width_m, p.height_m, p.depth_m].filter(Boolean).map(cm).join(" × ") : null;
  return { href: `/catalog/models/${p.id}`, kind, size, unit: "cm" };
}
