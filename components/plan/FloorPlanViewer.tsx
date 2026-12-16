"use client";

import { Paintbrush, RotateCcw, RotateCw, Scan } from "lucide-react";
import { assetUrl } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { LoadingModel, Waiting } from "@/components/three/LoadingModel";
import { zoomLimitDistance } from "@/components/three/ZoomLimit";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { EffectComposer, N8AO } from "@react-three/postprocessing";
import { Grid, Html, Line, MapControls, OrthographicCamera, useGLTF } from "@react-three/drei";
import { multiTouch, OrbitControls } from "@/components/three/OrbitControls";
import {
  DoubleSide,
  MOUSE,
  Mesh,
  Plane,
  Raycaster,
  RepeatWrapping,
  SRGBColorSpace,
  Shape,
  TextureLoader,
  Vector2,
  Vector3,
  type Camera,
  type Texture,
  type Group,
  type Material,
  type MeshStandardMaterial,
  type OrthographicCamera as OrthographicCameraImpl,
} from "three";
import { catalogDimensions, normalizeModel, type Dimensions, type NormalizationReport } from "@/lib/plan/modelNormalization";
import { doorFit, doorways, type Doorway } from "@/lib/plan/doorFit";
import { clampTilt, cornerSnap, fitWindowOnWall, liftsOntoTables, localWarnings, slideInsideWalls, normalizeYaw, rugWarnings, surfaceHeight, tilted } from "@/lib/plan/placementValidation";
import { cameraForView, type CameraView } from "@/lib/plan/coordinateSystem";
import { FACADE, GALLERY, GALLERY_FINISH, finishFor, galleryFloorTexture, tileSize, wallSides, wallTexture } from "@/lib/plan/roomMaterials";
import { wallJoints } from "@/lib/plan/wallJoints";
import { baseHeight, mountFor, type Mount } from "@/lib/plan/categories";
import { bindApartmentScene } from "@/lib/plan/sceneExport";

/** World point in metres: x, y (up), z. */
export type Vec3 = [number, number, number];
import type { CatalogModel, PlanGeometry, PlacedDoor, PlacedItem, PlacedRug, PlacedWindow, WallPaint } from "@/lib/plan/types";
import { FurnitureObject } from "./FurnitureObject";
import { PlanAnnotations2D } from "./PlanAnnotations2D";

