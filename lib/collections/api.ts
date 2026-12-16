/** Room Collections (backend app/api/collections.py, requirements.md). The scene is the planner's PlanSnapshot. */
import { apiFetch } from "@/lib/api";
import { forgetRequests, shareRequest } from "@/lib/sharedRequest";
import type { PlanSnapshot } from "@/lib/designs/schema";

export const ROOM_TYPES = ["living_room", "salon", "bedroom", "dining_room", "kids_room", "office", "other"] as const;
export type RoomType = (typeof ROOM_TYPES)[number];
export const ROOM_TYPE_LABEL: Record<RoomType, string> = {
  living_room: "Living rooms", salon: "Salons", bedroom: "Bedrooms", dining_room: "Dining rooms", kids_room: "Kids' rooms", office: "Offices", other: "Other rooms",
};

export interface Collection {
  id: string;
  owner_id: string;
  vendor_id: string | null;
  made_by: "customer" | "vendor" | "admin";
  visibility: "private" | "public";
  status: "draft" | "published";
  room_type: string;
  name: string;
  description: string;
  reference_images: string[];
  thumbnail_url: string | null;
  room: { width?: number; depth?: number; height?: number };
  /** The working floor plan (owner only): edited in the planner. */
  plan_id?: string | null;
  current_version_id?: string | null;
  published_version_id: string | null;
  version_count: number;
  updated_at: string;
}

export interface InventoryRow {
  model_id: string;
  design_id: string | null;
  title: string;
  company: string;
  glb_url: string;
  category: string | null;
  width_m: number;
  height_m: number;
  depth_m: number;
  measurement: "estimated" | "confirmed";
  quantity: number;
  instances: string[];
}

export interface CollectionDetail extends Collection {
  version: { id: string; number: number; scene: PlanSnapshot; note: string; created_at: string } | null;
  inventory: InventoryRow[];
  /** An admin is reading: the original may be edited, saved and published. */
  can_edit: boolean;
  /** The signed-in customer's own copy of this room (one per user), when made. */
  my_copy?: { plan_id: string; design_id: string } | null;
}

/** Reads asked at the same moment share one request; a change ends that, so what is read after it is never older. */
function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  if (!init.method) return shareRequest(`collections${path}`, () => send<T>(path, init));
  forgetRequests();
  return send<T>(path, init).finally(forgetRequests);
}

async function send<T>(path: string, init: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await apiFetch(`/api/collections${path}`, { ...init, headers: init.body ? { "Content-Type": "application/json" } : undefined });
  } catch {
    throw new Error("Cannot reach the server. Check your connection and try again.");
  }
  const json = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = json.detail;
    throw new Error(typeof detail === "string" ? detail : Array.isArray(detail) ? detail.map((d: { msg?: string }) => d.msg).join(" ") : `Request failed (${response.status}).`);
  }
  return json as T;
}
const post = <T,>(path: string, body: object) => call<T>(path, { method: "POST", body: JSON.stringify(body) });

export const publicCollections = (roomType?: string) => call<{ collections: Collection[] }>(roomType ? `?room_type=${roomType}` : "").then((r) => r.collections);
export const myCollections = () => call<{ collections: Collection[] }>("/mine").then((r) => r.collections);
export const getCollection = (id: string) => call<CollectionDetail>(`/${id}`);
/** `geometry`: a 2D plan converted to 3D (lib/plan/api createRoomFromImage): the room is that plan. */
export const createCollection = (body: { name: string; room_type: string; width: number; depth: number; height: number; description?: string; geometry?: unknown }) => post<Collection>("", body);
export const updateCollection = (id: string, body: Partial<Pick<Collection, "name" | "room_type" | "description" | "reference_images" | "thumbnail_url">>) =>
  call<Collection>(`/${id}`, { method: "PATCH", body: JSON.stringify(body) });
/** Snapshot the working plan as the next version; refused (409) when someone saved since `expected`. */
export const saveCollectionVersion = (id: string, expected: number, note = "") => post<CollectionDetail>(`/${id}/versions`, { expected_version: expected, note });
export const publishCollection = (id: string, visibility: "public" | "private" = "public") => post<Collection>(`/${id}/publish`, { visibility });
/** The customer's own copy: a floor plan and a room design with this arrangement. */
/** The customer's one private copy: made on the first call, the same copy returned after (idempotent). */
export const customiseCollection = (id: string, title = "") => post<{ plan_id: string; design_id: string; existing: boolean }>(`/${id}/customise`, { title });
export const deleteCollection = (id: string) => call<void>(`/${id}`, { method: "DELETE" });

// ---- furniture from photos and files (backend app/api/room_jobs.py) ----

