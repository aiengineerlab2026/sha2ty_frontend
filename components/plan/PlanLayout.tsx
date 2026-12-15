"use client";

import { openPart } from "@/lib/vendor/animation";
import { kindEnabled } from "@/lib/features";
import { authSession } from "@/lib/auth/client";
import { useT } from "@/lib/i18n";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { RoomRequestDialog } from "@/components/tasks/request/RoomRequestDialog";
import { AppWindow, Armchair, Check, ChevronRight, LayoutGrid, Maximize2, Save, Send, Upload, ChevronUp, Download, Image as ImageIcon, FolderOpen, Globe2, Loader2, LoaderCircle, PaintRoller, Plus, RectangleHorizontal, TriangleAlert, X } from "lucide-react";
import Link from "next/link";
import { addGlb, getCollection, myCollections, publishCollection, saveCollectionVersion, type Collection } from "@/lib/collections/api";
import { arrangement, isLocal, readLocalGlb, roomFor, sharesOrigin, type LocalGlb } from "@/lib/collections/localGlb";
import { uploadPublicFile } from "@/lib/vendor/storage";
import { RoomPhotos } from "@/components/collections/RoomPhotos";
import { Header } from "@/components/shatably/Header";
import { supabase, supabaseConfigured } from "@/lib/supabase/client";
import { apiFetch } from "@/lib/api";
import { API, PlanValidationError, createRoomFromDimensions, createRoomFromImage, listPlans, loadPlan, rebuildFromGeometry, savePlan } from "@/lib/plan/api";
import { downloadBlob } from "@/lib/plan/exportPlan";
import { exportApartmentGlb } from "@/lib/plan/sceneExport";
import type { CameraView } from "@/lib/plan/coordinateSystem";
import { clampTilt, insideWalls, localWarnings, nearestValidSpot, normalizeYaw, restOnSurfaces } from "@/lib/plan/placementValidation";
import { baseHeight, mountFor } from "@/lib/plan/categories";
import { doorPose, doorways, isDoorModel, raiseLintel } from "@/lib/plan/doorFit";
import { clearPendingPlan, stashPlan, takePendingPlan } from "@/lib/plan/pendingPlan";
import type { CatalogModel, PlanGeometry, PlacedItem, PlacedDoor, PlacedRug, PlacedWindow, WallPaint } from "@/lib/plan/types";
import type { VendorProfile } from "@/lib/vendor/types";
import { FloorPlanViewer, rotationKey, turned, type Vec3 } from "./FloorPlanViewer";
import { CompactItemPanel } from "./CompactItemPanel";
import { ModelSidebar } from "./ModelSidebar";
import { ModelDetails } from "./ModelDetails";
import { PlacedItemEditor } from "./PlacedItemEditor";
import type { PartInfo } from "@/lib/vendor/parts";
import { CarpetPicker, PaintPicker, WindowPicker, brushFor, type Brush } from "./PaintPicker";
import { FinishDetails, type Finish } from "./FinishDetails";
import { finishUsage } from "@/lib/plan/pricing";
import type { Carpet, WindowItem } from "@/lib/vendor/types";
import { PlacementWarnings } from "./PlacementWarnings";
import { PlanActions, ViewportToolbar } from "./PlanToolbar";
import { RoomCreationDialog } from "./RoomCreationDialog";
import { PlanCorrection } from "./PlanCorrection";
import { SaveToDesigns } from "@/components/designs/SaveToDesigns";
import { asCatalogModel, DesignVersionNotice, MyCustomisedModels, MyPrivateModels } from "@/components/designs/MyCustomisedModels";
import { designForPlan, designFromPlan, getDesign, savePlanVersion } from "@/lib/designs/api";
import { FitRoomDialog } from "@/components/plan/FitRoomDialog";
import { CustomizeModelDialog } from "@/components/plan/CustomizeModelDialog";
import { bounds, fitArrangement, offsetPolygon } from "@/lib/plan/fitRoom";
import { DebugImages } from "./DebugImages";
import { catalogDimensions, type Dimensions } from "@/lib/plan/modelNormalization";

const LAST_PLAN = "shatably.lastPlan";

/** Remember the open plan (URL ?plan= and this browser) so coming back reopens it. */
function rememberPlan(id: string | null) {
  try {
    if (id) localStorage.setItem(LAST_PLAN, id);
    else localStorage.removeItem(LAST_PLAN);
  } catch {
    // storage blocked: the ?plan= link still works
  }
  const url = new URL(window.location.href);
  if (id) url.searchParams.set("plan", id);
  else url.searchParams.delete("plan");
  window.history.replaceState(null, "", url);
}

/** Same library finish (by id; older snapshots without one compare by look). */
function samePaint(a: WallPaint, b: WallPaint) {
  if (a.paint_id || b.paint_id) return a.paint_id === b.paint_id;
  return a.name === b.name && a.color === b.color && a.texture_url === b.texture_url;
}

/** What a save stores. Detection debug images are diagnostics only: they are not persisted. */
/** The room's inside size and height (the fit dialog starts from it). Typed-in rooms are outlined on the walls'
 * centre lines: their floor is a wall thickness smaller. */
function insideSize(geometry: PlanGeometry) {
  const outline = geometry.rooms.flatMap((r) => r.polygon);
  const box = outline.length ? bounds(outline) : { width: 4, depth: 4 };
  const wall = geometry.source === "dimensions" ? geometry.wall_thickness ?? 0 : 0;
  return { width: Math.max(1, box.width - wall), depth: Math.max(1, box.depth - wall), height: geometry.height || 2.8, thickness: geometry.wall_thickness || 0.12 };
}

/** Design D's project bar for a customer's room copy (navy): back to My designs, the room's name and save state, how to
 * edit, Fit into my room and Save room (one design, new version). */
function RoomCopyBar({ name, status, saving, onFit, onSave, onRequest }: {
  name: string; status: "saving" | "saved" | "failed" | "dirty" | null; saving: boolean; onFit: () => void; onSave: () => void; onRequest?: () => void;
}) {
  const t = useT();
  return (
    <div className="immersive mx-2 mt-2 flex min-h-[56px] items-center gap-2 rounded-[22px] bg-white py-2 pe-2 ps-2 sm:mx-6 sm:mt-4 sm:min-h-[68px] sm:gap-4 sm:py-3 sm:pe-3 sm:ps-5">
      <Link href="/designs" aria-label={t("Back to My designs")} className="grid size-10 shrink-0 place-items-center rounded-xl bg-slate-200 text-brand-navy hover:bg-slate-300">
        <ChevronRight className="size-[18px] rtl:rotate-0 ltr:rotate-180" aria-hidden />
      </Link>
      <div className="flex min-w-0 flex-col gap-0.5">
        <h1 dir="auto" className="truncate text-base font-semibold text-brand-navy sm:text-lg">{name === "Untitled plan" ? t("Untitled plan") : name}</h1>
        {status && (
          <span className={`flex items-center gap-1.5 text-xs ${status === "failed" ? "text-red-700" : status === "saved" ? "text-emerald-700" : "text-amber-700"}`}>
            {status === "saving" ? <LoaderCircle className="size-3 animate-spin" aria-hidden /> : <span className="size-1.5 rounded-full bg-current" aria-hidden />}
            {t(status === "saving" ? "Saving…" : status === "saved" ? "Saved" : status === "failed" ? "Not saved" : "Unsaved changes")}
          </span>
        )}
      </div>
      <span className="hidden h-8 w-px bg-slate-200 md:block" aria-hidden />
      <p className="hidden min-w-[220px] flex-1 text-sm text-slate-500 md:block">{t("Click a piece to move it, then Customize to change its fabrics or colours.")}</p>
      <div className="ms-auto flex shrink-0 items-center gap-2">
        <button type="button" onClick={onFit} className="inline-flex h-11 items-center gap-2 rounded-[14px] bg-brand-amber px-3 sm:px-[18px] text-[15px] font-semibold hover:brightness-95">
          <Maximize2 className="size-4" aria-hidden /> <span className="max-sm:sr-only">{t("Fit into my room")}</span>
        </button>
        {onRequest && (
          <button type="button" disabled={saving} onClick={onRequest} className="inline-flex h-11 items-center gap-2 rounded-[14px] border border-slate-200 bg-white px-3 sm:px-[18px] text-[15px] font-semibold text-brand-navy hover:bg-slate-50 disabled:opacity-60">
            <Send className="size-4" aria-hidden /> <span className="max-sm:sr-only">{t("Request offers")}</span>
          </button>
        )}
        <button type="button" disabled={saving} onClick={onSave} className="inline-flex h-11 items-center gap-2 rounded-[14px] bg-brand-navy px-3 sm:px-[18px] text-[15px] font-semibold text-white hover:bg-brand-navy-hover disabled:opacity-60">
          {saving ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : <Save className="size-4" aria-hidden />} <span className="max-sm:sr-only">{t("Save room")}</span>
        </button>
      </div>
    </div>
  );
}