export function FloorPlanViewer({
  geometry,
  items,
  selectedId,
  view,
  showGrid,
  onSelect,
  placing,
  onPlace,
  onCancelPlacing,
  onMove,
  onRotate,
  onDrop,
  onResize,
  compactGuide = false,
  overlapOk = false,
  onItemNormalized,
  paintSurface = null,
  onPaintWall,
  onPaintFloor,
  rugDraft = null,
  onPlaceRug,
  onPickRug,
  dimensionLines = false,
  roomSizes = false,
  roomNames = false,
  hideWalls = false,
  lowWalls = false,
  gallery = false,
  selectedRoomId = null,
  onSelectRoom,
  windowDraft = null,
  onPlaceWindow,
  onPickWindow,
  doorDraft = null,
  onPlaceDoor,
  onPickDoor,
  measurePoints = null,
  onMeasurePoint,
  panning = false,
  spin = false,
  onSpinStop,
  zoomButtons,
  editing = false,
  partId = null,
  onPickPart,
  onCustomize,
  alsoParts,
  onParts,
  onMeasured,
  onMovable,
}: {
  geometry: PlanGeometry;
  items: PlacedItem[];
  selectedId: string | null;
  view: CameraView;
  showGrid: boolean;
  onSelect: (id: string | null) => void;
  /** Catalogue model being placed (click-to-place), or null. */
  placing: CatalogModel | null;
  onPlace: (model: CatalogModel, x: number, z: number, rotationY: number, size: Dimensions, rotationX: number) => void;
  onCancelPlacing: () => void;
  onMove: (id: string, x: number, z: number) => void;
  /** Turn (Y) / tilt (X) the furniture being carried, in degrees. */
  onRotate?: (id: string, rotation: { rotation_y: number; rotation_x: number; rotation_z?: number }) => void;
  /** A carried item was dropped: the parent fixes its placement if it doesn't fit there. */
  onDrop?: (id: string) => void;
  /** Drag the selected piece's corner handle: its new size (metres, proportions kept). */
  onResize?: (id: string, size: { width_m: number; height_m: number; depth_m: number }) => void;
  /** The item panel holds the turn buttons (design D): the canvas only shows a small hint for the selected piece. */
  compactGuide?: boolean;
  /** Admins building rooms: a piece may be placed over another one. */
  overlapOk?: boolean;
  onItemNormalized: (id: string, report: NormalizationReport) => void;
  /** Paint brush surface: clicking a wall face calls onPaintWall(`${wallId}:L|R`), a floor onPaintFloor(areaId). */
  paintSurface?: "wall" | "floor" | "any" | null;
  onPaintWall?: (key: string) => void;
  onPaintFloor?: (areaId: string) => void;
  /** Carpet being laid: follows the cursor, next floor click lays it. */
  rugDraft?: Omit<PlacedRug, "x" | "z"> | null;
  onPlaceRug?: (x: number, z: number) => void;
  /** Click on a laid carpet: pick it up to move it. */
  onPickRug?: (rug: PlacedRug) => void;
  /** Perimeter dimension lines in the 2D view. */
  dimensionLines?: boolean;
  /** Room name + size labels floating in the 3D views (sizes are approximate when the scale was estimated). */
  roomSizes?: boolean;
  /** Room name labels floating in the 3D views. */
  roomNames?: boolean;
  /** Hide every wall (floors, doors' thresholds and furniture stay): the layout seen from any angle. */
  hideWalls?: boolean;
  /** 3D: every wall cut down to a short kerb (a room collection's editor), so the furniture is always in view. Lintels,
   * sills, windows and doors, which would float above it, are left out. */
  lowWalls?: boolean;
  /** The "Gallery White" shell (room collections): pale oak floors, warm white walls, wherever nothing is painted. */
  gallery?: boolean;
  /** Clicked room (zone id): highlighted; a click on a floor calls onSelectRoom, outside a room clears it. */
  selectedRoomId?: string | null;
  onSelectRoom?: (areaId: string | null) => void;
  /** Window being placed: hovering a wall face previews it there, a click places it. */
  windowDraft?: Omit<PlacedWindow, "wall_id" | "side" | "along" | "y"> | null;
  onPlaceWindow?: (placed: PlacedWindow) => void;
  /** Click on a placed window: pick it up to move it. */
  onPickWindow?: (placed: PlacedWindow) => void;
  /** Door being fitted: only the plan's doorways take it, coloured by whether its size fits. */
  doorDraft?: Omit<PlacedDoor, "opening_id"> | null;
  onPlaceDoor?: (placed: PlacedDoor) => void;
  /** Click on a fitted door: pick it up to move or delete it. */
  onPickDoor?: (placed: PlacedDoor) => void;
  /** Measuring: the items picked so far (0–2); clicking a model adds it instead of picking it up. */
  /** Measuring: the points clicked so far (0–2), world metres; any surface in the model can be clicked. */
  measurePoints?: Vec3[] | null;
  onMeasurePoint?: (point: Vec3) => void;
  /** Pan tool: start-drag pans the view; nothing in the scene reacts to clicks. */
  panning?: boolean;
  /** 3D: a slow 360° turn round the room (the Rotate button) until a hand moves the view. */
  spin?: boolean;
  onSpinStop?: () => void;
  /** Where the 3D view's zoom buttons go, on every device (OrbitControls' `zoomButtons`). Default: at the side, tablets only. */
  zoomButtons?: string;
  /** Edit model: clicks select a mesh and do not pick the furniture up or place a new one. */
  editing?: boolean;
  partId?: string | null;
  onPickPart?: (id: string, add?: boolean) => void;
  /** Meshes selected besides `partId` (outlined too). */
  alsoParts?: string[];
  /** A room copy: a "Customize" button floats above the selected piece (its own window opens). */
  onCustomize?: () => void;
  onParts?: (id: string, parts: import("@/lib/vendor/parts").PartInfo[], separated: boolean) => void;
  onMeasured?: (id: string, size: Dimensions, areas: Record<string, number>) => void;
  onMovable?: (id: string, change: { config?: import("@/lib/vendor/animation").AnimationConfig; toggle?: string }) => void;
}) {
  const t = useT();
  const width = geometry.extents?.width ?? span(geometry, 0);
  const depth = geometry.extents?.depth ?? span(geometry, 1);
  const height = geometry.height ?? 3;
  const cam = cameraForView(view, width, depth, height);
  // Zoom out to a few times the room's size, never so far it is lost; Fit view / Reset camera re-frame it.
  // Zoomed out at most a little past the whole room (fov 45): never a speck in the distance.
  const reach = zoomLimitDistance(Math.hypot(width, depth, height) / 2, 45, 1.5);
  const [frame, setFrame] = useState<{ mode: "fit" | "reset"; n: number }>({ mode: "reset", n: 0 });
  const wrap = useRef<HTMLDivElement>(null);
  // Finishes follow the functional zone (open-plan living/dining/kitchen differ), else the room.
  const areas = useMemo(
    () => (geometry.zones?.length ? geometry.zones : geometry.rooms).map((a) => ({ id: a.id, kind: a.kind ?? "room", polygon: a.polygon })),
    [geometry.zones, geometry.rooms],
  );
  const wallSidesById = useMemo(
    () => new Map(geometry.walls.map((w) => [w.id, wallSides(w.start, w.end, w.thickness, areas)] as const)),
    [geometry.walls, areas],
  );
  // Short walls (3D only: 2D draws the plan's full walls). ponytail: 0.3 m, a prop if rooms need another height.
  const low = lowWalls && view !== "2d";
  const shownWalls = useMemo(
    () => (low ? geometry.walls.filter((w) => !w.elevation).map((w) => ({ ...w, height: Math.min(w.height, LOW_WALL) })) : geometry.walls),
    [low, geometry.walls],
  );
  const camera = useRef<Camera | null>(null);
  const [showDimensions, setShowDimensions] = useState(false);
  // Carry mode: click furniture to pick it up, it follows the cursor on the floor, next click drops it.
  const [carrying, setCarrying] = useState<{ id: string; origin: [number, number] } | null>(null);
  // Resizing with the corner handle: the piece's size and the handle's distance from its centre when the drag began.
  const [resizing, setResizing] = useState<{ id: string; base: { w: number; h: number; d: number }; dist0: number } | null>(null);
  useEffect(() => {
    if (!editing || !carrying) return;
    onDrop?.(carrying.id);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- leaving edit mode drops the carried item once
    setCarrying(null);
  }, [editing, carrying, onDrop]);

  // Switching to the pan tool cancels a carry in progress: the item goes back where it was.
  useEffect(() => {
    if (!panning || !carrying) return;
    onMove(carrying.id, carrying.origin[0], carrying.origin[1]);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCarrying(null);
  }, [panning, carrying, onMove]);
  const [waiting, setWaiting] = useState(0); // models still loading
  const justPicked = useRef(false);
  const is2d = view === "2d";
  const pressAt = useRef<{ x: number; y: number } | null>(null);
  // Window placement: where the window would go on the hovered wall face, or why it can't.
  const [windowHover, setWindowHover] = useState<{ wall: PlanGeometry["walls"][number]; side: "L" | "R"; along: number; y: number; problem: string | null } | null>(null);
  const windowAt = (wall: PlanGeometry["walls"][number], side: "L" | "R", along: number, y: number) => {
    if (!windowDraft) return null;
    const fit = fitWindowOnWall(windowDraft, wall, along, y - (wall.elevation ?? 0));
    return "problem" in fit ? { wall, side, along, y, problem: fit.problem } : { wall, side, along: fit.along, y: fit.y + (wall.elevation ?? 0), problem: null };
  };
  const painting = paintSurface !== null;
  const doorOpenings = useMemo(() => doorways(geometry), [geometry]);
  const [doorHover, setDoorHover] = useState<string | null>(null);
  const doorMessage = (opening: Doorway) => {
    if (!doorDraft) return "";
    const fit = doorFit(doorDraft, opening);
    const size = `${opening.width.toFixed(2)} × ${opening.height.toFixed(2)} m`;
    if (fit.status === "too_big")
      return fit.wide < 0
        ? t("Doesn't fit: {name} is {n} cm wider than this doorway ({size})", { name: doorDraft.name, n: -fit.wide, size })
        : t("Doesn't fit: {name} is {n} cm taller than the room allows ({size})", { name: doorDraft.name, n: fit.over, size });
    if (fit.raised) return t("Fits this doorway ({size}); the wall above is raised to {h} m. Click to fit it", { size, h: doorDraft.height.toFixed(2) });
    if (fit.status === "gap") return t("Fits with a gap: the doorway ({size}) is {w} cm wider and {h} cm taller", { size, w: fit.wide, h: fit.tall });
    return t("Fits this doorway ({size}). Click to fit it", { size });
  };
  const paintWalls = paintSurface === "wall" || paintSurface === "any";
  const paintFloors = paintSurface === "floor" || paintSurface === "any";
  // Carpet at its catalogue width × length must fit the room it is laid in.
  const rugProblem = (x: number, z: number) => (rugDraft ? (rugWarnings({ ...rugDraft, x, z }, geometry)[0] ?? null) : null);

  // Placement preview: position lives in a ref (updated per pointer move, read per frame) so moving
  // the mouse never re-renders React or reloads the model. Only validity changes trigger a render.
  const preview = useRef<{ x: number; z: number } | null>(null);
  const previewSize = useRef<Dimensions | null>(null);
  // Height the preview stands at: a table top under a TV, else the floor (read per frame).
  const previewSurface = useRef(0);
  const [previewRotation, setPreviewRotation] = useState(0);
  const [previewTilt, setPreviewTilt] = useState(0);
  const [previewProblem, setPreviewProblem] = useState<string | null>(null);

  const floorAt = (clientX: number, clientY: number) => {
    const canvas = wrap.current?.querySelector("canvas");
    if (!canvas || !camera.current) return null;
    // NDC relative to the canvas itself, not the page or the wrapper.
    const rect = canvas.getBoundingClientRect();
    const ndc = new Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    return floorPoint(ndc, camera.current);
  };

  // L-shaped corner units: the catalogue arm depth, and a snap into the nearest room corner.
  const placingL = placing?.shape === "l_left" || placing?.shape === "l_right" ? (placing.shape as "l_left" | "l_right") : null;
  const placingArm = placingL && placing?.depth_m ? Number(placing.depth_m) : null;
  const snapToCorner = (x: number, z: number) => {
    const size = previewSize.current;
    if (!placingL || !size || !placing?.width_m) return null;
    const arm = (placingArm ?? 0.6) * (size.width / Number(placing.width_m));
    return cornerSnap({ shape: placingL, width: size.width, depth: size.depth, arm }, geometry, { x, z });
  };

  /** The model being placed as an item at (x, z), or null until its GLB size is known. */
  const previewItem = (x: number, z: number, rotation = previewRotation): PlacedItem | null => {
    const size = previewSize.current;
    if (!placing || !size) return null;
    return {
      instanceId: "__preview__",
      modelId: placing.id,
      title: placing.title,
      company: placing.company,
      glbUrl: placing.glb_url,
      width_m: size.width,
      height_m: size.height,
      depth_m: size.depth,
      size,
      x,
      y: 0,
      z,
      rotation_y: rotation,
      rotation_x: previewTilt,
      category: placing.category,
      mount: mountFor(placing.category),
      shape: placing.shape ?? "straight",
      arm_m: placingArm ?? undefined,
      warnings: [],
    };
  };

  const checkPreview = (x: number, z: number, rotation = previewRotation) => {
    if (!placing) return null;
    const candidate = previewItem(x, z, rotation);
    if (!candidate) return t("Loading model…");
    return localWarnings(candidate, geometry, overlapOk ? [] : items)[0] ?? null;
  };

  useEffect(() => {
    if (!placing) return;
    const keys = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancelPlacing();
      const turn = rotationKey(event);
      if (turn?.axis === "y") setPreviewRotation((r) => normalizeYaw(r + turn.step));
      if (turn?.axis === "x") setPreviewTilt((t) => clampTilt(t + turn.step));
    };
    window.addEventListener("keydown", keys);
    return () => window.removeEventListener("keydown", keys);
  }, [placing, onCancelPlacing]);

  // Re-check where the preview stands when it rotates or switches model.
  useEffect(() => {
    const p = preview.current;
    if (placing && p) setPreviewProblem(checkPreview(p.x, p.z));
    // checkPreview reads the latest props; re-run only on these changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewRotation, previewTilt, placing]);

  // Re-check the carpet preview where it stands when it rotates (R) or a new carpet is picked.
  useEffect(() => {
    const p = preview.current;
    if (rugDraft && p) setPreviewProblem(rugProblem(p.x, p.z));
    // rugProblem reads the latest props; re-run only when the draft changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rugDraft]);

  const pick = (item: PlacedItem) => {
    if (panning) return; // panning: nothing is picked up or selected
    if (rugDraft || windowDraft || doorDraft || painting) return; // placing something else: no other selection
    if (measurePoints) return; // measuring: a click is a measure point (MeasureClicks), nothing is picked up
    if (placing) return; // clicks during placement place the new model, they do not pick others up
    justPicked.current = true; // this click selects the piece; it is not a click on the floor
    // A click toggles: on the selected model it deselects it.
    onSelect(item.instanceId === selectedId ? null : item.instanceId);
  };
  /** The left button pressed on a piece: it follows the mouse only while the button is held, and drops on release. */
  const press = (item: PlacedItem) => {
    if (multiTouch() || panning || rugDraft || windowDraft || doorDraft || painting || measurePoints || placing || resizing) return;
    if (editing || item.category === "door") return; // editing selects a mesh; a fitted door stays in its doorway
    onSelect(item.instanceId);
    setCarrying({ id: item.instanceId, origin: [item.x, item.z] });
  };
  const release = () => {
    if (!carrying) return;
    setCarrying(null);
    onDrop?.(carrying.id);
  };

  useEffect(() => {
    if (!carrying) return;
    const cancel = (event: KeyboardEvent) => {
      const turn = rotationKey(event);
      const item = items.find((i) => i.instanceId === carrying.id);
      if (turn && item && onRotate) {
        onRotate(carrying.id, turned(item, turn.axis, turn.step));
        return;
      }
      if (event.key !== "Escape") return;
      onMove(carrying.id, carrying.origin[0], carrying.origin[1]);
      setCarrying(null);
    };
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, [carrying, onMove, onRotate, items]);

  // The selected piece turns with the same keys while it is not being moved.
  const chosen = !carrying && !placing && !editing ? items.find((i) => i.instanceId === selectedId && i.category !== "door") ?? null : null;
  useEffect(() => {
    if (!chosen || !onRotate) return;
    const onKey = (event: KeyboardEvent) => {
      const turn = rotationKey(event);
      if (!turn) return;
      event.preventDefault();
      onRotate(chosen.instanceId, turned(chosen, turn.axis, turn.step));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [chosen, onRotate]);

  return (
    <div
      ref={wrap}
      style={gallery ? { background: GALLERY.bg } : undefined}
      className={`relative h-full min-h-[480px] ${gallery ? "" : "bg-[#F6F5F3]"} ${carrying ? "cursor-grabbing" : panning ? "cursor-grab active:cursor-grabbing" : placing || painting || rugDraft || windowDraft ? "cursor-crosshair" : ""}`}
      onPointerMove={(event) => {
        const hit = floorAt(event.clientX, event.clientY);
        if (resizing) {
          const item = items.find((i) => i.instanceId === resizing.id);
          if (!hit || !item || !onResize) return;
          // Proportional: the handle's distance from the centre over where it started (never below 20 cm, at most 10×).
          const k = Math.max(0.2 / Math.max(resizing.base.w, resizing.base.d), Math.min(10, Math.hypot(hit.x - item.x, hit.z - item.z) / resizing.dist0));
          const r = (v: number) => Math.round(v * k * 1000) / 1000;
          onResize(item.instanceId, { width_m: r(resizing.base.w), height_m: r(resizing.base.h), depth_m: r(resizing.base.d) });
          return;
        }
        if (rugDraft) {
          preview.current = hit ? { x: hit.x, z: hit.z } : null;
          setPreviewProblem(hit ? rugProblem(hit.x, hit.z) : t("Point at a room floor."));
          return;
        }
        if (placing) {
          const snap = hit ? snapToCorner(hit.x, hit.z) : null;
          if (snap) {
            // Near a room corner an L unit sits into it, each arm along a wall.
            preview.current = { x: snap.x, z: snap.z };
            if (snap.rotation !== previewRotation) setPreviewRotation(snap.rotation);
            setPreviewProblem(checkPreview(snap.x, snap.z, snap.rotation));
            return;
          }
          // The preview never crosses a wall: past one, it slides along it from where it last stood.
          const last = preview.current ?? hit;
          const from = last && previewItem(last.x, last.z);
          const at = hit && from ? slideInsideWalls(from, hit, geometry) : hit;
          preview.current = at ? { x: at.x, z: at.z } : null;
          previewSurface.current = at && liftsOntoTables(placing.category, placing.title, placing.height_m ?? 1) ? surfaceHeight({ instanceId: "__preview__", x: at.x, z: at.z }, items) : 0;
          setPreviewProblem(at ? checkPreview(at.x, at.z) : t("Point at the floor."));
          return;
        }
        if (!carrying) return;
        const carried = items.find((i) => i.instanceId === carrying.id);
        if (hit && carried && (carried.shape === "l_left" || carried.shape === "l_right")) {
          // Carrying an L unit: it drops into a room corner the same way it does when first placed.
          const size = carried.size ?? { width: carried.width_m, height: carried.height_m, depth: carried.depth_m };
          const arm = (carried.arm_m ?? 0.6) * (carried.width_m ? size.width / carried.width_m : 1);
          const snap = cornerSnap({ shape: carried.shape, width: size.width, depth: size.depth, arm }, geometry, { x: hit.x, z: hit.z });
          if (snap) {
            if (snap.rotation !== carried.rotation_y) onRotate?.(carried.instanceId, { rotation_y: snap.rotation, rotation_x: carried.rotation_x ?? 0 });
            onMove(carried.instanceId, snap.x, snap.z);
            return;
          }
        }
        if (hit) {
          // A carried model slides along the walls; it never leaves the rooms.
          const target = { x: clamp(hit.x, 0, width), z: clamp(hit.z, 0, depth) };
          const at = carried ? slideInsideWalls(carried, target, geometry) : target;
          onMove(carrying.id, at.x, at.z);
        }
      }}
      onPointerDown={(event) => {
        pressAt.current = { x: event.clientX, y: event.clientY };
      }}
      onPointerUp={() => { if (resizing) setResizing(null); release(); }}
      onPointerLeave={() => { if (resizing) setResizing(null); release(); }}
      onClick={(event) => {
        if (justPicked.current) {
          justPicked.current = false;
          return;
        }
        // A drag (looking around / orbiting) is not a drop.
        const p = pressAt.current;
        if (p && Math.hypot(event.clientX - p.x, event.clientY - p.y) > 5) return;
        if (rugDraft) {
          const hit = floorAt(event.clientX, event.clientY);
          if (!hit) return;
          const problem = rugProblem(hit.x, hit.z);
          setPreviewProblem(problem);
          if (!problem) onPlaceRug?.(hit.x, hit.z);
          return;
        }
        if (placing) {
          // Place exactly where the cursor meets the floor — only if the spot is valid.
          const hit = floorAt(event.clientX, event.clientY);
          const size = previewSize.current;
          if (!hit || !size) return;
          const snap = snapToCorner(hit.x, hit.z);
          const inside = preview.current ?? hit; // where the preview stopped at the walls
          const at = snap ?? { x: inside.x, z: inside.z, rotation: previewRotation };
          const problem = checkPreview(at.x, at.z, at.rotation);
          setPreviewProblem(problem);
          if (!problem) onPlace(placing, at.x, at.z, at.rotation, size, previewTilt);
          return;
        }
        // Carried pieces drop when the button is released (onPointerUp), never on a click.
      }}
    >
      {/* flat = no tone mapping: paints and floor finishes show their real swatch colour. */}
      <Canvas
        flat
        camera={{ position: [...cam.position], fov: 45 }}
        onPointerMissed={() => {
          if (!editing && !placing && !painting && !rugDraft && !windowDraft) {
            onSelect(null);
            onSelectRoom?.(null);
          }
        }}
      >
        {/* Soft misty blue-grey: calm next to the beige floors, easier on the eyes than near-black. */}
        <color attach="background" args={[gallery ? GALLERY.bg : "#F6F5F3"]} />
        {/* Indoor light: a key from +X and a fill from −Z give each wall direction its own shade
            (~0.75–0.93 of its true colour), so two same-colour walls still read as a corner, while
            the floor stays at ~1.0. three's physical lights divide by π (Lambert), hence the π. */}
        <ambientLight intensity={0.72 * Math.PI} />
        <directionalLight position={[10, 10, 3]} intensity={0.3 * Math.PI} />
        <directionalLight position={[-3, 8, -10]} intensity={0.15 * Math.PI} />
        {/* Soft ambient occlusion: darkens inside corners and wall / floor / ceiling junctions. */}
        {!is2d && !editing && (
          <EffectComposer multisampling={4}>
            <N8AO aoRadius={0.8} distanceFalloff={0.6} intensity={2.2} halfRes />
          </EffectComposer>
        )}
        <SceneCapture />
        <CameraRig view={view} width={width} depth={depth} height={height} frame={frame} onCamera={(c) => {
            camera.current = c;
          }}
        />
        {is2d ? (
          <>
            <PlanCamera width={width} depth={depth} />
            {/* 2D: pan and zoom only, the plan never tilts. */}
            <MapControls key="2d" makeDefault target={[width / 2, 0, depth / 2]} enableRotate={false} screenSpacePanning enabled={!carrying && !resizing && !placing && !rugDraft} />
          </>
        ) : (
          <OrbitControls
            key="3d"
            makeDefault
            target={[...cam.target]}
            // Free navigation: 360° around, from straight down to just above the floor, panning in screen space
            // (up/down as well as sideways), smooth zoom between a close look and the whole room from afar.
            // Default buttons: left orbits, right pans, wheel / middle zooms; touch: one finger pans, two turn and pinch (tablets: two pan or twist to turn, see OrbitControls).
            enableDamping
            dampingFactor={0.08}
            screenSpacePanning
            zoomToCursor
            minDistance={0.3}
            maxDistance={reach}
            minPolarAngle={0}
            maxPolarAngle={Math.PI / 2 - 0.02}
            onChange={(event) => {
              // Never under the floor: neither the point it turns around nor the camera itself.
              const controls = event?.target as { target: { x: number; y: number; z: number }; object: { position: { y: number } } } | undefined;
              if (!controls) return;
              controls.target.y = Math.min(Math.max(controls.target.y, 0), height * 2);
              if (controls.object.position.y < 0.05) controls.object.position.y = 0.05;
            }}
            enabled={!carrying && !resizing && !placing && !rugDraft}
            autoRotate={spin}
            autoRotateSpeed={1.2}
            onStart={onSpinStop}
            zoomButtons={zoomButtons}
            // Pan tool: the left button pans instead of orbiting (right-drag still orbits).
            mouseButtons={panning ? { LEFT: MOUSE.PAN, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.ROTATE } : undefined}
          />
        )}
        {/* Gallery rooms in 3D: the planks are the grid (a grid 1 mm over the floor flickers against it at a distance,
            and its whole-metre cells run out past the walls). */}
        {showGrid && !(gallery && !is2d) && <Grid args={[Math.max(Math.ceil(width), 4), Math.max(Math.ceil(depth), 4)]} cellSize={1} sectionSize={5} sectionColor="#94a3b8" cellColor="#c3ccd5" infiniteGrid={false} position={[width / 2, 0.001, depth / 2]} />}
        {areas.map((area) => (
          <Floor
            key={area.id}
            gallery={gallery}
            polygon={area.polygon}
            kind={area.kind}
            paint={geometry.floor_paints?.[area.id]}
            selected={selectedRoomId === area.id}
            onPaint={
              // Walls hidden: a view of the layout, no surface is picked for a material.
              hideWalls
                  ? undefined
                  : paintFloors && onPaintFloor
                  ? () => onPaintFloor(area.id)
                  : onSelectRoom && !panning && !placing && !painting && !rugDraft && !windowDraft && !doorDraft && !carrying && !measurePoints
                    ? () => {
                        onSelect(null);
                        onSelectRoom(area.id);
                      }
                    : undefined
            }
          />
        ))}
        {(geometry.floors ?? []).map((strip, index) => (
          <Floor key={`door-floor-${index}`} polygon={strip} kind="hall" gallery={gallery} />
        ))}
        {/* 2D is a plan cut at ~1.2 m: lintels and sills would cover door and window openings. */}
        {shownWalls.filter((wall) => !hideWalls && (!is2d || ((wall.elevation ?? 0) === 0 && wall.height >= 1.5))).map((wall) => (
          <WallMesh
            key={wall.id}
            wall={wall}
            sides={wallSidesById.get(wall.id) ?? [null, null]}
            gallery={gallery && !is2d}
            paints={[geometry.wall_paints?.[`${wall.id}:L`], geometry.wall_paints?.[`${wall.id}:R`]]}
            onPaint={paintWalls && onPaintWall ? (side) => onPaintWall(`${wall.id}:${side}`) : undefined}
            skirting={!is2d}
            onFacePoint={
              windowDraft && (wall.elevation ?? 0) === 0 && wall.height >= 1.5
                ? (side, along, y, click) => {
                    const at = windowAt(wall, side, along, y);
                    setWindowHover(at);
                    if (click && at && !at.problem && onPlaceWindow)
                      onPlaceWindow({ ...windowDraft, wall_id: wall.id, side, along: at.along, y: at.y });
                  }
                : undefined
            }
          />
        ))}
        {!hideWalls && <WallJoints walls={shownWalls} gallery={gallery && !is2d} />}
        {(geometry.rugs ?? []).map((rug) => (
          <Rug
            key={rug.id}
            rug={rug}
            onClick={
              onPickRug && !measurePoints && !panning && !placing && !painting && !rugDraft && !carrying
                ? () => {
                    justPicked.current = true; // this click picks it up; the next one lays it
                    onPickRug(rug);
                  }
                : undefined
            }
          />
        ))}
        {rugDraft && <Rug rug={{ ...rugDraft, x: 0, z: 0 }} follow={preview} invalid={Boolean(previewProblem)} />}
        {(low ? [] : geometry.placed_windows ?? []).map((win) => {
          const wall = geometry.walls.find((w) => w.id === win.wall_id);
          return wall ? (
            <WindowDecal
              key={win.id}
              win={win}
              wall={wall}
              onClick={
                onPickWindow && !measurePoints && !panning && !placing && !painting && !rugDraft && !windowDraft && !carrying
                  ? () => {
                      justPicked.current = true;
                      onPickWindow(win);
                    }
                  : undefined
              }
            />
          ) : null;
        })}
        {(low ? [] : geometry.placed_doors ?? []).map((door) => {
          const opening = doorOpenings.find((o) => o.id === door.opening_id);
          return opening ? (
            <DoorLeaf
              key={door.id}
              door={door}
              opening={opening}
              onClick={
                onPickDoor && !measurePoints && !panning && !placing && !painting && !rugDraft && !windowDraft && !doorDraft && !carrying
                  ? () => {
                      justPicked.current = true;
                      onPickDoor(door);
                    }
                  : undefined
              }
            />
          ) : null;
        })}
        {doorDraft &&
          doorOpenings.map((opening) => {
            const status = doorFit(doorDraft, opening).status;
            return (
              <DoorwayTarget
                key={opening.id}
                opening={opening}
                status={status}
                hovered={doorHover === opening.id}
                onHover={(on) => setDoorHover((h) => (on ? opening.id : h === opening.id ? null : h))}
                onClick={() => {
                  if (status !== "too_big" && onPlaceDoor) onPlaceDoor({ ...doorDraft, opening_id: opening.id });
                }}
              />
            );
          })}
        {measurePoints && <Measurement points={measurePoints} />}
        {measurePoints && onMeasurePoint && <MeasureClicks onPoint={onMeasurePoint} />}
        {windowDraft && windowHover && (
          <WindowDecal win={{ ...windowDraft, wall_id: windowHover.wall.id, side: windowHover.side, along: windowHover.along, y: windowHover.y }} wall={windowHover.wall} ghost invalid={Boolean(windowHover.problem)} />
        )}
        {is2d && <PlanAnnotations2D geometry={geometry} sides={wallSidesById} showDimensions={dimensionLines} />}
        <Fixtures fixtures={geometry.fixtures} />
        {(roomSizes || roomNames) && !is2d && <RoomSizeLabels geometry={geometry} names={roomNames} sizes={roomSizes} />}
        {onCustomize && !carrying && (() => {
          const item = items.find((i) => i.instanceId === selectedId);
          if (!item) return null;
          const top = (item.y ?? 0) + (item.size?.height ?? item.height_m) + 0.25;
          return (
            <Html position={[item.x, top, item.z]} center zIndexRange={[20, 0]}>
              <button type="button" onClick={(e) => { e.stopPropagation(); onCustomize(); }}
                className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full bg-brand-navy px-4 text-sm font-semibold text-white shadow-lg ring-2 ring-white hover:bg-brand-navy-hover">
                <Paintbrush className="size-4" aria-hidden /> {t("Customize")}
              </button>
            </Html>
          );
        })()}
        {items.map((item) => (
          // Its own boundary: a model still loading leaves the room and the other pieces on screen.
          <Suspense key={item.instanceId} fallback={<Waiting count={setWaiting} />}>
          <FurnitureDraggable
            item={item}
            selected={selectedId === item.instanceId}
            showDimensions={showDimensions}
            sizesIn={dimensionLines && !is2d && selectedId === item.instanceId ? t("cm") : undefined}
            measure={dimensionLines && !is2d && !measurePoints}
            editing={editing && selectedId === item.instanceId}
            partId={partId}
            alsoParts={selectedId === item.instanceId ? alsoParts : undefined}
            showPartSizes={editing && selectedId === item.instanceId && dimensionLines}
            onPickPart={onPickPart}
            onParts={onParts}
            onMeasured={onMeasured}
            onMovable={onMovable}
            onPick={() => pick(item)}
            onPress={() => press(item)}
            // While a model, carpet, window or door is being placed, other objects ignore clicks.
            interactive={!panning && !placing && !rugDraft && !windowDraft && !doorDraft && !painting && (!carrying || carrying.id === item.instanceId)}
            onNormalized={(report) => onItemNormalized(item.instanceId, report)}
          />
          </Suspense>
        ))}
        {onResize && !carrying && !placing && (() => {
          const item = items.find((i) => i.instanceId === selectedId);
          if (!item || item.opening_id || item.mount === "ceiling") return null;
          const a = (item.rotation_y * Math.PI) / 180;
          const [lx, lz] = [item.width_m / 2, item.depth_m / 2];
          const cx = item.x + lx * Math.cos(a) + lz * Math.sin(a);
          const cz = item.z - lx * Math.sin(a) + lz * Math.cos(a);
          return (
            <mesh position={[cx, (item.y ?? 0) + 0.04, cz]} renderOrder={20}
              onPointerDown={(event) => {
                event.stopPropagation();
                setResizing({ id: item.instanceId, base: { w: item.width_m, h: item.height_m, d: item.depth_m }, dist0: Math.max(0.05, Math.hypot(cx - item.x, cz - item.z)) });
              }}
              onPointerOver={() => (document.body.style.cursor = "nwse-resize")} onPointerOut={() => (document.body.style.cursor = "")}>
              <sphereGeometry args={[0.07, 16, 12]} />
              <meshBasicMaterial color="#f2a33a" depthTest={false} />
            </mesh>
          );
        })()}
        {placing && (
          <Suspense fallback={null}>
            <PlacementPreview
              key={placing.id}
              model={placing}
              position={preview}
              rotationY={previewRotation}
              rotationX={previewTilt}
              mount={mountFor(placing.category)}
              ceiling={height}
              surface={previewSurface}
              invalid={Boolean(previewProblem)}
              onSize={(size) => {
                previewSize.current = size;
              }}
            />
          </Suspense>
        )}
      </Canvas>
      {waiting > 0 && <LoadingModel />}
      {placing && <PlacementGuide action={t("Click the floor to place {name}", { name: placing.title })} problem={previewProblem} />}
      {rugDraft && <PlacementGuide action={t("Click the floor to lay {name}", { name: rugDraft.name })} problem={previewProblem} />}
      {measurePoints && (
        <p className="pointer-events-none absolute bottom-24 max-md:bottom-2 left-1/2 max-w-[90%] -translate-x-1/2 rounded bg-black/75 px-3 py-1 text-center text-xs text-white">
          {measurePoints.length === 0 ? t("Click any point to measure from") : measurePoints.length === 1 ? t("Click a second point") : t("Click a point to start a new measurement")} · {t("Esc to stop measuring")}
        </p>
      )}
      {doorDraft && (
        <p
          className={`pointer-events-none absolute bottom-24 max-md:bottom-2 left-1/2 max-w-[90%] -translate-x-1/2 rounded px-3 py-1 text-center text-xs text-white ${(() => {
            const o = doorOpenings.find((d) => d.id === doorHover);
            return o && doorFit(doorDraft, o).status === "too_big" ? "bg-red-700/90" : "bg-black/70";
          })()}`}
        >
          {doorOpenings.length === 0
            ? t("This plan has no doorways to fit a door into.")
            : (() => {
                const o = doorOpenings.find((d) => d.id === doorHover);
                return o ? doorMessage(o) : t("Click a doorway to fit {name} ({w} × {h} m)", { name: doorDraft.name, w: doorDraft.width.toFixed(2), h: doorDraft.height.toFixed(2) });
              })()}{" "}
          · {t("Esc to cancel")}
        </p>
      )}
      {windowDraft && (
        <p
          className={`pointer-events-none absolute bottom-24 max-md:bottom-2 left-1/2 max-w-[90%] -translate-x-1/2 rounded px-3 py-1 text-center text-xs text-white ${windowHover?.problem ? "bg-red-700/90" : "bg-black/70"}`}
        >
          {windowHover?.problem ?? t("Click a wall to place {name}", { name: windowDraft.name })} · {t("Esc to cancel")}
        </p>
      )}
      {painting && (
        <p className="pointer-events-none absolute bottom-24 max-md:bottom-2 left-1/2 -translate-x-1/2 rounded bg-black/70 px-3 py-1 text-xs text-white">
          {paintSurface === "floor"
            ? t("Click a floor to apply · click it again to remove · Esc to stop")
            : t(paintSurface === "any" ? "Click a wall or floor to apply · Esc to stop" : "Click a wall to apply · Esc to stop")}
        </p>
      )}
      {carrying && !placing && (
        // Live fit check while moving: the frame turns red and the guide says why; a drop there moves it
        // to the nearest spot where it fits (never left overlapping a wall or another item).
        <PlacementGuide
          action={t("Drag it where it should go, then release")}
          problem={(() => {
            const w = items.find((i) => i.instanceId === carrying.id)?.warnings[0];
            return w ? `${w} ${t("Dropping here moves it to the nearest spot where it fits.")}` : null;
          })()}
        />
      )}
      {!is2d && (
        <div className="absolute end-3 top-3 z-10 flex flex-col gap-1.5">
          {([["fit", Scan, "Fit view"], ["reset", RotateCcw, "Reset camera"]] as const).map(([mode, Icon, label]) => (
            <button key={mode} type="button" title={t(label)} aria-label={t(label)} onClick={() => setFrame((f) => ({ mode, n: f.n + 1 }))}
              className="flex size-9 items-center justify-center rounded-lg bg-white/90 text-brand-navy shadow ring-1 ring-slate-200 backdrop-blur hover:bg-white">
              <Icon className="size-4" aria-hidden />
            </button>
          ))}
        </div>
      )}
      {chosen && compactGuide && !measurePoints && <SelectionHint />}
      {chosen && onRotate && !compactGuide && !measurePoints && <RotateGuide item={chosen} onTurn={(axis, step) => onRotate(chosen.instanceId, turned(chosen, axis, step))}
        onUpright={() => onRotate(chosen.instanceId, { rotation_y: chosen.rotation_y, rotation_x: 0, rotation_z: 0 })} />}
      {process.env.NODE_ENV !== "production" && (
        <label className="pointer-events-auto absolute end-14 top-3 z-10 flex h-9 items-center gap-1 rounded-lg bg-black/60 px-2 py-1 text-[11px] text-white">
          <input type="checkbox" checked={showDimensions} onChange={() => setShowDimensions((v) => !v)} /> Dimension boxes (dev)
        </label>
      )}
    </div>
  );
}

const FLOOR = new Plane(new Vector3(0, 1, 0), 0);

function floorPoint(ndc: Vector2, camera: Camera) {
  const ray = new Raycaster();
  ray.setFromCamera(ndc, camera);
  return ray.ray.intersectPlane(FLOOR, new Vector3());
}

function FurnitureDraggable({
  item,
  selected,
  onPick,
  onNormalized,
  showDimensions,
  sizesIn,
  measure,
  interactive,
  editing,
  alsoParts,
  partId,
  showPartSizes,
  onPickPart,
  onParts,
  onMeasured,
  onMovable,
  onPress,
}: {
  alsoParts?: string[];
  item: PlacedItem;
  selected: boolean;
  showDimensions: boolean;
  sizesIn?: string;
  measure?: boolean;
  onPick: () => void;
  onPress: () => void;
  onNormalized: (report: NormalizationReport) => void;
  interactive: boolean;
  editing?: boolean;
  partId?: string | null;
  showPartSizes?: boolean;
  onPickPart?: (id: string, add?: boolean) => void;
  onParts?: (id: string, parts: import("@/lib/vendor/parts").PartInfo[], separated: boolean) => void;
  onMeasured?: (id: string, size: Dimensions, areas: Record<string, number>) => void;
  onMovable?: (id: string, change: { config?: import("@/lib/vendor/animation").AnimationConfig; toggle?: string }) => void;
}) {
  // Position follows the cursor through the viewer's carry mode; only x/z ever change.
  return (
    <FurnitureObject
      item={item}
      selected={selected}
      onSelect={onPick}
      showDimensions={showDimensions}
      sizesIn={sizesIn}
      measure={measure}
      onNormalized={onNormalized}
      interactive={interactive}
      editing={editing}
      alsoParts={alsoParts}
      partId={partId}
      showPartSizes={showPartSizes}
      onPickPart={onPickPart}
      onParts={onParts}
      onMeasured={onMeasured}
      onMovable={onMovable && ((change) => onMovable(item.instanceId, change))}
      onPress={onPress}
    />
  );
}

function SceneCapture() {
  const scene = useThree((state) => state.scene);
  useEffect(() => {
    bindApartmentScene(scene);
    return () => bindApartmentScene(null);
  }, [scene]);
  return null;
}

/**
 * Semi-transparent copy of the catalogue model following the cursor. Same loader and the same
 * normalisation as placed furniture and the standalone viewer, so what you preview is what lands.
 * Materials are cloned for the ghost so the cached GLB's materials are never altered.
 */
function PlacementPreview({
  model,
  position,
  rotationY,
  rotationX,
  mount,
  ceiling,
  surface,
  invalid,
  onSize,
}: {
  model: CatalogModel;
  position: React.RefObject<{ x: number; z: number } | null>;
  rotationY: number;
  rotationX: number;
  /** floor (on the surface below), ceiling (ceiling lights) or wall (wall art at eye level). */
  mount: Mount;
  ceiling: number;
  /** Height of the surface under the cursor (a table top for TVs), metres. */
  surface: React.RefObject<number>;
  invalid: boolean;
  onSize: (size: Dimensions) => void;
}) {
  const { scene } = useGLTF(assetUrl(model.glb_url));
  const group = useRef<Group>(null);
  const { object, ghosts, size } = useMemo(() => {
    const { object, report } = normalizeModel(scene, catalogDimensions(model), model.id);
    const ghosts: MeshStandardMaterial[] = [];
    object.traverse((node) => {
      if (!(node instanceof Mesh)) return;
      const ghost = (m: Material) => {
        const c = m.clone() as MeshStandardMaterial;
        c.transparent = true;
        c.opacity = 0.55;
        c.depthWrite = false;
        c.userData.baseColor = c.color?.clone();
        ghosts.push(c);
        return c;
      };
      node.material = Array.isArray(node.material) ? node.material.map(ghost) : ghost(node.material);
      node.raycast = () => undefined; // the ghost must not catch clicks meant for the floor
    });
    return { object, ghosts, size: report.finalSize };
  }, [scene, model]);

  useEffect(() => onSize(size), [onSize, size]);
  useEffect(() => () => ghosts.forEach((m) => m.dispose()), [ghosts]);
  useEffect(() => {
    for (const m of ghosts) {
      if (!m.color) continue;
      if (invalid) m.color.set("#ef4444");
      else if (m.userData.baseColor) m.color.copy(m.userData.baseColor);
    }
  }, [ghosts, invalid]);

  useFrame(() => {
    const g = group.current;
    const p = position.current;
    if (!g) return;
    g.visible = Boolean(p);
    // Bottom on the floor plane, or top against the ceiling for ceiling lights; size never changes.
    if (p) g.position.set(p.x, mount === "floor" ? surface.current : baseHeight(mount, ceiling, size.height), p.z);
  });

  return (
    <group ref={group} rotation={[0, (rotationY * Math.PI) / 180, 0]} visible={false}>
      <group position={[0, tilted(size, rotationX).lift, 0]} rotation={[(rotationX * Math.PI) / 180, 0, 0]}>
        <primitive object={object} />
        <mesh position={[0, size.height / 2, 0]} raycast={() => undefined}>
          <boxGeometry args={[size.width, size.height, size.depth]} />
          <meshBasicMaterial color={invalid ? "#ef4444" : "#22c55e"} wireframe transparent opacity={0.7} />
        </mesh>
      </group>
    </group>
  );
}

/** Orthographic top-down camera: true 2D plan, 1 m always the same on screen, fitted to the apartment. */
function PlanCamera({ width, depth }: { width: number; depth: number }) {
  const size = useThree((state) => state.size);
  const zoom = Math.min(size.width / (width * 1.15), size.height / (depth * 1.15));
  const ref = useRef<OrthographicCameraImpl>(null);
  useLayoutEffect(() => {
    // Looking down −Y with up = −Z: +X right, +Z down the screen, like the drawing.
    ref.current?.lookAt(width / 2, 0, depth / 2);
  }, [width, depth]);
  return <OrthographicCamera ref={ref} makeDefault position={[width / 2, 50, depth / 2]} up={[0, 0, -1]} zoom={zoom} near={0.1} far={200} />;
}

/** Frames the scene only when asked: on load, a new view, a new room geometry (its size), or Fit view / Reset
 * camera (`frame` changes). Editing fabrics, selecting parts, moving furniture or opening a panel never moves it.
 * "fit" keeps the direction the customer is looking from and only backs off until the room fits; "reset" goes back
 * to the view's own angle. */
function CameraRig({ view, width, depth, height, frame, onCamera }: {
  view: CameraView; width: number; depth: number; height: number; frame: { mode: "fit" | "reset"; n: number }; onCamera: (camera: Camera) => void;
}) {
  // The camera frames the scene; it never changes object sizes.
  const { camera, controls } = useThree();
  useLayoutEffect(() => {
    onCamera(camera);
  }, [camera, onCamera]);
  const live = useRef({ controls, mode: frame.mode });
  useLayoutEffect(() => {
    live.current = { controls, mode: frame.mode };
  });
  useLayoutEffect(() => {
    if (view === "2d") return; // PlanCamera owns the camera
    const fov = "fov" in camera ? (camera as { fov: number }).fov : 50;
    const next = cameraForView(view, width, depth, height, fov);
    const orbit = live.current.controls as unknown as { target: { set: (x: number, y: number, z: number) => void }; update: () => void } | null;
    let position: readonly [number, number, number] = next.position;
    if (live.current.mode === "fit" && frame.n > 0) {
      // Same direction as now, at the distance that fits the whole room.
      const dir = [camera.position.x - next.target[0], camera.position.y - next.target[1], camera.position.z - next.target[2]];
      const len = Math.hypot(dir[0], dir[1], dir[2]) || 1;
      const distance = Math.hypot(next.position[0] - next.target[0], next.position[1] - next.target[1], next.position[2] - next.target[2]);
      position = [next.target[0] + (dir[0] / len) * distance, Math.max(0.05, next.target[1] + (dir[1] / len) * distance), next.target[2] + (dir[2] / len) * distance];
    }
    camera.position.set(...position);
    camera.lookAt(...next.target);
    camera.updateProjectionMatrix();
    orbit?.target.set(...next.target); // the controls turn around the room's centre again, without a jump later
    orbit?.update();
  }, [camera, view, width, depth, height, frame.n]);
  return null;
}

function span(geometry: PlanGeometry, axis: 0 | 1) {
  const values = geometry.rooms.flatMap((room) => room.polygon.map((p) => p[axis]));
  if (!values.length) return axis === 0 ? 4 : 5;
  return Math.max(...values) - Math.min(...values);
}

function Floor({
  polygon,
  kind,
  paint,
  onPaint,
  selectable = false,
  selected = false,
  gallery = false,
}: {
  polygon: [number, number][];
  kind: string;
  gallery?: boolean;
  paint?: WallPaint;
  onPaint?: () => void;
  /** Room picking: glow amber under the cursor. */
  selectable?: boolean;
  /** The clicked room: glows amber until another is picked. */
  selected?: boolean;
}) {
  const [hovered, setHovered] = useState(false);
  const glow = (selectable && hovered) || selected;
  const texture = usePaintTexture(paint?.texture_url);
  // Shape UVs are in metres, so repeat = 1 / tile size keeps the vendor's real tile size.
  const map = useMemo(() => {
    if (!texture || !paint) return null;
    const next = texture.clone();
    // Shape UVs are metres along x (u) and z (v): repeat = 1 / tile size in each direction.
    const [tw, th] = tileSize(paint);
    next.repeat.set(1 / tw, 1 / th);
    next.needsUpdate = true;
    return next;
  }, [texture, paint]);
  useEffect(() => () => map?.dispose(), [map]);
  // Unpainted gallery floors: the shared oak planks (never disposed here).
  const floorMap = map ?? (gallery && !paint ? galleryFloorTexture() : null);
  const shape = useMemo(() => {
    const next = new Shape();
    polygon.forEach(([x, z], index) => {
      if (index === 0) next.moveTo(x, z);
      else next.lineTo(x, z);
    });
    next.closePath();
    return next;
  }, [polygon]);
  const finish = gallery ? GALLERY_FINISH : finishFor(kind);
  return (
    // Shape (x, z) → world (x, 0, z). A −π/2 turn would map z to −z and mirror floors away from walls.
    <mesh
      name="apartment-floor"
      rotation={[Math.PI / 2, 0, 0]}
      receiveShadow
      onPointerOver={selectable ? (event) => (event.stopPropagation(), setHovered(true)) : undefined}
      onPointerOut={selectable ? () => setHovered(false) : undefined}
      onClick={
        onPaint &&
        ((event) => {
          if (event.delta > 5) return; // the end of a drag (panning or orbiting the view), not a click
          event.stopPropagation();
          onPaint();
        })
      }
    >
      <shapeGeometry args={[shape]} />
      {/* Keyed on the texture: a material compiled without a map ignores one assigned later
          (three.js only adds map support on recompile), which drew textured floors flat grey. */}
      <meshStandardMaterial
        key={floorMap?.uuid ?? "flat"}
        color={floorMap ? "#ffffff" : paint?.color ?? finish.floor}
        map={floorMap ?? undefined}
        emissive="#f2a33a"
        emissiveIntensity={glow ? 0.45 : 0}
        roughness={0.8}
        side={DoubleSide}
      />
    </mesh>
  );
}

/** Carpet: its image stretched over width × length, lying just above the floor. */
const LOW_WALL = 0.3;

export function Rug({
  rug,
  follow,
  invalid = false,
  onClick,
}: {
  rug: PlacedRug;
  /** Preview: position read from this ref every frame (no re-render per mouse move). */
  follow?: { current: { x: number; z: number } | null };
  invalid?: boolean;
  onClick?: () => void;
}) {
  const texture = usePaintTexture(rug.image_url);
  const group = useRef<Group>(null);
  useFrame(() => {
    if (!follow || !group.current) return;
    const p = follow.current;
    group.current.visible = Boolean(p);
    if (p) group.current.position.set(p.x, 0.012, p.z);
  });
  return (
    <group ref={group} position={[rug.x, 0.012, rug.z]} rotation={[0, (rug.rotation * Math.PI) / 180, 0]}>
      {/* Tilt about the carpet's own X through its centre, lifted so its lower edge rests on the floor. */}
      <group position={[0, (rug.length / 2) * Math.abs(Math.sin(((rug.tilt ?? 0) * Math.PI) / 180)), 0]} rotation={[((rug.tilt ?? 0) * Math.PI) / 180, 0, 0]}>
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        receiveShadow
        onClick={
          onClick &&
          ((event) => {
            if (event.delta > 5) return; // the end of a drag (panning or orbiting the view), not a click
            event.stopPropagation();
            onClick();
          })
        }
      >
        <planeGeometry args={[rug.width, rug.length]} />
        <meshStandardMaterial
          key={texture?.uuid ?? "loading"} // recompile with map support once the image has loaded
          color={invalid ? "#ef4444" : "#ffffff"}
          map={texture ?? undefined}
          roughness={0.95}
          transparent={Boolean(follow)}
          opacity={follow ? 0.65 : 1}
          depthWrite={!follow}
          side={DoubleSide}
        />
      </mesh>
      </group>
    </group>
  );
}

/** Distance (metres) from the wall's start to a world point, measured along the wall. */
function alongWall(wall: PlanGeometry["walls"][number], x: number, z: number) {
  const dx = wall.end[0] - wall.start[0];
  const dz = wall.end[1] - wall.start[1];
  const len = Math.hypot(dx, dz) || 1;
  return ((x - wall.start[0]) * dx + (z - wall.start[1]) * dz) / len;
}

const DOOR_FIT_COLOR = { fits: "#16a34a", gap: "#f59e0b", too_big: "#dc2626" } as const;

/** A door opening while a door is being fitted: a translucent box filling it, green / amber / red by fit. */
function DoorwayTarget({ opening, status, hovered, onHover, onClick }: { opening: Doorway; status: keyof typeof DOOR_FIT_COLOR; hovered: boolean; onHover: (on: boolean) => void; onClick: () => void }) {
  const [ax, az] = opening.start;
  const [bx, bz] = opening.end;
  return (
    <mesh
      position={[(ax + bx) / 2, opening.height / 2, (az + bz) / 2]}
      rotation={[0, -Math.atan2(bz - az, bx - ax), 0]}
      onPointerOver={(event) => {
        event.stopPropagation();
        onHover(true);
      }}
      onPointerOut={() => onHover(false)}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
    >
      <boxGeometry args={[opening.width, opening.height, opening.thickness + 0.04]} />
      <meshStandardMaterial color={DOOR_FIT_COLOR[status]} transparent opacity={hovered ? 0.55 : 0.3} depthWrite={false} />
    </mesh>
  );
}

/** A fitted door: its cut-out image standing in the opening at the door's real size, centred, from the floor. */
function DoorLeaf({ door, opening, onClick }: { door: PlacedDoor; opening: Doorway; onClick?: () => void }) {
  const texture = usePaintTexture(door.image_url);
  const [ax, az] = opening.start;
  const [bx, bz] = opening.end;
  return (
    <mesh
      position={[(ax + bx) / 2, door.height / 2, (az + bz) / 2]}
      rotation={[0, -Math.atan2(bz - az, bx - ax), 0]}
      onClick={
        onClick &&
        ((event) => {
          if (event.delta > 5) return; // the end of a drag (panning or orbiting the view), not a click
          event.stopPropagation();
          onClick();
        })
      }
    >
      <planeGeometry args={[door.width, door.height]} />
      <meshStandardMaterial key={texture?.uuid ?? "loading"} map={texture ?? undefined} transparent alphaTest={0.05} side={DoubleSide} roughness={0.5} />
    </mesh>
  );
}

/** A window on a wall face: its cut-out image (transparent background) at its real size, just in front of the face. */
function WindowDecal({
  win,
  wall,
  ghost = false,
  invalid = false,
  onClick,
}: {
  win: PlacedWindow;
  wall: PlanGeometry["walls"][number];
  ghost?: boolean;
  invalid?: boolean;
  onClick?: () => void;
}) {
  const texture = usePaintTexture(win.image_url);
  const dx = wall.end[0] - wall.start[0];
  const dz = wall.end[1] - wall.start[1];
  const len = Math.hypot(dx, dz) || 1;
  const [ux, uz] = [dx / len, dz / len];
  const s = win.side === "L" ? 1 : -1;
  const off = wall.thickness / 2 + 0.004; // in front of the face, never inside it
  const x = wall.start[0] + ux * win.along + -uz * off * s;
  const z = wall.start[1] + uz * win.along + ux * off * s;
  const angle = Math.atan2(dz, dx);
  return (
    // A plane faces +Z; the wall's left face normal is +Z after rotation.y = −angle (right face: + π).
    <mesh
      position={[x, win.y, z]}
      rotation={[0, -angle + (s === 1 ? 0 : Math.PI), 0]}
      raycast={ghost ? () => undefined : undefined}
      onClick={
        onClick &&
        ((event) => {
          if (event.delta > 5) return; // the end of a drag (panning or orbiting the view), not a click
          event.stopPropagation();
          onClick();
        })
      }
    >
      <planeGeometry args={[win.width, win.height]} />
      <meshStandardMaterial
        key={texture?.uuid ?? "loading"}
        map={texture ?? undefined}
        color={invalid ? "#ef4444" : "#ffffff"}
        transparent
        opacity={ghost ? 0.6 : 1}
        alphaTest={ghost ? 0 : 0.05}
        depthWrite={!ghost}
        roughness={0.4}
        polygonOffset
        polygonOffsetFactor={-2}
        polygonOffsetUnits={-2}
      />
    </mesh>
  );
}

/** Wall border lines: dark enough to read on light paint, soft on dark finishes. */
/** Skirting board: off-white, 9 cm high, 1.5 cm proud of the wall face. */
const SKIRT = "#f4f1ea";
const SKIRT_H = 0.09;
const SKIRT_T = 0.015;

const paintTextures = new Map<string, Texture>();

/** Vendor texture by URL, loaded once and shared; null until it has loaded. */
function usePaintTexture(url: string | null | undefined) {
  const [, loaded] = useState(0);
  useEffect(() => {
    if (!url || paintTextures.has(url)) return;
    let live = true;
    new TextureLoader().load(url, (texture) => {
      texture.wrapS = texture.wrapT = RepeatWrapping;
      texture.colorSpace = SRGBColorSpace;
      paintTextures.set(url, texture);
      if (live) loaded((n) => n + 1);
    });
    return () => {
      live = false;
    };
  }, [url]);
  return url ? paintTextures.get(url) ?? null : null;
}

/** Corner posts: fill the joint where walls meet, so rooms close at any angle (lib/plan/wallJoints.ts). */
/** `gallery`: the corners take the gallery walls' white (sides and top), so they read as one wall with them. */
function WallJoints({ walls, gallery = false }: { walls: PlanGeometry["walls"]; gallery?: boolean }) {
  const joints = useMemo(() => wallJoints(walls).map((j) => {
    const shape = new Shape();
    j.outline.forEach(([x, z], i) => (i ? shape.lineTo(x, -z) : shape.moveTo(x, -z)));
    return { shape, height: j.height };
  }), [walls]);
  return (
    <>
      {joints.map((j, i) => (
        <mesh key={i} rotation-x={-Math.PI / 2} castShadow raycast={() => undefined}>
          <extrudeGeometry args={[j.shape, { depth: j.height, bevelEnabled: false }]} />
          {/* ExtrudeGeometry groups: 0 the caps (slate top, like the walls' cut core in 2D), 1 the sides. */}
          <meshStandardMaterial attach="material-0" color={gallery ? GALLERY.cap : "#475569"} roughness={0.85} />
          <meshStandardMaterial attach="material-1" color={gallery ? GALLERY.wall : FACADE.wall} roughness={0.85} />
        </mesh>
      ))}
    </>
  );
}

function WallMesh({
  wall,
  sides,
  paints: [leftPaint, rightPaint],
  onPaint,
  skirting = false,
  onFacePoint,
  gallery = false,
}: {
  /** "Gallery White": warm white faces and a white top (3D only). */
  gallery?: boolean;
  wall: PlanGeometry["walls"][number];
  sides: [string | null, string | null];
  /** Vendor paint on the left / right face, overriding the room finish. */
  paints: [WallPaint | undefined, WallPaint | undefined];
  onPaint?: (side: "L" | "R") => void;
  /** Skirting boards on the room-facing faces (3D views). */
  skirting?: boolean;
  /** Window placement: the hovered / clicked point on a long face, as distance along the wall and height. */
  onFacePoint?: (side: "L" | "R", along: number, y: number, click: boolean) => void;
}) {
  const leftTex = usePaintTexture(leftPaint?.texture_url);
  const rightTex = usePaintTexture(rightPaint?.texture_url);
  const length = wall.length || Math.hypot(wall.end[0] - wall.start[0], wall.end[1] - wall.start[1]);
  const angle = Math.atan2(wall.end[1] - wall.start[1], wall.end[0] - wall.start[0]);
  // Each long face takes the finish of the room it faces (tile in wet rooms, paint elsewhere,
  // brick outside). Textures are cloned per face so tiles/bricks repeat at their real size.
  const materials = useMemo(() => {
    const face = (kind: string | null, w: number, h: number) => {
      const finish = gallery ? GALLERY_FINISH : kind ? finishFor(kind) : FACADE;
      const tex = wallTexture(finish);
      if (!tex) return { color: finish.wall, map: null };
      const map = tex.texture.clone();
      map.repeat.set(w / tex.span[0], h / tex.span[1]);
      // Lintels/sills: keep courses aligned with the floor, not the piece's own bottom edge.
      map.offset.set(0, ((wall.elevation ?? 0) % tex.span[1]) / tex.span[1]);
      map.needsUpdate = true;
      return { color: "#ffffff", map };
    };
    const painted = (paint: WallPaint, tex: Texture | null, w: number, h: number) => {
      if (!tex) return { color: paint.color, map: null }; // flat colour, or texture still loading
      const map = tex.clone();
      const [tw, th] = tileSize(paint);
      map.repeat.set(w / tw, h / th);
      map.offset.set(0, ((wall.elevation ?? 0) % th) / th);
      map.needsUpdate = true;
      return { color: "#ffffff", map };
    };
    const left = leftPaint ? painted(leftPaint, leftTex, length, wall.height) : face(sides[0], length, wall.height);
    const right = rightPaint ? painted(rightPaint, rightTex, length, wall.height) : face(sides[1], length, wall.height);
    // Door jambs (wall ends) continue the finish of the room on the +Z side.
    const end = face(sides[0] ?? sides[1], wall.thickness, wall.height);
    const top = { color: gallery ? GALLERY.cap : "#475569", map: null }; // slate cut-wall core: reads like a drawn plan in 2D
    // BoxGeometry material order: +X, −X, +Y, −Y, +Z, −Z.
    return [end, end, top, top, left, right];
  }, [sides, length, wall.height, wall.thickness, wall.elevation, leftPaint, rightPaint, leftTex, rightTex, gallery]);
  useEffect(() => () => materials.forEach((m) => m.map?.dispose()), [materials]);
  return (
    <mesh
      name="apartment-wall"
      position={[(wall.start[0] + wall.end[0]) / 2, (wall.elevation ?? 0) + wall.height / 2, (wall.start[1] + wall.end[1]) / 2]}
      rotation={[0, -angle, 0]}
      castShadow
      onClick={
        onPaint || onFacePoint
          ? (event) => {
              // Long faces only: material 4 is +Z (left of start→end), 5 is −Z (right).
              const index = event.face?.materialIndex;
              if (index !== 4 && index !== 5) return;
              if (event.delta > 5) return; // the end of a drag (orbiting), not a click
              event.stopPropagation();
              const side = index === 4 ? "L" : "R";
              if (onFacePoint) onFacePoint(side, alongWall(wall, event.point.x, event.point.z), event.point.y, true);
              else onPaint?.(side);
            }
          : undefined
      }
      onPointerMove={
        onFacePoint
          ? (event) => {
              const index = event.face?.materialIndex;
              if (index !== 4 && index !== 5) return;
              event.stopPropagation();
              onFacePoint(index === 4 ? "L" : "R", alongWall(wall, event.point.x, event.point.z), event.point.y, false);
            }
          : undefined
      }
    >
      <boxGeometry args={[length, wall.height, wall.thickness]} />
      {materials.map((m, index) => (
        <meshStandardMaterial
          key={`${index}:${m.map?.uuid ?? "flat"}`}
          attach={`material-${index}`}
          color={m.color}
          map={m.map ?? undefined}
          roughness={0.85}
        />
      ))}
      {/* Skirting boards on room-facing faces of full-height walls: a real border at the floor. */}
      {skirting &&
        (wall.elevation ?? 0) === 0 &&
        wall.height >= 1.5 &&
        ([1, -1] as const).map((s, i) =>
          sides[i] ? (
            <mesh key={s} position={[0, -wall.height / 2 + SKIRT_H / 2, s * (wall.thickness / 2 + SKIRT_T / 2)]} raycast={() => undefined}>
              <boxGeometry args={[length, SKIRT_H, SKIRT_T]} />
              <meshStandardMaterial color={SKIRT} roughness={0.45} />
            </mesh>
          ) : null,
        )}
    </mesh>
  );
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

/** R / Shift+R turn about Y, T / Shift+T tilt about X, in 15° steps (ignored while typing). */
/** Rotation keys while placing / moving: Y / T turn about the Y axis, F / V tilt about the X axis (15° steps). */
type Axis = "x" | "y" | "z";
const ROTATION_KEYS: Record<string, { axis: Axis; step: number }> = {
  y: { axis: "y", step: 15 },
  t: { axis: "y", step: -15 },
  f: { axis: "x", step: 15 },
  v: { axis: "x", step: -15 },
  g: { axis: "z", step: 15 },
  b: { axis: "z", step: -15 },
};

/** One turn of a piece about an axis: Y spins it on the floor (any angle), X and Z tilt it (−90…90°). */
export function turned(item: PlacedItem, axis: Axis, step: number) {
  return {
    rotation_y: axis === "y" ? normalizeYaw(item.rotation_y + step) : item.rotation_y,
    rotation_x: axis === "x" ? clampTilt((item.rotation_x ?? 0) + step) : (item.rotation_x ?? 0),
    rotation_z: axis === "z" ? clampTilt((item.rotation_z ?? 0) + step) : (item.rotation_z ?? 0),
  };
}

export function rotationKey(event: KeyboardEvent): { axis: Axis; step: number } | null {
  if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return null;
  if (event.metaKey || event.ctrlKey || event.altKey) return null; // leave browser shortcuts alone
  return ROTATION_KEYS[event.key.toLowerCase()] ?? null;
}

/** Key guide while placing or moving an item: what the click does, the rotation keys, Esc. */
function PlacementGuide({ action, problem }: { action: string; problem?: string | null }) {
  const t = useT();
  const keys: [string[], string][] = [
    [["Y", "T"], "Turn (Y axis)"],
    [["F", "V"], "Tilt (X axis)"],
    [["G", "B"], "Tilt (Z axis)"],
    [["Esc"], "Cancel"],
  ];
  return (
    <div className="pointer-events-none absolute bottom-24 max-md:bottom-2 left-1/2 flex max-w-[95%] -translate-x-1/2 flex-col items-center gap-1.5 rounded-xl bg-slate-900/80 px-4 py-2.5 text-[11px] text-white shadow-lg backdrop-blur">
      <p className={`text-center text-xs font-medium ${problem ? "text-red-300" : "text-white"}`}>{problem ?? action}</p>
      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
        {keys.map(([k, text]) => (
          <span key={text} className="flex items-center gap-1.5">
            {k.map((key, i) => (
              <span key={key} className="flex items-center gap-1">
                {i > 0 && <span className="text-slate-400">/</span>}
                <kbd className="min-w-5 rounded-md border border-white/25 bg-white/10 px-1.5 py-0.5 text-center font-sans text-[11px] font-semibold">{key}</kbd>
              </span>
            ))}
            <span className="text-slate-200">{t(text)}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

/** Measurement between two clicked points anywhere in the model: an amber line, end dots and the distance. */
function Measurement({ points }: { points: Vec3[] }) {
  const t = useT();
  if (!points.length) return null;
  const [a, b] = points;
  const dist = b ? Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) : 0;
  const rise = b ? Math.abs(b[1] - a[1]) : 0;
  const flat = b ? Math.hypot(b[0] - a[0], b[2] - a[2]) : 0;
  return (
    <group>
      {points.map((p, i) => (
        <mesh key={i} position={p} raycast={() => null} renderOrder={10}>
          <sphereGeometry args={[0.04, 16, 16]} />
          <meshBasicMaterial color="#f2a33a" depthTest={false} />
        </mesh>
      ))}
      {b && (
        <>
          <Line points={[a, b]} color="#f2a33a" lineWidth={3} dashed dashSize={0.12} gapSize={0.06} depthTest={false} renderOrder={10} raycast={() => null} />
          <Html position={[(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 + 0.15, (a[2] + b[2]) / 2]} center zIndexRange={[8, 0]} style={{ pointerEvents: "none" }}>
            <div className="whitespace-nowrap rounded-lg bg-brand-navy px-2.5 py-1.5 text-center text-white shadow-lg">
              <p className="text-sm font-semibold tabular-nums">{t("{d} m", { d: dist.toFixed(2) })}</p>
              {rise > 0.05 && flat > 0.05 && (
                <p className="text-[11px] tabular-nums text-slate-300">{t("{h} m across · {v} m up", { h: flat.toFixed(2), v: rise.toFixed(2) })}</p>
              )}
            </div>
          </Html>
        </>
      )}
    </group>
  );
}

/** While measuring, a click (not a drag) takes the exact point it hits on any surface: floor, wall, frame, furniture. */
function MeasureClicks({ onPoint }: { onPoint: (p: Vec3) => void }) {
  const { camera, gl, scene, raycaster } = useThree();
  useEffect(() => {
    const el = gl.domElement;
    let down: { x: number; y: number } | null = null;
    const press = (e: PointerEvent) => void (down = { x: e.clientX, y: e.clientY });
    const release = (e: PointerEvent) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return; // orbiting, not a click
      const r = el.getBoundingClientRect();
      raycaster.setFromCamera(new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
      // Grid and helper lines are not surfaces; meshes that opt out of picking (raycast = null) return no hits.
      const hit = raycaster.intersectObjects(scene.children, true).find((h) => (h.object as Mesh).isMesh && h.object.visible);
      if (hit) onPoint([hit.point.x, hit.point.y, hit.point.z]);
    };
    el.addEventListener("pointerdown", press);
    el.addEventListener("pointerup", release);
    return () => {
      el.removeEventListener("pointerdown", press);
      el.removeEventListener("pointerup", release);
    };
  }, [camera, gl, scene, raycaster, onPoint]);
  return null;
}

/** Furniture the vision model found in the drawing: plain grey boxes, never walls, never pickable. */
function Fixtures({ fixtures }: { fixtures?: PlanGeometry["fixtures"] }) {
  if (!fixtures?.length) return null;
  return (
    <group>
      {fixtures.map((f) => (
        <mesh key={f.id} position={[f.position[0], f.size[2] / 2, f.position[1]]} rotation={[0, -((f.rotation_deg || 0) * Math.PI) / 180, 0]} raycast={() => null} castShadow receiveShadow>
          <boxGeometry args={[f.size[0], f.size[2], f.size[1]]} />
          <meshStandardMaterial color="#c9c4ba" roughness={0.9} />
        </mesh>
      ))}
    </group>
  );
}

/** Room name and size above each room's floor; "≈" marks sizes from an estimated scale. */
function RoomSizeLabels({ geometry, names, sizes }: { geometry: PlanGeometry; names: boolean; sizes: boolean }) {
  const approx = geometry.scale?.estimated ? "≈ " : "";
  const areas = geometry.zones?.length ? geometry.zones : geometry.rooms;
  return (
    <>
      {areas.map((a) => {
        const xs = a.polygon.map((p) => p[0]);
        const zs = a.polygon.map((p) => p[1]);
        const at = ("label_point" in a && a.label_point) || [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
        const w = a.dimensions?.width || Math.max(...xs) - Math.min(...xs);
        const l = a.dimensions?.length || Math.max(...zs) - Math.min(...zs);
        return (
          <Html key={a.id} position={[at[0], 0.05, at[1]]} center zIndexRange={[8, 0]} style={{ pointerEvents: "none" }}>
            <div className="whitespace-nowrap rounded-md bg-white/90 px-2 py-1 text-center text-[11px] leading-tight text-slate-700 shadow-sm ring-1 ring-slate-200">
              {names && <div className="font-semibold text-brand-navy">{a.name}</div>}
              {sizes && <div className="tabular-nums">{approx}{w.toFixed(1)} × {l.toFixed(1)} m</div>}
            </div>
          </Html>
        );
      })}
    </>
  );
}

/** The selected piece: how to move it, and turn buttons for each axis with their keys (Y spins it on the floor, X and
 * Z tilt it; it stays standing on the floor). */
function RotateGuide({ item, onTurn, onUpright }: { item: PlacedItem; onTurn: (axis: Axis, step: number) => void; onUpright: () => void }) {
  const t = useT();
  const axes: [Axis, string, string, string, number][] = [
    ["y", "Turn (Y axis)", "T", "Y", item.rotation_y],
    ["x", "Tilt (X axis)", "V", "F", item.rotation_x ?? 0],
    ["z", "Tilt (Z axis)", "B", "G", item.rotation_z ?? 0],
  ];
  const key = "rounded bg-white/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold max-md:hidden"; // phones: no keyboard
  return (
    <div className="absolute bottom-24 max-md:bottom-2 left-1/2 z-20 flex max-w-[95%] -translate-x-1/2 flex-col items-center gap-2 rounded-2xl bg-slate-900/85 px-4 py-3 text-white max-md:gap-1 max-md:px-2 max-md:py-1.5 shadow-lg backdrop-blur">
      <p className="text-center text-xs font-medium max-md:hidden">{t("Selected: drag it to move it · turn it with the buttons or the keys")}</p>
      <div className="flex flex-wrap items-center justify-center gap-3 max-md:gap-1">
        {axes.map(([axis, label, less, more, value]) => (
          <div key={axis} className={`flex items-center gap-1.5 rounded-xl bg-white/10 px-2 py-1 ${axis === "y" ? "" : "max-md:hidden"}`}>{/* phones: turn only, so the guide stays one short row */}
            <span className="text-[11px] text-slate-300">{t(label)}</span>
            <button type="button" onClick={() => onTurn(axis, -15)} aria-label={`${t(label)} −15°`} title={`${less} · −15°`}
              className="flex h-8 cursor-pointer items-center gap-1 rounded-lg px-2 text-xs font-semibold hover:bg-white/15"><RotateCcw className="size-3.5" aria-hidden /><span className={key}>{less}</span></button>
            <span className="w-10 text-center text-xs tabular-nums">{Math.round(value)}°</span>
            <button type="button" onClick={() => onTurn(axis, 15)} aria-label={`${t(label)} +15°`} title={`${more} · +15°`}
              className="flex h-8 cursor-pointer items-center gap-1 rounded-lg px-2 text-xs font-semibold hover:bg-white/15"><span className={key}>{more}</span><RotateCw className="size-3.5" aria-hidden /></button>
          </div>
        ))}
        <button type="button" onClick={onUpright} className="h-8 cursor-pointer rounded-lg px-2.5 max-md:hidden text-xs font-semibold ring-1 ring-white/25 hover:bg-white/15">{t("Upright")}</button>
      </div>
    </div>
  );
}

/** Design D: the selected piece's keys, small, at the bottom of the room view. */
function SelectionHint() {
  const t = useT();
  const kbd = "rounded bg-white/20 px-1.5 py-px font-sans text-[11px]";
  return (
    <div className="pointer-events-none absolute bottom-[18px] end-6 z-20 flex h-9 max-md:hidden items-center gap-2.5 rounded-[10px] bg-[#1F2A3D]/90 px-3 text-xs text-white">
      <span>{t("Drag to move")}</span><span aria-hidden className="opacity-40">·</span>
      <span className="inline-flex items-center gap-1"><kbd className={kbd}>T</kbd><kbd className={kbd}>Y</kbd>{t("Rotate")}</span><span aria-hidden className="opacity-40">·</span>
      <span className="inline-flex items-center gap-1"><kbd className={kbd}>Del</kbd>{t("Delete")}</span>
    </div>
  );
}