/** One piece read from a photo: its cut-out, what it is, its estimated size and place (room metres, degrees). */
export interface SceneObject {
  id: string;
  name_en: string;
  name_ar: string;
  category: "furniture" | "lighting" | "decor";
  kind: string;
  box: [number, number, number, number];
  width_m: number;
  height_m: number;
  depth_m: number;
  x_m: number;
  z_m: number;
  rotation_deg: number;
  on: string | null;
  mount: "floor" | "wall" | "ceiling";
  same_as: string | null;
  visible: "full" | "partial";
  hidden: string;
  material: string;
  color: string;
  confidence: number;
  placement_confidence: number;
  /** Signed, short-lived link to its private cut-out. */
  image_url: string;
}

export interface RoomJob {
  id: string;
  collection_id: string;
  method: "room_photo" | "furniture_photos";
  status: "analysing" | "review" | "generating" | "done" | "failed" | "cancelled";
  error: string | null;
  photo_url: string | null;
  scene: { room_type?: string; width_m: number; depth_m: number; height_m: number; objects: SceneObject[]; confidence?: number; scale_confidence?: number; notes?: string; camera?: string };
  items: { id: string; object_id: string; label: string; status: "queued" | "generating" | "done" | "failed" | "cancelled"; attempts: number; error: string | null; model_id: string | null; object_ids: string[]; glb_url: string | null }[];
  progress: number;
}

async function form<T>(path: string, body: FormData, method = "POST", extra: RequestInit = {}): Promise<T> {
  let response: Response;
  forgetRequests();
  try {
    response = await apiFetch(`/api/collections${path}`, { method, body, ...extra }).finally(forgetRequests);
  } catch (err) {
    if (err instanceof DOMException && (err.name === "TimeoutError" || err.name === "AbortError")) {
      throw new Error("The upload took too long. Try again on a faster connection.");
    }
    throw new Error("Cannot reach the server. Check your connection and try again.");
  }
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof json.detail === "string" ? json.detail : `Request failed (${response.status}).`);
  return json as T;
}

/** A furnished room photo read into separate pieces (one vision call; nothing is generated yet). */
export const analyseRoomPhoto = (collectionId: string, photo: File) => {
  const body = new FormData();
  body.append("photo", photo);
  return form<RoomJob>(`/${collectionId}/jobs/room-photo`, body);
};
/** One piece per photo, for review. */
export const furniturePhotos = (collectionId: string, photos: File[], names: string[]) => {
  const body = new FormData();
  photos.forEach((p, i) => { body.append("photos", p); body.append("names", names[i] ?? ""); });
  return form<RoomJob>(`/${collectionId}/jobs/furniture-photos`, body);
};
/** A GLB of one piece: checked, saved as a model and placed in the room. */
/** `place: false`: only checked and saved (the room planner open on this room places it with the mouse). */
export const addGlb = (collectionId: string, file: File, title: string, place = true) => {
  const body = new FormData();
  body.append("file", file);
  body.append("title", title);
  body.append("place", String(place));
  return form<{
    model: { id: string; title: string; glb_url: string; width_m: number; height_m: number; depth_m: number; category?: string };
    check: { ok: boolean; errors: string[]; warnings: string[] };
  }>(`/${collectionId}/glb`, body, "POST", { signal: AbortSignal.timeout(300_000) });
};
export const collectionJobs = (collectionId: string) => call<{ jobs: { id: string; method: string; status: RoomJob["status"]; created_at: string }[] }>(`/${collectionId}/jobs`).then((r) => r.jobs);
export const getJob = (jobId: string) => call<RoomJob>(`/jobs/${jobId}`);
export const saveReview = (jobId: string, room: { width_m: number; depth_m: number; height_m: number }, objects: SceneObject[]) =>
  call<RoomJob>(`/jobs/${jobId}/review`, { method: "PUT", body: JSON.stringify({ ...room, objects }) });
export const replacePiecePhoto = (jobId: string, objectId: string, photo: File) => {
  const body = new FormData();
  body.append("photo", photo);
  return form<{ image_url: string }>(`/jobs/${jobId}/objects/${objectId}/photo`, body, "PUT");
};
export const jobCost = (jobId: string) => call<{ tries: number; left: number | null; provider: string }>(`/jobs/${jobId}/cost`);
export const confirmJob = (jobId: string) => post<RoomJob>(`/jobs/${jobId}/confirm`, {});
/** Moves the job on (the page calls it every few seconds; leaving only pauses it). */
export const advanceJob = (jobId: string) => post<RoomJob>(`/jobs/${jobId}/advance`, {});
export const retryJobItem = (jobId: string, itemId: string) => post<RoomJob>(`/jobs/${jobId}/items/${itemId}/retry`, {});
export const cancelJob = (jobId: string) => post<RoomJob>(`/jobs/${jobId}/cancel`, {});