/** "In the room": the room copy's pieces (Design D's sidebar list); a click selects one in the view. */
function InRoomList({ items, selectedId, onSelect }: { items: PlacedItem[]; selectedId: string | null; onSelect: (id: string) => void }) {
  const t = useT();
  const pieces = items.filter((i) => i.category !== "door");
  return (
    <section className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-4 pb-4 pt-1">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-brand-navy">{t("In the room")}</h2>
        <span className="text-xs text-slate-500">{t("{n} pieces", { n: pieces.length })}</span>
      </div>
      <ul className="flex flex-col gap-1">
        {pieces.map((i) => {
          const on = i.instanceId === selectedId;
          return (
            <li key={i.instanceId}>
              <button type="button" aria-pressed={on} onClick={() => onSelect(i.instanceId)}
                className={`flex w-full items-center gap-2.5 rounded-xl p-1.5 text-start text-[13px] text-brand-navy transition ${on ? "bg-slate-200 ring-[1.5px] ring-inset ring-brand-amber" : "hover:bg-slate-100"}`}>
                <span className="size-8 shrink-0 rounded-[9px]" style={{ background: swatch(i.modelId || i.instanceId) }} aria-hidden />
                <span dir="auto" className="min-w-0 flex-1 truncate">{i.title}</span>
                {on && <span className="text-xs text-slate-500">{t("Selected")}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function planGeometry(geometry: PlanGeometry): PlanGeometry {
  const { debug_images: _debug, ...rest } = geometry;
  return rest;
}

type Snapshot = { items: PlacedItem[]; geometry: PlanGeometry | null };
const HISTORY_MERGE_MS = 450;

export function PlanLayout({ linked = false }: { linked?: boolean } = {}) {
  const t = useT();
  const [vendor, setVendor] = useState<VendorProfile | null>(null);
  const [geometry, setGeometry] = useState<PlanGeometry | null>(null);
  const [items, setItems] = useState<PlacedItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [view, setView] = useState<CameraView>("2d");
  const [showGrid, setShowGrid] = useState(true);
  // Undo / redo cover the whole design: furniture and the geometry (paints, carpets, windows…).
  const [history, setHistory] = useState<Snapshot[]>([]);
  const [future, setFuture] = useState<Snapshot[]>([]);
  const [planId, setPlanId] = useState<string | null>(null);
  const [planName, setPlanName] = useState("Untitled plan");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [allowInvalid, setAllowInvalid] = useState(false);
  const [draft, setDraft] = useState<PlanGeometry | null>(null);
  const [scaleNote, setScaleNote] = useState(false); // the upload's scale was estimated, not printed
  const [problems, setProblems] = useState<string[] | null>(null); // what validation found in an uploaded plan
  const [showRoomSizes, setShowRoomSizes] = useState(false);
  const [showRoomNames, setShowRoomNames] = useState(false);
  const [hideWalls, setHideWalls] = useState(false);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [buildErrors, setBuildErrors] = useState<string[]>([]);
  const [placing, setPlacing] = useState<CatalogModel | null>(null);
  // Catalogue item whose details card is open; "Show in my apartment" starts placing it.
  const [detail, setDetail] = useState<CatalogModel | null>(null);
  // Paint / floor finish / carpet whose details are open; "Apply to apartment" starts using it.
  const [finish, setFinish] = useState<Finish | null>(null);
  const [showDebug, setShowDebug] = useState(false);
  const [tab, setTab] = useState<"models" | "paints" | "carpets" | "windows">("models");
  // Window being placed on a wall (new, or a placed one picked up: `restore` puts it back on Esc).
  const [windowDraft, setWindowDraft] = useState<{ win: Omit<PlacedWindow, "wall_id" | "side" | "along" | "y">; restore?: PlacedWindow } | null>(null);
  // Door being fitted: the next click on a doorway that fits puts it there (picked-up doors keep `restore`).
  // Fitting a door into a doorway: a door model from the catalogue (`model`), or a door photo from a saved plan.
  const [doorDraft, setDoorDraft] = useState<{ door: Omit<PlacedDoor, "opening_id">; model?: CatalogModel; restore?: PlacedDoor } | null>(null);
  const [brush, setBrush] = useState<Brush | null>(null);
  // Carpet being laid (new from the sidebar, or a placed one picked up: `restore` puts it back on Esc).
  const [rugDraft, setRugDraft] = useState<{ rug: Omit<PlacedRug, "x" | "z">; restore?: PlacedRug } | null>(null);
  const [dimensionLines, setDimensionLines] = useState(false);
  // Dismissing hides the current set of warnings; a new or changed warning shows the toast again.
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [issuesOpen, setIssuesOpen] = useState(false);
  const [saveStatus, setSaveStatus] = useState<"saving" | "saved" | "failed" | null>(null);
  const [opening, setOpening] = useState(false);
  // Opened on a room from its link (?plan=, e.g. a room collection being edited): until it is on screen, or if it
  // cannot be opened, the start screen (create a room) is not offered. New room clears it.
  const [linkedPlan, setLinkedPlan] = useState(linked);
  // Saving is explicit (Save → name dialog). savedSnapshot is what was last stored, so the header
  // can show "Unsaved changes"; saveChain keeps saves in order so a new plan's id is reused.
  const [savedSnapshot, setSavedSnapshot] = useState<string | null>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [partId, setPrimaryPart] = useState<string | null>(null);
  // More meshes selected with it (Ctrl / ⌘ + click, or "Select all"): fabric and paint go to all.
  const [alsoParts, setAlsoParts] = useState<string[]>([]);
  /** One mesh on its own (every older call site): the extra selection goes. */
  const setPartId = (id: string | null) => {
    setPrimaryPart(id);
    setAlsoParts([]);
  };
  /** A mesh clicked (in the view or the list): on its own, or with Ctrl / ⌘ held (`add`) added / taken out. */
  const pickPart = (id: string, add = false) => {
    if (!add || !partId) return setPartId(id);
    if (id === partId) {
      setPrimaryPart(alsoParts[0] ?? null);
      setAlsoParts(alsoParts.slice(1));
    } else setAlsoParts(alsoParts.includes(id) ? alsoParts.filter((p) => p !== id) : [...alsoParts, id]);
  };
  /** "Select all" (every id) or "Deselect all" (none). */
  const selectParts = (ids: string[]) => {
    setPrimaryPart(ids[0] ?? null);
    setAlsoParts(ids.slice(1));
  };
  // Each placed item's parts, by instance (in a room copy every piece is ready for a mesh click at once).
  const [partLists, setPartLists] = useState<Record<string, { parts: PartInfo[]; separated: boolean }>>({});
  const editSnap = useRef<PlacedItem | null>(null);
  // Set while a guest is sent to log in with their design stashed: no "leave page?" prompt then.
  const leavingToSave = useRef(false);
  // Phones: the catalogue drawer; picking anything closes it so the plan is visible again.
  const [catalogOpen, setCatalogOpen] = useState(false);
  // Ruler: null = off, else the 0–2 models picked; a third pick starts a new measurement.
  const [measurePoints, setMeasurePoints] = useState<Vec3[] | null>(null); // measuring: points clicked (0–2)
  // Pan tool: on = cancel the current action and let start-drag pan the view.
  const [panning, setPanning] = useState(false);
  const planIdRef = useRef<string | null>(null);
  const saveChain = useRef<Promise<unknown>>(Promise.resolve());
  // A customer's copy of a room set (geometry.room_set): fixed when the plan opens, so no later geometry (a new room
  // fitted, a rebuilt plan) can turn it back into a plain plan; every save writes the flag again.
  const [roomSet, setRoomSet] = useState(false);
  const [fitOpen, setFitOpen] = useState(false);
  const [roomSaving, setRoomSaving] = useState(false);

  const openPlan = useCallback(async (id: string) => {
    setOpening(true);
    setError(null);
    try {
      const plan = await loadPlan(id);
      setSavedSnapshot(JSON.stringify([plan.name, plan.geometry, plan.items]));
      planIdRef.current = plan.id;
      setPlanId(plan.id);
      setPlanName(plan.name);
      setRoomSet(Boolean(plan.geometry?.room_set));
      // eslint-disable-next-line react-hooks/immutability -- a ref flag read by the history effect, never rendered
      quiet.current = true; // opening a plan is a fresh start, not an undo step
      setGeometry(plan.geometry);
      setItems(plan.items ?? []);
      setHistory([]);
      setFuture([]);
      setDraft(null);
      setSaveStatus("saved");
      rememberPlan(plan.id);
    } catch (caught) {
      rememberPlan(null); // deleted or not ours: start fresh instead of retrying every visit
      setError(caught instanceof Error ? t("Could not reopen your last plan: {error}", { error: caught.message }) : t("Could not reopen your last plan."));
    } finally {
      setOpening(false);
    }
  }, []);

  useEffect(() => {
    if (!supabaseConfigured()) return;
    void authSession()
      .then(async ({ data }) => {
        // Guests can design; only saving needs an account.
        setSignedIn(Boolean(data.session));
        setUserId(data.session?.user.id ?? null);
        if (!data.session) return;
        const profile = await supabase().from("vendors").select("*").eq("id", data.session.user.id).maybeSingle();
        setVendor(profile.data);
        // Back from logging in to save a guest design: restore it and ask for its name.
        const pending = takePendingPlan();
        if (pending) {
          setGeometry(pending.geometry);
          setItems(pending.items);
          setPlanName(pending.name);
          setPlanId(null);
          planIdRef.current = null;
          setSavedSnapshot(null);
          setView("2d");
          setSaveOpen(true);
          return;
        }
        // Coming back: reopen the plan in the link, else the one last worked on in this browser.
        let last: string | null = null;
        try {
          last = localStorage.getItem(LAST_PLAN);
        } catch {
          last = null;
        }
        const id = new URLSearchParams(window.location.search).get("plan") ?? last;
        if (id) void openPlan(id);
      });
  }, [openPlan]);

  // History is recorded automatically from every change (see the effect below), so this just sets.
  const pushHistory = (next: PlacedItem[]) => setItems(next);

  // Automatic history: each change pushes the state before it. A burst of changes (a drag, R taps)
  // within HISTORY_MERGE_MS is one step. Undo/redo, opening a plan and size refreshes are not steps.
  const lastSnap = useRef<Snapshot | null>(null);
  const lastChangeAt = useRef(0);
  const quiet = useRef(false); // set before a change that must not be recorded
  useEffect(() => {
    const now: Snapshot = { items, geometry };
    const prev = lastSnap.current;
    lastSnap.current = now;
    if (quiet.current || !prev || !prev.geometry || !geometry) {
      // eslint-disable-next-line react-hooks/immutability -- a ref flag read by the history effect, never rendered
      quiet.current = false;
      return;
    }
    const t = Date.now();
    const newStep = t - lastChangeAt.current > HISTORY_MERGE_MS;
    lastChangeAt.current = t;
    if (!newStep) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setHistory((h) => [...h.slice(-60), prev]);
    setFuture([]);
  }, [items, geometry]);

  const restore = (snap: Snapshot) => {
    // eslint-disable-next-line react-hooks/immutability -- a ref flag read by the history effect, never rendered
    quiet.current = true;
    setItems(snap.items);
    setGeometry(snap.geometry);
  };
  const undo = () => {
    const prev = history.at(-1);
    if (!prev) return;
    setHistory((h) => h.slice(0, -1));
    setFuture((f) => [{ items, geometry }, ...f]);
    restore(prev);
  };
  const redo = () => {
    const next = future[0];
    if (!next) return;
    setFuture((f) => f.slice(1));
    setHistory((h) => [...h, { items, geometry }]);
    restore(next);
  };

  // ⌘/Ctrl+Z undo, ⌘/Ctrl+Shift+Z or Ctrl+Y redo (not while typing in a field).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey)) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable=true]")) return;
      const key = event.key.toLowerCase();
      if (key === "z" && !event.shiftKey) {
        event.preventDefault();
        undo();
      } else if ((key === "z" && event.shiftKey) || key === "y") {
        event.preventDefault();
        redo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // No properties panel: Delete / Backspace removes the selected item.
  useEffect(() => {
    if (!selectedId) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Delete" && event.key !== "Backspace") return;
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      setItems(items.filter((item) => item.instanceId !== selectedId));
      setSelectedId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [items, selectedId]);

  // Only placement problems that could not be fixed automatically reach the user. Detection notes
  // (printed vs measured room sizes) belong to the correction step and catalogue/GLB proportion
  // notes describe the vendor's data, not the plan: neither is shown here.
  const allWarnings = useMemo(() => items.flatMap((item) => item.warnings), [items]);
  const selectedItem = items.find((item) => item.instanceId === selectedId) ?? null;

  // Admins building rooms may let pieces overlap: only the piece-against-piece check is off (walls, doors and height
  // still count). Until the server answers it is off too, so a saved room's pieces are never nudged apart on opening.
  const [admin, setAdmin] = useState<boolean | null>(null);
  const overlapOk = useRef(true);
  useEffect(() => {
    const known = (is: boolean) => { overlapOk.current = is; setAdmin(is); };
    void apiFetch("/api/auth/admin-me").then((r) => r.json()).then((body) => known(Boolean(body?.admin))).catch(() => known(false));
  }, []);

  // Every furniture change passes through here: TVs re-seat on the table under them, then warnings refresh.
  const applyWarnings = useCallback((input: PlacedItem[], geom: PlanGeometry | null) => {
    const list = restOnSurfaces(input);
    return list.map((item) => ({ ...item, warnings: geom ? localWarnings(item, geom, overlapOk.current ? [] : list) : item.warnings }));
  }, []);

  // Not an admin: what loaded before the answer gets the full check.
  useEffect(() => {
    if (admin !== false || !geometry || !items.length) return;
    // eslint-disable-next-line react-hooks/immutability -- a ref flag read by the history effect, never rendered
    quiet.current = true; // a check, not an undo step
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setItems((list) => applyWarnings(list, geometry));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when the answer arrives
  }, [admin]);

  /** Customize a piece (its meshes and materials): Apply keeps the edits, Cancel puts the piece back as it was. */
  const startCustomize = (item: PlacedItem | undefined) => {
    if (!item) return;
    editSnap.current = structuredClone(item);
    setPlacing(null);
    setBrush(null);
    setEditing(true);
  };
  const applyCustomize = () => {
    editSnap.current = null;
    setEditing(false);
    setPartId(null);
  };
  const cancelCustomize = () => {
    const snap = editSnap.current;
    editSnap.current = null;
    setEditing(false);
    setPartId(null);
    if (snap && geometry) setItems((list) => applyWarnings(list.map((item) => (item.instanceId === snap.instanceId ? snap : item)), geometry));
  };

  /** Fix placements instead of reporting them: each listed item that doesn't fit moves to the nearest spot that does. */
  const settle = useCallback(
    (list: PlacedItem[], geom: PlanGeometry | null, ids: string[]) => {
      if (!geom) return list;
      let next = list;
      for (const id of ids) {
        const item = next.find((i) => i.instanceId === id);
        if (!item) continue;
        const spot = nearestValidSpot(item, geom, overlapOk.current ? [] : next);
        if (spot && (spot.x !== item.x || spot.z !== item.z)) next = next.map((i) => (i.instanceId === id ? { ...i, ...spot } : i));
      }
      return applyWarnings(next, geom);
    },
    [applyWarnings],
  );

  const startPlacing = (model: CatalogModel) => {
    // The catalogue size bounds the physical size. Never invent one: without it a model cannot be placed.
    const dims = catalogDimensions(model);
    if (!dims) {
      setError(t("{name} has no width/height/depth in the catalogue. Add its dimensions before placing it.", { name: model.title }));
      return;
    }
    if (isDoorModel(model)) {
      // A door only goes into a doorway: doorways light up by fit, a click fits it there.
      cancelDoor();
      cancelWindow();
      cancelRug();
      setPlacing(null);
      setBrush(null);
      setSelectedId(null);
      setError(null);
      setDoorDraft({
        door: { id: crypto.randomUUID(), doorId: model.id, name: model.title, image_url: model.thumbnail ?? "", width: dims.width, height: dims.height, price: model.price ?? null, price_unit: model.price_unit ?? "item" },
        model,
      });
      return;
    }
    setError(null);
    setSelectedId(null);
    setEditing(false);
    setBrush(null);
    setRugDraft(null);
    setFinish(null); // the model's own details stay open while it follows the mouse
    setPlacing(model); // clicking another model just switches the preview
  };

  /** The placed copy of a model at a spot (its catalogue size; `size`: as rendered). */
  const itemFor = (model: CatalogModel, x: number, z: number, rotationY: number, size: Dimensions, rotationX = 0): PlacedItem | null => {
    if (!geometry) return null;
    const dims = catalogDimensions(model);
    if (!dims) return null;
    const { width, height, depth } = dims;
    return {
      instanceId: crypto.randomUUID(),
      modelId: model.id,
      title: model.title,
      company: model.company,
      glbUrl: model.glb_url,
      // Two states: placed closed; the item panel switches it.
      ...(model.open_glb_url ? { openGlbUrl: model.open_glb_url, state: "closed" as const } : {}),
      width_m: width,
      height_m: height,
      depth_m: depth ?? size.depth, // no catalogue depth: the GLB's own (rendered at the catalogue width)
      size,
      category: model.category ?? "furniture",
      mount: mountFor(model.category),
      // L-shaped corner unit: width × depth is its bounding box (wall A × wall B), arm_m each arm's depth.
      shape: model.shape ?? "straight",
      arm_m: model.shape && model.shape !== "straight" && model.depth_m ? Number(model.depth_m) : undefined,
      price: model.price ?? null,
      price_unit: model.price_unit ?? "item",
      catalogSize: { width, height, depth: depth ?? size.depth },
      // A customised model: its pinned version's look, at its saved size (the size above).
      ...(model.design
        ? { designId: model.design.id, designVersion: model.design.version, materialEdits: model.design.materialEdits, partPoses: model.design.partPoses, partDocument: model.design.partDocument, removedParts: model.design.removedParts }
        : model.parts && model.parts.length > 1
          ? { partDocument: { separated: true, components: model.parts, ...(model.animation ? { animation: model.animation } : {}) } } // movable parts, played in the plan
          : model.components?.animation
            ? { partDocument: model.components }
            : {}),
      x,
      y: baseHeight(mountFor(model.category), geometry.height, size.height),
      z,
      rotation_y: rotationY,
      rotation_x: rotationX,
      warnings: [],
    };
  };

  const placeModel = (model: CatalogModel, x: number, z: number, rotationY: number, size: Dimensions, rotationX = 0) => {
    const next = itemFor(model, x, z, rotationY, size, rotationX);
    if (!next || !geometry) return;
    pushHistory(applyWarnings([...items, next], geometry));
    setSelectedId(next.instanceId);
    setDetail(null); // the placed copy is what you edit; the catalogue card steps aside
    setPlacing(null); // back to normal selection
  };

  // GLB files chosen from this computer: shown from the file itself (a local link) until the room is saved.
  const localFiles = useRef(new Map<string, File>());
  const uploadLocal = async (list: PlacedItem[], geo: PlanGeometry): Promise<{ items: PlacedItem[]; geometry: PlanGeometry }> => {
    const local = [...new Set(list.map((i) => i.glbUrl).filter(isLocal))];
    const rugs = (geo.rugs ?? []).filter((r) => isLocal(r.image_url));
    if (!local.length && !rugs.length) return { items: list, geometry: geo };
    if (!collectionId) throw new Error(t("These 3D files can only be saved in a room collection."));
    const file = (url: string) => {
      const f = localFiles.current.get(url);
      if (!f) throw new Error(t("A 3D file added before reloading the page is gone: add it again."));
      return f;
    };
    const done = new Map<string, { id: string; glb_url: string }>();
    for (const url of local) {
      const { model } = await addGlb(collectionId, file(url), list.find((i) => i.glbUrl === url)!.title, false);
      done.set(url, { id: model.id, glb_url: model.glb_url });
    }
    const images = new Map<string, string>();
    for (const r of rugs) if (!images.has(r.image_url)) images.set(r.image_url, await uploadPublicFile("", file(r.image_url), `collections/${collectionId}/carpets`));
    const items = list.map((i) => (done.has(i.glbUrl) ? { ...i, modelId: done.get(i.glbUrl)!.id, glbUrl: done.get(i.glbUrl)!.glb_url } : i));
    const geometry = { ...geo, rugs: (geo.rugs ?? []).map((r) => (images.has(r.image_url) ? { ...r, image_url: images.get(r.image_url)! } : r)) };
    setItems(items);
    setGeometry(geometry);
    return { items, geometry };
  };
  /** The room rebuilt at a new size (a plan made from dimensions): furniture keeps its size and place, pulled inside
   * the new walls if it would be outside. Returns the new room. */
  const resizeRoom = async (width: number, depth: number, height: number, list: PlacedItem[] = items): Promise<PlanGeometry | null> => {
    if (!geometry) return null;
    // A shaped room (an L from the customer's plan) keeps its shape: its outline scaled to the new size.
    const outline = geometry.rooms?.length === 1 ? geometry.rooms[0].polygon : [];
    const box = outline.length ? bounds(outline) : null;
    const polygon = box && outline.length !== 4 ? outline.map(([x, z]): [number, number] => [((x - box.minX) * width) / box.width, ((z - box.minZ) * depth) / box.depth]) : null;
    const room = await createRoomFromDimensions(polygon
      ? { polygon, height, wall_thickness: geometry.wall_thickness || 0.12, name: planName }
      : { width, depth, height, wall_thickness: geometry.wall_thickness || 0.12, name: planName });
    const next = { ...room, rugs: geometry.rugs, wall_paints: geometry.wall_paints, floor_paints: geometry.floor_paints, ...(geometry.room_set ? { room_set: true } : {}) };
    setGeometry(next);
    const inside = list.map((i) => ({ ...i, x: Math.min(Math.max(i.x, i.width_m / 2), Math.max(i.width_m / 2, width - i.width_m / 2)), z: Math.min(Math.max(i.z, i.depth_m / 2), Math.max(i.depth_m / 2, depth - i.depth_m / 2)) }));
    setItems(applyWarnings(inside, next));
    return next;
  };
  const roomSize = (geo: PlanGeometry) => {
    const pts = (geo.rooms ?? []).flatMap((r) => r.polygon);
    if (!pts.length) return { width: geo.extents?.width ?? 4, depth: geo.extents?.depth ?? 4 };
    return { width: Math.max(...pts.map((p) => p[0])) - Math.min(...pts.map((p) => p[0])), depth: Math.max(...pts.map((p) => p[1])) - Math.min(...pts.map((p) => p[1])) };
  };
  // Only a room made from dimensions (one rectangle) is rebuilt at another size; a plan from a drawing keeps its walls.
  // A customer's room copy is always one room they may resize, whatever it was made from.
  const resizable = Boolean(geometry && (geometry.source === "dimensions" || geometry.room_set || roomSet) && (geometry.rooms ?? []).length <= 1);
  /** Fit to furniture: the room just around everything in it (a walkway all round), furniture moved with it. */
  const fitRoomToFurniture = async () => {
    if (!geometry || !items.length) return;
    const pieces = items.map((i) => {
      const a = (i.rotation_y * Math.PI) / 180;
      return { width: Math.abs(Math.cos(a)) * i.width_m + Math.abs(Math.sin(a)) * i.depth_m, depth: Math.abs(Math.sin(a)) * i.width_m + Math.abs(Math.cos(a)) * i.depth_m, height: i.height_m, centre: [i.x, i.z] as [number, number], bottom: i.y ?? 0 };
    });
    const a = arrangement(pieces);
    await resizeRoom(a.width, a.depth, Math.max(geometry.height || 2.8, a.height), items.map((i, k) => ({ ...i, x: a.places[k].x, z: a.places[k].z })));
  };

  /** GLB files into the room: read here (size from the file), nothing uploaded until the room is saved. Pieces cut
   * from one assembled room keep that room's arrangement and the room is sized around it; separate pieces take free
   * spots, the room growing first when they would not fit. */
  const addLocalGlbs = async (files: File[]): Promise<string[]> => {
    if (!geometry) return [];
    const read: { glb: LocalGlb; model: CatalogModel }[] = [];
    const problems: string[] = [];
    for (const file of files) {
      try {
        const glb = await readLocalGlb(file);
        localFiles.current.set(glb.url, file);
        read.push({ glb, model: { id: `local-${crypto.randomUUID()}`, title: glb.title, width_m: glb.width, height_m: glb.height, depth_m: glb.depth, glb_url: glb.url, thumbnail: null, company_id: "", company: "", category: "furniture" } });
      } catch (e) {
        problems.push(`${file.name}: ${(e as Error).message}`);
      }
    }
    if (!read.length) return problems;
    const pieces = read.map(({ glb }) => glb);
    try {
      if (resizable && !items.length && sharesOrigin(pieces)) {
        const a = arrangement(pieces);
        const placed = read.map(({ model }, k) => {
          const item = itemFor(model, a.places[k].x, a.places[k].z, 0, { width: model.width_m!, height: model.height_m!, depth: model.depth_m! });
          return item ? ({ ...item, y: a.places[k].y, stretch: true } as PlacedItem) : null;
        }).filter((i): i is PlacedItem => Boolean(i));
        const room = await resizeRoom(a.width, a.depth, Math.max(geometry.height || 2.8, a.height), []);
        if (room) {
          pushHistory(applyWarnings(placed, room));
          setSelectedId(null);
        }
        return problems;
      }
      const grown = resizable ? roomFor([...items.map((i) => ({ width: i.width_m, depth: i.depth_m })), ...pieces], roomSize(geometry)) : null;
      const room = grown ? await resizeRoom(grown.width, grown.depth, geometry.height || 2.8) : geometry;
      addModels(read.map((r) => r.model), room ?? geometry, { stretch: true }); // their own files: each side set on its own
    } catch (e) {
      problems.push((e as Error).message);
    }
    return problems;
  };
  /** A carpet from a photo: laid on the floor like a catalogue carpet (it follows the mouse, a click lays it); the
   * image is uploaded when the room is saved. */
  const addCarpetImage = (file: File, width: number, length: number) => {
    const url = URL.createObjectURL(file);
    localFiles.current.set(url, file);
    cancelRug();
    setPlacing(null);
    setBrush(null);
    setRugDraft({ rug: { id: crypto.randomUUID(), carpetId: `local-${crypto.randomUUID()}`, name: file.name.replace(/\.[^.]+$/, ""), image_url: url, width, length, rotation: 0, price: null, price_unit: "item" } });
  };

  /** A piece turned (keys, buttons): next to a wall it must not be pushed through, so it is nudged to the nearest
   * spot inside. */
  const rotateItem = (id: string, rotation: { rotation_y: number; rotation_x: number; rotation_z?: number }) => {
    if (!geometry) return;
    setItems((list) =>
      applyWarnings(
        list.map((item) => {
          if (item.instanceId !== id) return item;
          const turned = { ...item, ...rotation };
          if (insideWalls(turned, geometry)) return turned;
          const spot = nearestValidSpot(turned, geometry, []);
          return spot ? { ...turned, ...spot } : turned;
        }),
        geometry,
      ),
    );
  };
  // Design D: in a room collection the selected piece shows the compact panel; More (or Edit model) opens the full one.
  const [fullFor, setFullFor] = useState<string | null>(null);

  /** Several models into the room at once (uploaded files): each at the nearest free spot from the room's centre,
   * one undo step; the last one selected (drag to move it, its corner handle to resize it). */
  const addModels = (models: CatalogModel[], room: PlanGeometry | null = geometry, extra: Partial<PlacedItem> = {}) => {
    const geometry = room;
    if (!geometry || !models.length) return;
    const pts = (geometry.rooms ?? []).flatMap((r) => r.polygon);
    const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
    const cx = xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : (geometry.extents?.width ?? 4) / 2;
    const cz = zs.length ? (Math.min(...zs) + Math.max(...zs)) / 2 : (geometry.extents?.depth ?? 4) / 2;
    const added: PlacedItem[] = [];
    for (const model of models) {
      const dims = catalogDimensions(model);
      const item = dims && itemFor(model, cx, cz, 0, { width: dims.width, height: dims.height, depth: dims.depth ?? 0.5 });
      if (!item) continue;
      const spot = nearestValidSpot(item, geometry, [...items, ...added]);
      added.push({ ...(spot ? { ...item, x: spot.x, z: spot.z } : item), ...extra }); // no free spot: in the middle, flagged by the checks
    }
    if (!added.length) return;
    pushHistory(applyWarnings([...items, ...added], geometry));
    setSelectedId(added[added.length - 1].instanceId);
    setPlacing(null);
  };

  const applyPaint = (field: "wall_paints" | "floor_paints", key: string) => {
    if (!brush) return;
    setGeometry((g) => {
      if (!g) return g;
      const next = { ...g[field] };
      const current = next[key];
      // Floors toggle: clicking a floor that already has this finish takes it off again.
      const same = field === "floor_paints" && current && brush.paint && samePaint(current, brush.paint);
      if (brush.paint && !same) next[key] = brush.paint;
      else delete next[key];
      return { ...g, [field]: next };
    });
  };

  const cancelWindow = () => {
    const restore = windowDraft?.restore;
    if (restore) setGeometry((g) => (g ? { ...g, placed_windows: [...(g.placed_windows ?? []), restore] } : g));
    setWindowDraft(null);
  };

  const cancelDoor = () => {
    const restore = doorDraft?.restore;
    if (restore) setGeometry((g) => (g ? { ...g, placed_doors: [...(g.placed_doors ?? []), restore] } : g));
    setDoorDraft(null);
  };

  /** The door model stands in the doorway's middle, its width along the wall (doorPose). */
  const fitDoorModel = (model: CatalogModel, openingId: string) => {
    if (!geometry) return;
    const opening = doorways(geometry).find((o) => o.id === openingId);
    const dims = catalogDimensions(model);
    if (!opening || !dims) return;
    const { x, z, yaw } = doorPose(opening);
    // One door per doorway: a door already there (model or saved photo) is replaced.
    const others = items.filter((i) => i.opening_id !== openingId);
    // A door taller than the 2.1 m cut raises the wall piece above the doorway to the door's top.
    setGeometry((g) =>
      g ? { ...g, walls: raiseLintel(g.walls, openingId, dims.height, g.height), placed_doors: (g.placed_doors ?? []).filter((d) => d.opening_id !== openingId) } : g,
    );
    const next: PlacedItem = {
      instanceId: crypto.randomUUID(), modelId: model.id, title: model.title, company: model.company, glbUrl: model.glb_url,
      // No catalogue depth: a door leaf's 5 cm until the GLB is measured (doors skip footprint checks).
      width_m: dims.width, height_m: dims.height, depth_m: dims.depth ?? 0.05, size: { ...dims, depth: dims.depth ?? 0.05 }, category: "door", mount: "floor",
      price: model.price ?? null, price_unit: model.price_unit ?? "item", x, y: 0, z, rotation_y: yaw, rotation_x: 0, opening_id: openingId, warnings: [],
    };
    pushHistory(applyWarnings([...others, next], geometry));
    setSelectedId(next.instanceId);
  };

  useEffect(() => {
    if (!doorDraft) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement) return;
      if (event.key === "Escape") cancelDoor();
      if (doorDraft.restore && (event.key === "Delete" || event.key === "Backspace")) setDoorDraft(null); // picked-up door: delete it
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doorDraft]);

  useEffect(() => {
    // Something was picked from the catalogue (or a placement started): show the plan on phones.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (detail || finish || placing) setCatalogOpen(false);
  }, [detail, finish, placing]);

  useEffect(() => {
    if (!measurePoints) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setMeasurePoints(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [measurePoints]);

  // Switching catalogue type drops whatever was being applied or placed.
  const chooseTab = (t: typeof tab) => {
    setTab(t);
    setBrush(null);
    setPlacing(null);
    cancelRug();
    cancelWindow();
    cancelDoor();
  };

  // Start placing a window: the next click on a wall face puts it there (from the details panel).
  const startWindow = (win: WindowItem) => {
    cancelWindow();
    cancelRug();
    setPlacing(null);
    setBrush(null);
    setWindowDraft({
      win: {
        id: crypto.randomUUID(),
        windowId: win.id,
        name: win.name,
        image_url: win.image_url,
        width: Number(win.width_m),
        height: Number(win.height_m),
        price: win.price == null ? null : Number(win.price),
        price_unit: win.price_unit ?? "item",
      },
    });
  };

  useEffect(() => {
    if (!windowDraft) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement) return;
      if (event.key === "Escape") cancelWindow();
      if (windowDraft.restore && (event.key === "Delete" || event.key === "Backspace")) setWindowDraft(null); // picked-up window: delete it
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // cancelWindow only reads windowDraft
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [windowDraft]);

  // Start laying a carpet: it follows the cursor until a floor click lays it (from the details panel).
  const startRug = (carpet: Carpet) => {
    cancelRug();
    setPlacing(null);
    setBrush(null);
    setRugDraft({
      rug: {
        id: crypto.randomUUID(),
        carpetId: carpet.id,
        name: carpet.name,
        image_url: carpet.image_url,
        width: Number(carpet.width_m),
        length: Number(carpet.length_m),
        rotation: 0,
        price: carpet.price == null ? null : Number(carpet.price),
        price_unit: carpet.price_unit ?? "item",
      },
    });
  };

  const setRugs = (update: (rugs: PlacedRug[]) => PlacedRug[]) => setGeometry((g) => (g ? { ...g, rugs: update(g.rugs ?? []) } : g));

  const cancelRug = () => {
    const restore = rugDraft?.restore;
    if (restore) setRugs((rugs) => [...rugs, restore]);
    setRugDraft(null);
  };

  useEffect(() => {
    if (!brush && !rugDraft) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement) return;
      if (event.key === "Escape") {
        setBrush(null);
        cancelRug();
      }
      const turn = rugDraft ? rotationKey(event) : null;
      if (rugDraft && turn) {
        const rug = rugDraft.rug;
        setRugDraft({
          ...rugDraft,
          rug: turn.axis === "y" ? { ...rug, rotation: normalizeYaw(rug.rotation + turn.step) } : { ...rug, tilt: clampTilt((rug.tilt ?? 0) + turn.step) },
        });
      }
      if (rugDraft?.restore && (event.key === "Delete" || event.key === "Backspace")) setRugDraft(null); // picked-up carpet: delete it
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // cancelRug only reads rugDraft
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brush, rugDraft]);

  const togglePan = () => {
    if (panning) {
      setPanning(false);
      return;
    }
    setPlacing(null); // stop placing / painting / laying / measuring; a carried model goes back (viewer)
    setBrush(null);
    cancelRug();
    cancelWindow();
    setMeasurePoints(null);
    setSelectedId(null);
    setPanning(true);
  };

  // Starting any action leaves the pan tool.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (placing || brush || rugDraft || windowDraft || doorDraft || measurePoints) setPanning(false);
  }, [placing, brush, rugDraft, windowDraft, doorDraft, measurePoints]);

  // H toggles the pan tool (not while typing).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "h" || event.metaKey || event.ctrlKey || event.altKey) return;
      if ((event.target as HTMLElement | null)?.closest("input, textarea, select, [contenteditable=true]")) return;
      if (!geometry) return;
      togglePan();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const [collectionParam] = useState<string | null>(() => (typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("collection")));
  // The open plan is a room collection's room however it was opened (its link, Your plans, the last plan): found by plan.
  const [collectionOf, setCollectionOf] = useState<{ plan: string; id: string } | null>(null);
  useEffect(() => {
    if (!planId || !signedIn) return;
    let live = true;
    myCollections().then((list) => {
      const own = list.find((c) => c.plan_id === planId);
      if (live && own) setCollectionOf({ plan: planId, id: own.id });
    }, () => undefined);
    return () => { live = false; };
  }, [planId, signedIn]);
  const collectionId = collectionParam ?? (collectionOf?.plan === planId ? collectionOf.id : null);
  const roomCopy = roomSet || Boolean(geometry?.room_set);
  const [requestOpen, setRequestOpen] = useState(false);
  const snapshot = geometry ? JSON.stringify([planName, planGeometry(geometry), items]) : null;
  const dirty = Boolean(snapshot && snapshot !== savedSnapshot);

  // Saves run one after another, so a new plan's id is used by every later save.
  const store = (name: string, allow: boolean) => {
    if (!geometry) return Promise.reject(new Error(t("Nothing to save yet.")));
    const run = saveChain.current.then(async () => {
      // 3D files added from this computer are uploaded now (once each, checked by the server), then saved with the room.
      const saving = await uploadLocal(items, geometry);
      const kept = roomCopy ? { ...saving.geometry, room_set: true } : saving.geometry;
      const body = { name, source: kept.source, geometry: planGeometry(kept), items: saving.items, warnings: allWarnings, allow_invalid: allow };
      const stored = JSON.stringify([body.name, body.geometry, body.items]);
      const saved = await savePlan(body, planIdRef.current ?? undefined);
      planIdRef.current = saved.id;
      setSavedSnapshot(stored);
      setPlanId(saved.id);
      rememberPlan(saved.id);
      return saved.id as string;
    });
    saveChain.current = run.catch(() => undefined);
    return run;
  };

  /** From the Save dialog: store under the chosen name. Returns an error message, or null on success. */
  const save = async (name: string, allow: boolean): Promise<string | null> => {
    if (!geometry) return t("Nothing to save yet.");
    setSaveStatus("saving");
    setError(null);
    setPlanName(name);
    try {
      await store(name, allow);
      clearPendingPlan();
      setSaveStatus("saved");
      return null;
    } catch (caught) {
      setSaveStatus("failed");
      return caught instanceof Error ? caught.message : String(caught);
    }
  };

  /** A room copy's one Save: the plan, then the same room design gets a version (My designs, previews and AR read it).
   * Never a second design: the copy's design is found by its plan (made with the copy). Saving anyway is allowed:
   * pieces that do not fit stay flagged for the customer, never dropped. */
  const designToken = useRef<string | null>(null);
  /** Saves the room (plan + a new version of its design); the plan id, or null when it failed (the error shows). */
  const saveRoom = async (): Promise<string | null> => {
    if (!geometry || roomSaving) return null;
    setRoomSaving(true);
    setSaveStatus("saving");
    setError(null);
    try {
      const id = await store(planName.trim() || t("Untitled plan"), true);
      const design = await designForPlan(id);
      designToken.current ??= crypto.randomUUID();
      if (design) await savePlanVersion(design.id, "", designToken.current);
      else await designFromPlan(id);
      designToken.current = null;
      clearPendingPlan();
      setSaveStatus("saved");
      return id;
    } catch (caught) {
      setSaveStatus("failed");
      setError(caught instanceof Error ? caught.message : String(caught));
      return null;
    } finally {
      setRoomSaving(false);
    }
  };

  /** "Fit into my room": the new room replaces this one; the furniture and carpets move into it as one arrangement
   * (never resized, never dropped) and whatever does not fit is flagged in red. The floor paint follows the room. */
  const fitInto = (room: PlanGeometry) => {
    if (!geometry) return;
    const next: PlanGeometry = { ...room, room_set: true };
    const target = next.rooms[0]?.polygon ?? [];
    const inset = (next.wall_thickness ?? 0) / 2;
    const floor = target.length ? offsetPolygon(target, -inset) : target;
    // Every piece at its real catalogue size: nothing stretched to the old room, so the fit is honest.
    const real = items.map((i) => (i.catalogSize ? { ...i, width_m: i.catalogSize.width, height_m: i.catalogSize.height, depth_m: i.catalogSize.depth, sizedByUser: false } : i));
    const fitted = fitArrangement(real, geometry.rugs ?? [], floor, (list) => applyWarnings(list, next).filter((i) => i.warnings.length).length);
    const paint = Object.values(geometry.floor_paints ?? {})[0];
    next.rugs = fitted.rugs;
    if (paint && next.rooms[0]) next.floor_paints = { [next.rooms[0].id]: paint };
    setGeometry(next);
    setItems(applyWarnings(fitted.items, next));
    setSelectedId(null);
    setView("iso");
  };

  // Leaving with unsaved work: let the browser ask first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => {
      if (!leavingToSave.current) event.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  // ?design=<id> (the editor's "View in 3D planner"): once a room is open, that customised model follows the mouse
  // to be placed (its latest saved version). Read once, then dropped from the address.
  const pendingDesign = useRef<string | null>(typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("design"));
  const startPlacingRef = useRef(startPlacing);
  useEffect(() => {
    startPlacingRef.current = startPlacing;
  });
  useEffect(() => {
    const id = pendingDesign.current;
    if (!id || !geometry) return;
    pendingDesign.current = null;
    const url = new URL(window.location.href);
    url.searchParams.delete("design");
    window.history.replaceState(null, "", url);
    void getDesign(id)
      .then(async (design) => {
        const model = design.current ? await asCatalogModel(design, design.current) : null;
        if (!model) throw new Error(t("{name} has no size saved.", { name: design.title }));
        startPlacingRef.current(model);
      })
      .catch((caught: Error) => setError(caught.message));
  }, [geometry, t]);

  return (
    <div className={`flex h-dvh flex-col overflow-hidden ${geometry ? "bg-[#F4F5F7]" : "bg-slate-100"}`}>
      <Header
        vendor={vendor}
        actions={
          geometry ? (
            <>
            <PlanActions
              planName={planName}
              onPlanName={setPlanName}
              busy={busy}
              saveStatus={saveStatus === "saving" || saveStatus === "failed" ? saveStatus : dirty ? "dirty" : saveStatus}
              saveLabel={roomCopy ? "Save room" : undefined}
              onSave={() => {
                if (roomCopy && signedIn) {
                  void saveRoom();
                  return;
                }
                if (signedIn) {
                  // The name is asked once, on the first save; later saves just save (rename in the title).
                  if (!planId) {
                    setSaveOpen(true);
                    return;
                  }
                  void save(planName.trim() || t("Untitled plan"), allowInvalid).then((problem) => {
                    if (problem) {
                      setError(problem);
                      setSaveOpen(true); // e.g. issues need "Save anyway": the dialog offers it
                    }
                  });
                  return;
                }
                // Guest: keep the design, log in, come back here and finish the save.
                if (!geometry || !stashPlan({ name: planName, geometry, items })) {
                  setError(t("This design is too large to keep while you log in. Log in first, then build it again."));
                  return;
                }
                leavingToSave.current = true;
                window.location.assign(`/login?next=${encodeURIComponent("/plan?resume=1")}`);
              }}
              onNew={roomCopy ? undefined : () => {
                setLinkedPlan(false);
                setGeometry(null);
                setDraft(null);
                setItems([]);
                setPlanId(null);
                setPlanName("Untitled plan");
                planIdRef.current = null;
                setSavedSnapshot(null);
                setSaveStatus(null);
                rememberPlan(null);
              }}
            />
            {/* Save to My designs sits with Save, in the app header. */}
            {!collectionId && !roomCopy && (
              <SaveToDesigns
                signedIn={signedIn}
                ensureSaved={async () => (await store(planName.trim() || t("Untitled plan"), allowInvalid)) || planIdRef.current}
              />
            )}
            </>
          ) : undefined
        }
      />
      {/* ?collection=<id>: this plan is a room collection's room (lib/collections): save it into the collection. */}
      {collectionId && geometry && <CollectionBar id={collectionId} save={() => save(planName.trim() || t("Untitled plan"), allowInvalid)}
        status={saveStatus === "saving" || saveStatus === "failed" ? saveStatus : dirty ? "dirty" : saveStatus} />}
      {/* A room collection is saved to the collection (its bar), not to My designs. */}
      {geometry && roomCopy && !collectionId && (
        <RoomCopyBar
          name={planName}
          status={saveStatus === "saving" || saveStatus === "failed" ? saveStatus : dirty ? "dirty" : saveStatus}
          saving={roomSaving}
          onFit={() => setFitOpen(true)}
          onSave={() => void saveRoom()}
          onRequest={signedIn ? () => setRequestOpen(true) : undefined}
        />
      )}
      {geometry && roomCopy && requestOpen && (
        <RoomRequestDialog
          open
          onOpenChange={setRequestOpen}
          name={planName === "Untitled plan" ? t("Untitled plan") : planName}
          geometry={geometry}
          items={items}
          save={async () => (await saveRoom()) ?? Promise.reject(new Error(t("The room could not be saved. Try again.")))}
        />
      )}
      {geometry && roomCopy && (
        <FitRoomDialog
          open={fitOpen}
          onOpenChange={setFitOpen}
          current={insideSize(geometry)}
          onRoom={fitInto}
        />
      )}
      {saveOpen && geometry && (
        <SavePlanDialog
          initialName={planName === "Untitled plan" && !planId ? "" : planName}
          existing={Boolean(planId)}
          warnings={allWarnings}
          allowInvalid={allowInvalid}
          onAllowInvalid={setAllowInvalid}
          onClose={() => setSaveOpen(false)}
          onSave={save}
        />
      )}
      {draft && !geometry ? (
        // Fits the window: the editor's footer (Generate 3D) must never fall below the fold.
        <main className="flex min-h-0 flex-1 flex-col items-center overflow-auto px-4 py-4">
          {error && <p className="mb-3 text-sm text-red-700">{error}</p>}
          <PlanCorrection
            geometry={draft}
            busy={busy}
            errors={buildErrors}
            onCancel={() => setDraft(null)}
            onConfirm={async (state) => {
              setBusy(t("Building 3D…"));
              setBuildErrors([]);
              try {
                const rebuilt = await rebuildFromGeometry(state, draft.height ?? 3);
                setGeometry({ ...rebuilt, preview_image: draft.preview_image, debug_images: draft.debug_images });
                setView("2d"); // a freshly converted plan opens in 2D
                setDraft(null);
                setBusy(null);
              } catch (caught) {
                // The backend refuses invalid geometry instead of inventing a fallback box: show why.
                if (caught instanceof PlanValidationError) setBuildErrors(caught.errors);
                else setError(caught instanceof Error ? caught.message : String(caught));
                setBusy(null);
              }
            }}
          />
        </main>
      ) : !geometry && linkedPlan ? (
        <main className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 bg-[#f7f6f3] p-6 text-center text-sm">
          {error ? (
            <>
              <p className="max-w-md rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-red-700">{error}</p>
              <button type="button" onClick={() => { setError(null); setLinkedPlan(false); }}
                className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg px-3 font-medium text-slate-600 ring-1 ring-slate-200 hover:bg-white hover:text-brand-navy">
                <Plus className="size-4" aria-hidden />{t("New room")}
              </button>
            </>
          ) : (
            <LoaderCircle className="size-6 animate-spin text-slate-400" aria-label={t("Reopening your plan…")} />
          )}
        </main>
      ) : !geometry ? (
        <main className="min-h-0 flex-1 overflow-auto bg-[#f7f6f3]">
          {(error || opening) && (
            <div className="mx-auto w-full max-w-[1400px] px-4 pt-6 sm:px-6">
              {error && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
                  <p>{error}</p>
                </div>
              )}
              {opening && (
                <p className="flex items-center gap-2 text-sm text-slate-500">
                  <LoaderCircle className="size-4 animate-spin" aria-hidden /> {t("Reopening your plan…")}
                </p>
              )}
            </div>
          )}
          <RoomCreationDialog
            busy={busy}
            onDimensions={async (polygon, height, thickness) => {
              setBusy(t("Creating room…"));
              try {
                const room = await createRoomFromDimensions({ polygon, height, wall_thickness: thickness });
                setGeometry(room);
                setView("2d"); // a freshly converted plan opens in 2D
                setBusy(null);
              } catch (caught) {
                setError(caught instanceof Error ? caught.message : String(caught));
                setBusy(null);
              }
            }}
            onImage={async (file, height) => {
              setBusy(t("Analyzing · {p}%", { p: 0 }));
              setError(null);
              setProblems(null);
              try {
                const room = await createRoomFromImage(file, height, ({ stage, percent }) => setBusy(`${t(stage)} · ${percent}%`));
                // Fully automatic: every plan opens in 3D straight away. Problems validation found are listed
                // over the model (it may not match the drawing everywhere); fixing the walls is offered, not required.
                setGeometry(room);
                setView("iso"); // the apartment, elevated and framed whole, looking into the rooms
                setScaleNote(Boolean(room.scale?.estimated));
                const offline = room.warnings.find((w) => w.startsWith("The vision model was unavailable"));
                setProblems(room.validation?.ok ? null : [...(offline ? [offline] : []), ...(room.validation?.errors ?? [])]);
                setBusy(null);
              } catch (caught) {
                setError(caught instanceof Error ? caught.message : String(caught));
                setBusy(null);
              }
            }}
          />
          {signedIn && !opening && (
            <div className="mx-auto w-full max-w-[1400px] px-4 pb-10 sm:px-6">
              <SavedPlans onOpen={(id) => void openPlan(id)} />
            </div>
          )}
        </main>
      ) : (
        <div className="relative flex min-h-0 flex-1 gap-4 px-4 pb-4 pt-4 sm:px-6 sm:pb-6 max-md:flex-col max-md:gap-2 max-md:p-2">
          {/* Design D (studio): three columns under the project bar: the navy catalogue, the room in a light card, the
              navy item panel. Phones: the catalogue is a drawer over the plan (the Catalogue button). */}
          {catalogOpen && <div className="fixed inset-0 z-30 bg-slate-900/30 md:hidden" onClick={() => setCatalogOpen(false)} aria-hidden />}
          <div
            className={`immersive flex ${collectionId ? "w-[340px]" : "w-[300px]"} shrink-0 flex-col overflow-hidden rounded-[22px] bg-white max-md:fixed max-md:inset-y-0 max-md:start-0 max-md:z-40 max-md:w-[min(20rem,88vw)] max-md:rounded-none max-md:transition-transform max-md:duration-200 ${
              catalogOpen ? "" : "max-md:-translate-x-full rtl:max-md:translate-x-full"
            }`}
          >
            <div className="flex items-center justify-between px-3 pt-3 md:hidden">
              <span className="text-sm font-semibold text-brand-navy">{t("Catalogue")}</span>
              <button type="button" aria-label={t("Close catalogue")} onClick={() => setCatalogOpen(false)}
                className="flex size-9 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-brand-navy">
                <X className="size-5" />
              </button>
            </div>
            {(() => {
              const tabs = (collectionId
                ? ([["models", "Furniture", Armchair], ["paints", "Paint", PaintRoller], ["carpets", "Carpets", RectangleHorizontal]] as const)
                : ([["models", "Furniture", Armchair], ["paints", "Paint", PaintRoller], ["carpets", "Carpets", RectangleHorizontal], ["windows", "Windows", AppWindow]] as const).filter(([id]) => kindEnabled(id))
              ) as readonly (readonly ["models" | "paints" | "carpets" | "windows", string, typeof Armchair])[];
              return (
                <div role="tablist" aria-label={t("Catalogue")} className="m-3.5 mb-0 grid shrink-0 gap-1 rounded-[14px] bg-slate-50 p-1"
                  style={{ gridTemplateColumns: `repeat(${Math.min(tabs.length, 2)}, minmax(0, 1fr))` }}>
                  {tabs.map(([id, label, Icon]) => (
                    <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => chooseTab(id)}
                      className={`flex h-10 items-center justify-center gap-2 rounded-[11px] text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-amber/60 ${
                        tab === id ? "bg-brand-amber font-semibold" : "text-slate-600 hover:text-brand-navy"
                      }`}>
                      <Icon className="size-[17px]" aria-hidden /> {t(label)}
                    </button>
                  ))}
                </div>
              );
            })()}
            {/* Page 1 · Room card in sidebar: the room's size first, always in view. */}
            {(collectionId || roomCopy) && (
              <div className="shrink-0 px-3.5 pt-3.5">
                <RoomSize room={{ ...roomSize(geometry), height: geometry.height || 2.8 }} resizable={resizable}
                  onResize={(w, d, h) => resizeRoom(w, d, h).then(() => undefined)} onFit={fitRoomToFurniture} />
              </div>
            )}
            {tab === "models" && collectionId ? (
              <CollectionUpload onUpload={addLocalGlbs}
                items={items} selectedId={selectedId} onSelect={(id) => { setEditing(false); setSelectedId(id); }} />
            ) : tab === "models" && roomCopy ? (
              <InRoomList items={items} selectedId={selectedId} onSelect={(id) => { setEditing(false); setPartId(null); setSelectedId(id); }} />
            ) : tab === "models" ? (
              <>
              <MyCustomisedModels signedIn={signedIn} activeId={placing?.design?.id ?? null} onPlace={startPlacing} />
              <MyPrivateModels signedIn={signedIn} activeId={placing?.id ?? null} onPlace={startPlacing} />
              <ModelSidebar
                activeId={placing?.id ?? detail?.id ?? null}
                onPick={(model) => {
                  setPlacing(null);
                  setFinish(null);
                  setDetail(model);
                }}
              />
              </>
            ) : tab === "paints" ? (
              <PaintPicker
                active={brush}
                detailId={finish?.kind === "paint" ? finish.paint.id : null}
                onPick={(b) => {
                  setFinish(null);
                  setBrush(b);
                }}
                onDetails={(paint) => {
                  setBrush(null);
                  setDetail(null);
                  setFinish({ kind: "paint", paint });
                }}
              />
            ) : tab === "carpets" && collectionId ? (
              <CollectionCarpet onCarpet={addCarpetImage} />
            ) : tab === "carpets" ? (
              <CarpetPicker
                activeId={rugDraft?.rug.carpetId ?? (finish?.kind === "carpet" ? finish.carpet.id : null)}
                onPick={(carpet) => {
                  cancelRug();
                  setPlacing(null);
                  setDetail(null);
                  setFinish({ kind: "carpet", carpet });
                }}
              />
            ) : (
              <WindowPicker
                activeId={windowDraft?.win.windowId ?? (finish?.kind === "window" ? finish.window.id : null)}
                onPick={(win) => {
                  cancelWindow();
                  setPlacing(null);
                  setDetail(null);
                  setFinish({ kind: "window", window: win });
                }}
              />
            )}
          </div>
          {/* Workspace: the viewport fills everything; tools and panels float over it. */}
          <main className="relative min-w-0 flex-1 overflow-hidden rounded-[22px] bg-[#F6F5F3] ring-1 ring-inset ring-[#E6E3DD]">
            <div className="absolute inset-0">
              <FloorPlanViewer
                roomSizes={showRoomSizes}
                roomNames={showRoomNames}
                hideWalls={hideWalls}
                lowWalls={Boolean(collectionId) || roomCopy}
                gallery={Boolean(collectionId) || roomCopy}
                selectedRoomId={roomId}
                // Rooms are picked in 2D only (where the card replaces the room names); 3D clicks never select a room.
                onSelectRoom={geometry.source === "image" ? setRoomId : undefined}
                geometry={geometry}
                items={items}
                selectedId={selectedId}
                view={view}
                showGrid={showGrid}
                editing={editing && !roomCopy}
                partId={partId}
                alsoParts={alsoParts}
                onPickPart={(part, add) => pickPart(part, add)}
                onParts={(id, parts, separated) => setPartLists((all) => ({ ...all, [id]: { parts, separated } }))}
                onCustomize={roomCopy && !editing ? () => startCustomize(items.find((i) => i.instanceId === selectedId)) : undefined}
                onMovable={(id, change) => {
                  // The checked configuration is kept with the item (quietly: not an undo step); a click opens / closes.
                  // eslint-disable-next-line react-hooks/immutability -- a ref flag read by the history effect, never rendered
                  if (change.config) quiet.current = true;
                  setItems((list) =>
                    list.map((item) => {
                      if (item.instanceId !== id) return item;
                      if (change.config) return { ...item, partDocument: { ...(item.partDocument ?? { components: [] }), animation: change.config } };
                      const open = item.animationOpen ?? {};
                      return { ...item, animationOpen: openPart(item.partDocument?.animation, open, change.toggle!, (open[change.toggle!] ?? 0) > 0 ? 0 : 1) };
                    }),
                  );
                }}
                onMeasured={(id, size, areas) => {
                  if (!geometry) return;
                  // eslint-disable-next-line react-hooks/immutability -- a ref flag read by the history effect, never rendered
                  quiet.current = true;
                  setItems((list) =>
                    applyWarnings(
                      list.map((item) => {
                        if (item.instanceId !== id) return item;
                        const surfaceMaterials = item.surfaceMaterials?.map((mat) => (areas[mat.partId] ? { ...mat, area_m2: Math.round(areas[mat.partId] * 100) / 100 } : mat));
                        return { ...item, size, y: baseHeight(item.mount, geometry.height, size.height), surfaceMaterials };
                      }),
                      geometry,
                    ),
                  );
                }}
                onSelect={(id) => {
                  if (id !== selectedId) {
                    setEditing(false);
                    setPartId(null);
                  }
                  setSelectedId(id);
                }}
                placing={placing}
                onPlace={placeModel}
                onCancelPlacing={() => setPlacing(null)}
                paintSurface={brush?.surface ?? null}
                onPaintWall={(key) => applyPaint("wall_paints", key)}
                onPaintFloor={(id) => applyPaint("floor_paints", id)}
                rugDraft={rugDraft?.rug ?? null}
                doorDraft={doorDraft?.door ?? null}
                onPlaceDoor={(placed) => {
                  if (doorDraft?.model) fitDoorModel(doorDraft.model, placed.opening_id);
                  else setGeometry((g) => (g ? { ...g, placed_doors: [...(g.placed_doors ?? []).filter((d) => d.opening_id !== placed.opening_id), placed] } : g));
                  setDoorDraft(null);
                }}
                onPickDoor={(placed) => {
                  if (brush || placing || rugDraft || windowDraft || doorDraft) return;
                  setGeometry((g) => (g ? { ...g, placed_doors: (g.placed_doors ?? []).filter((d) => d.id !== placed.id) } : g));
                  const { opening_id: _o, ...door } = placed;
                  setDoorDraft({ door, restore: placed });
                }}
                windowDraft={windowDraft?.win ?? null}
                onPlaceWindow={(placed) => {
                  setGeometry((g) => (g ? { ...g, placed_windows: [...(g.placed_windows ?? []), placed] } : g));
                  setWindowDraft(null);
                }}
                onPickWindow={(placed) => {
                  if (brush || placing || rugDraft || windowDraft) return;
                  setGeometry((g) => (g ? { ...g, placed_windows: (g.placed_windows ?? []).filter((w) => w.id !== placed.id) } : g));
                  const { wall_id: _w, side: _s, along: _a, y: _y, ...win } = placed;
                  setWindowDraft({ win, restore: placed });
                }}
                onPlaceRug={(x, z) => {
                  if (!rugDraft) return;
                  setRugs((rugs) => [...rugs, { ...rugDraft.rug, x, z }]);
                  setRugDraft(null);
                }}
                onPickRug={(rug) => {
                  if (brush || placing || rugDraft) return;
                  setRugs((rugs) => rugs.filter((r) => r.id !== rug.id));
                  const { x: _x, z: _z, ...rest } = rug;
                  setRugDraft({ rug: rest, restore: rug });
                }}
                dimensionLines={dimensionLines}
                measurePoints={measurePoints}
                panning={panning}
                onMeasurePoint={(p) => setMeasurePoints((m) => (!m ? m : m.length >= 2 ? [p] : [...m, p]))}
                onRotate={rotateItem}
                compactGuide={Boolean(collectionId)}
                overlapOk={admin === true}
                onMove={(id, x, z) => {
                  if (!geometry) return;
                  setItems((list) => applyWarnings(list.map((item) => (item.instanceId === id ? { ...item, x, z } : item)), geometry));
                }}
                onItemNormalized={(id, report) => {
                  // Rendered size (proportions kept) drives collisions; refresh it for loaded plans too, and
                  // re-fit the item if its real size no longer fits where it stands.
                  // A size the customer chose stays put and turns red when it does not fit.
                  if (report.warnings.length && process.env.NODE_ENV !== "production") console.debug("[catalogue size]", id, report.warnings);
                  // eslint-disable-next-line react-hooks/immutability -- a ref flag read by the history effect, never rendered
                  quiet.current = true; // a loaded model reporting its real size is not an undo step
                  setItems((list) => {
                    const mapped = list.map((item) =>
                      item.instanceId === id ? { ...item, size: report.finalSize, y: baseHeight(item.mount, geometry.height, report.finalSize.height) } : item,
                    );
                    return mapped.find((item) => item.instanceId === id)?.sizedByUser ? applyWarnings(mapped, geometry) : settle(mapped, geometry, [id]);
                  });
                }}
                onDrop={(id) => setItems((list) => settle(list, geometry, [id]))}
                onResize={(id, size) => setItems((list) => applyWarnings(list.map((item) => (item.instanceId === id
                  ? { ...item, ...size, sizedByUser: true, catalogSize: item.catalogSize ?? { width: item.width_m, height: item.height_m, depth: item.depth_m } }
                  : item)), geometry))}
              />
            </div>

            <div className="pointer-events-none absolute inset-x-0 top-3 z-10 flex flex-col items-center gap-2 px-3 max-md:top-16">
              {error && (
                <p className="pointer-events-auto max-w-xl rounded-lg border border-red-200 bg-red-50/95 px-3 py-2 text-sm text-red-700 shadow-sm backdrop-blur">{error}</p>
              )}
              {geometry.source === "image" && (
                <div className="pointer-events-auto flex items-center gap-2">
                  {(
                    [
                      ["Room names", showRoomNames, setShowRoomNames],
                      ["Room sizes", showRoomSizes, setShowRoomSizes],
                      ["Hide walls", hideWalls, setHideWalls],
                    ] as const
                  ).map(([label, on, set]) => (
                    <button
                      key={label}
                      type="button"
                      aria-pressed={on}
                      onClick={() => set((v) => !v)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-medium shadow-sm backdrop-blur transition-colors ${on ? "border-brand-navy bg-brand-navy text-white" : "border-slate-200 bg-white/90 text-slate-700 hover:bg-white"}`}
                    >
                      {t(label)}
                    </button>
                  ))}
                  {(["glb_url", "dxf_url"] as const).map((key) =>
                    geometry[key] ? (
                      <a
                        key={key}
                        href={`${API}${geometry[key]}`}
                        download
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white/90 px-2.5 py-1 text-xs font-medium text-slate-700 shadow-sm backdrop-blur hover:bg-white"
                      >
                        <Download className="size-3.5" aria-hidden />
                        {key === "glb_url" ? "GLB" : "DXF"}
                      </a>
                    ) : null,
                  )}
                  {geometry.preview_image && (
                    <details className="group relative">
                      <summary className="cursor-pointer list-none rounded-lg border border-slate-200 bg-white/90 px-2.5 py-1 text-xs font-medium text-slate-700 shadow-sm backdrop-blur hover:bg-white">{t("Original plan")}</summary>
                      {/* eslint-disable-next-line @next/next/no-img-element -- a data URL from the upload */}
                      <img src={geometry.preview_image} alt={t("Original plan")} className="absolute start-0 top-9 z-20 w-80 max-w-[80vw] rounded-lg border border-slate-200 bg-white shadow-lg" />
                    </details>
                  )}
                </div>
              )}
              {(() => {
                const room = roomId ? (geometry.zones?.length ? geometry.zones : geometry.rooms).find((a) => a.id === roomId) : null;
                if (!room) return null;
                const xs = room.polygon.map((p) => p[0]);
                const zs = room.polygon.map((p) => p[1]);
                const w = room.dimensions?.width || Math.max(...xs) - Math.min(...xs);
                const l = room.dimensions?.length || Math.max(...zs) - Math.min(...zs);
                const area = "area_m2" in room && room.area_m2 ? room.area_m2 : w * l;
                const printed = "dimension_source" in room && room.dimension_source === "printed";
                const approx = printed ? "" : "≈ ";
                return (
                  // Pinned to the viewport's right edge (below the dev toggle), clear of the model in the middle.
                  <div className="pointer-events-auto absolute end-3 top-10 w-56 rounded-lg border border-amber-200 bg-white/95 px-3 py-2 text-sm text-slate-700 shadow-sm backdrop-blur max-md:top-24">
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="font-semibold text-brand-navy">{room.name}</span>
                      <button type="button" aria-label={t("Dismiss")} onClick={() => setRoomId(null)} className="text-slate-400 hover:text-slate-700">
                        <X className="size-4" />
                      </button>
                    </div>
                    <dl className="grid grid-cols-2 gap-x-2 tabular-nums">
                      <dt>{t("Width")}</dt>
                      <dd>{approx}{w.toFixed(2)} m</dd>
                      <dt>{t("Length")}</dt>
                      <dd>{approx}{l.toFixed(2)} m</dd>
                      <dt>{t("Area")}</dt>
                      <dd>{approx}{area.toFixed(2)} m²</dd>
                    </dl>
                    <p className="mt-1 text-xs text-slate-500">{t(printed ? "Read from the plan's dimensions" : "Estimated from the drawing's scale")}</p>
                    {(room.kind === "kitchen" || room.kind === "bathroom") && (
                      <p className="mt-2 rounded-md bg-amber-50 px-2 py-1.5 text-xs text-amber-900">
                        {t(room.kind === "kitchen" ? "This is a kitchen. Furnishing kitchens is not supported on our platform yet." : "This is a bathroom. Furnishing bathrooms is not supported on our platform yet.")}
                      </p>
                    )}
                  </div>
                );
              })()}
              {problems && (
                <div role="alert" className="pointer-events-auto max-w-xl rounded-lg border border-amber-300 bg-amber-50/95 px-3 py-2 text-sm text-amber-900 shadow-sm backdrop-blur">
                  <div className="flex items-start gap-3">
                    <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{t("Built from your plan, but some parts may not match the drawing:")}</p>
                      <ul className="mt-1 list-disc space-y-0.5 ps-4 text-xs">
                        {problems.slice(0, 4).map((p) => (
                          <li key={p}>{t(p)}</li>
                        ))}
                      </ul>
                    </div>
                    <button type="button" aria-label={t("Dismiss")} onClick={() => setProblems(null)} className="shrink-0 text-amber-600 hover:text-amber-900">
                      <X className="size-4" />
                    </button>
                  </div>
                  {geometry.walls_px && items.length === 0 && geometry.geometry_source !== "vision" && (
                    <button
                      type="button"
                      className="mt-1 ps-7 text-xs font-semibold underline underline-offset-2 hover:text-amber-950"
                      onClick={() => {
                        setDraft(geometry);
                        setGeometry(null);
                        setProblems(null);
                      }}
                    >
                      {t("Fix the walls")}
                    </button>
                  )}
                </div>
              )}
              {scaleNote && (
                <div role="status" className="pointer-events-auto flex max-w-xl items-center gap-3 rounded-lg border border-sky-200 bg-sky-50/95 px-3 py-2 text-sm text-sky-800 shadow-sm backdrop-blur">
                  <span>{t("Dimensions automatically estimated from your floor plan. Measurements are approximate.")}</span>
                  {geometry.walls_px && items.length === 0 && geometry.geometry_source !== "vision" && (
                    <button
                      type="button"
                      className="shrink-0 font-semibold underline underline-offset-2 hover:text-sky-950"
                      onClick={() => {
                        setDraft(geometry);
                        setGeometry(null);
                        setScaleNote(false);
                      }}
                    >
                      {t("Adjust")}
                    </button>
                  )}
                  <button type="button" aria-label={t("Dismiss")} onClick={() => setScaleNote(false)} className="shrink-0 text-sky-600 hover:text-sky-900">
                    <X className="size-4" />
                  </button>
                </div>
              )}
              {showDebug && geometry.debug_images && (
                <div className="pointer-events-auto max-h-[40%] w-full max-w-4xl overflow-auto rounded-xl border border-white/60 bg-white/80 shadow-lg backdrop-blur-md">
                  <DebugImages images={geometry.debug_images} />
                </div>
              )}
            </div>

            {/* Design D's bottom dock: views, tools, history. */}
            <div className={`pointer-events-none absolute inset-x-0 bottom-5 z-10 flex justify-center px-3 max-md:bottom-2 ${selectedId ? "max-md:hidden" : ""}`}>
                <ViewportToolbar
                  view={view}
                  showGrid={showGrid}
                  showDebug={showDebug}
                  dimensions={dimensionLines}
                  onToggleDimensions={() => setDimensionLines((v) => !v)}
                  measuring={measurePoints !== null}
                  panning={panning}
                  onTogglePan={togglePan}
                  onToggleMeasure={() => {
                    setMeasurePoints((m) => (m ? null : []));
                    setPlacing(null);
                    setBrush(null);
                    cancelRug();
                    cancelWindow();
                    setSelectedId(null);
                  }}
                  canUndo={history.length > 0}
                  canRedo={future.length > 0}
                  onView={setView}
                  onToggleGrid={() => setShowGrid((v) => !v)}
                  onToggleDebug={geometry.debug_images ? () => setShowDebug((v) => !v) : undefined}
                  onUndo={undo}
                  onRedo={redo}
                />
            </div>

            {(() => {
              // Shown only for what auto-fix could not resolve (e.g. a piece wider than any room).
              const key = JSON.stringify(allWarnings);
              const total = allWarnings.length;
              if (!total || dismissed === key || roomCopy) return null; // a room copy shows misfits in red only
              const label = t(total === 1 ? "{n} item doesn't fit" : "{n} items don't fit", { n: total });
              // Collapsed: a small pill in the corner. Expanded: a drawer that grows upward from it.
              return (
                <div role="status" className="absolute bottom-4 start-4 z-10 w-[min(24rem,calc(100%-2rem))]">
                  <div
                    className={`overflow-hidden rounded-2xl border border-amber-200/70 bg-white/90 shadow-lg shadow-slate-900/10 backdrop-blur-md transition-all duration-200 ${
                      issuesOpen ? "" : "w-fit"
                    }`}
                  >
                    {issuesOpen && (
                      <div className="max-h-56 space-y-2.5 overflow-auto border-b border-slate-100 px-4 pb-3 pt-3.5 text-xs">
                        <PlacementWarnings warnings={allWarnings} />
                        {total > 0 && (
                          <label className="flex items-center gap-2 pt-1 text-slate-500">
                            <input type="checkbox" className="accent-brand-navy" checked={allowInvalid} onChange={(event) => setAllowInvalid(event.target.checked)} />
                            {t("Save anyway and record these warnings")}
                          </label>
                        )}
                      </div>
                    )}
                    <div className="flex items-center gap-1 p-1.5">
                      <button
                        type="button"
                        aria-expanded={issuesOpen}
                        onClick={() => setIssuesOpen((v) => !v)}
                        className="flex min-w-0 flex-1 items-center gap-2 rounded-xl px-2 py-1 text-start transition-colors hover:bg-amber-50"
                      >
                        <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-600">
                          <TriangleAlert className="size-3.5" aria-hidden />
                        </span>
                        <span className="truncate text-sm font-medium text-slate-700">{label}</span>
                        <ChevronUp className={`ms-auto size-4 shrink-0 text-slate-400 transition-transform ${issuesOpen ? "" : "rotate-180"}`} aria-hidden />
                      </button>
                      <button
                        type="button"
                        aria-label={t("Dismiss")}
                        onClick={() => {
                          setDismissed(key);
                          setIssuesOpen(false);
                        }}
                        className="flex size-7 shrink-0 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
                      >
                        <X className="size-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })()}

            <button type="button" onClick={() => setCatalogOpen(true)}
              className="absolute start-3 top-3 z-20 inline-flex h-10 items-center gap-2 rounded-full bg-white/90 px-3.5 text-sm font-semibold text-brand-navy shadow-lg ring-1 ring-slate-200 backdrop-blur md:hidden">
              <LayoutGrid className="size-4 text-brand-amber" aria-hidden /> {t("Catalogue")}
            </button>
          </main>
          {/* Design D: the item / finish panel is the third, navy column (gone when nothing is open: empty:hidden).
              Phones: the panel goes under the room (the room shrinks above it), never over the selected piece. */}
          <div className="immersive flex shrink-0 flex-col gap-2 empty:hidden max-md:w-full max-md:[&>aside]:static max-md:[&>aside]:z-auto max-md:[&>aside]:h-[42dvh] max-md:[&>aside]:w-full max-md:[&>aside]:rounded-[22px] max-md:[&>aside]:shadow-none max-md:[&>aside]:overflow-hidden md:[&>aside]:h-auto md:[&>aside]:min-h-0 md:[&>aside]:flex-1 md:[&>aside]:overflow-hidden md:[&>aside]:rounded-[22px] md:[&>aside]:border-0">
          {detail && <ModelDetails key={detail.id} model={detail} onClose={() => setDetail(null)} onShow={() => startPlacing(detail)} />}
          {!detail && !finish && selectedItem?.designId && selectedItem.designVersion && (
            <DesignVersionNotice
              key={`${selectedItem.instanceId}-${selectedItem.designVersion}`}
              item={selectedItem}
              onUpdate={(patch) => pushHistory(applyWarnings(items.map((i) => (i.instanceId === selectedItem.instanceId ? { ...i, ...patch } : i)), geometry!))}
            />
          )}
          {!detail && !finish && selectedItem && collectionId && !editing && fullFor !== selectedItem.instanceId && (
            <CompactItemPanel
              key={selectedItem.instanceId}
              item={selectedItem}
              swatch={swatch(selectedItem.modelId || selectedItem.instanceId)}
              onClose={() => setSelectedId(null)}
              onPatch={(patch) => {
                if (!geometry) return;
                setItems((list) => applyWarnings(list.map((item) => (item.instanceId === selectedItem.instanceId ? { ...item, ...patch } : item)), geometry));
              }}
              onTurn={(axis, step) => rotateItem(selectedItem.instanceId, turned(selectedItem, axis, step))}
              onUpright={() => rotateItem(selectedItem.instanceId, { rotation_y: selectedItem.rotation_y, rotation_x: 0, rotation_z: 0 })}
              onDuplicate={() => {
                if (!geometry) return;
                const copy: PlacedItem = { ...structuredClone(selectedItem), instanceId: crypto.randomUUID(), x: selectedItem.x + 0.4, designId: undefined, warnings: [] };
                pushHistory(applyWarnings([...items, copy], geometry));
                setSelectedId(copy.instanceId);
              }}
              onReset={() => {
                if (!geometry) return;
                const size = selectedItem.catalogSize ?? { width: selectedItem.width_m, height: selectedItem.height_m, depth: selectedItem.depth_m };
                pushHistory(applyWarnings(items.map((i) => (i.instanceId === selectedItem.instanceId
                  ? { ...i, width_m: size.width, height_m: size.height, depth_m: size.depth, sizedByUser: false, rotation_x: 0, rotation_z: 0, materialEdits: {}, partPoses: {}, surfaceMaterials: [] }
                  : i)), geometry));
              }}
              onDelete={() => {
                pushHistory(items.filter((i) => i.instanceId !== selectedItem.instanceId));
                setSelectedId(null);
              }}
              onMore={() => setFullFor(selectedItem.instanceId)}
              onEdit={() => startCustomize(selectedItem)}
            />
          )}
          {!detail && !finish && selectedItem && !(collectionId && !editing && fullFor !== selectedItem.instanceId) && (
            // A room copy customises a piece in its own window (only that model, its meshes clickable); the room
            // behind shows the edits as they are made. Elsewhere the editor stays docked beside the plan.
            <CustomizeModelDialog
              open={roomCopy && editing}
              item={selectedItem}
              partId={partId}
              alsoParts={alsoParts}
              onPickPart={pickPart}
              onParts={(id, parts, separated) => setPartLists((all) => ({ ...all, [id]: { parts, separated } }))}
              onClose={cancelCustomize}
            >
            <PlacedItemEditor
              // A new key when the Customize window opens: it starts on Materials (the docked panel was on Details).
              key={`${selectedItem.instanceId}${roomCopy && editing ? ":customize" : ""}`}
              item={selectedItem}
              parts={partLists[selectedItem.instanceId]?.parts ?? []}
              separated={partLists[selectedItem.instanceId]?.separated ?? false}
              initialTab={roomCopy && editing ? "materials" : undefined}
              embedded={roomCopy && editing}
              partId={partId}
              editing={editing}
              roomCopy={roomCopy}
              canUndo={history.length > 0}
              canRedo={future.length > 0}
              userId={userId}
              onClose={() => {
                setSelectedId(null);
                setEditing(false);
              }}
              onEdit={() => startCustomize(selectedItem)}
              onApply={applyCustomize}
              onCancel={cancelCustomize}
              onUndo={undo}
              onRedo={redo}
              onPickPart={(part, add) => pickPart(part, add)}
              alsoParts={alsoParts}
              onSelectParts={selectParts}
              onPatch={(patch) => {
                if (!geometry || !selectedId) return;
                setItems((list) => applyWarnings(list.map((item) => (item.instanceId === selectedId ? { ...item, ...patch } : item)), geometry));
              }}
              onDuplicate={() => {
                if (!geometry) return;
                const copy: PlacedItem = { ...structuredClone(selectedItem), instanceId: crypto.randomUUID(), x: selectedItem.x + 0.4, designId: undefined, warnings: [] };
                setItems((list) => applyWarnings([...list, copy], geometry));
                setSelectedId(copy.instanceId);
                setEditing(false);
              }}
              onExport={() => {
                void exportApartmentGlb().then((blob) => {
                  if (blob) downloadBlob(blob, "apartment.glb");
                  else setError(t("The apartment is still loading."));
                });
              }}
            />
            </CustomizeModelDialog>
          )}
          {!detail && finish && (
            <FinishDetails
              key={finish.kind === "paint" ? finish.paint.id : finish.kind === "carpet" ? finish.carpet.id : finish.window.id}
              item={finish}
              usage={finish.kind === "paint" ? finishUsage(geometry, finish.paint.id) : undefined}
              applying={
                finish.kind === "paint"
                  ? brush?.paint?.paint_id === finish.paint.id
                  : finish.kind === "carpet"
                    ? rugDraft?.rug.carpetId === finish.carpet.id
                    : windowDraft?.win.windowId === finish.window.id
              }
              onClose={() => {
                setFinish(null);
                setBrush(null);
                cancelRug();
                cancelWindow();
              }}
              onApply={() => {
                // The panel stays open: its usage table updates as floors and walls are finished.
                if (finish.kind === "paint") setBrush(brushFor(finish.paint));
                else if (finish.kind === "carpet") startRug(finish.carpet);
                else startWindow(finish.window);
              }}
              onStop={() => {
                setBrush(null);
                cancelRug();
                cancelWindow();
              }}
            />
          )}
          </div>
        </div>
      )}
    </div>
  );
}

/** "Your plans" on the start screen: reopen any saved plan. */
function SavedPlans({ onOpen }: { onOpen: (id: string) => void }) {
  const t = useT();
  const [plans, setPlans] = useState<{ id: string; name: string; updated_at: string }[] | null>(null);
  useEffect(() => {
    void listPlans()
      .then((r) => setPlans(r.plans))
      .catch(() => setPlans([]));
  }, []);
  if (!plans?.length) return null;
  return (
    <section className="w-full">
      <h2 className="mb-3 text-sm font-semibold text-brand-navy">{t("Your plans")}</h2>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {plans.map((plan) => (
          <li key={plan.id}>
            <button
              type="button"
              onClick={() => onOpen(plan.id)}
              className="flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 text-start shadow-sm transition hover:-translate-y-px hover:border-slate-300 hover:shadow-md"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-brand-amber-soft text-brand-navy">
                <FolderOpen className="size-4" aria-hidden />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-brand-navy">{plan.name}</span>
                <span className="text-xs text-slate-500">{t("Edited")} {new Date(plan.updated_at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Save asks for the plan's name every time (prefilled), so nothing is stored without the user's say. */
function SavePlanDialog({
  initialName,
  existing,
  warnings,
  allowInvalid,
  onAllowInvalid,
  onClose,
  onSave,
}: {
  initialName: string;
  existing: boolean;
  warnings: string[];
  allowInvalid: boolean;
  onAllowInvalid: (v: boolean) => void;
  onClose: () => void;
  onSave: (name: string, allow: boolean) => Promise<string | null>;
}) {
  const t = useT();
  const [name, setName] = useState(initialName);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const blocked = warnings.length > 0 && !allowInvalid;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setProblem(t("Give your plan a name."));
      return;
    }
    setBusy(true);
    const failed = await onSave(name.trim(), allowInvalid);
    setBusy(false);
    if (failed) setProblem(failed);
    else onClose();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="space-y-5">
          <DialogHeader>
            <DialogTitle>{existing ? t("Save plan") : t("Save your plan")}</DialogTitle>
            <DialogDescription>{t("Saved plans reopen when you come back, and are listed under Your plans.")}</DialogDescription>
          </DialogHeader>
          <label className="block space-y-1.5">
            <span className="text-[13px] font-semibold text-slate-700">{t("Plan name")}</span>
            <input
              autoFocus
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setProblem(null);
              }}
              placeholder={t("e.g. Zamalek apartment — living room")}
              maxLength={120}
              className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50/80 px-3.5 text-sm outline-none transition placeholder:text-slate-400 focus:border-brand-amber focus:bg-white focus:ring-4 focus:ring-brand-amber/15"
            />
          </label>
          {warnings.length > 0 && (
            <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3 text-xs text-amber-900">
              <p className="font-semibold">
                {warnings.length} placement {warnings.length === 1 ? "issue" : "issues"} in this plan
              </p>
              <label className="flex items-center gap-2">
                <input type="checkbox" className="accent-brand-navy" checked={allowInvalid} onChange={(e) => onAllowInvalid(e.target.checked)} />
                {t("Save anyway and record them")}
              </label>
            </div>
          )}
          {problem && <p className="rounded-lg border border-red-100 bg-red-50 px-3 py-2 text-sm text-red-700">{problem}</p>}
          <DialogFooter>
            <button type="button" onClick={onClose} disabled={busy} className="h-10 rounded-xl border border-slate-200 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50">
              {t("Cancel")}
            </button>
            <button
              type="submit"
              disabled={busy || blocked}
              title={blocked ? t("Tick “Save anyway” or fix the issues first") : undefined}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-brand-navy px-5 text-sm font-semibold text-white hover:bg-brand-navy-hover disabled:opacity-50"
            >
              {busy && <LoaderCircle className="size-4 animate-spin" aria-hidden />}
              {busy ? t("Saving…") : t("Save")}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Design A · Focused workspace: the bar under the header for a room collection's room. The way back (Room
 * collections / its name), whether it is saved, then its photos, the collection page and Save to collection (the plan
 * saved, its own 3D files uploaded, then snapshotted as the collection's next version; refused when someone saved
 * the collection meanwhile). */
function CollectionBar({ id, save, status }: { id: string; save: () => Promise<string | null>; status: "saving" | "saved" | "failed" | "dirty" | null }) {
  const t = useT();
  const [state, setState] = useState<{ busy?: boolean; error?: string | null; saved?: number; base?: number }>({});
  const [collection, setCollection] = useState<Collection | null>(null);
  const [photos, setPhotos] = useState(false);
  useEffect(() => {
    getCollection(id).then((c) => { setCollection(c); setState({ base: c.version_count }); }, (e: Error) => setState({ error: e.message }));
  }, [id]);
  /** Saves the room as the collection's next version; the version saved, or null when it failed (the error shown). */
  const run = async (): Promise<string | null> => {
    setState((s) => ({ ...s, busy: true, error: null }));
    const problem = await save();
    if (problem) {
      setState((s) => ({ ...s, busy: false, error: problem }));
      return null;
    }
    try {
      const c = await saveCollectionVersion(id, state.base ?? 0);
      setState((s) => ({ ...s, busy: false, base: c.version_count, saved: c.version_count }));
      setCollection((prev) => (prev ? { ...prev, current_version_id: c.current_version_id, version_count: c.version_count } : prev));
      return c.current_version_id ?? null;
    } catch (e) {
      setState((s) => ({ ...s, busy: false, error: (e as Error).message }));
      return null;
    }
  };
  // Publishing: the room as it is now goes public (saved first when it changed, so visitors see what is on screen);
  // published and unchanged, the button takes it back to a private draft.
  const published = collection?.status === "published";
  const upToDate = published && collection?.published_version_id === collection?.current_version_id && status !== "dirty";
  const publish = async () => {
    if (!collection) return;
    if (!upToDate && (status === "dirty" || !collection.current_version_id) && !(await run())) return;
    setState((s) => ({ ...s, busy: true, error: null }));
    try {
      const next = await publishCollection(id, upToDate ? "private" : "public");
      setCollection((prev) => (prev ? { ...prev, ...next } : prev));
      setState((s) => ({ ...s, busy: false }));
    } catch (e) {
      setState((s) => ({ ...s, busy: false, error: (e as Error).message }));
    }
  };
  const count = collection ? new Set([collection.thumbnail_url, ...collection.reference_images].filter(Boolean)).size : 0;
  const shown = state.busy ? "saving" : status;
  const ghost = "inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-[10px] border border-[#E6E2DA] bg-white px-3.5 text-sm text-[#1F2A3D] hover:bg-slate-50";
  return (
    <div className="mx-4 mt-2 rounded-2xl bg-white px-6 py-2.5 shadow-[0_10px_30px_rgba(20,27,45,.12)]">
      <div className="flex flex-wrap items-center gap-4">
        <nav aria-label={t("Room collection")} className="flex items-center gap-2 text-sm text-[#5A6476]">
          <Link href="/collections" className="hover:text-[#1F2A3D]">{t("Room collections")}</Link>
          <span aria-hidden>/</span>
          <span className="text-base font-semibold text-[#1F2A3D]">{collection?.name ?? "…"}</span>
        </nav>
        {shown === "saved" && !state.error && (
          <span className="inline-flex items-center gap-1 rounded-full bg-[#E7F4EC] px-2.5 py-0.5 text-xs text-[#1E6B3A]"><Check className="size-3.5" aria-hidden />{t("Saved")}</span>
        )}
        {shown === "dirty" && <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-0.5 text-xs text-amber-800">{t("Unsaved changes")}</span>}
        {shown === "saving" && <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs text-slate-600"><Loader2 className="size-3.5 animate-spin" aria-hidden />{t("Saving…")}</span>}
        {state.saved ? <span className="text-xs text-[#1E6B3A]">{t("Saved as version {n}", { n: state.saved })}</span> : null}
        {published && <span className="inline-flex items-center gap-1 rounded-full bg-[#E7F4EC] px-2.5 py-0.5 text-xs text-[#1E6B3A]"><Globe2 className="size-3.5" aria-hidden />{t("Public")}</span>}
        {state.error && <span className="max-w-md truncate text-xs text-red-700" title={state.error}>{t(state.error)}</span>}
        <span className="flex-1" />
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => setPhotos((v) => !v)} aria-expanded={photos} className={ghost}>
            <ImageIcon className="size-4" aria-hidden />{t("Room photos")} · {count}
          </button>
          <Link href={`/collections/${id}`} className={ghost}>{t("View collection")}</Link>
          {collection && collection.made_by !== "customer" && (
            <button type="button" onClick={() => void publish()} disabled={state.busy} className={`${ghost} disabled:cursor-not-allowed disabled:opacity-50`}>
              <Globe2 className="size-4" aria-hidden />{t(upToDate ? "Unpublish" : published ? "Publish changes" : "Publish")}
            </button>
          )}
          <button type="button" onClick={() => void run()} disabled={state.busy} className="inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-[10px] bg-[#1F2A3D] px-5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">
            {state.busy && <Loader2 className="size-4 animate-spin" aria-hidden />}{t("Save to collection")}
          </button>
        </div>
      </div>
      {photos && collection && (
        <div className="mt-2.5 rounded-xl border border-[#E6E2DA] bg-[#FBFAF7] p-3">
          <RoomPhotos collection={collection} onChange={(next) => setCollection({ ...collection, ...next })} />
        </div>
      )}
    </div>
  );
}

/** A colour per piece (its swatch in the list), steady for the same piece. */
function swatch(id: string) {
  const palette = ["#4F5D73", "#6B7A90", "#8C6A48", "#C98B6B", "#7A8F6E", "#B07D62", "#5E6E8C", "#9C7B5B"];
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return palette[h % palette.length];
}

/** Design A's furniture tab for a room collection: the room's size, the pieces' own 3D files (drop them on the upload
 * row or choose them), and the pieces in the room (a click selects one: then move, turn or resize it). */
function CollectionUpload({ onUpload, items, selectedId, onSelect }: {
  onUpload: (files: File[]) => Promise<string[]>;
  items: PlacedItem[]; selectedId: string | null; onSelect: (id: string) => void;
}) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [problems, setProblems] = useState<string[]>([]);
  const add = (files: File[]) => {
    const glbs = files.filter((f) => /\.glb$/i.test(f.name));
    if (!glbs.length) return;
    setBusy(true);
    void onUpload(glbs).then(setProblems).finally(() => setBusy(false));
  };
  const pieces = items.filter((i) => i.category !== "door");
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-[18px] overflow-y-auto px-6 py-5">
      {/* Design D: one compact upload button (files may be dropped on it too). */}
      <button type="button" disabled={busy} onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); add([...e.dataTransfer.files]); }}
        title={t("Drop GLB files here or choose them from your device")}
        className={`flex h-12 shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl border-[1.5px] border-dashed text-sm text-brand-navy transition disabled:cursor-not-allowed disabled:opacity-60 ${over ? "border-brand-amber bg-amber-50" : "border-slate-300 bg-slate-50 hover:border-brand-amber"}`}>
        {busy ? <Loader2 className="size-[18px] animate-spin text-brand-amber" /> : <Upload className="size-[18px]" aria-hidden />}{t("Upload GLB models")}
      </button>
      <input ref={input} type="file" accept=".glb,model/gltf-binary" multiple hidden
        onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; add(files); }} />
      {problems.length > 0 && <ul className="space-y-1 text-xs text-red-700">{problems.map((p) => <li key={p}>{p}</li>)}</ul>}
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-semibold text-brand-navy">{t("In the room")}</h2>
          <span className="text-xs text-slate-500">{t("{n} pieces", { n: pieces.length })}</span>
        </div>
        {pieces.length === 0 && <p className="text-xs text-slate-500">{t("Upload your 3D models: they appear here and in the room.")}</p>}
        <ul className="flex flex-col gap-2">
          {pieces.map((i) => {
            const on = i.instanceId === selectedId;
            return (
              <li key={i.instanceId}>
                <button type="button" onClick={() => onSelect(i.instanceId)} aria-pressed={on}
                  className={`flex h-11 w-full cursor-pointer items-center gap-2.5 rounded-[10px] border px-2.5 text-start text-brand-navy transition ${on ? "border-brand-amber bg-brand-amber-soft" : "border-slate-200 bg-white hover:border-slate-300"}`}>
                  <span className="h-3.5 w-[18px] shrink-0 rounded" style={{ background: swatch(i.modelId || i.instanceId) }} aria-hidden />
                  <span dir="auto" className="min-w-0 flex-1 truncate text-[13px]" title={i.title}>{i.title}</span>
                  <span dir="ltr" className="shrink-0 text-[11px] tabular-nums text-slate-500">{i.width_m.toFixed(2)} × {i.depth_m.toFixed(2)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

/** Design A's carpets tab for a room collection: a carpet from its photo, laid on the floor with a click. */
function CollectionCarpet({ onCarpet }: { onCarpet: (file: File, width: number, length: number) => void }) {
  const t = useT();
  const carpet = useRef<HTMLInputElement>(null);
  const [rug, setRug] = useState({ width: 2, length: 3 });
  const field = "mt-1 h-10 w-full rounded-lg border border-slate-200 px-2.5 text-sm text-brand-navy";
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-5">
      <h2 className="text-[15px] font-semibold text-brand-navy">{t("Add a carpet (image)")}</h2>
      <div className="grid grid-cols-2 gap-2">
        {(["width", "length"] as const).map((k) => (
          <label key={k} className="text-xs text-slate-500">
            {t(k === "width" ? "Width" : "Length")} ({t("m")})
            <input type="number" step={0.1} min={0.3} max={12} value={rug[k]} onChange={(e) => setRug((r) => ({ ...r, [k]: Number(e.target.value) }))} className={field} />
          </label>
        ))}
      </div>
      <button type="button" onClick={() => carpet.current?.click()} disabled={!(rug.width > 0 && rug.length > 0)}
        className="flex cursor-pointer items-center gap-3 rounded-xl border-[1.5px] border-dashed border-slate-300 bg-slate-50 p-4 text-start text-brand-navy hover:border-brand-amber disabled:cursor-not-allowed disabled:opacity-60">
        <span className="grid size-10 shrink-0 place-items-center rounded-[10px] border border-slate-200 bg-white"><ImageIcon className="size-5" aria-hidden /></span>
        <span className="flex flex-col gap-0.5">
          <span className="text-sm font-semibold">{t("Choose the carpet's photo")}</span>
          <span className="text-xs text-slate-500">{t("Then click the floor to lay it (2D or 3D); click it again to move it.")}</span>
        </span>
      </button>
      <input ref={carpet} type="file" accept="image/jpeg,image/png,image/webp" hidden
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onCarpet(f, rug.width, rug.length); }} />
    </div>
  );
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/** Page 1's room card: the room's width, depth and height with its floor area (a room made from dimensions is rebuilt
 * at the new size; furniture keeps its size and is moved inside the new walls), Apply and Fit to furniture. */
function RoomSize({ room, resizable, onResize, onFit }: {
  room: { width: number; depth: number; height: number }; resizable: boolean;
  onResize: (width: number, depth: number, height: number) => Promise<void>; onFit: () => Promise<void>;
}) {
  const t = useT();
  const shown = { width: round2(room.width), depth: round2(room.depth), height: round2(room.height) };
  const [draft, setDraft] = useState<typeof shown | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const value = draft ?? shown;
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try { await work(); setDraft(null); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <section aria-labelledby="room-size" className="flex flex-col gap-3.5 rounded-[14px] border border-slate-200 p-4 text-brand-navy">
      <div className="flex items-center justify-between">
        <h2 id="room-size" className="text-base font-bold">{t("Room size")}</h2>
        <span dir="ltr" className="rounded-full bg-slate-50 px-2.5 py-0.5 text-[13px] tabular-nums text-slate-700">{(value.width * value.depth).toFixed(1)} m²</span>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {(["width", "depth", "height"] as const).map((k) => (
          <label key={k} className="flex flex-col gap-1 text-xs font-semibold text-slate-700">
            {t(k === "width" ? "Width" : k === "depth" ? "Depth" : "Height")}
            <span className={`flex h-11 items-center rounded-[10px] border border-slate-200 bg-slate-50 px-2.5 focus-within:border-brand-amber ${resizable ? "" : "opacity-70"}`}>
              <input type="number" step={0.1} min={k === "height" ? 2 : 1} max={k === "height" ? 6 : 30} dir="ltr" value={value[k]} disabled={!resizable}
                onChange={(e) => setDraft({ ...value, [k]: Number(e.target.value) })}
                className="min-w-0 flex-1 border-0 bg-transparent text-center text-base font-semibold tabular-nums outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none" />
              <span className="text-xs font-normal text-slate-500">{t("m")}</span>
            </span>
          </label>
        ))}
      </div>
      {resizable ? (
        <>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" disabled={busy || !draft} onClick={() => void run(() => onResize(value.width, value.depth, value.height))}
              className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-[10px] bg-brand-navy text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">
              {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}{t("Apply")}
            </button>
            <button type="button" disabled={busy} onClick={() => void run(onFit)}
              className="min-h-11 cursor-pointer rounded-[10px] border border-slate-200 bg-white text-sm font-semibold text-brand-navy hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50">{t("Fit to furniture")}</button>
          </div>
          <p className="text-xs leading-normal text-slate-500">{t("Furniture keeps its size; pieces outside the walls are moved inside.")}</p>
        </>
      ) : (
        <p className="text-xs leading-normal text-slate-500">{t("This room comes from a drawing: change its walls in the room editor.")}</p>
      )}
      {error && <p className="text-xs text-red-700">{t(error)}</p>}
    </section>
  );
}
