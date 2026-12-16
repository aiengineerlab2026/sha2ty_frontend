"use client";

import { useT } from "@/lib/i18n";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type CSSProperties, type ReactNode } from "react";
import { Check, ChevronDown, Paintbrush, Shapes, SquarePlus, SwatchBook, Trees, ChevronRight, CircleHelp, DoorOpen, EyeOff, Trash2, FileText, Lightbulb, Download, Eraser, Layers, Link2, Maximize, Minimize, MousePointerClick, Loader2, Palette, PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen, Redo2, RotateCcw, RotateCw, Rotate3d, Ruler, Focus, SlidersHorizontal, Undo2, X, ZoomIn, ZoomOut, Type, Hand } from "lucide-react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { ZoomLimit } from "@/components/three/ZoomLimit";
import { Bounds, ContactShadows, useBounds, useGLTF } from "@react-three/drei";
import { dragged, OrbitControls } from "@/components/three/OrbitControls";
import { LoadingModel } from "@/components/three/LoadingModel";
import { ALL_AXES, DimensionLabels, MeshDimensions, type SizeAxes } from "@/components/three/MeshDimensions";
import { useTablet } from "@/components/three/tablet";
import { assetUrl } from "@/lib/api";
import { OutlinePass } from "three/examples/jsm/postprocessing/OutlinePass.js";
import { Box3, BufferGeometry, ClampToEdgeWrapping, Color, DirectionalLight, Euler, Group, LinearSRGBColorSpace, Matrix3, Matrix4, Mesh, MeshLambertMaterial, MeshStandardMaterial, NeutralToneMapping, NormalBlending, Object3D, PerspectiveCamera, PMREMGenerator, Quaternion, Raycaster, RepeatWrapping, Scene, Sphere, SRGBColorSpace, Texture, Vector2, Vector3, WebGLRenderer, type Material } from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { FILL_POSITION, KEY_POSITION, STUDIO_LIGHT } from "@/lib/vendor/studioLight";
import { buildText, engrave, fitOnPart, isTextNode, poseGroup, switchLights, textIdOf } from "@/lib/designs/textGeometry";
import { normalizeSlot, replacementPose, replacementText, slotFrame, type CustomTextSlot } from "@/lib/designs/customText";
import { CustomTextPanel, CustomTextSettings } from "@/components/designs/CustomTextPanel";
import { DEFAULT_LIGHTING, duplicateText, maxIncision, normalizeText, splitOrphans, textIssues, type Lighting, type TextElement, type TextIssue } from "@/lib/designs/text";
import { LightingPanel, NEW_TEXT, TextPanel, type TextDraft } from "@/components/designs/TextPanel";
import { TextHandles } from "@/components/designs/TextHandles";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { alignLike, fitScale, measure, normalizeModel, reconcileMetres, refitShut, type CatalogSize, type Dimensions, type NormalizationReport } from "@/lib/plan/modelNormalization";
import type { AddablePart, MaterialEdit, PartDocument, PartEditorApi, PartInfo, PartVariant } from "@/lib/vendor/parts";
import { fitInto, loadVariant } from "@/lib/vendor/partVariant";
import { sameShape, variantProblems } from "@/lib/vendor/variantCheck";
import { formatPrice } from "@/lib/plan/pricing";
import { guideWithOptions } from "@/lib/designs/api";
import { REGISTRY } from "@/lib/vendor/parts3d";
import { paintOf, quote, withBoard, withPaint } from "@/lib/designs/materials";
import { anchorPattern, boxProject, fabricNormals, inspectUv, patternScale, seamlessFabric, splitSheetEdge, surfaceDomain } from "@/lib/vendor/tiling";
import { autoProjection, cylinderAxis, cylinderProject, upholsteryProject, type Projection } from "@/lib/vendor/surfaceMap";
import { CustomTexture, PartControls, PartList, PatternPlacement, kindOf, partLabel, type PartKind } from "./PartEditor";
import { Inspector, type InspectorAction } from "./Inspector";
import { MaterialPicker } from "./MaterialPicker";
import { PartVariants } from "./PartVariants";
import { PartSizes } from "./PartSizes";
import { ResizeGizmo } from "@/components/designs/ResizeGizmo";
import { AnimationPanel } from "./AnimationPanel";
import { AddComponentsPanel, GapHighlight, PickerBridge, PlacementOverlay, ResizeHandles, useComponentEditor } from "./AddComponents";
import { choosePart, offsetAxis, openingFront, specBox, type Side, type Surroundings } from "@/lib/vendor/parts3d";
import { authoritativeMovers, blocksPartIcon, freeEdgeAnchor, checkMovers, movedBox, openCavities, paneBacks, rebuildPanel, travelBoxes, type Added } from "@/lib/vendor/reconstruct";
import { animationClips, animationOf, applyAnimations, attachmentsFrom, boxInModel, carried, enabledAnimations, fromClosed, handleOf, meshesOf, openPart, refine, shownOpen, step, targetFor, type AnimationConfig, type Openness, type PartAnimation } from "@/lib/vendor/animation";
import { MIN_SIZE, resized, sizeCm } from "@/lib/designs/resize";
import { restoreMaterial } from "@/lib/designs/materialRestore";
import { TurnIcon } from "./TurnIcon";
import { boardOnly, partFamily, specClasses, woodBlocked } from "@/lib/designs/woodTargets";
import { ownLayerName, type Look } from "@/lib/vendor/layers";

export type Slot = { id: string; name: string; nameAr?: string | null; analysisId?: string; naming?: PartInfo["naming"]; variants?: PartVariant[]; mesh: Mesh; materialIndex: number };

/** Extra transform on one mesh, relative to how the file was authored. Scale is a multiplier (1 = unchanged). */
export type PartPose = {
  scale?: [number, number, number];
  position?: [number, number, number];
  rotation?: [number, number, number];
};

export const WHOLE = "One mesh. Color and texture change the whole model. Separate cushions, legs or doors were not in this file.";

function materials(mesh: Mesh): Material[] {
  return Array.isArray(mesh.material) ? mesh.material : [mesh.material];
}

function standard(mat: Material): MeshStandardMaterial | null {
  return "color" in mat && "roughness" in mat ? (mat as MeshStandardMaterial) : null;
}

const CORE = "sha2ty-core"; // the cut edge of a sheet. Not its own part: the face's edit builds it, and the GLB keeps it.

/** Engineered sheets whose cut edge is a different material from the face. Solid wood is one grain all round. */
const CORED = new Set(["mdf", "hdf", "plywood", "particleboard", "blockboard"]);

function realMaterials(mesh: Mesh): Material[] {
  return materials(mesh).filter((mat) => mat.name !== CORE);
}

/** Back to one material on the loaded geometry. The next pattern lays the whole part out again, faces and edges. */
function dropCore(mesh: Mesh) {
  const list = materials(mesh);
  if (!list.some((mat) => mat.name === CORE)) return;
  const face = list.find((mat) => mat.name !== CORE) ?? list[0];
  for (const mat of list) if (mat.name === CORE) mat.dispose();
  mesh.material = face;
  const loaded = originalGeometry.get(mesh);
  if (loaded && mesh.geometry !== loaded) {
    mesh.geometry.dispose();
    mesh.geometry = loaded;
  }
  mesh.geometry.clearGroups(); // the edge group pointed at the material just removed
}

/** An opaque finish hides the core on the faces only. Clear lacquer seals the edge too. Raw MDF is smooth on the edge as well. */
function showCore(edit: MaterialEdit): boolean {
  if (paintOf(edit.material)) return false; // painted: the edge is painted too
  const type = edit.material?.kind === "wood" ? edit.material.wood_type : undefined;
  if (!type || !CORED.has(type)) return false;
  const finish = edit.material?.finish?.wood_type;
  if (finish === "lacquer") return false;
  if (finish) return true;
  return type === "particleboard" || type === "blockboard" || type === "plywood";
}

export function paint(mat: Material, edit: MaterialEdit) {
  const std = standard(mat);
  if (!std) return;
  // Painted (a painted-only part, or a board with its paint coat): a flat colour, no fabric or wood pattern under it.
  if (paintOf(edit.material)) {
    // The surface's own relief (carving, moulding: the file's normal and AO maps) stays; a pattern's weave or grain goes,
    // and nothing of the file's old look tints the colour or breaks its one sheen.
    if (std.map && weave.get(std.map) === std.normalMap) std.normalMap = null;
    std.map = null;
    std.roughnessMap = null;
    std.metalnessMap = null;
    std.emissiveMap = null;
    std.vertexColors = false;
    std.emissive.set(0);
    std.emissiveIntensity = 0;
    std.metalness = 0;
    // A gold or glass part keeps looking metal/glass until these physical coats are taken off.
    const coat = std as MeshStandardMaterial & { sheen?: number; clearcoat?: number; transmission?: number; specularIntensity?: number; iridescence?: number };
    if (coat.sheen != null) coat.sheen = 0;
    if (coat.clearcoat != null) coat.clearcoat = 0;
    if (coat.transmission != null) coat.transmission = 0;
    if (coat.specularIntensity != null) coat.specularIntensity = 0;
    if (coat.iridescence != null) coat.iridescence = 0;
  }
  if (edit.color) std.color.set(edit.color);
  // The file's own coat (clearcoat on lacquered legs, sheen on fabric) stays only on what it suits: a wood or paint
  // picked by the customer shows as its swatch, a fabric keeps its soft sheen.
  const physical = std as MeshStandardMaterial & { clearcoat?: number; sheen?: number };
  if (edit.material?.kind === "wood" || edit.material?.kind === "paint") {
    if (physical.sheen != null) physical.sheen = 0;
    if (physical.clearcoat != null) physical.clearcoat = edit.material.finish?.wood_type === "lacquer" ? 0.3 : 0;
  }
  if (edit.roughness != null) std.roughness = edit.roughness;
  if (edit.metalness != null) std.metalness = edit.metalness;
  if (std.map) {
    // Repeat multiplies the tile size; `base` turns a kept UV layout into tiles of that size (layPattern).
    const base = (std.map.userData.base as [number, number] | undefined) ?? [1, 1];
    const repeat = edit.repeat ?? [1, 1];
    if (edit.repeat || std.map.userData.base) std.map.repeat.set(repeat[0] * base[0], repeat[1] * base[1]);
  }
  if (std.map && edit.rotation != null) std.map.rotation = edit.rotation;
  // The pattern's anchor on the part's main face (layPattern), plus any saved shift on top of it.
  const anchor = std.map?.userData.anchor as [number, number] | undefined;
  if (std.map && (anchor || edit.offset)) std.map.offset.set((anchor?.[0] ?? 0) + (edit.offset?.[0] ?? 0), (anchor?.[1] ?? 0) + (edit.offset?.[1] ?? 0));
  // The weave relief lies exactly on the pattern (same tiles, turn and shift), in the editor and in the GLB.
  for (const relief of [std.normalMap, std.roughnessMap]) {
    if (!std.map || !relief || (weave.get(std.map) !== relief && grain.get(std.map) !== relief)) continue;
    relief.repeat.copy(std.map.repeat);
    relief.offset.copy(std.map.offset);
    relief.rotation = std.map.rotation;
  }
  std.needsUpdate = true;
}

const fabrics = new Map<string, { color: HTMLImageElement | HTMLCanvasElement; normal: HTMLCanvasElement | null }>();
// A pattern's weave relief (normal map). Not in texture.userData: the exporter writes userData into the GLB.
const weave = new WeakMap<Texture, Texture>();
// A wood's roughness map (pores duller than the surface), laid exactly like its colour map.
const grain = new WeakMap<Texture, Texture>();
// The sheet's core (cut edge), prepared with the face texture so a saved edit rebuilds both.
const boardCores = new WeakMap<Texture, { color: Texture; normal: Texture | null; rough: Texture | null }>();

/** The default woods (public/woods, scripts/make-woods.py) ship PBR maps beside the colour image. */
const companion = (url: string, map: "normal" | "roughness") => (/\/woods\/[a-z]+\.jpg$/.test(url) ? url.replace(/\.jpg$/, `_${map}.jpg`) : null);

/** Cut-edge maps for a sheet. MDF and HDF are the smooth board itself; the others have a separate core image. */
function coreUrls(type: string): { color: string; normal: string; rough: string } | null {
  if (!CORED.has(type)) return null;
  const file = type === "mdf" || type === "hdf" ? type : `${type}_edge`;
  return { color: `/woods/${file}.jpg`, normal: `/woods/${file}_normal.jpg`, rough: `/woods/${file}_roughness.jpg` };
}

function reliefTexture(image: CanvasImageSource, wrap: typeof RepeatWrapping | typeof ClampToEdgeWrapping = RepeatWrapping) {
  const texture = new Texture(image);
  texture.wrapS = texture.wrapT = wrap;
  texture.anisotropy = maxAnisotropy;
  texture.center.set(0, 0);
  texture.needsUpdate = true;
  return texture;
}

/** The picture with a 2 px border of its edges' average colour. */
function framed(image: HTMLImageElement): HTMLCanvasElement | HTMLImageElement {
  try {
    const w = image.naturalWidth, h = image.naturalHeight;
    const canvas = document.createElement("canvas");
    canvas.width = w + 4;
    canvas.height = h + 4;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(image, 2, 2);
    const px = ctx.getImageData(0, 0, w + 4, h + 4).data;
    let r = 0, g = 0, b = 0, n = 0;
    const take = (x: number, y: number) => {
      const i = (y * (w + 4) + x) * 4;
      r += px[i]; g += px[i + 1]; b += px[i + 2]; n++;
    };
    for (let x = 2; x < w + 2; x += 4) { take(x, 2); take(x, h + 1); }
    for (let y = 2; y < h + 2; y += 4) { take(2, y); take(w + 1, y); }
    ctx.fillStyle = `rgb(${Math.round(r / n)},${Math.round(g / n)},${Math.round(b / n)})`;
    ctx.fillRect(0, 0, w + 4, 2);
    ctx.fillRect(0, h + 2, w + 4, 2);
    ctx.fillRect(0, 0, 2, h + 4);
    ctx.fillRect(w + 2, 0, 2, h + 4);
    return canvas;
  } catch {
    return image; // unreadable (cross-origin): as it is
  }
}

function loadImage(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("texture"));
    image.src = url;
  });
}

export function loadMap(url: string, edit: MaterialEdit) {
  return new Promise<Texture>((resolve, reject) => {
    const image = new Image();
    image.crossOrigin = "anonymous";
    image.onload = () => {
      // An uploaded photo stretched over the part: the picture itself, once, with no tiling repair and no weave.
      if (edit.fit === "stretch") {
        // Contained: a thin frame of the picture's own edge colour, which the clamped edge repeats over the rest of
        // the face (plain, not the edge pixels smeared).
        const texture = new Texture(edit.placement === "contain" ? framed(image) : image);
        texture.colorSpace = SRGBColorSpace;
        texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
        texture.anisotropy = maxAnisotropy;
        texture.center.set(0, 0);
        texture.repeat.set(1, 1);
        texture.needsUpdate = true;
        // An extracted picture's own relief maps (made with it, pixel for pixel).
        void Promise.all([edit.normalUrl ? loadImage(edit.normalUrl).catch(() => null) : null, edit.roughnessUrl ? loadImage(edit.roughnessUrl).catch(() => null) : null]).then(([own, rough]) => {
          if (own) weave.set(texture, reliefTexture(own, ClampToEdgeWrapping));
          if (rough) grain.set(texture, reliefTexture(rough, ClampToEdgeWrapping));
          resolve(texture);
        });
        return;
      }
      // Prepared once per fabric: the seamless image and its weave relief (canvases, baked into the GLB on save).
      const prepared = fabrics.get(url) ?? (() => {
        // An extracted texture already tiles exactly; the seam repair would only guess at what is not broken.
        const color = edit.seamless ? image : seamlessFabric(image);
        const next = { color, normal: fabricNormals(color) };
        fabrics.set(url, next);
        return next;
      })();
      const texture = new Texture(prepared.color);
      texture.colorSpace = SRGBColorSpace; // a colour image (the base colour map)
      texture.wrapS = texture.wrapT = RepeatWrapping;
      texture.anisotropy = maxAnisotropy; // sharp tiles at grazing angles (the headboard's top and sides)
      texture.center.set(0, 0); // glTF's texture transform has no centre: rotate about the UV origin so the GLB matches
      if (edit.repeat) texture.repeat.set(edit.repeat[0], edit.repeat[1]);
      if (edit.rotation != null) texture.rotation = edit.rotation;
      if (edit.offset) texture.offset.set(edit.offset[0], edit.offset[1]);
      texture.needsUpdate = true;
      // A vendor's own normal map is used when the pattern is used as uploaded (it matches that image pixel for pixel);
      // a default wood has its own normal and roughness maps; otherwise the relief is read from the image.
      const wood = edit.material?.kind === "wood";
      const normalUrl = (edit.normalUrl && prepared.color === image ? edit.normalUrl : null) ?? (wood ? companion(url, "normal") : null);
      const roughUrl = wood ? companion(url, "roughness") : edit.roughnessUrl && prepared.color === image ? edit.roughnessUrl : null;
      const core = wood && edit.material?.wood_type ? coreUrls(edit.material.wood_type) : null;
      void Promise.all([
        normalUrl ? loadImage(normalUrl).catch(() => null) : null,
        roughUrl ? loadImage(roughUrl).catch(() => null) : null,
        core ? loadImage(core.color).catch(() => null) : null,
        core ? loadImage(core.normal).catch(() => null) : null,
        core ? loadImage(core.rough).catch(() => null) : null,
      ]).then(([own, rough, coreColor, coreNormal, coreRough]) => {
        const reliefImage = own ?? prepared.normal;
        if (reliefImage) weave.set(texture, reliefTexture(reliefImage));
        if (rough) grain.set(texture, reliefTexture(rough));
        if (coreColor) {
          const color = reliefTexture(coreColor);
          color.colorSpace = SRGBColorSpace; // a colour photo, like the face map; the normal and roughness stay linear
          boardCores.set(texture, { color, normal: coreNormal ? reliefTexture(coreNormal) : null, rough: coreRough ? reliefTexture(coreRough) : null });
        }
        resolve(texture);
      });
    };
    image.onerror = () => reject(new Error("texture"));
    image.src = url;
  });
}

// Not in mesh.userData: the exporter writes userData into the GLB, and each material serialized there carried its
// texture as a base64 image (a 24 MB bed exported at 61 MB).
const originals = new WeakMap<Mesh, Material[]>();
const basePose = new WeakMap<Mesh, { position: Vector3; quaternion: Quaternion; scale: Vector3 }>();
/** A prepared mesh as it stands shut, before any opening or pose. */
export const restOf = (mesh: Mesh) => basePose.get(mesh) ?? null;
// Each mesh's geometry as loaded (its own copy): reset and re-projection start from it.
const originalGeometry = new WeakMap<Mesh, BufferGeometry>();
// The part as it is in the file, before a variant took its place (what "Original" puts back).
const fileParts = new WeakMap<Mesh, { geometry: BufferGeometry; materials: Material[] }>();

/** A part's own mesh can take a variant (one material: a part sharing its mesh with others cannot change alone). */
export const takesVariants = (slot: Slot) => materials(slot.mesh).length === 1;

/** Put a variant in this part's place (fitted into the file part's box), or the file's part back (`null`). It becomes
 * the part's starting point: its material is what reset goes back to, and patterns lay out on its shape. Material
 * edits are put back by the caller. */
export async function setVariant(slot: Slot, variant: PartVariant | null) {
  const mesh = slot.mesh;
  if (!takesVariants(slot)) return;
  let file = fileParts.get(mesh);
  if (!file) {
    file = { geometry: originalGeometry.get(mesh) ?? mesh.geometry, materials: originals.get(mesh) ?? materials(mesh) };
    fileParts.set(mesh, file);
  }
  let geometry = file.geometry;
  let base = file.materials;
  if (variant) {
    const loaded = await loadVariant(variant.glb_url);
    file.geometry.computeBoundingBox();
    geometry = fitInto(loaded.geometry, file.geometry.boundingBox!);
    base = [loaded.material];
  }
  dropCore(mesh);
  // ponytail: replaced variant geometries are left to the garbage collector (a few per session), not disposed.
  originalGeometry.set(mesh, geometry);
  originals.set(mesh, base.map((mat) => mat.clone()));
  mesh.geometry = geometry;
  mesh.material = base[0].clone();
}

/** The other choices of this part (the original, "" here, and the other variants) that look exactly like
 * `variant` once in the part's place: picking it instead of them changes nothing on screen. */
export async function shapeTwins(slot: Slot, variant: PartVariant, others: PartVariant[]): Promise<string[]> {
  const file = fileParts.get(slot.mesh);
  if (!file) return [];
  file.geometry.computeBoundingBox();
  const box = file.geometry.boundingBox!;
  const mine = fitInto((await loadVariant(variant.glb_url)).geometry, box);
  const twins = sameShape(mine, file.geometry) ? [""] : [];
  for (const other of others) {
    if (other.id !== variant.id && sameShape(mine, fitInto((await loadVariant(other.glb_url)).geometry, box))) twins.push(other.name);
  }
  return twins;
}
/** Vendors: why a new variant file cannot be offered for this part (null: it can). It must open as one 3D part and
 * look different, once in the part's place, from the part itself and from every variant already offered. */
export async function variantFileProblem(slot: Slot, url: string, existing: PartVariant[], t: (s: string, v?: Record<string, string>) => string): Promise<string | null> {
  let loaded;
  try {
    loaded = await loadVariant(url);
  } catch (caught) {
    return t("This file cannot be offered: {error}", { error: caught instanceof Error ? caught.message : String(caught) });
  }
  const file = fileParts.get(slot.mesh) ?? { geometry: originalGeometry.get(slot.mesh) ?? slot.mesh.geometry };
  file.geometry.computeBoundingBox();
  const box = file.geometry.boundingBox!;
  const mine = fitInto(loaded.geometry, box);
  if (sameShape(mine, file.geometry)) return t("This file has the same shape as the part itself: customers would see no difference. Upload a different shape.");
  for (const other of existing) {
    try {
      if (sameShape(mine, fitInto((await loadVariant(other.glb_url)).geometry, box))) return t("This file has the same shape as “{name}”: customers would see no difference. Upload a different shape.", { name: other.name });
    } catch {
      // an older variant that no longer opens is reported by the publish check
    }
  }
  return null;
}
let maxAnisotropy = 8; // the renderer's maximum, read when the model loads

const DEFAULT_TILE = 0.3; // metres one pattern tile covers across

// How deep each surface's relief reads (normal map strength): open-pored solid woods most, pressed boards and
// printed or pressed decors barely; clear lacquer fills the pores of whatever it covers.
// A little flat light only: the room environment and the key light shade the model. More flattened every surface
// (wood grain and fabric weave read washed out).
/** The thumbnail's and the live views' light: one calibration (lib/vendor/studioLight). */
const THUMB_LIGHT = STUDIO_LIGHT;

const RELIEF: Record<string, number> = { oak: 0.7, ash: 0.7, walnut: 0.65, teak: 0.55, mahogany: 0.5, pine: 0.5, beech: 0.45, veneer: 0.5, plywood: 0.35, blockboard: 0.35, particleboard: 0.08, mdf: 0.08, hdf: 0.06, laminate: 0.12, melamine: 0.06 };
const LACQUER_FILL = 0.4;

/** The relief of what a wooden part shows: its opaque finish (veneer, melamine, laminate) or else its board. */
function relief(edit: MaterialEdit) {
  const finish = edit.material?.finish?.wood_type;
  const shown = finish && finish !== "lacquer" ? finish : edit.material?.wood_type;
  return (RELIEF[shown ?? ""] ?? 0.5) * (finish === "lacquer" ? LACQUER_FILL : 1);
}

/** The part's longest side (0 x, 1 y, 2 z) as placed: where a wooden part's grain runs. */
function longestAxis(geometry: BufferGeometry, scale: Vector3): 0 | 1 | 2 {
  geometry.computeBoundingBox();
  const size = geometry.boundingBox!.getSize(new Vector3()).multiply(scale);
  return size.x >= size.y && size.x >= size.z ? 0 : size.y >= size.z ? 1 : 2;
}

function groupRange(slot: Slot) {
  const geometry = slot.mesh.geometry;
  const total = geometry.index ? geometry.index.count : geometry.getAttribute("position").count;
  const group = Array.isArray(slot.mesh.material) ? geometry.groups.find((g) => (g.materialIndex ?? 0) === slot.materialIndex) : undefined;
  return group ? { start: group.start, count: group.count } : { start: 0, count: total };
}

const inspections = new WeakMap<BufferGeometry, Map<string, ReturnType<typeof inspectUv>>>();
function inspected(geometry: BufferGeometry, range: { start: number; count: number }, scale: Vector3) {
  const key = `${range.start}:${range.count}:${scale.toArray().map((x) => x.toFixed(4))}`;
  const byRange = inspections.get(geometry) ?? new Map<string, ReturnType<typeof inspectUv>>();
  inspections.set(geometry, byRange);
  const hit = byRange.get(key) ?? inspectUv(geometry, range, scale);
  byRange.set(key, hit);
  return hit;
}

/** Put a repeating pattern on one part. Its UVs are inspected first: an atlas (Meshy's: many seams), missing,
 * degenerate or unevenly stretched UVs would break the pattern into fragments, so the part gets box-projected UVs
 * baked into its own geometry (exported as they are). Valid UVs are kept and the tile size set from their density.
 * Tiles are `edit.tile` metres across, at the image's own aspect ratio. Returns the mapping, stored with the edit
 * so later changes (tile size, undo, reload) lay it out the same way. */
/** Edge UVs in the core texture's tiles. Plies and the blockboard's strips fill the thickness once; a cross-cut
 * shows the strips side by side (22 mm, four to a tile), and the long edge shows one strip. Chips repeat at 4 cm. */
function edgeUv(type: string, lengthAxis: 0 | 1 | 2) {
  return ({ along, through, normalAxis, thickness }: { along: number; through: number; normalAxis: 0 | 1 | 2; thickness: number }): [number, number] => {
    const depth = Math.max(thickness, 1e-4);
    if (type === "plywood") return [along / 0.5, through / depth];
    if (type === "blockboard") return [along / (normalAxis === lengthAxis ? 0.088 : 2), through / depth];
    const tile = type === "particleboard" ? 0.04 : 0.6;
    return [along / tile, through / tile];
  };
}

/** The catalogue fit wrapped around the model (`normalizeModel`), when this mesh is under it. */
function catalogueFit(mesh: Object3D): Vector3 | null {
  for (let node: Object3D | null = mesh.parent; node; node = node.parent) {
    if (node.name === "fit") return node.scale;
  }
  return null;
}

export function layPattern(slot: Slot, texture: Texture, edit: MaterialEdit): Projection {
  const mesh = slot.mesh;
  dropCore(mesh); // a new pattern lays the whole part out again, including a sheet's edge
  const mat = standard(slotMaterial(slot));
  // Metres of the piece, not of a catalogue size that blew a 2 m table up to 190 m (patternScale).
  const scale = patternScale(mesh.getWorldScale(new Vector3()), catalogueFit(mesh));
  const original = originalGeometry.get(mesh) ?? mesh.geometry;
  // The part's triangles in the geometry the layout starts from: all of the loaded geometry for a one-material mesh
  // (a previous layout may have refined the current one), else its group in the current geometry.
  const range = materials(mesh).length === 1 ? { start: 0, count: original.index ? original.index.count : original.getAttribute("position").count } : groupRange(slot);
  // Decided from the part's geometry every time (cached), not from the stored edit: a layout saved under an older,
  // looser rule is laid out again by the current one.
  const found = inspected(original, range, scale);
  // An uploaded photo covering each face once: projected so the image runs from edge to edge, not repeated.
  if (edit.fit === "stretch" && mat) {
    const from = materials(mesh).length === 1 ? original : mesh.geometry;
    const previous = mesh.geometry;
    // The picture keeps its proportions: it covers each face (cut at the longer side), never stretched.
    const picture = texture.image as { width?: number; height?: number } | undefined;
    mesh.geometry = boxProject(from, range, scale, 1, (picture?.height ?? 1) / (picture?.width ?? 1) || 1, undefined, "stretch", edit.placement ?? "cover");
    if (previous !== original) previous.dispose();
    texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
    texture.repeat.set(1, 1);
    delete texture.userData.base;
    neutralise(mat);
    mat.map = texture;
    mat.metalness = 0;
    mat.roughness = edit.roughness ?? 0.85;
    mat.normalMap = weave.get(texture) ?? null;
    mat.roughnessMap = grain.get(texture) ?? null;
    mat.normalScale.set(mat.normalMap ? 0.35 : 0, mat.normalMap ? 0.35 : 0);
    paint(mat, { ...edit, repeat: undefined });
    return "box";
  }
  // Wood is always projected from the part's own shape, its grain along the part's longest side (a leg's height, a
  // rail's length): a model's UVs (an atlas, or laid out for something else) say nothing about where grain runs.
  // A customer's own picture is the same: the file's UVs already place one image across the face, so Repeat would
  // show that picture once. It is projected, and the tile size is the repeat.
  const wood = edit.material?.kind === "wood";
  // How the pattern's coordinates are made, from the part's shape (or the person's choice): wood as boards, a round
  // part around it, a rounded soft part as one continuous sheet of fabric, a flat or boxy part per side, or its own
  // UVs when they are good. A tiled upload is not forced onto a box: that is what broke stripes over cushion borders.
  const from = materials(mesh).length === 1 ? original : mesh.geometry;
  const auto = autoProjection(original, range, scale, { wood, uvValid: found.mapping === "uv", uploaded: edit.fit === "tile" });
  const chosen = edit.projection && edit.projection !== "auto" ? edit.projection : auto;
  const round = chosen === "cylinder" ? cylinderAxis(original, range, scale) : null;
  const mapping: Projection = chosen === "uv" && found.mapping !== "uv" ? "box" : chosen === "cylinder" && !round ? "box" : chosen;
  const image = texture.image as { width?: number; height?: number } | undefined;
  const tileU = edit.tile ?? DEFAULT_TILE;
  const tileV = tileU * ((image?.height ?? 1) / (image?.width ?? 1) || 1);
  if (mapping === "box" || mapping === "upholstery" || mapping === "cylinder") {
    // One material on the mesh: project from the loaded geometry, so repeated changes do not pile up copies.
    // Coordinates are in square tiles (tileU both ways); the picture's own height comes from the texture's repeat
    // (three.js scales after it rotates, so a turned pattern turns in metres and is never sheared). They are baked
    // into the part's geometry, so the GLB, the room planner and AR show exactly this layout.
    const previous = mesh.geometry;
    mesh.geometry =
      mapping === "upholstery" ? upholsteryProject(from, range, scale, tileU)
      : mapping === "cylinder" ? cylinderProject(from, range, scale, tileU, round!)
      : boxProject(from, range, scale, tileU, tileU, wood ? longestAxis(from, scale) : undefined);
    if (previous !== original) previous.dispose();
    texture.userData.base = [1, tileU / tileV];
  } else {
    const density = found.density; // UV units per metre
    texture.userData.base = [1 / (density * tileU), 1 / (density * tileV)];
  }
  // Anchor the repeat to the part's main face (not the mesh's coordinate origin): centred by default, and for an
  // uploaded pattern snapped to whole repeats, so the edges do not cut it at random. Decided from the geometry and
  // the edit each time, so a reload or an export lays it out exactly the same.
  // The laid-out geometry may have more triangles (upholstery refines it): its own range.
  const domain = surfaceDomain(mesh.geometry, groupRange(slot), scale);
  if (domain) {
    const base = texture.userData.base as [number, number];
    const extra = edit.repeat ?? [1, 1];
    const laid = anchorPattern(domain, [base[0] * extra[0], base[1] * extra[1]], edit.rotation ?? 0, edit.tiling ?? (edit.fit === "tile" ? "complete" : "real"), edit.align ?? "center");
    texture.userData.base = [laid.repeat[0] / extra[0], laid.repeat[1] / extra[1]];
    texture.userData.anchor = laid.offset;
  }
  if (mat) {
    neutralise(mat);
    mat.map = texture;
    mat.metalness = 0;
    mat.normalMap = weave.get(texture) ?? null;
    if (wood) {
      // Wood: its pores and latewood in relief, roughness varying across the grain (the map is relative: the surface's
      // own roughness multiplies it, as glTF does). How deep the relief reads depends on the surface you see.
      mat.roughness = edit.roughness ?? 0.5;
      mat.roughnessMap = grain.get(texture) ?? null;
      const depth = relief(edit);
      mat.normalScale.set(depth, depth);
    } else {
      // Upholstery: matte, not metal, with the weave's fine relief. A saved roughness/metal edit still wins (paint).
      mat.roughness = 0.88;
      mat.roughnessMap = grain.get(texture) ?? null; // an extracted texture's own roughness map
      // A weave's relief, read from a photo: a hint, not a measured surface; on a soft part it must not draw folds.
      // A relief generated from a photo is a hint, not a surface: on a draped part it must not draw wrinkles.
      const depth = mapping === "upholstery" ? 0.08 : edit.fit ? 0.2 : 0.35;
      mat.normalScale.set(depth, depth);
    }
    paint(mat, edit);
    // A sheet's cut edge wears the core. One part, so the face's edit rebuilds both; the GLB stores both materials.
    const core = boardCores.get(texture);
    const type = edit.material?.wood_type;
    if (wood && core && type && showCore(edit) && realMaterials(mesh).length === 1) {
      const split = splitSheetEdge(mesh.geometry, scale, edgeUv(type, longestAxis(mesh.geometry, scale)));
      if (split) {
        const edgeMat = mat.clone();
        edgeMat.name = CORE;
        edgeMat.map = core.color;
        edgeMat.normalMap = core.normal;
        edgeMat.roughnessMap = core.rough;
        edgeMat.roughness = type === "particleboard" ? 0.86 : 0.72;
        edgeMat.metalness = 0;
        edgeMat.color.set(0xffffff);
        const depth = type === "particleboard" ? 0.4 : type === "mdf" || type === "hdf" ? 0.08 : 0.3;
        edgeMat.normalScale.set(depth, depth);
        edgeMat.needsUpdate = true;
        mesh.material = [mat, edgeMat];
      }
    }
  }
  return mapping;
}

/** A replacement pattern shows its own pixels: nothing left on the material may tint it. The base colour is white
 * (it multiplies the map; edit.color is set to white with the pattern, and a later colour pick still tints on
 * purpose), no emissive glow (added on top: black turned reddish-brown), no vertex colours (multiplied), fully
 * opaque, and the old texture's other maps go too: they belong to the old texture's layout, not the new pattern. */
function neutralise(mat: MeshStandardMaterial) {
  mat.color.set(0xffffff);
  mat.emissive.set(0x000000);
  mat.emissiveIntensity = 0;
  mat.emissiveMap = null;
  mat.vertexColors = false;
  mat.opacity = 1;
  mat.transparent = false;
  mat.normalMap = null;
  mat.roughnessMap = null;
  mat.metalnessMap = null;
  mat.aoMap = null;
  mat.lightMap = null;
  mat.needsUpdate = true;
}

// The editor's old selection glow (emissive #c2410c) was exported into GLBs saved while a part was selected; it
// lifts every dark colour to reddish-brown. Cleared on load (generated models have no emissive), saved on next save.
const STALE_GLOW = new Color(0xc2410c);
function clearStaleGlow(mat: Material): boolean {
  const std = standard(mat);
  if (!std || std.emissive.getHex() === 0 || std.emissiveMap) return false;
  const e = std.emissive.clone().multiplyScalar(1 / Math.max(std.emissive.r, 1e-6));
  const g = STALE_GLOW.clone().multiplyScalar(1 / STALE_GLOW.r);
  if (Math.abs(e.g - g.g) > 0.02 || Math.abs(e.b - g.b) > 0.02) return false;
  std.emissive.set(0x000000);
  std.emissiveIntensity = 0;
  std.needsUpdate = true;
  return true;
}

/** Ids of the parts the viewer adds (reconstruct.ts openCavities / paneBacks), as earlier saves wrote them. */
const ADDED_PART = /^(Drawer box|Drawer space|Interior|Backing) \(|^(cavity|drawer_box|backing)_/;

export function prepare(root: Object3D, server?: PartDocument | null): { slots: Slot[]; cleaned: boolean } {
  const meshes: Mesh[] = [];
  root.traverse((node) => {
    // Personalised text (lib/designs/textGeometry.ts) rides on a part: never a part of its own.
    if ((node as Mesh).isMesh && !isTextNode(node)) meshes.push(node as Mesh);
  });
  const slots: Slot[] = [];
  const used = new Set<string>();
  let n = 0;
  let cleaned = false;
  // The saved part list is matched by mesh name when the file's meshes carry the parts' ids (the procedural wardrobe,
  // split models); by order only when none do, so one missing or extra mesh never shifts every name after it.
  const byId = new Map((server?.components ?? []).map((c) => [c.id, c]));
  // Parts the viewer added itself (interiors, drawer boxes, backings) carry their id as their name: matched by it, and
  // never counted here, so preparing the same (cached) scene again never switches the file's own meshes to names.
  const added = (mesh: Mesh) => Boolean(mesh.userData?.estimated);
  const named = meshes.some((mesh) => !added(mesh) && byId.has(mesh.name));
  let k = 0; // the next saved part, for a file matched by order (added parts take none)
  const inFile = (server?.components ?? []).filter((c) => c.naming !== "estimated" && !ADDED_PART.test(c.id));
  for (const mesh of meshes) {
    const list = materials(mesh).map((mat) => mat.clone()); // own copies: edits never reach another mesh
    for (const mat of list) cleaned = clearStaleGlow(mat) || cleaned;
    mesh.material = Array.isArray(mesh.material) ? list : list[0];
    originals.set(mesh, list.map((mat) => mat.clone()));
    delete mesh.userData.original; // files saved before the WeakMap carry it as extras: dropped on the next save
    mesh.geometry = mesh.geometry.clone(); // its own copy: projections never touch another mesh's geometry
    originalGeometry.set(mesh, mesh.geometry);
    if (!basePose.has(mesh)) basePose.set(mesh, { position: mesh.position.clone(), quaternion: mesh.quaternion.clone(), scale: mesh.scale.clone() });
    list.forEach((mat, materialIndex) => {
      if (mat.name === CORE) return; // the sheet's cut edge belongs to the face part
      // The part id written into the file at export (glTF extras → userData) first: stable whatever the mesh order.
      // An added part saved before it carried an id keeps the id it was saved under (its name).
      const saved = added(mesh) && byId.has(mesh.name) ? mesh.name : (mesh.userData.partIds as string[] | undefined)?.[materialIndex] ?? (list.length === 1 ? (mesh.userData.partId as string | undefined) : undefined);
      const linked: PartInfo | undefined = (saved ? byId.get(saved) ?? { id: saved, name: mesh.name, editable: true } : undefined)
        ?? (added(mesh) ? byId.get(mesh.name) ?? { id: mesh.name, name: mesh.name, naming: "estimated", editable: true } : named ? (list.length === 1 ? byId.get(mesh.name) : undefined) : inFile[k++]);
      // A photo name for another layer of the panel (the backing behind a mirror called "mirror"): the file's own wins.
      const from = linked && ownLayerName(linked, { materialName: mat.name, look: mat as unknown as Look });
      let id = from?.id || mesh.name || `part_${n}`;
      while (used.has(id)) id = `${id}_${n}`;
      used.add(id);
      const name = from?.name || mesh.name || (meshes.length === 1 && list.length === 1 ? "Whole model" : `Part ${n + 1}`);
      slots.push({ id, name, naming: from?.naming, ...(from?.nameAr ? { nameAr: from.nameAr } : {}), ...(from?.analysisId ? { analysisId: from.analysisId } : {}), ...(from?.variants?.length ? { variants: from.variants } : {}), mesh, materialIndex });
      n += 1;
    });
  }
  return { slots, cleaned };
}

/** Black or white, whichever reads on this part: its colour times its texture's average. */
function surfaceTone(slot: Slot | undefined): string {
  const m = slot ? (slotMaterial(slot) as MeshStandardMaterial) : null;
  const c = m?.color ? m.color.clone() : new Color(0.6, 0.45, 0.3);
  const img = m?.map?.image as CanvasImageSource | undefined;
  if (img) {
    try {
      const x = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
      x.drawImage(img, 0, 0, 1, 1);
      const [r, g, b] = x.getImageData(0, 0, 1, 1).data;
      c.multiply(new Color().setRGB(r / 255, g / 255, b / 255, SRGBColorSpace));
    } catch { /* a texture the canvas cannot read: its colour alone */ }
  }
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b > 0.18 ? "#000000" : "#ffffff"; // linear light: 0.18 is mid grey
}

/** The highlighted text in its tone (display only: the saved colour and the exported model are untouched). Its
 * letters wear a plain matte material meanwhile: the wood's own (grain, sheen, reflections) would tint them. */
function paintHighlight(groups: Group[], id: string | null, tone: string | null) {
  for (const g of groups) g.traverse((n) => {
    const mesh = n as Mesh;
    if (!mesh.isMesh) return;
    if (tone && g.userData.sha2tyText === id) {
      mesh.userData.hlMaterial ??= mesh.material;
      mesh.material = new MeshLambertMaterial({ color: tone, emissive: tone === "#ffffff" ? "#808080" : "#000000" });
    } else if (mesh.userData.hlMaterial) {
      mesh.material = mesh.userData.hlMaterial;
      delete mesh.userData.hlMaterial;
    }
  });
}

export function slotMaterial(slot: Slot): Material {
  return materials(slot.mesh)[slot.materialIndex];
}

export function restore(slot: Slot) {
  // A core added in this session comes off with the edit. A file that was saved with its edge keeps that edge.
  const loaded = originals.get(slot.mesh);
  if (slot.materialIndex === 0 && loaded && !loaded.some((mat) => mat.name === CORE)) dropCore(slot.mesh);
  const original = loaded?.[slot.materialIndex];
  const current = slotMaterial(slot);
  const from = original ? standard(original) : null;
  const to = standard(current);
  if (!from || !to) return;
  restoreMaterial(to, from); // every loaded property, maps and transparency included
  const source = originalGeometry.get(slot.mesh);
  if (source && slot.mesh.geometry !== source) {
    slot.mesh.geometry.dispose();
    slot.mesh.geometry = source;
  }
}

export function slotHit(slots: Slot[], mesh: Mesh, materialIndex: number) {
  const hit = slots.find((item) => item.mesh === mesh && item.materialIndex === materialIndex);
  // The cut edge is not its own part: clicking it selects the face it belongs to.
  if (hit) return hit;
  if (materials(mesh)[materialIndex]?.name !== CORE) return null;
  return slots.find((item) => item.mesh === mesh && item.materialIndex === 0) ?? null;
}

/** Put saved colours and textures back on these parts. Each part is restored first, so a removed edit does not linger. */
export async function replayEdits(slots: Slot[], edits: Record<string, MaterialEdit> | undefined) {
  for (const slot of slots) restore(slot);
  if (!edits) return;
  await Promise.all(
    slots.map(async (slot) => {
      const edit = edits[slot.id];
      if (!edit) return;
      paint(slotMaterial(slot), edit);
      if (edit.mapUrl) layPattern(slot, await loadMap(edit.mapUrl, edit), edit);
    }),
  );
}

/** A part made here (an interior, a drawer box: lib/vendor/reconstruct.ts) set up like a loaded one (its rest pose,
 * its original material for resets) and listed with the parts. */
function adopt(slots: Slot[], part: Added) {
  const mesh = part.mesh;
  originals.set(mesh, materials(mesh).map((mat) => mat.clone()));
  originalGeometry.set(mesh, mesh.geometry);
  basePose.set(mesh, { position: mesh.position.clone(), quaternion: mesh.quaternion.clone(), scale: mesh.scale.clone() });
  slots.push({ id: part.id, name: part.name, nameAr: part.nameAr, naming: "estimated", mesh, materialIndex: 0 });
}

/** The movable parts of a loaded model (at rest), checked on its real meshes: found and hinged (refine), their
 * geometry and movement validated (checkMovers), and the body opened behind them where it is solid (openCavities;
 * the new parts join `slots`). Used by the viewer, the editor and the planner alike. */
export function movableParts(saved: AnimationConfig | null | undefined, slots: Slot[], root: Object3D, doc?: PartDocument | null): AnimationConfig | null {
  const model = authored(root);
  // A rebuilt model's own parts and movements are authoritative: checked, never re-guessed or added to.
  if (saved?.authoritative) return authoritativeMovers(saved, slots, model);
  const checked = checkMovers(refine(saved, slots, model, attachmentsFrom(doc)), slots, model);
  if (!checked) return null;
  // A file that shows a door open is fitted to its catalogue size with the door shut (it measured too deep open).
  if (checked.animations.some((a) => a.enabled && a.from)) refitShut(root, () => applyAnimations(slots, model, checked, {}), () => applyPoses(slots, undefined));
  const added = [...paneBacks(checked, slots, model), ...openCavities(checked, slots, model)];
  for (const part of added) {
    adopt(slots, part);
    if (part.follows) checked.animations.find((a) => a.id === part.follows)?.follow.push(part.id);
  }
  return added.length
    ? { ...checked, interior: { added: [...(checked.interior?.added ?? []), ...added.map((p) => p.id)], note: "The body was solid behind its doors: an estimated hollow interior was added there (the original file is unchanged). Edit or remove these parts." } }
    : checked;
}

/** Scale, slide and turn individual meshes. One mesh with several materials is moved once. Reset starts from the pose
 * captured in `prepare`. `assemblies` (part id → the parts attached to it: handles, trims, decorations…): a posed part
 * carries its attached parts along, each keeping its place on it and its own size (a handle is not stretched with
 * a resized door); a child's own pose is added on top. */
export function applyPoses(slots: Slot[], poses: Record<string, PartPose> | undefined, assemblies: Record<string, string[]> = {}) {
  const seen = new Set<Mesh>();
  const meshOf = new Map(slots.map((slot) => [slot.id, slot.mesh]));
  const rest = (mesh: Mesh) => {
    const base = basePose.get(mesh);
    if (!base) return false;
    mesh.position.copy(base.position);
    mesh.quaternion.copy(base.quaternion);
    mesh.scale.copy(base.scale);
    return true;
  };
  const own = (mesh: Mesh, pose: PartPose | undefined) => {
    if (!pose) return;
    if (pose.position) mesh.position.add(new Vector3(...pose.position));
    if (pose.rotation) mesh.quaternion.multiply(new Quaternion().setFromEuler(new Euler(...pose.rotation.map((deg) => (deg * Math.PI) / 180) as [number, number, number])));
    if (pose.scale) mesh.scale.multiply(new Vector3(...pose.scale));
  };
  for (const slot of slots) {
    if (seen.has(slot.mesh)) continue;
    seen.add(slot.mesh);
    if (rest(slot.mesh)) own(slot.mesh, poses?.[slot.id]);
  }
  for (const [parentId, children] of Object.entries(assemblies)) {
    const parent = meshOf.get(parentId);
    const base = parent && basePose.get(parent);
    if (!parent || !base || !poses?.[parentId]) continue;
    parent.parent?.updateMatrixWorld(true);
    const outer = parent.parent?.matrixWorld ?? new Matrix4();
    const now = { position: parent.position, quaternion: parent.quaternion, scale: parent.scale };
    for (const id of children) {
      const child = meshOf.get(id);
      const from = child && basePose.get(child);
      if (!child || !from || child === parent) continue;
      const to = carried(base, now, outer, from, child.parent?.matrixWorld ?? new Matrix4()); // its place on the part, its own size
      child.position.copy(to.position);
      child.quaternion.copy(to.quaternion);
      child.scale.copy(to.scale);
      own(child, poses?.[id]);
    }
  }
}

/** Part id → the parts attached to it (each animation's part and its `follow`): what moves as one assembly. */
export function assembliesOf(config: AnimationConfig | null | undefined): Record<string, string[]> {
  return Object.fromEntries((config?.animations ?? []).filter((a) => a.follow.length).map((a) => [a.component, a.follow]));
}

/** Plays the movable parts (lib/vendor/animation.ts): each frame while a part moves or stands open, the rest pose
 * (with the part poses) and then the animations on top. Idle when everything is closed. Independent of the camera. */
export function Animator({ slots, root, config, target, poses }: { slots: Slot[]; root: Object3D | null; config: AnimationConfig | null | undefined; target: Openness; poses?: Record<string, PartPose> }) {
  const now = useRef<Openness>({});
  useFrame((_, dt) => {
    if (!root || !slots.length || !config) return;
    const moving = step(now.current, target, config, Math.min(dt, 0.1));
    // A door the file shows open is turned shut at openness 0 (`from`), so it is posed even when nothing is open.
    if (!moving && !Object.values(now.current).some((v) => v > 0) && !enabledAnimations(config).some((a) => a.from)) return;
    applyPoses(slots, poses, assembliesOf(config));
    // Eased (slow out of rest, slow into place): a door swings like a door, no jolt at either end.
    const eased = Object.fromEntries(Object.entries(now.current).map(([id, t]) => [id, t * t * (3 - 2 * t)]));
    applyAnimations(slots, authored(root), config, eased);
  });
  return null;
}

/** One movable part's icon: the animation, the mesh it sits on (the handle, else the part itself) and what belongs to
 * the part (never counted as hiding its icon). */
/** `anchor`: a point on `on` in its own coordinates where the icon sits (a handleless door: near its free edge). */
export type PartIcon = { id: string; on: Mesh; handle: boolean; own: Set<Mesh>; anchor?: Vector3 };

/** Every movable part's icon, with the explicit handle mesh → movable part association (handleOf: by geometry). */
export function partIcons(slots: Slot[], config: AnimationConfig | null | undefined, skip: Set<string>): { icons: PartIcon[]; handles: Map<string, string> } {
  const icons: PartIcon[] = [];
  const handles = new Map<string, string>(); // handle mesh uuid → movable part id
  for (const a of enabledAnimations(config)) {
    if (skip.has(a.component)) continue;
    const part = slots.find((s) => s.id === a.component)?.mesh;
    if (!part) continue;
    const handle = handleOf(part, slots.filter((s) => a.follow.includes(s.id)).map((s) => ({ id: s.id, mesh: s.mesh, name: `${s.name} ${s.nameAr ?? ""}` })));
    if (handle) handles.set(handle.mesh.uuid, a.component);
    const own = new Set(slots.filter((s) => s.id === a.component || a.follow.includes(s.id)).map((s) => s.mesh));
    icons.push({ id: a.id, on: handle?.mesh ?? part, handle: Boolean(handle), own, anchor: handle || a.type !== "rotation" ? undefined : freeEdgeAnchor(part, a.hinge) });
  }
  return { icons, handles };
}

const ICON = 20; // px
/** Moves the icons (plain page elements above the canvas, `els`) to their handles every frame: each handle's world box
 * centre from its current world matrix, projected with the camera; icons closer than one icon apart pushed apart;
 * an icon behind other geometry or the camera hidden. No React render per frame. */
export function IconTracker({ icons, els }: { icons: PartIcon[]; els: { current: Map<string, HTMLButtonElement> } }) {
  const box = useMemo(() => new Box3(), []);
  const ray = useMemo(() => new Raycaster(), []);
  const frame = useRef(0);
  const hidden = useRef(new Map<string, boolean>());
  useFrame(({ camera, gl, scene }) => {
    const w = gl.domElement.clientWidth, h = gl.domElement.clientHeight;
    const at = icons.map((icon) => {
      const world = icon.anchor ? icon.anchor.clone().applyMatrix4(icon.on.matrixWorld) : box.setFromObject(icon.on).getCenter(new Vector3());
      const p = world.clone().project(camera);
      return { icon, world, x: ((p.x + 1) / 2) * w, y: ((1 - p.y) / 2) * h, behind: p.z > 1 };
    });
    // Apart: two icons closer than an icon's width move away from each other, half each (two passes).
    for (let pass = 0; pass < 4; pass++) {
      for (let i = 0; i < at.length; i++) for (let j = i + 1; j < at.length; j++) {
        const dx = at[j].x - at[i].x, dy = at[j].y - at[i].y, d = Math.hypot(dx, dy);
        if (d >= ICON + 2) continue;
        const ux = d > 0.01 ? dx / d : 1, uy = d > 0.01 ? dy / d : 0, push = (ICON + 2 - d) / 2;
        at[i].x -= ux * push; at[i].y -= uy * push;
        at[j].x += ux * push; at[j].y += uy * push;
      }
    }
    // Hidden behind other geometry: rechecked every few frames (a ray to the handle; its own part does not count).
    if (frame.current++ % 4 === 0) {
      for (const a of at) {
        const to = a.world.clone().sub(camera.position);
        const distance = to.length();
        ray.set(camera.position, to.normalize());
        const hit = ray.intersectObject(scene, true).find((x) => blocksPartIcon(x.object as Mesh, a.icon.own));
        hidden.current.set(a.icon.id, Boolean(hit && hit.distance < distance - 0.01));
      }
    }
    for (const a of at) {
      const el = els.current.get(a.icon.id);
      if (!el) continue;
      const off = a.behind || hidden.current.get(a.icon.id);
      el.style.transform = `translate(${a.x - ICON / 2}px, ${a.y - ICON / 2}px)`;
      el.style.opacity = off ? "0" : a.icon.handle ? "1" : "0.75";
      el.style.pointerEvents = off ? "none" : "auto";
    }
  });
  return null;
}

const GLOW = new Color("#f2a33a");
/** A soft warm glow on a movable part under the pointer (and the parts on it), and the pointer cursor. */
export function glow(meshes: Mesh[], on: boolean, cursor = "pointer") {
  for (const mesh of meshes) {
    for (const mat of materials(mesh).map(standard)) {
      if (!mat) continue;
      if (on && mat.userData.glowFrom === undefined) {
        mat.userData.glowFrom = mat.emissive.getHex();
        mat.emissive.copy(GLOW).multiplyScalar(0.18);
      } else if (!on && mat.userData.glowFrom !== undefined) {
        mat.emissive.setHex(mat.userData.glowFrom);
        delete mat.userData.glowFrom;
      }
    }
  }
  if (typeof document !== "undefined") document.body.style.cursor = on ? cursor : "";
}

type PointerHit = { stopPropagation: () => void; object: Object3D; delta?: number; face?: { materialIndex?: number } | null };

/** The movable part (its animation) under the pointer: the part itself or a handle on it. */
export function movableHit(slots: Slot[], config: AnimationConfig | null | undefined, event: PointerHit) {
  const mesh = event.object as Mesh;
  if (!mesh.isMesh) return null;
  const id = slotHit(slots, mesh, Array.isArray(mesh.material) ? event.face?.materialIndex ?? 0 : 0)?.id;
  return id ? animationOf(config, id) : null;
}

/** A click (a tap) opens or closes the part hit, never after a drag of the view. True when it did. */
export function toggleHit(slots: Slot[], config: AnimationConfig | null | undefined, event: PointerHit, onToggle: (animationId: string) => void): boolean {
  if ((event.delta ?? 0) > DRAG) return false;
  const anim = movableHit(slots, config, event);
  if (!anim) return false;
  event.stopPropagation();
  onToggle(anim.id);
  return true;
}

/** Lights the movable part under the pointer (and the parts on it); `lit` keeps what is lit between moves. */
export function hoverHit(slots: Slot[], config: AnimationConfig | null | undefined, lit: { current: Mesh[] }, event: PointerHit | null, cursor = "pointer") {
  event?.stopPropagation(); // the nearest part only: not the body and back panel behind it
  const anim = event ? movableHit(slots, config, event) : null;
  const next = anim ? meshesOf(slots, anim) : [];
  if (next.length === lit.current.length && next.every((m, i) => m === lit.current[i])) return;
  glow(lit.current, false);
  lit.current = next;
  if (next.length) glow(next, true, cursor);
}

/** After a part moves, put the model's lowest point back on y = 0 and return its world size. */
export function reseat(wrapper: Object3D): Dimensions {
  wrapper.updateMatrixWorld(true);
  let box = new Box3().setFromObject(wrapper, true);
  const fit = wrapper.getObjectByName("fit");
  if (fit && Math.abs(box.min.y) > 1e-4) {
    fit.position.y -= box.min.y;
    wrapper.updateMatrixWorld(true);
    box = new Box3().setFromObject(wrapper, true);
  }
  return measure(wrapper);
}

const SIZER = "design-size";

/** Frames the model again each time `signal` changes (the page's "reset view"). */
/** A straight front view (the camera level with the model's centre, square to its front): to judge proportions
 * against the photo's straightened front. The model is never changed. */
function FrontOnSignal({ signal }: { signal?: number }) {
  const bounds = useBounds();
  useEffect(() => {
    if (!signal) return;
    const { center, distance } = bounds.refresh().clip().getSize();
    bounds.to({ position: [center.x, center.y, center.z + distance], target: [center.x, center.y, center.z] });
  }, [signal, bounds]);
  return null;
}

type CameraGoal = { position: [number, number, number]; target: [number, number, number]; at: number };
/** Turns the view to a goal through Bounds (a direct camera move is overwritten while Bounds is animating a refit). */
function FocusOn({ goal }: { goal: CameraGoal | null }) {
  const bounds = useBounds();
  // The canvas resizing just after (the panel opening) refits the whole model: a fresh goal is applied again after it.
  const size = useThree((state) => state.size);
  useEffect(() => {
    if (goal && Date.now() - goal.at < 2500) bounds.to(goal);
  }, [goal, bounds, size]);
  return null;
}

function FitOnSignal({ signal }: { signal?: number }) {
  const bounds = useBounds();
  useEffect(() => {
    if (signal) bounds.refresh().clip().fit();
  }, [signal, bounds]);
  return null;
}
// Parts that are never wood: bedding and soft furnishings (English and Arabic part names).
const SOFT = /mattress|pillow|cushion|blanket|duvet|quilt|throw|bedding|bedspread|sheet|upholster|fabric|curtain|rug|carpet|مرتبة|مخدة|وسادة|بطانية|لحاف|مفرش|قماش|ستارة|سجادة/i;
// Never wood either: woven, glass, metal and stone parts keep their own material (a cane back, a glass top, steel legs).
const NOT_WOOD = /cane|rattan|wicker|seagrass|weave|woven|glass|mirror|metal|steel|iron|chrome|brass|aluminium|aluminum|marble|stone|ceramic|leather|خيزران|قش|زجاج|مرآة|معدن|حديد|ستانلس|نحاس|رخام|حجر|جلد/i;

/** The real surface area (m²) of one part: its triangles (only its material's, on a multi-material mesh), placed
 * as in the model and stretched by the customer's size. */
function partArea(slot: Slot, factor: [number, number, number]): number {
  let root: Object3D = slot.mesh;
  while (root.parent && root.parent.name !== SIZER) root = root.parent;
  const geometry = slot.mesh.geometry;
  const position = geometry.getAttribute("position");
  if (!position) return 0;
  root.updateWorldMatrix(true, true);
  const toModel = new Matrix4().copy(root.matrixWorld).invert().multiply(slot.mesh.matrixWorld);
  const matrix = new Matrix4().makeScale(...factor).multiply(root.matrix).multiply(toModel);
  const coreIndex = materials(slot.mesh).findIndex((mat) => mat.name === CORE);
  const group = geometry.groups.length
    ? geometry.groups.filter((g) => {
        const id = g.materialIndex ?? 0;
        return id === slot.materialIndex || (slot.materialIndex === 0 && id === coreIndex);
      })
    : [{ start: 0, count: geometry.index?.count ?? position.count }];
  const index = geometry.index;
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  let area = 0;
  for (const { start, count } of group) {
    for (let i = start; i + 2 < start + count; i += 3) {
      const at = (k: number, v: Vector3) => v.fromBufferAttribute(position, index ? index.getX(k) : k).applyMatrix4(matrix);
      at(i, a);
      at(i + 1, b);
      at(i + 2, c);
      area += b.sub(a).cross(c.sub(a)).length() / 2;
    }
  }
  return area;
}

export function partBox(slot: Slot): Dimensions {
  const size = new Box3().setFromObject(slot.mesh, true).getSize(new Vector3());
  return { width: size.x, height: size.y, depth: size.z };
}

/** A 1024 px render of the model on a transparent background: its own renderer, so the editor's grid, background
 * and selection glow are not in it. Materials and textures are the live ones (the state that is exported). */
async function renderThumbnail(object: Object3D, scale?: Vector3): Promise<Blob> {
  const size = 1024;
  const renderer = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  const pmrem = new PMREMGenerator(renderer);
  try {
    renderer.setSize(size, size, false);
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = NeutralToneMapping; // as the editor: base colours and textures keep their hue
    const scene = new Scene();
    const environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = environment;
    // Calibrated so a front-facing matte colour renders as itself (#a9b99c sage → #aabb9c; #e8b7c0 → #e9b7c0). The
    // editor's lights on top of the full room environment turned pastels nearly white (sage → #d3e6c2) in every
    // catalogue picture. No ambient light: the environment already lights every side.
    scene.environmentIntensity = THUMB_LIGHT.environment;
    const key = new DirectionalLight(0xffffff, THUMB_LIGHT.key);
    key.position.set(...KEY_POSITION);
    const fill = new DirectionalLight(0xffffff, THUMB_LIGHT.fill);
    fill.position.set(...FILL_POSITION);
    scene.add(key, fill);
    const model = object.clone(true); // shares geometry and materials: nothing is copied or changed
    if (scale) model.scale.multiply(scale); // the customer's size (the editor's size group)
    scene.add(model);
    model.updateMatrixWorld(true);
    const sphere = new Box3().setFromObject(model).getBoundingSphere(new Sphere());
    const camera = new PerspectiveCamera(35, 1, 0.01, 1000);
    const distance = (sphere.radius / Math.sin((camera.fov * Math.PI) / 360)) * 1.08;
    camera.position.copy(sphere.center).addScaledVector(new Vector3(0.75, 0.45, 1).normalize(), distance);
    camera.lookAt(sphere.center);
    camera.near = distance / 100;
    camera.far = distance * 10;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    environment.dispose();
    const blob = await new Promise<Blob | null>((resolve) => renderer.domElement.toBlob(resolve, "image/webp", 0.92));
    if (!blob) throw new Error("the browser could not encode the image");
    return blob;
  } finally {
    pmrem.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }
}

const SELECT = "#f2a33a"; // Sha2ty orange
/** Pixels the pointer may move between press and release and still pick a part (more is a drag of the view). */
export const DRAG = 4;
const GRID = "editor-grid";
const GUIDES_KEY = "sha2ty.showDimensions";
const HANDS_KEY = "sha2ty.showHandIcons";
type Tab = "details" | "parts" | "properties" | "actions";
const TAB_ICON: Record<Tab, typeof Layers> = { details: FileText, parts: Layers, properties: Palette, actions: SlidersHorizontal };

/** Blender-style selection: a screen-space silhouette with a soft glow around the selected mesh only (three's
 * OutlinePass). The scene renders as without it (same colours); the pass then draws only its overlay on top, so the
 * outline is never in the model, the exported GLB or the thumbnail, and no material is touched. Built once;
 * selecting only swaps `selectedObjects`, so there is no flicker. */
export function SelectionOutline({ mesh, meshes }: { mesh?: Mesh | null; meshes?: Mesh[] }) {
  // Several selected parts are outlined together; the key keeps the effect from running for an equal list.
  const outlined = meshes ?? (mesh ? [mesh] : []);
  const key = outlined.map((m) => m.uuid).join(",");
  const { gl, scene, camera, size } = useThree();
  const pass = useRef<OutlinePass | null>(null);
  useEffect(() => {
    const outline = new OutlinePass(new Vector2(256, 256), scene, camera);
    // The overlay writes its colour straight to the screen (no sRGB conversion): stored as the sRGB values.
    outline.visibleEdgeColor.setStyle(SELECT, LinearSRGBColorSpace);
    // The whole part is outlined from every angle: edges behind other parts (a headboard behind its upholstery and
    // pillows) in a fainter orange (the overlay's alpha follows its brightness).
    outline.hiddenEdgeColor.setStyle(SELECT, LinearSRGBColorSpace).multiplyScalar(0.55);
    outline.edgeStrength = 6;
    outline.edgeThickness = 1;
    outline.edgeGlow = 1.2;
    // Its overlay is additive, and orange added to a cream sofa or the light background is still white. Normal alpha
    // blending of the edge colour shows on light and dark parts alike.
    const overlay = outline.overlayMaterial;
    overlay.fragmentShader = overlay.fragmentShader.replace(
      "gl_FragColor = finalColor;",
      "float a = max(finalColor.r, max(finalColor.g, finalColor.b)); gl_FragColor = vec4(finalColor.rgb / max(a, 1e-4), min(a, 1.0));",
    );
    overlay.blending = NormalBlending;
    overlay.needsUpdate = true;
    pass.current = outline;
    return () => {
      outline.dispose();
      pass.current = null;
    };
  }, [scene, camera]);
  useEffect(() => {
    const dpr = gl.getPixelRatio();
    pass.current?.setSize(size.width * dpr, size.height * dpr);
  }, [gl, scene, camera, size]);
  useEffect(() => {
    if (pass.current) pass.current.selectedObjects = outlined;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` names exactly the meshes in `outlined`
  }, [scene, camera, key]);
  useFrame(() => {
    gl.render(scene, camera);
    const outline = pass.current;
    // readBuffer null: the overlay goes straight onto the frame just drawn.
    if (!outline?.selectedObjects.length) return;
    // drei's Grid is an upright plane its own shader lays flat; under the pass's depth material it stands up through
    // the model and hides every part behind it. It is not part of the furniture: left out of the outline passes.
    const grid = scene.getObjectByName(GRID);
    if (grid) grid.visible = false;
    outline.render(gl, null as never, null as never, 0, false);
    if (grid) grid.visible = true;
  }, 1);
  return null;
}

/** Khronos PBR Neutral tone mapping: base colours and textures keep their hue (ACES shifted hues, greyed whites). */
/** The dark-room preview: the room's light turned down so the product's own light shows (nothing is saved). */
function DarkRoom({ dark }: { dark: boolean }) {
  const get = useThree((state) => state.get);
  useEffect(() => {
    const { scene } = get();
    scene.environmentIntensity = dark ? STUDIO_LIGHT.environment * 0.06 : STUDIO_LIGHT.environment;
  }, [get, dark]);
  return null;
}

/** The neutral room environment (three's RoomEnvironment, untinted) at the studio strength. */
function NeutralRoom() {
  const get = useThree((state) => state.get);
  useEffect(() => {
    const { gl, scene } = get();
    const pmrem = new PMREMGenerator(gl);
    const texture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = texture;
    scene.environmentIntensity = STUDIO_LIGHT.environment;
    pmrem.dispose();
    return () => {
      if (scene.environment === texture) scene.environment = null;
      texture.dispose();
    };
  }, [get]);
  return null;
}

function ToneMapping() {
  const gl = useThree((state) => state.gl);
  useEffect(() => setNeutral(gl), [gl]);
  return null;
}

function setNeutral(gl: WebGLRenderer) {
  gl.toneMapping = NeutralToneMapping;
  gl.toneMappingExposure = 1;
}

/** Width / height / depth typed in, beside the drag handles (same numbers: typing and dragging stay in sync). */
function SizeInputs({ size, unit, proportional, onSize }: { size: Dimensions; unit: "m" | "cm"; proportional: boolean; onSize: (size: Dimensions) => void }) {
  const t = useT();
  const k = unit === "cm" ? 100 : 1;
  return (
    <div className="flex gap-1.5 text-[11px] font-medium uppercase tracking-wide text-slate-500">
      {(["width", "height", "depth"] as const).map((axis) => (
        <label key={axis} className="flex flex-col gap-0.5">
          <span className="px-0.5">{t(axis === "width" ? "Width" : axis === "height" ? "Height" : "Depth")}</span>
          <input
            type="number"
            min={MIN_SIZE * k}
            max={50 * k}
            step={unit === "cm" ? 1 : 0.01}
            value={Number((size[axis] * k).toFixed(unit === "cm" ? 1 : 3))}
            onChange={(e) => {
              const value = Number(e.target.value) / k;
              if (value > 0) onSize(resized(size, axis, value, proportional));
            }}
            className="w-[4.5rem] rounded-md border border-slate-200 bg-white px-1.5 py-1 text-sm font-normal normal-case tabular-nums tracking-normal text-slate-900 outline-none transition focus:border-brand-amber focus:ring-2 focus:ring-brand-amber/20"
          />
        </label>
      ))}
    </div>
  );
}

/** Per material, so one part of a multi-material mesh can be hidden on its own. */
function setVisibility(slots: Slot[], hidden: Set<string>) {
  for (const slot of slots) slotMaterial(slot).visible = !hidden.has(slot.id);
}

/** Removed parts: the whole mesh is switched off (the exporter and the thumbnail skip invisible objects). */
function setRemoved3d(slots: Slot[], removed: Set<string>) {
  for (const slot of slots) if (materials(slot.mesh).length === 1) slot.mesh.visible = !removed.has(slot.id);
}

/** Every part that is still in the design, visible for an export or a picture, including one only hidden in the view.
 * A part removed from the design stays out (a shared mesh stays when any of its parts remains). Returns the function
 * that puts the view back. */
function showAll(slots: Slot[], removed: Set<string>): () => void {
  const meshes = [...new Set(slots.map((slot) => slot.mesh))];
  const meshWas = meshes.map((mesh) => mesh.visible);
  const matWas = slots.map((slot) => slotMaterial(slot).visible);
  for (const mesh of meshes) mesh.visible = slots.some((slot) => slot.mesh === mesh && !removed.has(slot.id));
  for (const slot of slots) slotMaterial(slot).visible = !removed.has(slot.id);
  return () => {
    meshes.forEach((mesh, i) => (mesh.visible = meshWas[i]));
    slots.forEach((slot, i) => (slotMaterial(slot).visible = matWas[i]));
  };
}

export function authored(root: Object3D): Object3D {
  // normalizeModel wraps: fit → orient → clone. Export the clone, not the catalogue scale.
  return root.children[0]?.children[0]?.children[0] ?? root;
}

function LoadedModel({
  url,
  frameUrl,
  dimensions,
  edit,
  server,
  saved,
  replay,
  onReport,
  onSlots,
  onPick,
  track,
  movable,
  liveSlots,
  choose,
  onSurface,
  onText,
  onMenu,
  onMeasure,
  stretch = false,
}: {
  /** Viewing with sizes on: the mesh clicked; null for a click beside the model. */
  onMeasure?: (mesh: Mesh | null) => void;
  url: string;
  /** Each axis takes the typed size (vendors entering the furniture's real size), instead of one factor for all. */
  stretch?: boolean;
  /** Another state's file (the closed wardrobe) whose fit this one takes: see alignLike. */
  frameUrl?: string;
  dimensions: CatalogSize | null;
  edit: boolean;
  server?: PartDocument | null;
  saved?: Record<string, MaterialEdit> | null;
  replay: boolean;
  onReport: (report: NormalizationReport) => void;
  onSlots: (slots: Slot[], root: Object3D, cleaned: boolean) => void;
  /** `add`: shift / ctrl / ⌘ held, adds the part to the selection (or takes it out). */
  onPick: (id: string, add?: boolean) => void;
  track: <T>(load: Promise<T>) => Promise<T>;
  /** Movable parts (refined): a click opens or closes one (in the editor a double click: a click selects). */
  movable?: AnimationConfig | null;
  /** The editor's parts as they are now (with parts added after loading): what clicks resolve to. */
  liveSlots?: () => Slot[];
  /** Which part a click selects among everything under the pointer (lib/vendor/parts3d.ts choosePart). */
  choose?: (hits: { object: Object3D; distance: number; face?: { materialIndex?: number } | null }[]) => string | null;
  /** Placing personalised text: the clicked part, the point and the surface's normal (in the mesh's own space). True
   * when it took the click. */
  onSurface?: (hit: { id: string; object: Object3D; point: Vector3; normal: Vector3 | null }) => boolean;
  /** A click on a personalised text (its id): it is selected to edit, move, duplicate or delete. */
  onText?: (id: string) => void;
  /** Right-click / long-press on a part (its id, the pointer on screen): the quick menu. */
  onMenu?: (id: string, x: number, y: number) => void;
}) {
  const file = assetUrl(url);
  const frameFile = assetUrl(frameUrl ?? url);
  const { scene } = useGLTF(file);
  const { scene: frame } = useGLTF(frameFile); // the same file (already loaded) when there is no frame
  const gl = useThree((state) => state.gl);
  useEffect(() => {
    maxAnisotropy = gl.capabilities.getMaxAnisotropy();
  }, [gl]);
  const w = dimensions?.width;
  const h = dimensions?.height;
  const d = dimensions?.depth;
  const slotsRef = useRef<Slot[]>([]);
  // Rebuilding the meshes (a new part list object) must not paint the saved finish back over an unsaved texture.
  const preparedFor = useRef<{ object: Object3D; saved: typeof saved } | null>(null);
  const { object, report } = useMemo(() => {
    const target = w && h ? { width: w, height: h, ...(d ? { depth: d } : {}) } : null;
    if (!frameUrl) return normalizeModel(scene, target, url, stretch);
    const reference = normalizeModel(frame, target, frameUrl, stretch);
    return { object: alignLike(scene, reference.object), report: reference.report };
  }, [scene, frame, frameUrl, w, h, d, url, stretch]);
  useEffect(() => onReport(report), [onReport, report]);
  // Viewing: the parts are needed only to find and play movable ones (a model of several parts), or to lay a
  // saved picture back on a file that was exported without it.
  const animated = (server?.components?.length ?? 0) > 1 || enabledAnimations(server?.animation).length > 0;
  const showEdits = Boolean(replay && saved && Object.keys(saved).length);
  useEffect(() => {
    if (!edit && !animated && !showEdits) return;
    if (preparedFor.current?.object === object && preparedFor.current.saved === saved) {
      // Same file and the same saved finishes: a new part-list object only refreshes names and variants.
      if ((edit || animated) && server?.components?.length && slotsRef.current.length) {
        const byId = new Map(server.components.map((c) => [c.id, c]));
        let changed = false;
        const next = slotsRef.current.map((slot) => {
          const info = byId.get(slot.id);
          if (!info || (info.name === slot.name && info.variants === slot.variants)) return slot;
          changed = true;
          return { ...slot, name: info.name || slot.name, ...(info.nameAr ? { nameAr: info.nameAr } : {}), ...(info.variants ? { variants: info.variants } : {}) };
        });
        if (changed) {
          slotsRef.current = next;
          onSlots(next, object, false);
        }
      }
      // A picture that never landed (the colour was painted, then a rebuild replaced the material) is laid again.
      if (replay && saved) {
        for (const slot of slotsRef.current) {
          const editOf = saved[slot.id];
          const mat = standard(slotMaterial(slot));
          if (!editOf?.mapUrl || mat?.map) continue;
          void track(loadMap(editOf.mapUrl, editOf).then((texture) => layPattern(slot, texture, editOf)));
        }
      }
      return;
    }
    preparedFor.current = { object, saved };
    const { slots: next, cleaned } = prepare(object, server);
    slotsRef.current = next;
    if (replay && saved) {
      for (const slot of next) {
        const editOf = saved[slot.id];
        if (!editOf) continue;
        // A picture and its colour land together. Painting first turned the part white until the image arrived,
        // which is what a missing texture looks like.
        if (editOf.mapUrl) void track(loadMap(editOf.mapUrl, editOf).then((texture) => layPattern(slot, texture, editOf)));
        else paint(slotMaterial(slot), editOf);
      }
    }
    if (edit || animated) onSlots(next, object, cleaned);
  }, [edit, animated, showEdits, object, onSlots, replay, saved, server, track]);
  const lit = useRef<Mesh[]>([]);
  const moves = enabledAnimations(movable).length > 0;
  type Hit = { stopPropagation: () => void; object: Object3D; delta: number; face?: { materialIndex?: number } | null; shiftKey?: boolean; ctrlKey?: boolean; metaKey?: boolean; nativeEvent?: MouseEvent };
  /** The part under the pointer: everything under it, by priority (added parts, through open fronts); else the nearest. */
  const partAt = (event: Hit) => {
    const mesh = event.object as Mesh;
    if (!mesh.isMesh) return null;
    const materialIndex = Array.isArray(mesh.material) ? event.face?.materialIndex ?? 0 : 0;
    const chosen = choose?.((event as unknown as { intersections?: { object: Object3D; distance: number; face?: { materialIndex?: number } | null }[] }).intersections ?? []);
    return chosen ? { id: chosen } : slotHit(liveSlots?.() ?? slotsRef.current, mesh, materialIndex);
  };
  return (
    <primitive
      object={object}
      onPointerMove={moves ? (event: PointerHit) => hoverHit(liveSlots?.() ?? slotsRef.current, movable, lit, event) : undefined}
      onPointerOut={moves ? () => hoverHit(liveSlots?.() ?? slotsRef.current, movable, lit, null) : undefined}
      onClick={(event: Hit) => {
        if (event.delta > DRAG) return; // turning or panning the view is not a click
        if (!edit) {
          // Viewing: parts open and close from their icons; with the sizes on, a click measures a part.
          if (!onMeasure || !(event.object as Mesh).isMesh || isTextNode(event.object)) return;
          event.stopPropagation();
          onMeasure(event.object as Mesh);
          return;
        }
        event.stopPropagation();
        const textId = isTextNode(event.object) ? textIdOf(event.object) : null;
        if (textId && onText && !onSurface) {
          onText(textId);
          return;
        }
        const hit = partAt(event);
        const at = event as unknown as { point?: Vector3; face?: { normal?: Vector3 } | null };
        if (hit && onSurface && at.point && !isTextNode(event.object) && onSurface({ id: hit.id, object: event.object, point: at.point, normal: at.face?.normal ?? null })) return;
        if (hit) onPick(hit.id, Boolean(event.ctrlKey || event.metaKey)); // Ctrl / ⌘ held: add or remove
      }}
      onPointerMissed={!edit && onMeasure ? (event: MouseEvent) => { if (!dragged(event)) onMeasure(null); } : undefined}
      onContextMenu={edit && onMenu ? (event: Hit) => {
        event.stopPropagation();
        const hit = partAt(event);
        if (hit && event.nativeEvent) onMenu(hit.id, event.nativeEvent.clientX, event.nativeEvent.clientY);
      } : undefined}
    />
  );
}

export function ModelViewer({
  url,
  frameUrl,
  dimensions = null,
  edit = false,
  parts: server = null,
  edits: saved = null,
  replay = false,
  onApi,
  texts: savedTexts,
  lighting: savedLighting,
  lightingTool = false,
  designSize = null,
  fill = false,
  tall = false,
  stretch = false,
  bar = false,
  studio = false,
  details,
  overlay,
  resetView,
  frontView,
  autoRotate = false,
  onAutoRotateStop,
  stacked = false,
  partsFooter,
  woodVendor,
  woodModel,
  onDesignSize,
  proportional = true,
  exactSize = false,
  onProportional,
  sizeNote,
  shopper = false,
  phoneAction,
  dockTitle,
  dockAside,
  priceGuide,
  actions,
  actionsLabel = "Save",
  removedParts,
  removal,
  partVariants: savedVariants = null,
  onUploadVariant,
  onVariantChange,
  partSizes = null,
  pose = null,
}: {
  url: string;
  /** Show `url` as another state of `frameUrl`'s product (an open wardrobe): placed exactly like that file. */
  frameUrl?: string;
  dimensions?: CatalogSize | null;
  edit?: boolean;
  parts?: PartDocument | null;
  edits?: Record<string, MaterialEdit> | null;
  /** Apply saved edits on top of the file. Skip when the GLB was already exported with them. */
  replay?: boolean;
  onApi?: (api: PartEditorApi) => void;
  /** Personalised text on the parts (shopper editor) and the product's light: the saved ones to start from. */
  texts?: TextElement[];
  lighting?: Lighting | null;
  /** A light (a lamp listing or a letter lamp): its light and the dark-room preview are offered. */
  lightingTool?: boolean;
  /** Stores an uploaded texture image and returns its public URL (saved edits must not point at browser-only
   * blob: URLs). Without it the image is used from memory for this session only. */
  /** The customer's overall size (m). The model is normalised once at `dimensions` (the catalogue size) and this
   * scales it on top, so resizing never re-loads it or loses edits; the exported GLB stays in the file's own units
   * and the size is saved beside it (no double scaling). With `onDesignSize`, drag handles and live dimension lines
   * resize it. */
  designSize?: Dimensions | null;
  onDesignSize?: (size: Dimensions) => void;
  /** Handles keep the proportions (true) or change one axis (false). */
  proportional?: boolean;
  /** `dimensions` is the furniture's real size (the vendor's form): width, height and depth each shown exactly as
   * typed, the mesh stretched if its proportions differ. Default: one factor for all, a mismatch flagged. */
  exactSize?: boolean;
  /** With it, a "Lock proportions" switch beside the typed sizes. */
  onProportional?: (on: boolean) => void;
  /** What the size under the model is called, instead of the catalogue's (a request: "Requested size"). */
  sizeNote?: string;
  /** A customer customising a listing: no vendor set-up (movable parts, file download, renaming), sizes in cm, the
   * look (fabric, wood, styles) before adding parts. */
  shopper?: boolean;
  /** Customers: the per-piece range from earlier bids on this model (undefined while loading); shown with the
   * chosen variants' and added parts' price differences on top, or "Price determined by vendor bids". */
  priceGuide?: import("@/lib/designs/api").PriceGuide | null;
  /** Phones (`fill`): the page's main action (Save, Request bids) at the bottom of the screen, within thumb reach. */
  phoneAction?: ReactNode;
  /** Customers (`shopper` + `fill`, the Focus Dock layout): the floating title pill at the top start (back, name, save state). */
  dockTitle?: ReactNode;
  /** Customers: a page action floating under the 3D view in a row of its own (never over the model). */
  dockAside?: ReactNode;
  /** Fill the parent's height on desktop (the parent sets it); each side panel then scrolls on its own. */
  fill?: boolean;
  /** Viewing as a page's centrepiece (the request page): a taller canvas. */
  tall?: boolean;
  /** Filling its box on wide screens (a cell of the request page's grid); a fixed height on phones. */
  stretch?: boolean;
  /** One glass bar along the bottom for everything the viewer adds (size, hand icons, open / close all), instead of
   * separate pills over the model (the request page). */
  bar?: boolean;
  /** Product page: a 4:3 light studio frame like its photos, with the size and the moving parts in a row under it. */
  studio?: boolean;
  /** Studio layout (desktop: details | canvas | parts and materials; tablets: drawers; phones: tabs). The page's form
   * for the left column. Use with `fill`. */
  details?: ReactNode;
  /** Floating controls drawn over the canvas (studio layout). */
  overlay?: ReactNode;
  /** Changing it frames the model again (reset view). */
  resetView?: number;
  /** Changes to show the model straight from the front (an orthogonal look at its proportions). */
  frontView?: number;
  /** The parent's own auto-rotate toggle (on its toolbar); without it the viewer shows its own Rotate button. */
  autoRotate?: boolean;
  /** A hand on the model stopped the parent's auto-rotate. */
  onAutoRotateStop?: () => void;
  /** Canvas on top and a parts | materials drawer under it (for a narrow column beside a form). Use with `fill`. */
  stacked?: boolean;
  /** Shown under the parts list (the page's own card, e.g. having the model made). */
  partsFooter?: ReactNode;
  /** Offer only this vendor's woods (a vendor's own model); none: all of Sha2ty's woods. */
  woodVendor?: string | null;
  /** The catalogue model whose wood choice (models.woods) applies. */
  woodModel?: string | null;
  /** The page's own controls (save, request…), in the properties column (their own tab on small screens). */
  actions?: ReactNode;
  /** The phone tab that shows `actions` (it holds more than Save on some pages). */
  actionsLabel?: string;
  /** Parts removed from the model (saved with the design). With it, the parts list can remove and restore parts. */
  removedParts?: string[] | null;
  /** yours: a customer's removal stays on their design. everyone: a vendor or admin removal is saved into the shared model. */
  removal?: "yours" | "everyone";
  /** The customer's saved variant per part (part id → variant id), put in place on load. */
  partVariants?: Record<string, string> | null;
  /** Vendors and admins: stores a part variant's GLB and returns its URL. With it, variants are added and removed
   * (saved in the part list); without it, a part's variants are offered to choose from. */
  onUploadVariant?: (file: File) => Promise<string>;
  /** A part variant was picked (part id → variant id, every choice). */
  onVariantChange?: (choices: Record<string, string>) => void;
  /** Each part measured (the parts in mesh order, by id): `show` puts their sizes on the model, `onSizes` gets the
   * table (soft furnishings like pillows and the mattress are left out). */
  partSizes?: {
    names: { id: string; name: string; skip?: boolean }[];
    show: boolean;
    onSizes?: (rows: ({ key: string; name: string } & import("@/lib/vendor/partSizes").PartSize)[]) => void;
    /** The part lit up on the model (a key from `onSizes`), and who lights one (a label click). */
    lit?: string | null;
    onLit?: (key: string | null) => void;
  } | null;
  /** Open or close every movable part. Unset: each part stays as the file shows it, including a door modelled open. */
  pose?: "open" | "closed" | null;
}) {
  const t = useT();
  const [downloading, setDownloading] = useState(false);
  const [report, setReport] = useState<NormalizationReport | null>(null);
  // Which file the report is for: until the current one has loaded, the canvas shows a spinner.
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const onLoaded = useCallback((next: NormalizationReport | null) => {
    setReport(next);
    if (next) setLoadedUrl(url);
  }, [url]);
  const [slots, setSlots] = useState<Slot[]>([]);
  // Movable parts: the saved (or detected) configuration, edited here, and how far each is asked to be open.
  const [anim, setAnim] = useState<AnimationConfig | null>(() => server?.animation ?? null);
  // The part types the vendor lets customers add to this model (PartDocument.addable).
  const [addable, setAddable] = useState<AddablePart[]>(() => server?.addable ?? []);
  const [openTarget, setOpenTarget] = useState<Openness>({});
  const [modelRoot, setModelRoot] = useState<Object3D | null>(null); // root.current, for rendering
  const serverRef = useRef(server);
  useEffect(() => {
    serverRef.current = server;
  }, [server]);
  // Adding parts (shelves, drawers, doors…): the gallery, drag-and-drop placement and the selected part's toolbar.
  const partsEditor = useComponentEditor({
    slots,
    setSlots,
    root: modelRoot ? authored(modelRoot) : null,
    anim,
    setAnim,
    saved: server?.added?.filter((part) => !(removedParts ?? []).includes(part.id)),
    objectType: server?.analysis?.objectType ?? server?.modelType,
    onBuilt: (mesh, id) => {
      if (!originals.has(mesh)) originals.set(mesh, materials(mesh).map((mat) => mat.clone())); // reset goes to its first look
      originalGeometry.set(mesh, mesh.geometry);
      basePose.set(mesh, { position: mesh.position.clone(), quaternion: mesh.quaternion.clone(), scale: mesh.scale.clone() });
      // Rebuilt at a new size: its wood / fabric is laid out again for the new size (not stretched).
      const look = editsRef.current[id];
      if (look) paint(materials(mesh)[0], look); // its saved paint (a part rebuilt on reopening)
      if (look?.mapUrl) void loadMap(look.mapUrl, look).then((texture) => layPattern({ id, name: id, mesh, materialIndex: 0 }, texture, look));
    },
  });
  const [dimFocus, setDimFocus] = useState<0 | 1 | 2 | Side | null>(null);

  const modelMeshes = useCallback(() => [...new Set(slots.map((s) => s.mesh))], [slots]);
  // What clicks resolve against: the parts now (added ones included), which are added, which stand open.
  const live = useRef<{ slots: Slot[]; added: Set<string>; open: Set<string> }>({ slots: [], added: new Set(), open: new Set() });
  useEffect(() => {
    live.current = {
      slots,
      added: new Set(partsEditor.added.map((a) => a.id)),
      open: new Set((anim?.animations ?? []).filter((a) => shownOpen(a, openTarget[a.id] ?? 0)).flatMap((a) => [a.component, ...a.follow])),
    };
  }, [slots, partsEditor.added, anim, openTarget]);
  const liveSlots = () => live.current.slots;
  const choosePick = (hits: { object: Object3D; distance: number; face?: { materialIndex?: number } | null }[]) => {
    const { slots: now, added, open } = live.current;
    const parts = hits.flatMap((h) => {
      const mesh = h.object as Mesh;
      if (!mesh.isMesh) return [];
      const slot = slotHit(now, mesh, Array.isArray(mesh.material) ? h.face?.materialIndex ?? 0 : 0);
      return slot ? [{ id: slot.id, distance: h.distance, added: added.has(slot.id), open: open.has(slot.id), visible: mesh.visible }] : []; // helpers and overlays are no parts
    });
    return choosePart(parts, 0.003);
  };
  // Placement measures the STRUCTURE: every door / drawer (and what moves with it) is left out, open or closed.
  const movingIds = useMemo(() => new Set((anim?.animations ?? []).flatMap((a) => [a.component, ...a.follow])), [anim]);
  const structureMeshes = useCallback(() => [...new Set(slots.filter((s) => !movingIds.has(s.id)).map((s) => s.mesh))], [slots, movingIds]);
  const surroundings = useCallback((): Surroundings => {
    if (!modelRoot) return { front: () => null, sweeps: [] };
    const model = authored(modelRoot);
    model.updateMatrixWorld(true);
    const inv = model.matrixWorld.clone().invert();
    /** A part's box where it rests (closed), in model coordinates, whatever it shows now. */
    const rest = (mesh: Mesh) => {
      const base = basePose.get(mesh);
      if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
      const local = base ? new Matrix4().compose(base.position, base.quaternion, base.scale) : mesh.matrix;
      return mesh.geometry.boundingBox!.clone().applyMatrix4(inv.clone().multiply(mesh.parent?.matrixWorld ?? new Matrix4()).multiply(local));
    };
    const meshOf = (id: string) => slots.find((s) => s.id === id)?.mesh;
    const closedOf = (a: PartAnimation) => {
      const mesh = meshOf(a.component);
      if (!mesh) return null;
      const file = rest(mesh);
      // A door drawn open in the file is shut by its closing turn. Either way the box is the shut leaf.
      return a.rest === "open" ? movedBox(a, file, 1) : file;
    };
    const fronts = (anim?.animations ?? []).map((a) => ({ id: a.component, box: closedOf(a) })).filter((f): f is { id: string; box: Box3 } => Boolean(f.box));
    const structure = structureMeshes().map((m) => new Box3().setFromObject(m, true).applyMatrix4(inv));
    const bounds = structure.reduce((all, b) => all.union(b), new Box3());
    return {
      bounds,
      front: (x0, x1, y0, y1, from) => openingFront({ x0, x1, y0, y1, from }, fronts, structure, bounds),
      sweeps: enabledAnimations(anim).flatMap((a) => {
        const meshes = [a.component, ...a.follow].map(meshOf).filter((m): m is Mesh => Boolean(m));
        if (!meshes.length) return [];
        const box = meshes.map(rest).reduce((all, b) => all.union(b), new Box3());
        return [{ label: a.label, component: a.component, boxes: travelBoxes(a, box) }];
      }),
    };
  }, [modelRoot, slots, anim, structureMeshes]);
  /** World now → world at rest for a part that may stand open (a handle dropped on an open door goes where the door
   * is closed; its opening then carries it, once). */
  const restOfMesh = useCallback((mesh: Mesh) => {
    const base = basePose.get(mesh);
    if (!base) return null;
    mesh.updateMatrixWorld(true);
    const rest = (mesh.parent?.matrixWorld.clone() ?? new Matrix4()).multiply(new Matrix4().compose(base.position, base.quaternion, base.scale));
    return rest.multiply(mesh.matrixWorld.clone().invert());
  }, []);
  const idOfMesh = useCallback((mesh: Mesh) => slots.find((s) => s.mesh === mesh)?.id ?? null, [slots]);
  // The moving parts' bar is docked at the bottom of the canvas (viewing, once the model is in).
  const docked = !edit && enabledAnimations(anim).length > 0 && loadedUrl === url;
  const toggleOpen = useCallback((id: string) => setOpenTarget((now) => {
    const a = anim?.animations.find((item) => item.id === id);
    const open = a ? shownOpen(a, now[id] ?? 0) : (now[id] ?? 0) > 0;
    return openPart(anim, now, id, a ? targetFor(a, !open) : open ? 0 : 1); // a drawer behind a door opens it too
  }), [anim]);
  // The catalogue's Open / Closed choice, applied when it (or the movable parts) change: set while rendering, not in
  // an effect, so the parts never draw one frame in the old state.
  const [posed, setPosed] = useState<[typeof pose, typeof anim]>([null, null]);
  if (pose && anim && (posed[0] !== pose || posed[1] !== anim)) {
    setPosed([pose, anim]);
    setOpenTarget(Object.fromEntries(enabledAnimations(anim).map((a) => [a.id, targetFor(a, pose === "open")])));
  }
  // Each movable part's hand icon, on its handle (or the part when it has none), always shown; the page elements are
  // placed by IconTracker every frame.
  const iconEls = useRef(new Map<string, HTMLButtonElement>());
  // What was detected, checked against the real meshes (refine): the starting point and what Reset goes back to.
  const [detected, setDetected] = useState<AnimationConfig | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  // More parts selected with it (Ctrl / ⌘ + click, or "Select all"): edits go to all of them.
  const [also, setAlso] = useState<Set<string>>(() => new Set());
  /** Select a part: on its own, or with Ctrl / ⌘ held (`add`) added to / taken out of the selection. */
  const pick = (id: string | null, add = false) => {
    if (!id) {
      setSelected(null);
      setAlso(new Set());
      return;
    }
    if (!add) {
      setSelected(id);
      setAlso(new Set());
      return;
    }
    if (id === selected) {
      const [first, ...rest] = [...also];
      setSelected(first ?? null);
      setAlso(new Set(rest));
    } else if (also.has(id)) {
      const next = new Set(also);
      next.delete(id);
      setAlso(next);
    } else if (!selected) setSelected(id);
    else setAlso(new Set(also).add(id));
  };
  // Saved edits are the starting record: a save keeps them (not only this session's), reset and undo work on them.
  const [edits, setEdits] = useState<Record<string, MaterialEdit>>(() => saved ?? {});
  // Personalised text and the light (lib/designs/text.ts): undone and redone with the material edits.
  const [texts, setTexts] = useState<TextElement[]>(() => (savedTexts ?? []).map(normalizeText));
  const textsRef = useRef(texts);
  const [lighting, setLighting] = useState<Lighting>(() => savedLighting ?? DEFAULT_LIGHTING);
  const lightingRef = useRef(lighting);
  useEffect(() => {
    textsRef.current = texts;
    lightingRef.current = lighting;
  }, [texts, lighting]);
  const [dark, setDark] = useState(false); // the dark-room preview (lights glow; nothing saved)
  const [placing, setPlacing] = useState<TextDraft | null>(null); // a text waiting for a click on the model
  const [textPick, setTextPick] = useState<string | null>(null);
  const [orphans, setOrphans] = useState(0);
  const [textProblems, setTextProblems] = useState<Record<string, TextIssue[]>>({}); // per text, from the last build
  const [moving, setMoving] = useState<string | null>(null); // an existing text waiting for its new place
  const [placeTip, setPlaceTip] = useState<{ x: number; y: number } | null>(null); // the tip beside the pointer while placing
  // A text just added and not confirmed yet: shown and edited live; Cancel removes it (and its undo step).
  const [pendingText, setPendingText] = useState<string | null>(null);
  // The highlighted text (a new one starts highlighted; a click on it toggles): black or white, in a dotted frame.
  const [lit, setLit] = useState<string | null>(null);
  const focusNext = useRef<string | null>(null);
  // A text just added that lands on another one steps down the surface, a few times at most.
  const nudge = useRef<{ id: string; left: number } | null>(null);
  // Each text's last pose that fit its surface: a drag, turn or resize past the edge goes back to it.
  const lastGood = useRef(new Map<string, TextElement>()); // the view turns to this text once its letters are built
  const beforeAdd = useRef<{ texts: TextElement[]; steps: number } | null>(null); // what Cancel goes back to
  const [past, setPast] = useState(0);
  const [future, setFuture] = useState(0);
  // Dimension lines on the model: off unless the user turns them on (remembered in this browser).
  // Parts hidden in the view (a view choice: exports and thumbnails always have every part).
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  // Parts removed from the model: their meshes are switched off, so neither the export nor the thumbnail has them.
  const [removed, setRemoved] = useState<Set<string>>(() => new Set(removedParts ?? []));
  const icons = useMemo(() => partIcons(slots, anim, new Set([...removed, ...hidden])).icons, [slots, anim, removed, hidden]);
  const removedRef = useRef(removed);
  // The variant chosen per part, and the one each mesh shows now (so a re-render never swaps it again).
  const [choices, setChoices] = useState<Record<string, string>>(() => savedVariants ?? {});
  const choicesRef = useRef(choices);
  const shownVariant = useRef(new WeakMap<Mesh, string>());
  const [variantBusy, setVariantBusy] = useState<string | null>(null);
  const [variantError, setVariantError] = useState<string | null>(null);
  const [shapeTick, setShapeTick] = useState(0); // a part's shape changed: its area is measured again
  const toggle = (id: string, shown: boolean) =>
    setHidden((current) => {
      const next = new Set(current);
      if (shown) next.delete(id);
      else next.add(id);
      return next;
    });
  const [tab, setTab] = useState<Tab>(shopper && fill ? "properties" : "parts"); // the editor opens with its panel showing
  // Phones (`fill`): the canvas fills the screen and the panels sit in a bottom sheet: peek (tabs only), half or full.
  const [sheet, setSheet] = useState<"peek" | "half" | "full">("peek");
  const orbit = useRef<ComponentRef<typeof OrbitControls>>(null);
  const tablet = useTablet(); // a pinch does not zoom there: the 3D view has its own hint
  const [turned, setTurned] = useState(false); // the rotate hint goes after the first drag or turn
  const [spin, setSpin] = useState(false); // the viewer's own Rotate button: a slow 360° turn until a hand touches the model
  // Customers: a short note after each change ("Applied to Seat"), and the first-visit walkthrough.
  // `undoable`: the note offers to undo exactly that change (it stays a little longer for the click).
  const [flash, setFlash] = useState<{ text: string; undoable: boolean } | null>(null);
  const flashTimer = useRef<number | undefined>(undefined);
  const say = (message: string, undoable = false) => {
    setFlash({ text: message, undoable });
    window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlash(null), undoable ? 5000 : 2400);
  };
  // Customers: the steps behind the help icon (closed until asked for), and one short tip when it helps.
  const [guideOpen, setGuideOpen] = useState(false);
  const [tipHidden, setTipHidden] = useState<string | null>(null);
  const [fitKey, setFitKey] = useState(0); // the camera frames the whole model again when it changes
  const viewer = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === viewer.current && viewer.current !== null);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void viewer.current?.requestFullscreen?.().catch(() => undefined);
  };
  /** One step closer (`in`) or further, as the mouse wheel does (OrbitControls' own dolly, within its limits). */
  const zoom = (closer: boolean) => {
    const controls = orbit.current as (ComponentRef<typeof OrbitControls> & { dollyIn?: (s: number) => void; dollyOut?: (s: number) => void }) | null;
    if (!controls) return;
    if (closer) controls.dollyOut?.(1.25);
    else controls.dollyIn?.(1.25);
    controls.update();
  };
  const panelOpen = true; // the studio panel always shows (its toggle went with the customers' Focus Dock)
  // Focus Dock: the quick menu at the pointer (right-click / long-press on a part).
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const dock = shopper && fill;
  // The inspector (wide screens: a side column, folded to an icon rail when `railed`; narrow: a bottom drawer) and the
  // parts list popup from the toolbar.
  const [railed, setRailed] = useState(false);
  const [partsOpen, setPartsOpen] = useState(false);
  // The inspector's open action (null: its home of action cards). A new part starts at its home.
  const [opened, setOpened] = useState<{ id: string | null; at: string | null }>({ id: null, at: null });
  const view = opened.at === selected ? opened.id : null;
  const setView = (id: string | null) => setOpened({ id, at: selected });
  const inspectorOpen = dock && tab !== "parts";
  useEffect(() => {
    if (!dock) return;
    const wide = window.matchMedia("(min-width: 1024px)");
    const reopen = () => wide.matches && setTab((now) => (now === "parts" ? "properties" : now));
    wide.addEventListener("change", reopen);
    return () => wide.removeEventListener("change", reopen);
  }, [dock]);
  useEffect(() => {
    if (!menu && !partsOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMenu(null);
      setPartsOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menu, partsOpen]);
  const turn = (dir: 1 | -1) => {
    const controls = orbit.current;
    if (!controls) return;
    controls.rotateLeft((-dir * Math.PI) / 4); // a quarter turn, eased by the damping
    controls.update();
    setTurned(true);
  };
  const sheetDrag = useRef<number | null>(null);
  const openTab = (next: Tab) => {
    setTab(next);
    setSheet((s) => (s === "peek" ? "half" : s));
  };
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [guides, setGuides] = useState(() => {
    try {
      return localStorage.getItem(GUIDES_KEY) === "1";
    } catch {
      return false;
    }
  });
  const showGuides = (on: boolean) => {
    setGuides(on);
    try {
      localStorage.setItem(GUIDES_KEY, on ? "1" : "0");
    } catch {
      // storage blocked: the choice lasts for this page only
    }
  };
  // The hand icons on the movable parts: shown unless turned off (remembered in this browser).
  const [hands, setHands] = useState(() => {
    try {
      return localStorage.getItem(HANDS_KEY) !== "0";
    } catch {
      return true;
    }
  });
  const showHands = (on: boolean) => {
    setHands(on);
    try {
      localStorage.setItem(HANDS_KEY, on ? "1" : "0");
    } catch {
      // storage blocked: the choice lasts for this page only
    }
  };
  // Sizes on the model where it has no size editor of its own: the whole model's, or the clicked part's alone.
  const [sizesOn, setSizesOn] = useState(false);
  const [sizeAxes, setSizeAxes] = useState<SizeAxes>(ALL_AXES);
  const [clicked, setClicked] = useState<Mesh | null>(null);
  const [guideUnit, setGuideUnit] = useState<"m" | "cm">(shopper ? "cm" : "m");
  // Phones: a tall, narrow canvas, so the size lines beside the model need more room to stay on screen.
  const [narrowCanvas] = useState(() => typeof window !== "undefined" && window.matchMedia("(max-width: 639px)").matches);
  const root = useRef<Object3D | null>(null);
  const sizer = useRef<Group>(null);
  type Snap = { edits: Record<string, MaterialEdit>; texts: TextElement[] };
  const history = useRef<Snap[]>([]);
  const ahead = useRef<Snap[]>([]);
  const snap = (): Snap => ({ edits: editsRef.current, texts: textsRef.current });
  const dirty = useRef(false);
  const cleanParts = useRef(0); // the added-parts version at the last save
  const removable = (id: string) => {
    const item = slots.find((entry) => entry.id === id);
    return Boolean(item && materials(item.mesh).length === 1); // one part of a shared mesh cannot leave the file alone
  };
  const removePart = (id: string) => {
    // An added part is deleted from the saved list and the scene. Hiding it would keep its id in the metadata
    // while the file, which skips an invisible mesh, no longer contains it.
    if (partsEditor.added.some((part) => part.id === id)) {
      partsEditor.remove(id);
      setSelected((current) => (current === id ? null : current));
      setAlso((current) => (current.has(id) ? new Set([...current].filter((x) => x !== id)) : current));
      return;
    }
    dirty.current = true;
    setRemoved((current) => new Set(current).add(id));
    setSelected((current) => (current === id ? null : current));
    setAlso((current) => (current.has(id) ? new Set([...current].filter((x) => x !== id)) : current));
  };
  const restoreParts = () => {
    dirty.current = true;
    setRemoved(new Set());
  };
  // Delete / Backspace on the selected part(s): asks first (the same question as the parts list's remove button), then
  // removes them from the model. Not while typing in a field, and only where parts can be removed at all.
  const canDelete = edit && removedParts !== undefined && slots.length > 1;
  useEffect(() => {
    if (!canDelete) return;
    const onKey = (event: KeyboardEvent) => {
      if ((event.key !== "Delete" && event.key !== "Backspace") || event.repeat) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      const ids = [...new Set([selected, ...also])].filter((id): id is string => Boolean(id) && !removed.has(id!));
      if (!ids.length) return;
      event.preventDefault();
      const ok = ids.filter(removable);
      if (!ok.length) {
        window.alert(t("This part shares one mesh with others in the file, so it cannot be removed alone. Hide it instead."));
        return;
      }
      const slot = slots.find((item) => item.id === ok[0]);
      const name = slot ? partLabel(t, slot.name, slot.nameAr) : ok[0];
      const question = ok.length === 1
        ? t(removal === "everyone" ? "Remove “{name}” from this model for everyone? After you save, every customer sees it gone. You can restore it before saving." : removal === "yours" ? "Remove “{name}” from your design only? Other people still see it on the original model. You can restore it." : "Remove “{name}” from this model? It is left out of the saved model and requests. You can restore it.", { name })
        : t(removal === "everyone" ? "Remove {n} parts from this model for everyone? After you save, every customer sees them gone. You can restore them before saving." : removal === "yours" ? "Remove {n} parts from your design only? Other people still see them on the original model. You can restore them." : "Remove {n} parts from this model? They are left out of the saved model and requests. You can restore them.", { n: ok.length });
      const skipped = ids.length - ok.length;
      if (!window.confirm(skipped ? `${question}\n${t("{n} selected parts share a mesh with others and stay.", { n: skipped })}` : question)) return;
      ok.forEach(removePart);
      say(ok.length === 1 ? t("Removed {name}", { name }) : t("Removed {n} parts", { n: ok.length }));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const loading = useRef(new Set<Promise<unknown>>());
  // Texture loads in flight: the thumbnail waits for them, so it shows the final materials.
  const track = useMemo(() => <T,>(load: Promise<T>) => {
    const settled = load.catch(() => undefined);
    loading.current.add(settled);
    void settled.finally(() => loading.current.delete(settled));
    return load;
  }, []);
  const editsRef = useRef(edits);
  useEffect(() => {
    editsRef.current = edits; // the latest edits for the export callbacks (refs are not written during render)
  }, [edits]);
  const hiddenRef = useRef(hidden);
  useEffect(() => {
    hiddenRef.current = hidden;
    setVisibility(slots, hidden);
  }, [hidden, slots]);
  // Replaceable text: the parts the vendor marked "Customisable text" (their settings, with a vendor's unsaved change),
  // and the parts a customer's text replaces now, with the lights of that lettering: hidden, in the view and the export.
  const [customEdits, setCustomEdits] = useState<Record<string, CustomTextSlot | null>>({});
  const customSlots = useMemo(() => {
    const out = new Map<string, CustomTextSlot>();
    for (const c of server?.components ?? []) {
      const slot = normalizeSlot(c.custom_text);
      if (slot) out.set(c.id, slot);
    }
    for (const [id, slot] of Object.entries(customEdits)) if (slot) out.set(id, slot); else out.delete(id);
    return out;
  }, [server, customEdits]);
  const replacedParts = useMemo(
    () => new Set(texts.filter((e) => e.replaces && customSlots.has(e.target)).flatMap((e) => [e.target, ...customSlots.get(e.target)!.lights])),
    [texts, customSlots],
  );
  const replacedRef = useRef(replacedParts);
  const goneOrReplaced = () => new Set([...removedRef.current, ...replacedRef.current]);
  useEffect(() => {
    removedRef.current = removed;
    replacedRef.current = replacedParts;
    setRemoved3d(slots, new Set([...removed, ...replacedParts]));
  }, [removed, replacedParts, slots]);
  const base = report?.finalSize;
  // The model shown at exactly the size on screen (the customer's, else the catalogue's): one dimension source for
  // the product page, the editor and the request (lib/plan/modelNormalization fitScale).
  const factor = base ? fitScale(designSize ?? dimensions, base, !proportional) : ([1, 1, 1] as [number, number, number]);
  const factorKey = factor.map((v) => v.toFixed(3)).join(",");
  const firstFactor = useRef(factorKey);
  useEffect(() => {
    if (!shopper || factorKey === firstFactor.current) return;
    const timer = window.setTimeout(() => setFitKey((k) => k + 1), 600);
    return () => window.clearTimeout(timer);
  }, [factorKey, shopper]);
  // The size lines need room around the model: frame it again when they are turned on or off.
  const firstGuides = useRef(guides);
  useEffect(() => {
    if (shopper && guides !== firstGuides.current) setFitKey((k) => k + 1);
  }, [guides, shopper]);
  // Metres per model unit (the model at its real size, with the customer's size on top): sizes shown in m / cm.
  const realScale = useMemo(() => {
    if (!modelRoot) return null;
    const model = authored(modelRoot);
    model.updateMatrixWorld(true);
    return new Vector3().setFromMatrixScale(model.matrixWorld).multiply(new Vector3(...factor));
  }, [modelRoot, factor[0], factor[1], factor[2]]); // eslint-disable-line react-hooks/exhaustive-deps
  const size = base ? { width: base.width * factor[0], height: base.height * factor[1], depth: base.depth * factor[2] } : null;
  const slot = slots.find((item) => item.id === selected) ?? null;
  // Sizes on the model: the customer's size editor has its own switch (guides); every other view has this one, unless
  // its page lists the parts' sizes itself.
  const sizable = Boolean(designSize && onDesignSize);
  const ownSizes = !sizable && !partSizes;
  const measuring = sizable ? guides : ownSizes && sizesOn;
  const inModel = (mesh: Object3D | null) => { let at = mesh; while (at && at !== modelRoot) at = at.parent; return Boolean(at); };
  // The one mesh measured: the selected part while editing (an added part has its own handles and sizes), else the
  // clicked one, as long as it is in the model on screen (another size or file builds new meshes).
  const measured = !measuring ? null : edit ? (slot && !partsEditor.added.some((a) => a.id === slot.id) ? slot.mesh : null) : clicked && inModel(clicked) ? clicked : null;
  const sizedKeys = useRef(new Set<string>()); // the parts the page's size list knows
  const measure = measuring
    ? (mesh: Mesh | null) => setClicked((was) => (was === mesh ? null : mesh))
    : partSizes?.show && partSizes.onLit
      ? (mesh: Mesh | null) => partSizes.onLit?.(mesh && mesh.uuid !== partSizes.lit && sizedKeys.current.has(mesh.uuid) ? mesh.uuid : null)
      : undefined;
  // A catalogue size saved in centimetres builds the model 100 times too big: read back as a whole, as the size text is.
  const longest = size ? Math.max(size.width, size.height, size.depth) : 1;
  const per = reconcileMetres(longest) / longest;
  const toggleSizes = () => {
    setSizesOn(!sizesOn);
    setClicked(null);
    setFitKey((k) => k + 1); // the lines need room around the model
  };
  // Every selected part, the first-picked one first (its settings are the ones shown).
  const selection = useMemo(() => (slot ? [slot, ...slots.filter((item) => item.id !== slot.id && also.has(item.id))] : []), [slot, slots, also]);
  // Walks every triangle of the parts: only when the selection or the size changes, not on every render.
  const area = useMemo(() => (selection.length ? selection.reduce((sum, item) => sum + partArea(item, factor), 0) : null), [selection, factor[0], factor[1], factor[2], shapeTick]); // eslint-disable-line react-hooks/exhaustive-deps
  // The model's wood goes on its wooden parts: shown, not removed, not upholstered (a fabric chosen) and not soft
  // by name (mattress, pillows, bedding…).
  // Upholstered in the file too: a part whose own material has a fabric sheen (glTF KHR_materials_sheen) is never
  // turned into wood, even before the customer picks its fabric.
  // A part painted or coloured (by the vendor, the customer or its own file), or made of glass, mirror, metal, fabric
  // or stone (its file's material or the photo reading's material spec), keeps that finish: wood is never laid over it.
  const woodBlock = (item: Slot, own = true) => {
    const loaded = (originals.get(item.mesh)?.[item.materialIndex] ?? slotMaterial(item)) as Material & { metalness?: number; transmission?: number; sheen?: number };
    const look = { name: loaded.name, materialClass: (loaded.userData?.materialClass as string | undefined) ?? null, metalness: loaded.metalness, opacity: loaded.opacity, transparent: loaded.transparent, transmission: loaded.transmission, sheen: loaded.sheen };
    return woodBlocked(look, own ? edits[item.id] : undefined, specClasses(server, item.analysisId, slots.length === 1));
  };
  const woodCandidates = slots.filter((item) => !removed.has(item.id) && !hidden.has(item.id) && !SOFT.test(item.name) && !NOT_WOOD.test(item.name));
  const woodParts = useMemo(
    () => woodCandidates.filter((item) => !woodBlock(item)),
    [slots, removed, hidden, edits, server], // eslint-disable-line react-hooks/exhaustive-deps
  );
  // Painted or coloured parts are made of the wood too: their board changes, their paint stays (materials.withBoard).
  const boardParts = useMemo(
    () => woodCandidates.filter((item) => boardOnly(woodBlock(item))),
    [slots, removed, hidden, edits, server], // eslint-disable-line react-hooks/exhaustive-deps
  );
  // Parts that could have been wood but keep their paint or material: said, not silently skipped.
  const woodKept = woodCandidates.length - woodParts.length;
  const woodEdit = [...woodParts, ...boardParts].map((item) => edits[item.id]).find((e) => e?.material?.kind === "wood") ?? null;
  const woodArea = useMemo(() => [...woodParts, ...boardParts].reduce((sum, item) => sum + partArea(item, factor), 0), [woodParts, boardParts, factor[0], factor[1], factor[2]]); // eslint-disable-line react-hooks/exhaustive-deps

  const onSlots = useMemo(() => (next: Slot[], object: Object3D, cleaned: boolean) => {
    root.current = object;
    setModelRoot(object);
    // At rest: every door and drawer found and checked on the real meshes (pivots, hinges, handles moving along).
    applyPoses(next, undefined);
    const found = movableParts(serverRef.current?.animation, next, object, serverRef.current); // may add interiors to `next`
    // Fitted again with its doors shut (refitShut): the size and its notes are the furniture's, not the file's pose.
    const fitted = object.userData?.normalization as NormalizationReport | undefined;
    if (fitted) setReport(fitted);
    setDetected(found);
    setAnim(found);
    setOpenTarget(found?.state ?? {}); // as the user left it
    if (cleaned) dirty.current = true; // the next save writes the file without the stale glow
    setSlots(next);
    // Nothing is selected until the user picks a part (no outline or panel on load).
    setSelected((current) => (current && next.some((s) => s.id === current) ? current : null));
    setAlso(new Set());
  }, []);

  // A part the customer adds (a leg, a shelf…) is made of the model's wood once one is picked: what is shown is
  // what is requested (an added part with no material read "as in the catalogue model").
  useEffect(() => {
    const wood = Object.values(edits).find((e) => e.material?.kind === "wood");
    if (!wood) return;
    const missing = partsEditor.added.filter((a) => !edits[a.id] && !SOFT.test(a.type));
    if (!missing.length) return;
    const next = { ...edits };
    for (const a of missing) {
      next[a.id] = { ...wood };
      const item = slots.find((x) => x.id === a.id);
      if (!item) continue;
      paint(slotMaterial(item), next[a.id]);
      if (wood.mapUrl) void track(loadMap(wood.mapUrl, wood).then((texture) => layPattern(item, texture, next[a.id])));
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- an added part takes the wood picked before it
    setEdits(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [partsEditor.added, slots]);

  const applyAll = (map: Record<string, MaterialEdit>) => {
    for (const item of slots) restore(item);
    for (const item of slots) {
      const editOf = map[item.id];
      if (!editOf) continue;
      paint(slotMaterial(item), editOf);
      if (editOf.mapUrl) void track(loadMap(editOf.mapUrl, editOf).then((texture) => layPattern(item, texture, editOf)));
    }
  };

  // A texture shown live on the selected parts while the person sizes it (Texture Studio, the size slider): laid out
  // on the mesh but not recorded. Ending it either keeps what was applied meanwhile or puts the saved look back.
  const preview = useRef<{ url: string; parts: Slot[]; textures: Map<string, Texture> } | null>(null);
  const previewTurn = useRef(0);
  const showPreview = async (patch: MaterialEdit) => {
    if (!patch.mapUrl || !selection.length) return;
    let current = preview.current;
    if (!current || current.url !== patch.mapUrl) {
      const parts = selection;
      const turn = ++previewTurn.current;
      const pairs = await Promise.all(parts.map((item) => loadMap(patch.mapUrl!, patch).then((texture) => [item.id, texture] as const))).catch(() => null);
      if (!pairs || turn !== previewTurn.current) return; // failed, or ended (or replaced) while loading: leave the part alone
      current = { url: patch.mapUrl, parts, textures: new Map(pairs) };
      preview.current = current;
    }
    for (const item of current.parts) {
      const texture = current.textures.get(item.id);
      if (texture) layPattern(item, texture, { ...editsRef.current[item.id], ...patch });
    }
  };
  const endPreview = (putBack: boolean) => {
    previewTurn.current++;
    const current = preview.current;
    preview.current = null;
    if (!current || !putBack) return;
    for (const item of current.parts) {
      restore(item);
      const editOf = editsRef.current[item.id];
      if (!editOf) continue;
      paint(slotMaterial(item), editOf);
      if (editOf.mapUrl) void track(loadMap(editOf.mapUrl, editOf).then((texture) => layPattern(item, texture, editOf)));
    }
  };

  /** "Copy material from part": the source part's saved choice (paint, wood, texture, finish) becomes the target's
   * own entry; a source with no saved choice lends a CLONE of its material (never the same instance: changing the
   * copy never changes the source). */
  const copyMaterial = (fromId: string, toId: string) => {
    const source = slots.find((item) => item.id === fromId), target = slots.find((item) => item.id === toId);
    if (!source || !target) return;
    history.current.push(snap());
    ahead.current = [];
    dirty.current = true;
    const from = editsRef.current[fromId];
    const next = { ...editsRef.current };
    if (from) next[toId] = structuredClone(from);
    else {
      delete next[toId];
      const own = slotMaterial(source).clone();
      const was = target.mesh.material;
      target.mesh.material = own;
      for (const m of Array.isArray(was) ? was : [was]) m.dispose();
    }
    applyAll(next);
    setEdits(next);
    setPast(history.current.length);
    setFuture(0);
  };

  /** The part's saved colour and pattern on its (new) shape. */
  const reapply = (item: Slot) => {
    const editOf = editsRef.current[item.id];
    if (!editOf) return;
    paint(slotMaterial(item), editOf);
    if (editOf.mapUrl) void track(loadMap(editOf.mapUrl, editOf).then((texture) => layPattern(item, texture, editOf)));
  };
  const showVariant = (item: Slot, variant: PartVariant | null) =>
    track(setVariant(item, variant)).then(() => {
      shownVariant.current.set(item.mesh, variant?.id ?? "");
      reapply(item);
      setShapeTick((n) => n + 1);
    });
  // Saved choices go in place once the parts are loaded (and again if the parts list is rebuilt).
  useEffect(() => {
    for (const item of slots) {
      const variant = item.variants?.find((v) => v.id === choicesRef.current[item.id]) ?? null;
      if ((shownVariant.current.get(item.mesh) ?? "") === (variant?.id ?? "")) continue;
      void showVariant(item, variant).catch((error: Error) => setVariantError(error.message));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slots]);
  /** The customer picks a variant for the selected part (`null`: the original). Not an undo step. */
  const chooseVariant = (item: Slot, variant: PartVariant | null) => {
    setVariantBusy(variant?.id ?? "");
    setVariantError(null);
    showVariant(item, variant).then(
      () => {
        // Never a silent choice: a variant whose 3D file looks like another choice of this part is kept (it names
        // what the customer wants) but said, so the customer knows the model on screen does not show the difference.
        if (variant) {
          void shapeTwins(item, variant, item.variants ?? []).then((twins) => {
            if (twins.length) setVariantError(t("“{style}” has the same 3D shape as {others}, so the model looks the same. Your choice is saved and named in your request; the vendor confirms the shape.", { style: t(variant.name), others: twins.map((name) => (name ? `“${t(name)}”` : t("the original part"))).join(t(" and ")) }));
          });
        }
        dirty.current = true; // the saved GLB carries the new shape
        const next = { ...choicesRef.current };
        if (variant) next[item.id] = variant.id;
        else delete next[item.id];
        choicesRef.current = next;
        setChoices(next);
        setVariantBusy(null);
        onVariantChange?.(next);
      },
      (error: Error) => {
        setVariantError(t("Could not load this variant: {error}", { error: error.message }));
        setVariantBusy(null);
      },
    );
  };
  /** Vendors: the part's variant list changed (saved with the model's part list). */
  const setPartVariants = (id: string, variants: PartVariant[]) =>
    setSlots((current) => current.map((item) => (item.id === id ? { ...item, variants } : item)));

  /** A change to every selected part, in one undo step (`textures`: each part's own copy of a new pattern). */
  const changeSelected = (patch: MaterialEdit, textures?: Map<string, Texture>) => {
    if (!selection.length) return;
    history.current.push(snap());
    ahead.current = [];
    setPast(history.current.length);
    setFuture(0);
    dirty.current = true;
    const next = { ...editsRef.current };
    say(selection.length > 1 ? t("Applied to {n} parts", { n: selection.length }) : t("Applied to {part}", { part: partLabel(t, selection[0].name, selection[0].nameAr) }), true);
    const coat = patch.material?.kind === "paint" ? paintOf(patch.material) : null;
    for (const item of selection) {
      if (coat) {
        // A paint goes OVER the part's board (kept for making and pricing), and nothing of a pattern stays under it.
        const { mapUrl: _m, normalUrl: _n, roughnessUrl: _g, seamless: _s, placement: _c, origin: _i, tiling: _l, align: _a, projection: _j, mapping: _p, tile: _t, repeat: _r, rotation: _o, offset: _f, ...rest } = next[item.id] ?? {}; // eslint-disable-line @typescript-eslint/no-unused-vars
        next[item.id] = { ...rest, ...patch, material: withPaint(next[item.id]?.material, coat) };
      } else next[item.id] = { ...next[item.id], ...patch };
      const current = standard(slotMaterial(item))?.map;
      // A new size, fit, anchor or turn lays the pattern out again (its anchor depends on all of them).
      const relayout = patch.tile != null || patch.tiling != null || patch.align != null || patch.rotation !== undefined || patch.projection != null;
      const pattern = textures?.get(item.id) ?? (relayout && next[item.id].mapUrl && next[item.id].fit !== "stretch" ? current : null);
      // The part's own surface and layout, whatever pattern was on it (a mesh of several parts keeps its shared layout).
      if (coat && slots.every((s) => s === item || s.mesh !== item.mesh)) restore(item);
      else if (coat) dropCore(item.mesh);
      if (pattern) next[item.id] = { ...next[item.id], mapping: layPattern(item, pattern, next[item.id]) };
      else paint(slotMaterial(item), next[item.id]);
    }
    setEdits(next);
  };

  /** One wood for the whole model: every wooden part takes it, in one undo step. */
  const changeWood = (patch: MaterialEdit, textures: Map<string, Texture>) => {
    history.current.push(snap());
    ahead.current = [];
    setPast(history.current.length);
    setFuture(0);
    dirty.current = true;
    const next = { ...editsRef.current };
    say(t("Wood changed on the whole piece"), true);
    for (const item of woodParts) {
      next[item.id] = { ...next[item.id], ...patch };
      const texture = textures.get(item.id);
      if (texture) next[item.id] = { ...next[item.id], mapping: layPattern(item, texture, next[item.id]) };
    }
    // Painted parts: a new board under the same paint. The look (colour, no grain) is exactly what it was.
    for (const item of boardParts) if (patch.material) next[item.id] = { ...next[item.id], material: withBoard(next[item.id]?.material, patch.material) };
    setEdits(next);
  };

  const rename = (id: string, name: string) => {
    const clean = name.trim();
    if (!clean) return;
    dirty.current = true; // the exported GLB carries the names
    setSlots((current) => current.map((item) => (item.id === id ? { ...item, name: clean, nameAr: null, naming: "vendor" } : item)));
  };

  // ---- personalised text (lib/designs/text.ts) ----
  // One undo step per change; a slider dragged or a word typed in one go is one step (same text and field, < 0.9 s).
  const lastTextChange = useRef<{ key: string; at: number } | null>(null);
  const changeTexts = (next: TextElement[], coalesce?: string) => {
    const now = Date.now();
    if (!(coalesce && lastTextChange.current?.key === coalesce && now - lastTextChange.current.at < 900)) {
      history.current.push(snap());
      ahead.current = [];
      setPast(history.current.length);
      setFuture(0);
    }
    lastTextChange.current = coalesce ? { key: coalesce, at: now } : null;
    dirty.current = true; // the exported GLB carries the text
    textsRef.current = next; // a second change in the same moment builds on this one
    setTexts(next);
  };
  /** The click that puts the waiting text on a part: where it was clicked, in that mesh's own space. */
  const placeText = (hit: { id: string; object: Object3D; point: Vector3; normal: Vector3 | null }) => {
    if (!placing && !moving && !pendingText) return false;
    if (!placing && !moving && pendingText) {
      // The new text, not confirmed yet: a click on another surface puts it there.
      const mesh = hit.object as Mesh;
      const local = mesh.worldToLocal(hit.point.clone());
      const n = (hit.normal ?? new Vector3(0, 0, 1)).clone().normalize();
      changeTexts(textsRef.current.map((x) => (x.id === pendingText ? normalizeText({ ...x, target: hit.id, position: [local.x, local.y, local.z], normal: [n.x, n.y, n.z], width: undefined, placement: undefined }) : x)), `${pendingText}:surface`);
      return true;
    }
    const mesh = hit.object as Mesh;
    const local = mesh.worldToLocal(hit.point.clone());
    const n = (hit.normal ?? new Vector3(0, 0, 1)).clone().normalize();
    const at = { target: hit.id, position: [local.x, local.y, local.z] as [number, number, number], normal: [n.x, n.y, n.z] as [number, number, number] };
    if (moving) {
      changeTexts(textsRef.current.map((x) => (x.id === moving ? normalizeText({ ...x, ...at, width: undefined, placement: undefined }) : x)));
      setTextPick(moving);
      setMoving(null);
      say(t("Text moved"), true);
      return true;
    }
    const e = normalizeText({ ...placing!, id: crypto.randomUUID(), ...at, rotation: 0 });
    changeTexts([...textsRef.current, e]);
    setPlacing(null);
    setTextPick(e.id);
    say(t("Text placed"), true);
    return true;
  };
  // The selected text's handles in the view (drag to move, corner handle or wheel to resize).
  const pickedText = shopper && edit && textPick && !placing && !moving ? texts.find((x) => x.id === textPick && !x.replaces) ?? null : null;
  const handleParts = useMemo(() => slots.map((item) => ({ id: item.id, mesh: item.mesh })), [slots]);
  const litId = pickedText && lit === pickedText.id ? lit : null;
  const litTone = useMemo(() => (litId && pickedText ? surfaceTone(slots.find((item) => item.id === pickedText.target)) : null), [litId, pickedText, slots, edits]); // eslint-disable-line react-hooks/exhaustive-deps
  const findPickedGroup = useCallback(() => textGroups.current.find((g) => g.userData.sha2tyText === textPick) ?? null, [textPick]);
  const commitPicked = (patch: Partial<TextElement>) => {
    if (textPick) editText(textPick, patch);
  };
  /** Where a new text goes without asking: the selected part, else the most visible part facing the view (wood
   * before upholstery, larger first), at the middle of what the view sees of it. In that mesh's own space. */
  const autoSpot = (): { id: string; position: [number, number, number]; normal: [number, number, number] } | null => {
    const cam = (orbit.current as unknown as { object?: PerspectiveCamera } | null)?.object;
    if (!cam) return null;
    const live = slots.filter((item) => !removedRef.current.has(item.id) && item.mesh.visible);
    const woody = new Set([...woodParts, ...boardParts].map((item) => item.id));
    const size = (item: Slot) => new Box3().setFromObject(item.mesh).getSize(new Vector3()).length();
    const order = [
      ...live.filter((item) => item.id === selected),
      // Wooden parts first (as the wood picker sees them), the biggest first.
      ...live.filter((item) => item.id !== selected).sort((a, b) => Number(!woody.has(a.id)) - Number(!woody.has(b.id)) || size(b) - size(a)),
    ];
    const ray = new Raycaster();
    for (const item of order) {
      const centre = new Box3().setFromObject(item.mesh).getCenter(new Vector3());
      ray.set(cam.position, centre.clone().sub(cam.position).normalize());
      const hit = ray.intersectObject(item.mesh, false).find((h) => h.face && !isTextNode(h.object));
      if (!hit) continue;
      const worldN = hit.face!.normal.clone().applyMatrix3(new Matrix3().getNormalMatrix(item.mesh.matrixWorld)).normalize();
      if (worldN.dot(cam.position.clone().sub(hit.point).normalize()) < 0.35) continue; // seen too much from the side
      const local = item.mesh.worldToLocal(hit.point.clone());
      const n = hit.face!.normal.clone().normalize();
      return { id: item.id, position: [local.x, local.y, local.z], normal: [n.x, n.y, n.z] };
    }
    return null;
  };
  /** Add Text: a placeholder on the model at once, selected, the view turned to it. */
  const addTextNow = (draft: TextDraft) => {
    const spot = autoSpot();
    if (!spot) {
      setPlacing(draft); // nothing suitable in view: the customer clicks a surface
      return;
    }
    const e = normalizeText({ ...draft, id: crypto.randomUUID(), target: spot.id, position: spot.position, normal: spot.normal, rotation: 0 });
    beforeAdd.current = { texts: textsRef.current, steps: history.current.length };
    changeTexts([...textsRef.current, e]);
    setTextPick(e.id);
    setPendingText(e.id);
    focusNext.current = e.id;
    setLit(e.id);
    nudge.current = { id: e.id, left: 6 };
  };
  const confirmText = () => {
    nudge.current = null;
    beforeAdd.current = null;
    setPendingText(null);
    say(t("Text added"), true);
  };
  const cancelText = () => {
    nudge.current = null;
    if (pendingText && beforeAdd.current) {
      // Back to before it was added: the text and every undo step it made go.
      history.current.length = beforeAdd.current.steps;
      ahead.current = [];
      setPast(history.current.length);
      setFuture(0);
      textsRef.current = beforeAdd.current.texts;
      setTexts(beforeAdd.current.texts);
    }
    beforeAdd.current = null;
    setPendingText(null);
    setTextPick(null);
    setPlacing(null);
    setMoving(null);
  };
  /** Turn the view to face a text, close enough to read it. */
  const [cameraGoal, setCameraGoal] = useState<CameraGoal | null>(null);
  const focusText = (group: Group) => {
    const centre = new Box3().setFromObject(group).getCenter(new Vector3());
    const normal = new Vector3(0, 0, 1).applyQuaternion(group.getWorldQuaternion(new Quaternion())).normalize();
    const width = (group.userData.textSize?.width as number | undefined) ?? 0.2;
    const distance = Math.min(2.5, Math.max(0.45, width * 3.2));
    const eye = centre.clone().addScaledVector(normal, distance).add(new Vector3(0, distance * 0.12, 0));
    setCameraGoal({ position: eye.toArray(), target: centre.toArray(), at: Date.now() });
  };
  const editText = (id: string, patch: Partial<TextElement>) =>
    changeTexts(textsRef.current.map((e) => (e.id === id ? normalizeText({ ...e, ...patch }) : e)), `${id}:${Object.keys(patch).join(",")}`);
  const textGroups = useRef<Group[]>([]);
  const litPaint = useRef<[string | null, string | null]>([null, null]);
  // Repainted after every rebuild of the letters (each build sets new problems).
  useEffect(() => {
    litPaint.current = [litId, litTone];
    paintHighlight(textGroups.current, litId, litTone);
  }, [litId, litTone, textProblems]);
  const textBuild = useRef(0);
  const textKey = JSON.stringify(texts);
  useEffect(() => {
    if (!edit || !modelRoot) return;
    const run = ++textBuild.current;
    const meshes = new Map(slots.filter((item) => !removedRef.current.has(item.id)).map((item) => [item.id, item.mesh] as const));
    const { placed, orphans: lost } = splitOrphans(textsRef.current, new Set(meshes.keys()));
    setOrphans(lost.length);
    void (async () => {
      const metres = (mesh: Mesh) => (mesh.updateWorldMatrix(true, false), mesh.getWorldScale(new Vector3()));
      // Incised: cut into each part (from its uncut shape, so a moved or deleted text leaves no old cut), never deeper
      // than the wood allows.
      const cut = new Map<string, "geometry" | "visual">();
      const byMesh = new Map<Mesh, TextElement[]>();
      for (const e of placed) if (e.style === "incised") byMesh.set(meshes.get(e.target)!, [...(byMesh.get(meshes.get(e.target)!) ?? []), e]);
      for (const mesh of new Set([...meshes.values()].filter((m) => m.userData.uncutGeometry || byMesh.has(m)))) {
        for (const [id, how] of Object.entries(await engrave(mesh, byMesh.get(mesh) ?? [], metres(mesh)))) cut.set(id, how);
      }
      const built: Group[] = [];
      const sizes = new Map<string, { width: number; height: number }>();
      const fitted = new Map<string, ReturnType<typeof replacementPose>>();
      for (const e of placed) {
        const mesh = meshes.get(e.target)!;
        const custom = e.replaces ? customSlots.get(e.target) : undefined;
        if (e.replaces && !custom) continue; // no longer offered by the vendor: the original lettering stays
        const group = await buildText(e, mesh, metres(mesh), cut.get(e.id) === "geometry");
        if (!group) continue;
        if (custom) {
          // In the part's place: on its back face, upright, centred (or at the vendor's anchor) and shrunk to fit its
          // space. Hung from the part's parent, since the part itself is hidden.
          const scale = metres(mesh);
          mesh.geometry.computeBoundingBox();
          const box = mesh.geometry.boundingBox!;
          const toLocal = new Matrix4().copy(mesh.matrixWorld).invert();
          const dir = (v: Vector3) => v.transformDirection(toLocal).toArray() as [number, number, number];
          const frame = slotFrame({ min: box.min.toArray(), max: box.max.toArray() }, scale.toArray(), dir(new Vector3(0, 1, 0)), dir(new Vector3(0, 0, 1)));
          const pose = replacementPose(custom, frame, scale.toArray(), group.userData.textSize);
          poseGroup(group, pose);
          group.scale.multiplyScalar(pose.k);
          group.updateMatrix();
          group.applyMatrix4(mesh.matrix); // ponytail: assumes the part's own scale has no shear with the letters' turn
          group.userData.parent = mesh.parent;
          fitted.set(e.id, pose);
          built.push(group);
          continue;
        }
        sizes.set(e.id, group.userData.textSize);
        if (e.style === "incised" && cut.get(e.id) === "geometry" && !e.color) continue; // the cut itself shows it (a colour: paint in it)
        group.userData.parent = mesh;
        built.push(group);
      }
      if (run !== textBuild.current) return; // a newer change is being built
      for (const g of textGroups.current) g.removeFromParent();
      for (const g of built) (g.userData.parent as Object3D).add(g);
      textGroups.current = built;
      switchLights(modelRoot, lightingRef.current);
      // Measured where they are: size, distance from the part's left and bottom edges, the wood under them, and the
      // checks (on the surface, clear of the others, an incision that leaves wood). Saved with the text, not undoable.
      const others = placed.filter((e) => sizes.has(e.id)).map((e) => ({ e, ...sizes.get(e.id)! }));
      const problems: Record<string, TextIssue[]> = {};
      const measured = new Map<string, Partial<TextElement>>();
      for (const e of placed) {
        const size = sizes.get(e.id);
        if (!size) continue;
        const mesh = meshes.get(e.target)!;
        const scale = metres(mesh);
        const fit = fitOnPart(e, size, mesh, others, scale);
        problems[e.id] = textIssues(e, fit);
        mesh.geometry.computeBoundingBox();
        const box = mesh.geometry.boundingBox!;
        const n = e.normal.map(Math.abs);
        const [a, b] = n[2] >= n[0] && n[2] >= n[1] ? [0, 1] : n[0] >= n[1] ? [2, 1] : [0, 2]; // the face's own axes
        const s3 = [scale.x, scale.y, scale.z];
        const round = (v: number) => Math.round(v * 10000) / 10000;
        measured.set(e.id, {
          width: round(size.width), height: round(size.height),
          placement: {
            from_left: round((e.position[a] - box.min.getComponent(a)) * s3[a]),
            from_bottom: round((e.position[b] - box.min.getComponent(b)) * s3[b]),
            thickness: fit.thickness == null ? null : round(fit.thickness),
          },
        });
      }
      for (const [id, pose] of fitted) measured.set(id, { width: Math.round(pose.width * 10000) / 10000, height: Math.round(pose.height * 10000) / 10000 });
      setTextProblems(problems);
      // Replacing text too big for its space: its letter height becomes what fits (once: then it fits as is).
      const shrink = [...fitted].filter(([, pose]) => pose.k < 0.98);
      if (shrink.length) {
        setTexts((now) => now.map((e) => {
          const pose = fitted.get(e.id);
          return pose && pose.k < 0.98 ? normalizeText({ ...e, size: Math.max(0.01, Math.floor(e.size * pose.k * 1000) / 1000) }) : e;
        }));
        return;
      }
      if (focusNext.current) {
        const g = built.find((x) => x.userData.sha2tyText === focusNext.current);
        if (g) {
          focusText(g);
          focusNext.current = null;
        }
      }
      const n = nudge.current;
      const stacked = n && n.left > 0 ? placed.find((e) => e.id === n.id && problems[e.id]?.includes("overlap")) : undefined;
      if (stacked) {
        n!.left -= 1;
        focusNext.current = stacked.id;
        setTexts((now) => now.map((e) => (e.id === stacked.id ? { ...duplicateText(e, e.id), width: undefined, placement: undefined } : e)));
        return;
      }
      for (const e of placed) if (!problems[e.id]?.includes("outside")) lastGood.current.set(e.id, e);
      const back = placed.filter((e) => problems[e.id]?.includes("outside") && e.id !== nudge.current?.id && lastGood.current.has(e.id));
      if (back.length) {
        setTexts((now) => now.map((e) => (back.some((x) => x.id === e.id) ? lastGood.current.get(e.id)! : e)));
        say(t("That would go past the edge of the surface, so the text was put back."));
        return;
      }
      // A new text past its surface's edge is made smaller until it fits (not below the smallest letters).
      const tooBig = placed.filter((e) => problems[e.id]?.includes("outside") && e.size > 0.015);
      if (tooBig.length) {
        setTexts((now) => now.map((e) => (tooBig.some((x) => x.id === e.id) ? normalizeText({ ...e, size: Math.max(0.015, e.size * 0.85), width: undefined, placement: undefined }) : e)));
        return;
      }
      const changed = placed.some((e) => {
        const m = measured.get(e.id);
        return (m && JSON.stringify([m.width, m.height, m.placement]) !== JSON.stringify([e.width, e.height, e.placement])) || (e.style === "incised" && cut.has(e.id) && cut.get(e.id) !== e.incision);
      });
      if (changed) {
        setTexts((now) => now.map((e) => {
          const m = measured.get(e.id);
          const depth = e.style === "incised" && m?.placement?.thickness ? Math.min(e.depth, maxIncision(m.placement.thickness)) : e.depth;
          return m ? { ...e, ...m, depth: depth > 0.0005 ? depth : e.depth, ...(cut.has(e.id) ? { incision: cut.get(e.id) } : {}) } : e;
        }));
      }
    })();
    // Rebuilt when the texts, the parts or the size change.
  }, [edit, modelRoot, slots, textKey, designSize, t, customSlots]);
  useEffect(() => {
    if (modelRoot) switchLights(modelRoot, lighting);
  }, [modelRoot, lighting]);

  const undo = () => {
    const prev = history.current.pop();
    if (!prev) return;
    ahead.current.push(snap());
    setPast(history.current.length);
    setFuture(ahead.current.length);
    setEdits(prev.edits);
    applyAll(prev.edits);
    if (prev.texts !== textsRef.current) { setTexts(prev.texts); dirty.current = true; }
    say(t("Undone"));
  };
  const redo = () => {
    const next = ahead.current.pop();
    if (!next) return;
    history.current.push(snap());
    setPast(history.current.length);
    setFuture(ahead.current.length);
    setEdits(next.edits);
    applyAll(next.edits);
    if (next.texts !== textsRef.current) { setTexts(next.texts); dirty.current = true; }
    say(t("Redone"));
  };
  // Ctrl+Z / ⌘Z undoes the last change, Ctrl+Shift+Z / ⌘⇧Z / Ctrl+Y redoes it (not while typing in a field).
  const keys = useRef({ undo, redo });
  useEffect(() => {
    keys.current = { undo, redo };
  });
  useEffect(() => {
    if (!edit) return;
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable=true]")) return;
      const key = event.key.toLowerCase();
      if (key === "z" && !event.shiftKey) keys.current.undo();
      else if ((key === "z" && event.shiftKey) || key === "y") keys.current.redo();
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [edit]);
  // The "add another part" hint: until the person has selected several parts once (remembered in this browser).
  const [addHintDone, setAddHintDone] = useState(() => {
    try {
      return localStorage.getItem("sha2ty-add-hint") === "1";
    } catch {
      return false;
    }
  });
  const endAddHint = () => {
    setAddHintDone(true);
    try {
      localStorage.setItem("sha2ty-add-hint", "1");
    } catch {
      // private mode: shown again next visit
    }
  };
  if (!addHintDone && also.size > 0) endAddHint();
  /** Every colour and material back to the original model's, in one undo step. */
  const resetLooks = () => {
    if (!Object.keys(editsRef.current).length) return;
    history.current.push(snap());
    ahead.current = [];
    setPast(history.current.length);
    setFuture(0);
    dirty.current = true;
    setEdits({});
    applyAll({});
    say(t("Original colours and materials back. Undo brings your changes back."), true);
  };

  // Textures and other loads still in flight. Empty: returns immediately, so a save can read the document and start
  // the export in the same turn.
  const settle = () => (loading.current.size ? Promise.all([...loading.current]).then(() => undefined) : Promise.resolve());
  // The edited model as a GLB (every part still in the design, hidden ones included, in the file's own units).
  // Pictures are laid on again here: a rebuild can put the previous finish back on the mesh while the edit still
  // names the picture, and the file would otherwise be saved without it.
  const writeGlb = () => {
    const gone = removedRef.current;
    const bake = Promise.all(slots.map(async (item) => {
      if (gone.has(item.id)) return;
      const editOf = editsRef.current[item.id];
      if (!editOf?.mapUrl) return;
      layPattern(item, await loadMap(editOf.mapUrl, editOf), editOf);
    }));
    return bake.then(() => new Promise<Blob>((resolve, reject) => {
    if (!root.current) {
      reject(new Error("The model is not ready to export."));
      return;
    }
    const restoreView = showAll(slots, new Set([...gone, ...replacedRef.current])); // a replaced part goes out as its new text
    // Saved shut, with the movable parts as glTF animation clips from shut; the next frame poses them again. A door the
    // file showed open is saved shut on its hinge (checkMovers finds every door shut in the new file).
    applyPoses(slots, undefined);
    applyAnimations(slots, authored(root.current), anim, {});
    const clips = animationClips(slots, authored(root.current), fromClosed(anim));
    // Each door's hinge line goes into the file (glTF extras), so reopening turns it on exactly the same line.
    for (const a of enabledAnimations(anim)) {
      const door = slots.find((item) => item.id === a.component)?.mesh;
      if (door && a.type === "rotation" && a.pivot && (a.hinge === "left" || a.hinge === "right")) door.userData.hingeLine = a.pivot;
    }
    // Names go into the file: one mesh, one material → the mesh carries the part's name.
    for (const item of slots) if (!gone.has(item.id) && materials(item.mesh).length === 1) item.mesh.name = item.name;
    authored(root.current).updateMatrixWorld(true);
    // Each mesh carries its part id(s) in the file (glTF extras): reopening finds every part, added ones included, by
    // id, never by position in the file. A removed part's id is cleared so the file does not keep a deleted one.
    for (const item of slots) {
      item.mesh.geometry.computeBoundingBox();
      if (gone.has(item.id)) {
        if (item.mesh.userData.partId === item.id) delete item.mesh.userData.partId;
        const many = item.mesh.userData.partIds as string[] | undefined;
        if (many) many[item.materialIndex] = "";
        continue;
      }
      if (materials(item.mesh).length === 1) item.mesh.userData.partId = item.id;
      else (item.mesh.userData.partIds ??= [])[item.materialIndex] = item.id;
    }
    // The exporter re-encodes every texture as full-size PNG: one phone photo used as a texture pushed a
    // 24 MB model past the 50 MB storage limit. Opaque textures go out as JPEG, all at most 2048 px.
    for (const item of slots) {
      for (const mat of materials(item.mesh).map((entry) => standard(entry))) {
        if (!mat || mat.transparent || mat.alphaTest > 0) continue;
        for (const map of [mat.map, mat.normalMap, mat.roughnessMap, mat.metalnessMap]) if (map) map.userData.mimeType = "image/jpeg";
      }
    }
    paintHighlight(textGroups.current, null, null);
    const relight = () => paintHighlight(textGroups.current, ...litPaint.current);
    new GLTFExporter().parse(
      authored(root.current),
      (bin) => {
        restoreView();
        relight();
        resolve(new Blob([bin as ArrayBuffer], { type: "model/gltf-binary" }));
      },
      (error) => {
        restoreView();
        relight();
        reject(error);
      },
      { binary: true, onlyVisible: true, maxTextureSize: 2048, animations: clips },
    );
    }));
  };
  const exportGlb = () => settle().then(writeGlb);

  useEffect(() => {
    if (!edit || !onApi) return;
    const api: PartEditorApi = {
      exportGlb,
      settle,
      document: () => ({
        // Everything the server keeps with a rebuilt model (its reading's details, sizes, verdict, per-part kind, box,
        // material, hardware) stays: a later repair rebuilds from it without a new photo reading.
        ...(server ?? {}),
        modelType: server?.modelType,
        separated: slots.filter((item) => !removedRef.current.has(item.id)).length > 1,
        components: slots.filter((item) => !removedRef.current.has(item.id)).map((item) => ({ ...(server?.components.find((c) => c.id === item.id) ?? {}), id: item.id, name: item.name, editable: true, ...(item.naming ? { naming: item.naming } : {}), ...(item.nameAr ? { nameAr: item.nameAr } : {}), ...(item.analysisId ? { analysisId: item.analysisId } : {}), ...(item.variants?.length ? { variants: item.variants } : {}), ...(item.id in customEdits ? { custom_text: customEdits[item.id] } : {}) })),
        limits: slots.length > 1 ? null : WHOLE,
        ...(anim ? { animation: { ...anim, state: Object.fromEntries(Object.entries(openTarget).filter(([, v]) => v > 0)) } } : {}),
        // Always the current list, including none: a deleted added part must not stay from the previous save.
        added: partsEditor.added.filter((part) => !removedRef.current.has(part.id)),
        ...(addable.length ? { addable } : {}),
        // The photo's vision analysis stays with the model (later editing and regeneration).
        ...(server?.analysis ? { analysis: server.analysis, modularity: server.modularity, conditioning: server.conditioning } : {}),
      }),
      // Material estimates at the size being saved (the customer may have resized since picking).
      edits: () => {
        const scale = sizer.current?.scale;
        const now: [number, number, number] = scale ? [scale.x, scale.y, scale.z] : [1, 1, 1];
        const areas = new Map(slots.map((item) => [item.id, partArea(item, now)]));
        // The model's wood is bought for all its wooden parts together (whole sheets, one waste allowance), then
        // shared out by each part's surface, so the parts add up to the model's estimate.
        const woodIds = Object.keys(editsRef.current).filter((id) => editsRef.current[id].material?.kind === "wood" && areas.has(id));
        const woodArea = woodIds.reduce((sum, id) => sum + areas.get(id)!, 0);
        const board = woodIds.length ? { ...editsRef.current[woodIds[0]].material! } : null;
        if (board) delete board.paint; // the board is bought for all wooden parts together; each part's paint is its own
        const whole = board ? quote(board, woodArea) : null;
        const share = (x: number | null | undefined, id: string) => (x == null ? x : Math.round((x * areas.get(id)!) / (woodArea || 1) * 1000) / 1000);
        return Object.fromEntries(Object.entries(editsRef.current).filter(([id]) => !removedRef.current.has(id)).map(([id, value]) => {
          if (!value.material || !areas.has(id)) return [id, value];
          if (value.material.kind === "wood" && whole) {
            const coat = value.material.paint ? quote({ ...value.material.paint, kind: "paint" }, areas.get(id)!) : null;
            const boardTotal = share(whole.total, id);
            const total = coat ? (boardTotal == null || coat.total == null ? null : Math.round((boardTotal + coat.total) * 100) / 100) : boardTotal;
            return [id, { ...value, material: { ...value.material, quantity: share(whole.quantity, id) ?? undefined, finish_quantity: share(whole.finish_quantity, id) ?? undefined, total,
              ...(coat && value.material.paint ? { paint: { ...value.material.paint, coats: coat.coats, quantity: coat.quantity, total: coat.total ?? null } } : {}) } }];
          }
          return [id, { ...value, material: quote(value.material, areas.get(id)!) }];
        }));
      },
      // Parts added or changed since the last save: a new file (not "ever", or a saved design would stay unsaved).
      dirty: () => dirty.current || partsEditor.version !== cleanParts.current,
      texts: () => textsRef.current,
      lighting: () => lightingRef.current,
      partVariants: () => Object.fromEntries(Object.entries(choicesRef.current).filter(([id, variant]) => slots.some((item) => item.id === id && item.variants?.some((v) => v.id === variant)))),
      visibleParts: () => slots.filter((item) => !hiddenRef.current.has(item.id) && !removedRef.current.has(item.id)).map((item) => item.id),
      removedParts: () => [...removedRef.current].filter((id) => slots.some((item) => item.id === id)),
      markClean: () => {
        dirty.current = false; // saved: the next save only re-exports after a new change
        cleanParts.current = partsEditor.version;
      },
      checkVariants: async () => {
        const out = variantProblems(slots.map((item) => ({ id: item.id, name: item.name, variants: item.variants }))).map((p) =>
          p.problem === "no-file" ? t("{part} · {variant}: no 3D file.", { part: p.part, variant: p.variant })
          : p.problem === "same-file" ? t("{part} · {variant}: the same 3D file as “{other}”.", { part: p.part, variant: p.variant, other: p.other ?? "" })
          : t("{part}: two variants are named “{variant}”.", { part: p.part, variant: p.variant }));
        for (const item of slots) {
          const vs = item.variants ?? [];
          for (let i = 0; i < vs.length; i++) {
            const problem = await variantFileProblem(item, vs[i].glb_url, vs.slice(0, i), t);
            if (problem) out.push(`${item.name} · ${vs[i].name}: ${problem}`);
          }
        }
        return [...new Set(out)];
      },
      thumbnail: async () => {
        if (!root.current) return null;
        while (loading.current.size) await Promise.all(loading.current);
        // The model as shown (oriented, at the customer's size); handles, guides and outline are not part of it.
        const restoreView = showAll(slots, goneOrReplaced());
        applyPoses(slots, undefined); // the product's picture is closed; the player opens it again on the next frame
        try {
          return await renderThumbnail(root.current, sizer.current?.scale);
        } finally {
          restoreView();
        }
      },
    };
    // The document and the file are taken together, after pending loads. Nothing is read again between them.
    api.snapshot = (forceFile) => {
      const run = async () => {
        const pack = { document: api.document(), edits: api.edits(), removed: api.removedParts?.() ?? [] };
        if (!forceFile && !api.dirty()) return { ...pack, glb: null as Blob | null };
        return { ...pack, glb: await writeGlb() };
      };
      return loading.current.size ? Promise.all([...loading.current]).then(() => run()) : run();
    };
    onApi(api);
    // exportGlb reads only `slots` and refs: rebuilt with them, so it is not a dependency of its own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edit, onApi, server?.modelType, slots, anim, partsEditor.added, partsEditor.version, openTarget]); // the saved document follows every change


  const canvas = (
    // A soft studio backdrop (CSS gradient behind a transparent canvas): the model is the only thing that stands out.
    <div
      ref={viewer}
      {...(edit ? partsEditor.surface : {})}
      onContextMenu={dock ? (e) => e.preventDefault() : undefined}
      // Placing or moving a text: a hand cursor, and a tip that follows it (captured, so the editor's own handlers run).
      onPointerMoveCapture={placing || moving ? (e) => { const r = e.currentTarget.getBoundingClientRect(); setPlaceTip({ x: e.clientX - r.left, y: e.clientY - r.top }); } : undefined}
      onPointerLeave={placing || moving ? () => setPlaceTip(null) : undefined}
      className={`relative w-full overflow-hidden ${placing || moving ? "[&_canvas]:!cursor-pointer" : ""} ${details !== undefined || (shopper && fill) ? "" : studio ? "rounded-2xl border border-gray-200/80" : "rounded-2xl border border-slate-200/80"} ${dark ? "bg-[#0b1220]" : dock ? "" : studio ? "bg-[#F7F8FA]" : "bg-[radial-gradient(ellipse_at_50%_35%,#ffffff_0%,#f1f5f9_55%,#e2e8f0_100%)]"} ${
        studio && !edit ? "aspect-4/3" : edit ? (details !== undefined ? "h-full min-h-[280px] md:min-h-[420px]" : fill ? "h-full min-h-0 max-lg:rounded-none max-lg:border-0" : "h-[52vh] min-h-[320px] lg:h-[calc(100dvh-12.5rem)] lg:min-h-[520px]") : stretch ? "h-[60vh] min-h-[340px] lg:h-full lg:min-h-0" : tall ? "h-[min(70vh,640px)] min-h-[360px] lg:h-[min(72vh,700px)]" : "h-[min(70vh,640px)]"
      }`}
    >
      <Canvas
        camera={{ position: [2.4, 1.6, 3.2], fov: 45 }}
        gl={{ antialias: true, alpha: true, preserveDrawingBuffer: edit }}
        dpr={[1, 2]}
        resize={{ debounce: 0 }} // follow the panel's grow animation frame by frame (react-use-measure debounces resizes 50 ms by default)
        onPointerMissed={(event: MouseEvent) => {
          if (!edit) return;
          // Adding to the selection (Ctrl / ⌘ held) and missing a part keeps what is selected.
          if (event.ctrlKey || event.metaKey) return;
          pick(null);
          setMenu(null);
          if (dock) setSheet("peek"); // an empty-canvas click deselects; the panel stays, lowered on phones, with its tap-a-part hint
        }}
      >
        {/* The thumbnail's light (lib/vendor/studioLight): what the shopper sees is what is saved and sent. */}
        <directionalLight position={KEY_POSITION} intensity={STUDIO_LIGHT.key * (dark ? 0.06 : 1)} />
        <directionalLight position={FILL_POSITION} intensity={STUDIO_LIGHT.fill * (dark ? 0.06 : 1)} />
        {edit && <DarkRoom dark={dark} />}
        <Suspense fallback={null}>
          {/* Room for the floating size bar above the model while editing. */}
          <Bounds fit clip observe margin={shopper && fill ? (guides ? (narrowCanvas ? 1.8 : 1.65) : narrowCanvas ? 1.45 : 1.4) : edit && designSize ? (narrowCanvas ? 1.75 : 1.45) : ownSizes && sizesOn ? (narrowCanvas ? 1.8 : 1.6) : 1.25}>
            <group ref={sizer} name={SIZER} scale={factor}>
              <LoadedModel onMeasure={measure} url={url} frameUrl={frameUrl} dimensions={dimensions} stretch={exactSize} edit={edit} server={server} saved={saved} replay={replay} onReport={onLoaded} onSlots={onSlots} movable={anim} liveSlots={liveSlots} choose={choosePick} onSurface={placing || moving || pendingText ? placeText : undefined} onText={shopper ? (id) => { const own = textsRef.current.find((x) => x.id === id); if (own?.replaces) { pick(own.target); setRailed(false); setPartsOpen(false); openTab("properties"); setView("change-text"); setSheet("full"); return; } setTextPick(id); setLit(id); setRailed(false); setPartsOpen(false); openTab("properties"); setView("text"); setSheet("full"); } : undefined} onPick={(id, add) => {
                // Clicking the selected part again deselects it (phones: the sheet lowers with it).
                if (id && id === selected && !add && also.size === 0) {
                  pick(null);
                  setMenu(null);
                  if (dock) setSheet("peek");
                  return;
                }
                pick(id, add);
                setMenu(null);
                if (id) openTab("properties");
              }} track={track} onMenu={dock ? (id, x, y) => {
                if (id !== selected && !also.has(id)) pick(id);
                setMenu({ id, x, y });
              } : undefined} />
            </group>
            <FitOnSignal signal={(resetView ?? 0) + fitKey} />
            <FocusOn goal={cameraGoal} />
            <FrontOnSignal signal={frontView} />
          </Bounds>
          <Animator slots={slots} root={modelRoot} config={anim} target={openTarget} />
          {hands && <IconTracker icons={icons} els={iconEls} />}
          {edit && modelRoot && <PickerBridge onReady={partsEditor.setPicker} root={authored(modelRoot)} meshes={modelMeshes} structure={structureMeshes} idOf={idOfMesh} around={surroundings} restOf={restOfMesh} />}
          {edit && modelRoot && realScale && partsEditor.preview && (
            <PlacementOverlay root={authored(modelRoot)} box={specBox(partsEditor.preview)} space={partsEditor.preview.space} valid={partsEditor.preview.valid} mpu={realScale} unit={guideUnit} ghost axis={offsetAxis(partsEditor.preview.type)} />
          )}
          {edit && modelRoot && realScale && partsEditor.gap && (
            // Fill gap: the parts chosen (amber), and the filler proposed between them (a transparent preview)
            <>
              <GapHighlight root={authored(modelRoot)} boxes={partsEditor.gap.boxes} />
              {partsEditor.gap.fit?.valid && <PlacementOverlay root={authored(modelRoot)} box={specBox(partsEditor.gap.fit)} valid mpu={realScale} unit={guideUnit} ghost />}
            </>
          )}
          {edit && modelRoot && realScale && !partsEditor.armed && (() => {
            const spec = partsEditor.added.find((a) => a.id === selected);
            return spec ? (
              <>
                <PlacementOverlay
                  root={authored(modelRoot)}
                  box={specBox(spec)}
                  space={spec.space ? new Box3(new Vector3(...spec.space[0]), new Vector3(...spec.space[1])) : undefined}
                  axis={offsetAxis(spec.type)}
                  valid={!partsEditor.blocked}
                  mpu={realScale}
                  unit={guideUnit}
                  ghost={false}
                  onLabel={(axis) => { setDimFocus(null); setTimeout(() => setDimFocus(axis), 0); }}
                  onOffset={(side) => { setDimFocus(null); setTimeout(() => setDimFocus(side), 0); }}
                />
                <ResizeHandles
                  root={authored(modelRoot)}
                  box={specBox(spec)}
                  mpu={realScale}
                  blocked={Boolean(partsEditor.blocked)}
                  onStart={() => partsEditor.beginResize(spec.id)}
                  onDrag={partsEditor.resizeDrag}
                  onEnd={partsEditor.endResize}
                  moveAxis={offsetAxis(spec.type)}
                  onMove={partsEditor.moveDrag}
                />
              </>
            ) : null;
          })()}
          {partSizes && <PartSizes target={sizer} names={partSizes.names} show={partSizes.show} onSizes={(rows) => { sizedKeys.current = new Set(rows.map((r) => r.key)); partSizes.onSizes?.(rows); }} lit={partSizes.lit} onLit={partSizes.onLit} signal={`${url}|${factor}`} />}
          {/* One part's size, or the whole model's: never both. */}
          {measured ? <MeshDimensions mesh={measured} rest={restOf(measured)} highlight={!edit} axes={sizeAxes} tint={!edit ? "#e11d48" : "#f2a33a"} per={per} /> : ownSizes && sizesOn && size && <DimensionLabels size={size} cm={t("cm")} axes={sizeAxes} per={per} />}
          {edit && guides && designSize && onDesignSize && base && (
            <ResizeGizmo target={sizer} size={designSize} proportional={proportional} guides={guides && !measured} unit={guideUnit} onSize={onDesignSize} onDrag={() => undefined} draggable={!shopper} />
          )}
          <NeutralRoom />
        </Suspense>
        <ToneMapping />
        {/* Always mounted in the editor, not per selection: no flicker or colour shift on select. */}
        {edit && <SelectionOutline meshes={selection.map((item) => item.mesh)} />}
        {/* No grid: a soft contact shadow grounds the model on the backdrop. */}
        <ContactShadows name={GRID} position={[0, 0.001, 0]} scale={12} blur={2.4} far={4} opacity={0.35} resolution={1024} />
        {/* Never under the floor or upside down: a vertical drag stops just above the ground. */}
        {/* The selected text: drag it to move it, its corner handle or the wheel to resize it. */}
        {pickedText && (
          <TextHandles text={pickedText} parts={handleParts} findGroup={findPickedGroup} onCommit={commitPicked} tone={litTone}
            onClick={() => setLit((now) => (now === pickedText.id ? null : pickedText.id))} />
        )}
        <ZoomLimit of={sizer} />
        <OrbitControls ref={orbit} makeDefault enableDamping zoomButtons={dock ? false : edit || onAutoRotateStop ? undefined : bar || (docked && !studio) ? "bottom-[4.5rem] end-16" : "bottom-3 end-16"} autoRotate={autoRotate || spin} autoRotateSpeed={1.2} minPolarAngle={0.1} maxPolarAngle={Math.PI / 2 - 0.02}
          onStart={() => { setTurned(true); setSpin(false); onAutoRotateStop?.(); }} />
      </Canvas>
      {(placing || moving) && placeTip && (
        <div role="tooltip" className="pointer-events-none absolute z-30 flex max-w-60 items-start gap-2 rounded-xl bg-brand-navy/90 px-3 py-2 text-xs font-medium leading-snug text-white shadow-lg backdrop-blur"
          style={{ left: placeTip.x + 18, top: placeTip.y + 18 }}>
          <Hand className="mt-px size-4 shrink-0 text-brand-amber" aria-hidden />
          <span>{moving ? t("Click the new place for this text, on a flat wooden surface.") : t("Click exactly where “{text}” should go, on a flat wooden surface.", { text: placing?.text ?? "" })}</span>
        </div>
      )}
      {!edit && !onAutoRotateStop && (
        <button type="button" onClick={() => setSpin((on) => !on)} aria-pressed={spin} aria-label={t("Rotate")} title={t(spin ? "Stop rotating" : "Rotate")}
          className={`absolute end-3 z-20 flex size-11 items-center justify-center rounded-full shadow-md ring-1 transition active:scale-95 ${bar || (docked && !studio) ? "bottom-[4.5rem]" : "bottom-3"} ${spin ? "bg-brand-navy text-white ring-brand-navy" : "bg-white/95 text-brand-navy ring-slate-200 hover:bg-white"}`}>
          <Rotate3d className={`size-5 ${spin ? "motion-safe:animate-spin [animation-duration:3s]" : ""}`} aria-hidden />
        </button>
      )}
      {ownSizes && loadedUrl === url && (
        // Editing: across from the zoom buttons, clear of the page's own tools along the bottom.
        <div className={`absolute start-3 z-20 ${edit ? "top-1/2 -translate-y-1/2" : bar || (docked && !studio) ? "bottom-[4.5rem]" : "bottom-3"}`}>
          <button type="button" onClick={toggleSizes} aria-pressed={sizesOn} aria-label={t(sizesOn ? "Hide dimensions" : "Show dimensions")} title={t(sizesOn ? "Hide dimensions" : "Show dimensions")}
            className={`flex size-11 shrink-0 items-center justify-center rounded-full shadow-md ring-1 transition active:scale-95 ${sizesOn ? "bg-brand-navy text-white ring-brand-navy" : "bg-white/95 text-brand-navy ring-slate-200 hover:bg-white"}`}>
            <Ruler className="size-5" aria-hidden />
          </button>
          {sizesOn && (
            <div role="group" aria-label={t("Show dimensions")} className="mt-1.5 flex gap-0.5 rounded-full bg-white/95 p-0.5 shadow-md ring-1 ring-slate-200">
              {([{ id: "width" as const, label: "Width" }, { id: "depth" as const, label: "Depth" }, { id: "height" as const, label: "Height" }]).map(({ id, label }) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={sizeAxes[id]}
                  title={t(sizeAxes[id] ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`)}
                  onClick={() => setSizeAxes((now) => ({ ...now, [id]: !now[id] }))}
                  className={`h-8 rounded-full px-2.5 text-[11px] font-semibold transition ${sizeAxes[id] ? "bg-brand-navy text-white" : "text-slate-500"}`}
                >
                  {t(label)}
                </button>
              ))}
            </div>
          )}
          {sizesOn && !measured && <p className="pointer-events-none absolute bottom-full start-0 mb-2 whitespace-nowrap rounded-full bg-white/95 px-3 py-1.5 text-xs font-medium text-slate-600 shadow-sm ring-1 ring-slate-200">{t("Tap a part to see its own size")}</p>}
        </div>
      )}
      {/* The hand icons, one per movable part, on its handle (moved there every frame by IconTracker): above the canvas,
          so a click never turns the camera or selects a part. */}
      {bar && loadedUrl === url && (
        // Everything in one bar: the size, the hand icons switch, the moving parts with open / close all.
        <div className="absolute inset-x-3 bottom-3 z-20 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-white/70 bg-white/80 px-3 py-2 text-xs shadow-[0_8px_24px_-8px_rgba(15,23,42,0.18)] backdrop-blur-md">
          {size && (
            <span className="inline-flex min-w-0 items-center gap-1.5 text-slate-600">
              <span className="font-semibold text-brand-navy">{designSize ? t("Your size") : sizeNote ?? (dimensions ? t("Catalogue size") : t("No catalogue size yet: authored size"))}</span>
              <bdi dir="ltr" className="tabular-nums">{sizeCm(size)} {t("cm")}</bdi>
            </span>
          )}
          <span className="ms-auto flex flex-wrap items-center gap-2">
            {icons.length > 0 && (
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl px-2 py-1.5 font-semibold text-slate-600 transition hover:bg-white">
                <span className="relative inline-flex">
                  <input type="checkbox" checked={hands} onChange={(e) => showHands(e.target.checked)} className="peer sr-only" />
                  <span className="h-5 w-9 rounded-full bg-slate-300/80 transition peer-checked:bg-brand-amber peer-focus-visible:ring-2 peer-focus-visible:ring-brand-amber/40" />
                  <span className="absolute start-0.5 top-0.5 size-4 rounded-full bg-white shadow transition peer-checked:translate-x-4 rtl:peer-checked:-translate-x-4" />
                </span>
                <TurnIcon className="size-3.5" /> {t("Show hand icons")}
              </label>
            )}
            {docked && (
              <span className="inline-flex items-center gap-1 rounded-xl bg-slate-900/[0.04] p-1 ps-2.5">
                <DoorOpen className="size-4 text-[#b8731d]" aria-hidden />
                <span className="font-semibold text-brand-navy">{t("Movable parts")}</span>
                <span className="rounded-full bg-white px-1.5 font-semibold tabular-nums text-slate-600 shadow-xs">{enabledAnimations(anim).length}</span>
                <button type="button" onClick={() => setOpenTarget(Object.fromEntries(enabledAnimations(anim).map((a) => [a.id, targetFor(a, true)])))} className="ms-1 rounded-lg bg-gradient-to-b from-[#f7b24d] to-[#ea8a12] px-3 py-1.5 font-semibold text-white shadow-sm transition hover:brightness-105 active:scale-[0.98]">
                  {t("Open all")}
                </button>
                <button type="button" onClick={() => setOpenTarget(Object.fromEntries(enabledAnimations(anim).map((a) => [a.id, targetFor(a, false)])))} className="rounded-lg px-3 py-1.5 font-semibold text-slate-600 transition hover:bg-white">
                  {t("Close all")}
                </button>
              </span>
            )}
          </span>
        </div>
      )}
      {docked && !studio && !bar && (
        // The moving parts, docked on glass at the bottom of the canvas: how many, open all, close all.
        <div className="absolute bottom-3 end-3 z-20 flex items-center gap-1 rounded-2xl border border-white/70 bg-white/65 p-1 ps-3 text-xs shadow-lg shadow-slate-900/10 backdrop-blur-md">
          <DoorOpen className="size-4 text-[#b8731d]" aria-hidden />
          <span className="font-semibold text-brand-navy">{t("Movable parts")}</span>
          <span className="rounded-full bg-slate-900/5 px-1.5 font-semibold tabular-nums text-slate-600">{enabledAnimations(anim).length}</span>
          <button type="button" onClick={() => setOpenTarget(Object.fromEntries(enabledAnimations(anim).map((a) => [a.id, targetFor(a, true)])))} className="ms-1 rounded-xl bg-brand-amber px-3 py-1.5 font-semibold text-brand-navy transition hover:bg-[#e8952a]">
            {t("Open all")}
          </button>
          <button type="button" onClick={() => setOpenTarget(Object.fromEntries(enabledAnimations(anim).map((a) => [a.id, targetFor(a, false)])))} className="rounded-xl px-3 py-1.5 font-semibold text-slate-600 transition hover:bg-white">
            {t("Close all")}
          </button>
        </div>
      )}
      {icons.length > 0 && loadedUrl === url && !dock && !bar && (
        // Hide or show the hand icons.
        <label className={`absolute start-3 top-3 z-20 flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[11px] font-medium text-slate-600 backdrop-blur ${studio ? "border-gray-200/80 bg-white/95 shadow-xs" : "border-white/70 bg-white/90 shadow-sm"}`}>
          <input type="checkbox" checked={hands} onChange={(e) => showHands(e.target.checked)} className="size-3.5 accent-brand-amber" />
          <TurnIcon className="size-3.5" /> {t("Show hand icons")}
        </label>
      )}
      <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden" hidden={!hands}>
        {icons.map((icon) => {
          const part = anim?.animations.find((a) => a.id === icon.id);
          const open = part ? shownOpen(part, openTarget[icon.id] ?? 0) : (openTarget[icon.id] ?? 0) > 0;
          return (
            <button
              key={icon.id}
              ref={(el) => {
                if (el) iconEls.current.set(icon.id, el);
                else iconEls.current.delete(icon.id);
              }}
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                toggleOpen(icon.id);
              }}
              aria-label={t(open ? "Close" : "Open")}
              aria-pressed={open}
              style={{ opacity: 0 }}
              className={`group absolute left-0 top-0 grid size-5 place-items-center rounded-full border border-white/90 shadow shadow-slate-900/30 transition-colors ${open ? "bg-brand-amber text-brand-navy" : "bg-brand-navy/85 text-white"}`}
            >
              <span className="pointer-events-none absolute inset-0 rounded-full bg-brand-amber/60 opacity-0 group-hover:animate-ping group-hover:opacity-100" aria-hidden />
              <TurnIcon className="relative size-3" />
            </button>
          );
        })}
      </div>
      {edit && designSize && onDesignSize && !(shopper && fill) && (
        // Floating toolbar: typed sizes, the handles / dimensions switch and the unit. Phones: none (the sizes are in "Size & more").
        <div className={`absolute inset-x-3 top-3 flex justify-center ${fill ? "max-lg:hidden" : ""}`}>
          <div className="flex max-w-full flex-wrap items-end gap-3 rounded-2xl border border-white/70 bg-white/80 px-3 py-2 shadow-lg shadow-slate-900/5 backdrop-blur-md">
            <SizeInputs size={designSize} unit={guideUnit} proportional={proportional} onSize={onDesignSize} />
            {onProportional && (
              // Locked: one size changes all three (the model keeps its shape). Unlocked: each side on its own.
              <button type="button" aria-pressed={proportional} onClick={() => onProportional(!proportional)} title={t(proportional ? "Changing one size changes the others" : "Width, height and depth change separately")} className={`inline-flex h-8 items-center gap-1.5 self-end rounded-lg px-2 text-xs font-semibold transition ${proportional ? "bg-brand-navy text-white" : "border border-slate-200 bg-white text-slate-600"}`}>
                <Link2 className="size-3.5" aria-hidden /> {t("Lock proportions")}
              </button>
            )}
            <span className="hidden h-8 w-px bg-slate-200 sm:block" aria-hidden />
            <label className="flex cursor-pointer items-center gap-2 self-center text-xs font-medium text-slate-600">
              <span className="relative inline-flex">
                <input type="checkbox" checked={guides} onChange={(e) => showGuides(e.target.checked)} className="peer sr-only" />
                <span className="h-5 w-9 rounded-full bg-slate-200 transition peer-checked:bg-brand-amber peer-focus-visible:ring-2 peer-focus-visible:ring-brand-amber/40" />
                <span className="absolute start-0.5 top-0.5 size-4 rounded-full bg-white shadow transition peer-checked:translate-x-4 rtl:peer-checked:-translate-x-4" />
              </span>
              {t("Dimensions & handles")}
            </label>
            <div className="flex self-center rounded-lg bg-slate-100 p-0.5 text-xs font-medium" role="radiogroup" aria-label={t("Unit")}>
              {(["m", "cm"] as const).map((u) => (
                <button key={u} type="button" role="radio" aria-checked={guideUnit === u} onClick={() => setGuideUnit(u)} className={`rounded-md px-2 py-1 transition ${guideUnit === u ? "bg-white text-brand-navy shadow-sm" : "text-slate-500 hover:text-brand-navy"}`}>
                  {u}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
      {edit && fill && loadedUrl === url && !shopper && (
        // Phones: turn the model by hand (a two-finger drag), or 45° at a time with these.
        <>
          {!turned && !tablet && sheet === "peek" && (
            <p className="pointer-events-none absolute inset-x-0 bottom-16 mx-auto w-fit rounded-full bg-brand-navy/80 px-3 py-1.5 text-xs font-medium text-white backdrop-blur lg:hidden">{t("Drag to move · two fingers turn and zoom")}</p>
          )}
          {/* Top corner: the size lines and labels live along the bottom of the model. */}
          <div className="absolute end-3 top-3 flex gap-2 lg:hidden">
            {([1, -1] as const).map((dir) => (
              <button key={dir} type="button" onClick={() => turn(dir)} aria-label={t(dir === 1 ? "Rotate left" : "Rotate right")} className="flex size-11 items-center justify-center rounded-full border border-white/70 bg-white/90 text-brand-navy shadow-lg shadow-slate-900/10 backdrop-blur-md active:scale-95">
                {dir === 1 ? <RotateCcw className="size-5" aria-hidden /> : <RotateCw className="size-5" aria-hidden />}
              </button>
            ))}
          </div>
        </>
      )}
      {shopper && edit && loadedUrl === url && (
        <>
          {!turned && !tablet && sheet === "peek" && (
            <p className="pointer-events-none absolute inset-x-0 bottom-4 mx-auto w-fit rounded-full bg-brand-navy/75 lg:hidden px-3 py-1.5 text-xs font-medium text-white backdrop-blur">{t("Drag to move · two fingers turn and zoom")}</p>
          )}
          {flash && (
            <p role="status" className="absolute inset-x-0 top-14 z-10 mx-auto flex w-fit max-w-[85%] items-center gap-3 rounded-full bg-emerald-600 py-1.5 pe-1.5 ps-4 text-center text-xs font-semibold text-white shadow-lg">
              <span className="py-0.5">{flash.text}</span>
              {flash.undoable && past > 0 && (
                <button type="button" onClick={() => { setFlash(null); undo(); }} className="inline-flex items-center gap-1 rounded-full bg-white/20 px-3 py-1 font-bold transition hover:bg-white/30">
                  <Undo2 className="size-3.5" aria-hidden /> {t("Undo")}
                </button>
              )}
              {!flash.undoable && <span className="pe-2.5" />}
            </p>
          )}
        </>
      )}
      {loadedUrl !== url && (
        <LoadingModel />
      )}
      {/* Above the moving parts' bar when it is docked at the bottom, never under it. */}
      {/* Customers (dock): nothing over the model; the size is in the top bar, and the file's validation notes are for
          vendors, not shown here. */}
      <div className={`pointer-events-none absolute inset-x-3 flex flex-col items-center gap-1 text-[11px] ${dock || studio ? "hidden" : ""} ${overlay ? "top-12" : bar ? "bottom-[4.5rem]" : docked ? "bottom-16" : "bottom-3"} ${fill ? "max-lg:bottom-auto max-lg:top-16" : ""}`}>
        {/* With the page's own overlay (studio) its size pill replaces this one; on phones the size pill on top does. */}
        <p className={`${overlay || bar ? "hidden" : ""} ${fill ? "max-lg:hidden" : ""} rounded-full border border-white/70 bg-white/85 px-3 py-1 font-medium tabular-nums text-slate-700 shadow-sm backdrop-blur`}>
          {size
            ? `${designSize ? t("Your size") : sizeNote ?? (dimensions ? t("Catalogue size") : t("No catalogue size yet: authored size"))} · ${sizeCm(size)} ${t("cm")} (${t("W × H × D")})`
            : t("Loading…")}
        </p>
        {report?.warnings.map((warning) => (
          <p key={warning} className="rounded-lg border border-amber-200 bg-amber-50/95 px-2.5 py-1 text-amber-800 shadow-sm">{t(warning)}</p>
        ))}
      </div>
    </div>
  );

  const animationPanel = (editing: boolean) =>
    modelRoot && slots.length > 1 ? (
      <AnimationPanel
        config={anim ?? { version: 1, movable: false, animations: [], flagged: [], answer: null }}
        detected={detected}
        onChange={(next) => { dirty.current = true; setAnim(next); }}
        parts={[...new Map(slots.map((s) => [s.id, { id: s.id, name: s.name, nameAr: s.nameAr, mesh: s.mesh }])).values()]}
        boxOf={(mesh) => { applyPoses(slots, undefined); return boxInModel(mesh, authored(modelRoot)); }}
        target={openTarget}
        onTarget={setOpenTarget}
        edit={editing}
        onRebuild={(id) => {
          const slot = slots.find((s) => s.id === id);
          if (!slot || !anim || !rebuildPanel(slot.mesh)) return;
          dirty.current = true; // the saved file carries the clean panel; the stored original is unchanged
          applyPoses(slots, undefined);
          const cleared = { ...anim, animations: anim.animations.map((a) => (a.component === id ? { ...a, issues: [], enabled: true } : a)) };
          setAnim(checkMovers(cleared, slots, authored(modelRoot!)));
          setOpenTarget({});
        }}
      />
    ) : null;
  if (!edit && studio) {
    // Product page: under the view, one row: the size caption, then the moving parts (how many, open all, close all).
    const movers = enabledAnimations(anim);
    return (
      <div className="space-y-3">
        {canvas}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-xs">
          <p className="flex min-w-0 items-center gap-1.5 text-gray-600">
            <Ruler className="size-4 shrink-0 text-gray-400" aria-hidden />
            {size ? (
              <span className="truncate">
                <span className="font-semibold text-gray-800">{sizeNote ?? (dimensions ? t("Catalogue size") : t("No catalogue size yet: authored size"))}:</span>{" "}
                <bdi className="tabular-nums" title={t("W × H × D")}>{sizeCm(size)} {t("cm")}</bdi>
              </span>
            ) : (
              t("Loading…")
            )}
          </p>
          {docked && (
            <div className="flex items-center gap-1.5">
              <span className="flex items-center gap-1.5 font-semibold text-gray-800">
                <DoorOpen className="size-4 text-amber-600" aria-hidden />
                {t("Movable parts")}
                <span className="rounded-full bg-gray-100 px-1.5 tabular-nums text-gray-600">{movers.length}</span>
              </span>
              <div className="ms-1 inline-flex rounded-full bg-white p-0.5 shadow-xs ring-1 ring-gray-200/80">
                <button type="button" onClick={() => setOpenTarget(Object.fromEntries(movers.map((a) => [a.id, targetFor(a, true)])))} className="rounded-full px-3 py-1 font-semibold text-brand-navy transition hover:bg-amber-50">
                  {t("Open all")}
                </button>
                <button type="button" onClick={() => setOpenTarget(Object.fromEntries(movers.map((a) => [a.id, targetFor(a, false)])))} className="rounded-full px-3 py-1 font-semibold text-gray-600 transition hover:bg-gray-100">
                  {t("Close all")}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }
  if (!edit) {
    return canvas; // the moving parts are on the canvas (their hand icons, and the bar to open or close them all)
  }

  const download = async () => {
    setDownloading(true);
    try {
      const blob = await exportGlb();
      if (!blob) return;
      // In the app's browser view a blob: link cannot be saved: the file goes to the app, which saves and shares it.
      const app = (window as unknown as { ReactNativeWebView?: { postMessage: (m: string) => void } }).ReactNativeWebView;
      if (app) {
        const data = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result).split(",", 2)[1] ?? "");
          reader.onerror = () => reject(reader.error);
          reader.readAsDataURL(blob);
        });
        return app.postMessage(JSON.stringify({ type: "glb", name: "model.glb", data }));
      }
      const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: "model.glb" });
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    } catch (error) {
      window.alert(t("Could not prepare the download: {error}", { error: error instanceof Error ? error.message : String(error) }));
    } finally {
      setDownloading(false);
    }
  };

  /** "Select all" (every listed part) or "Deselect all". */
  const selectAllParts = (all: boolean) => {
    if (!all) return pick(null);
    const [first, ...rest] = list.map((p) => p.id);
    setSelected(first ?? null);
    setAlso(new Set(rest));
  };
  const list: PartInfo[] = slots.filter((item) => !removed.has(item.id)).map((item) => ({ id: item.id, name: item.name, nameAr: item.nameAr, editable: true, naming: item.naming }));
  // The parts list takes the room left; download and the page's footer (e.g. "Have it made") stay under it.
  const partsPanel = (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
    {/* At least a few parts in view: on a short window the column scrolls instead of squeezing the list away. */}
    <div className="flex min-h-48 flex-1 flex-col [&>aside]:flex-1">
    <PartList parts={list} selected={selected} also={also} onSelectAll={slots.length > 1 ? selectAllParts : undefined} limits={slots.length > 1 ? null : WHOLE} onSelect={(id, add) => { pick(id, add); openTab("properties"); }} onRename={shopper ? undefined : rename} hidden={hidden} onToggle={slots.length > 1 ? toggle : undefined} flat={(shopper && fill) || details !== undefined}
      {...(removedParts !== undefined && slots.length > 1 ? { onRemove: removePart, canRemove: removable, removedCount: removed.size, onRestore: restoreParts, removal } : {})} />
    </div>
    {!shopper && <button type="button" onClick={() => void download()} disabled={downloading} className="flex w-full shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-brand-navy shadow-sm hover:bg-slate-50 disabled:opacity-60">
      <Download className="size-4" aria-hidden />
      {downloading ? t("Preparing the file…") : t("Download 3D model (.glb)")}
    </button>}
    {/* Its own scroll, at most 45% of the column: the parts list above always keeps its room. */}
    {modelRoot && slots.length > 1 && !shopper && <div className="max-h-[45%] min-h-0 shrink-0 overflow-y-auto overscroll-contain [scrollbar-width:thin]">{animationPanel(true)}</div>}
    {partsFooter && <div className="shrink-0">{partsFooter}</div>}
    </div>
  );
  // Side panels: their own thin scrollbar, the height of the canvas.
  const panel = `lg:overflow-y-auto lg:overscroll-contain [scrollbar-width:thin] ${fill ? "lg:h-full lg:min-h-0" : "lg:sticky lg:top-20 lg:max-h-[calc(100dvh-12.5rem)]"}`;
  const columns = `${leftOpen ? "260px" : "0px"}_minmax(0,1fr)_${rightOpen ? "320px" : "0px"}`;
  // The customer's options that change the price: each chosen variant's and each added part's difference.
  const optionDeltas = [
    ...Object.entries(choices).map(([id, v]) => slots.find((s) => s.id === id)?.variants?.find((x) => x.id === v)?.price_delta),
    ...partsEditor.added.map((a) => addable.find((x) => x.type === a.type)?.price_delta),
  ];
  const estimate = guideWithOptions(priceGuide, optionDeltas);
  // The selected parts' material changes (the inspector's views and the older panels share them).
  const onLibrary = (mapUrl: string, tile: number, picked?: MaterialEdit) => {
    if (!slot) return;
    // `fit` is only an uploaded image. A library fabric or wood clears it, or the old choice would stay.
    const next = { ...picked, mapUrl, color: "#ffffff", tile: picked?.tile ?? tile, fit: picked?.fit, normalUrl: picked?.normalUrl, roughnessUrl: picked?.roughnessUrl, seamless: picked?.seamless, placement: picked?.placement, origin: picked?.origin, rotation: picked?.rotation, offset: picked?.offset, tiling: picked?.tiling, align: picked?.align, projection: picked?.projection };
    // Each selected part its own texture (its tiling is its own); the image is loaded and prepared once.
    void track(Promise.all(selection.map((item) => loadMap(mapUrl, next).then((texture) => [item.id, texture] as const))).then((pairs) => changeSelected(next, new Map(pairs))));
  };
  // A colour being picked: shown flat on the selected parts at once, not recorded (the pick that follows is).
  const previewColour = (hex: string) => {
    if (!selection.length) return;
    if (preview.current?.url !== "colour") {
      previewTurn.current++;
      preview.current = { url: "colour", parts: selection, textures: new Map() };
    }
    for (const item of preview.current.parts) {
      const std = standard(slotMaterial(item));
      if (!std) continue;
      std.map = null;
      std.normalMap = null;
      std.color.set(hex);
      std.roughness = 0.45; // as the colour will be once picked (paint's finish, no fabric sheen)
      std.metalness = 0;
      const physical = std as MeshStandardMaterial & { sheen?: number };
      if (physical.sheen != null) physical.sheen = 0;
      std.needsUpdate = true;
    }
  };
  const onPaintPart = (picked: MaterialEdit) => slot && (endPreview(false), changeSelected({ ...picked, mapUrl: undefined, normalUrl: undefined, roughnessUrl: undefined, seamless: undefined, placement: undefined, origin: undefined, tiling: undefined, align: undefined, projection: undefined, mapping: undefined, tile: undefined, repeat: undefined, rotation: undefined, offset: undefined }));
  const onTile = (tile: number) => slot && changeSelected({ tile });
  const onPattern = (patch: MaterialEdit) => slot && changeSelected(patch);
  const onPreview = (patch: MaterialEdit) => void showPreview(patch);
  const onUnpaint = (look: MaterialEdit) => {
    if (!slot) return;
    // The wood shows again: its look on every selected part, laid out as wood (the board stays what it was).
    const next: MaterialEdit = { ...look, color: "#ffffff", placement: undefined, origin: undefined, tiling: undefined, align: undefined, projection: undefined, fit: undefined, seamless: undefined, roughnessUrl: undefined };
    if (next.mapUrl) void track(Promise.all(selection.map((item) => loadMap(next.mapUrl!, next).then((texture) => [item.id, texture] as const))).then((pairs) => changeSelected(next, new Map(pairs))));
  };
  const onResetPart = () => {
    if (!slot) return;
    history.current.push(snap());
    ahead.current = [];
    dirty.current = true;
    const next = { ...editsRef.current };
    for (const item of selection) delete next[item.id];
    applyAll(next);
    setEdits(next);
    setPast(history.current.length);
    setFuture(0);
  };
  // The model's wood, on every wooden part (painted ones keep their paint: only their board changes).
  const onWood = (picked: MaterialEdit) => {
    const next = { ...picked, color: "#ffffff" };
    // Each part its own texture (its tiling is its own); the image is loaded and prepared once.
    void track(Promise.all(woodParts.map((item) => loadMap(next.mapUrl!, next).then((texture) => [item.id, texture] as const))).then((pairs) => changeWood(next, new Map(pairs))));
  };
  const partEdit: MaterialEdit | null = slot ? { color: `#${(standard(slotMaterial(slot))?.color.getHexString() ?? "cccccc")}`, roughness: standard(slotMaterial(slot))?.roughness, metalness: standard(slotMaterial(slot))?.metalness, ...edits[slot.id] } : null;
  const controls = (
    <>
      {shopper && priceGuide !== undefined && !(fill && phoneAction) && (
        // An estimate, said as one, with what it rests on; no figure without enough earlier bids.
        <section className="rounded-2xl border border-slate-200/80 bg-white p-3 text-sm shadow-sm" aria-live="polite">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{t("Estimated price")}</p>
          {estimate ? (
            <>
              <p className="mt-1 text-lg font-bold tabular-nums text-brand-navy"><bdi>{formatPrice(estimate.low)} – {formatPrice(estimate.high)}</bdi> <span className="text-xs font-medium text-slate-500">{t("per piece")}</span></p>
              {estimate.extra !== 0 && <p className="text-xs text-slate-600">{t("Includes {amount} for your options", { amount: formatPrice(estimate.extra) })}</p>}
              <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{t("From {n} vendor bids on {r} earlier requests for this model, adjusted to your size. An estimate only: the final price comes from vendors' bids.", { n: priceGuide!.count, r: priceGuide!.requests })}</p>
            </>
          ) : (
            <>
              <p className="mt-1 font-semibold text-brand-navy">{t("Price determined by vendor bids")}</p>
              <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">{t("Not enough earlier bids on this model to estimate a price yet.")}</p>
            </>
          )}
        </section>
      )}
      <div id="sha2ty-part-controls" className="scroll-mt-4" />
      <PartControls
        flat={(shopper && fill) || details !== undefined}
        onBrowse={() => {
          if (!dock) return openTab("parts");
          setRailed(false); // the side panel shows its parts list (phones: the drawer, raised)
          setSheet((now) => (now === "peek" ? "half" : now));
          setPartsOpen(true);
        }}
        edited={selection.some((item) => Boolean(edits[item.id]))}
        look={slot ? { url: edits[slot.id]?.mapUrl ?? undefined, color: edits[slot.id]?.color ?? `#${standard(slotMaterial(slot))?.color.getHexString() ?? "cccccc"}` } : undefined}
        name={slot ? (selection.length > 1 ? t("{n} parts selected", { n: selection.length }) : partLabel(t, slot.name, slot.nameAr)) : null}
        edit={partEdit}
        mapping={slot ? edits[slot.id]?.mapping : undefined}
        area={area}
        canUndo={past > 0}
        canRedo={future > 0}
        onUndo={shopper && fill ? undefined : undo}
        onRedo={shopper && fill ? undefined : redo}
        onLibrary={onLibrary}
        onPaint={onPaintPart}
        onRepeat={(repeat) => slot && changeSelected({ repeat })}
        onTile={onTile}
        onPattern={onPattern}
        onPreview={onPreview}
        onEndPreview={endPreview}
        onUnpaint={onUnpaint}
        onRotation={(rotation) => slot && changeSelected({ rotation })}
        onOffset={(offset) => slot && changeSelected({ offset })}
        onReset={onResetPart}
      />
      {slot && selection.length === 1 && takesVariants(slot) && (onUploadVariant || slot.variants?.some((v) => v.offered !== false)) && (
        <PartVariants
          key={slot.id}
          flat={(shopper && fill) || details !== undefined}
          // Customers see the variants the vendor offers; vendors all of theirs.
          variants={onUploadVariant ? slot.variants ?? [] : (slot.variants ?? []).filter((v) => v.offered !== false)}
          onValidate={(url) => variantFileProblem(slot, url, slot.variants ?? [], t)}
          chosen={choices[slot.id] ?? null}
          busy={variantBusy}
          error={variantError}
          onChoose={onUploadVariant ? undefined : (variant) => chooseVariant(slot, variant)}
          onUpload={onUploadVariant}
          onChange={(next) => setPartVariants(slot.id, next)}
        />
      )}
      {!shopper && onUploadVariant && slot && selection.length === 1 && materials(slot.mesh).length === 1 && (
        <CustomTextSettings key={slot.id} value={customSlots.get(slot.id) ?? null}
          parts={slots.filter((item) => item.id !== slot.id).map((item) => ({ id: item.id, name: item.name }))}
          onChange={(next) => { dirty.current = true; setCustomEdits((now) => ({ ...now, [slot.id]: next })); }} />
      )}
      {shopper ? (
        <>
      {woodParts.length === 0 && boardParts.length === 0 && woodKept > 0 && (
        <p className="rounded-2xl border border-slate-200/80 bg-white p-3 text-xs text-slate-500 shadow-sm">{t("Wood is not applied: this model's finish is paint, a chosen colour or another material. Change each part's paint or material instead.")}</p>
      )}
      {woodParts.length === 0 && boardParts.length > 0 && (
        <p className="text-xs text-slate-500">{t("The painted parts keep their paint: the wood you choose is what they are made of (and priced as).")}</p>
      )}
      {woodParts.length > 0 && woodKept > 0 && (
        <p className="text-xs text-slate-500">{t("Wood goes on the wooden parts only: {n} painted or other-material parts keep their finish.", { n: woodKept })}</p>
      )}
      {woodParts.length + boardParts.length > 0 && (
        <div className={fill ? "text-sm" : "rounded-2xl border border-slate-200/80 bg-white p-3 text-sm shadow-sm"}>
          <MaterialPicker
            mode="wood"
            edit={woodEdit}
            area={woodArea}
            woodVendor={woodVendor}
            woodModel={woodModel}
            onPick={onWood}
          />
        </div>
      )}
          {/* Adding parts: the types the vendor offers for this model (and always a custom piece), folded until asked for. */}
          <details className={`group ${fill ? "" : "rounded-2xl border border-slate-200/80 bg-white shadow-sm"}`}>
            <summary className={`flex cursor-pointer list-none items-center justify-between gap-2 text-[13px] font-semibold text-brand-navy [&::-webkit-details-marker]:hidden ${fill ? "py-1" : "px-4 py-3"}`}>
              {t("Add parts (shelves, drawers, legs…)")}
              <ChevronDown className="size-4 text-slate-400 transition-transform duration-200 group-open:rotate-180" aria-hidden />
            </summary>
            <div className={fill ? "pt-3" : "px-1 pb-1"}>
      <AddComponentsPanel
        allowed={addable}
        editor={partsEditor}
        selected={selected}
        mpu={realScale}
        unit={guideUnit}
        focus={dimFocus}
        // The part's own paint and material controls (colour, presets, woods, textures, roughness, reset).
        onPaint={() => {
          openTab("properties");
          document.getElementById("sha2ty-part-controls")?.scrollIntoView({ behavior: "smooth", block: "start" });
        }}
        parts={slots.map((item) => ({ id: item.id, name: item.name, box: new Box3().setFromObject(item.mesh) }))}
        movers={(anim?.animations ?? []).filter((a) => a.enabled && !partsEditor.added.some((x) => x.id === a.component && x.type === "custom_piece")).map((a) => ({ id: a.component, label: a.label }))}
        onCopyMaterial={copyMaterial}
      />
            </div>
          </details>
        </>
      ) : (
        <>
      <AddComponentsPanel
        editor={partsEditor}
        selected={selected}
        mpu={realScale}
        unit={guideUnit}
        focus={dimFocus}
        // The part's own paint and material controls (colour, presets, woods, textures, roughness, reset).
        onPaint={() => {
          openTab("properties");
          document.getElementById("sha2ty-part-controls")?.scrollIntoView({ behavior: "smooth", block: "start" });
        }}
        parts={slots.map((item) => ({ id: item.id, name: item.name, box: new Box3().setFromObject(item.mesh) }))}
        movers={(anim?.animations ?? []).filter((a) => a.enabled && !partsEditor.added.some((x) => x.id === a.component && x.type === "custom_piece")).map((a) => ({ id: a.component, label: a.label }))}
        onCopyMaterial={copyMaterial}
      />
      {woodParts.length === 0 && boardParts.length === 0 && woodKept > 0 && (
        <p className="rounded-2xl border border-slate-200/80 bg-white p-3 text-xs text-slate-500 shadow-sm">{t("Wood is not applied: this model's finish is paint, a chosen colour or another material. Change each part's paint or material instead.")}</p>
      )}
      {woodParts.length === 0 && boardParts.length > 0 && (
        <p className="text-xs text-slate-500">{t("The painted parts keep their paint: the wood you choose is what they are made of (and priced as).")}</p>
      )}
      {woodParts.length > 0 && woodKept > 0 && (
        <p className="text-xs text-slate-500">{t("Wood goes on the wooden parts only: {n} painted or other-material parts keep their finish.", { n: woodKept })}</p>
      )}
      {woodParts.length + boardParts.length > 0 && (
        <div className="rounded-2xl border border-slate-200/80 bg-white p-3 text-sm shadow-sm">
          <MaterialPicker
            mode="wood"
            edit={woodEdit}
            area={woodArea}
            woodVendor={woodVendor}
            woodModel={woodModel}
            onPick={onWood}
          />
        </div>
      )}
          {onUploadVariant && <AddableEditor value={addable} onChange={(next) => { setAddable(next); dirty.current = true; }} />}
        </>
      )}
    </>
  );
  if (stacked) {
    const scroll = "lg:overflow-y-auto lg:overscroll-contain [scrollbar-width:thin]";
    return (
      // The canvas on top, filling the space; under it a drawer: parts | the selected part's materials (and the
      // model's wood). Each side of the drawer scrolls on its own.
      <div className="flex flex-col gap-3 lg:h-full lg:min-h-0">
        <div className="relative lg:min-h-0 lg:flex-1">{canvas}</div>
        <div className="grid gap-3 sm:grid-cols-2 lg:h-[40%] lg:min-h-[260px] lg:shrink-0">
          <div className={`lg:min-h-0 ${scroll}`}>{partsPanel}</div>
          <div className={`space-y-3 lg:min-h-0 ${scroll}`}>
            {controls}
            {actions}
          </div>
        </div>
      </div>
    );
  }
  // The customer's editor and the vendor's / admin's model page share one layout: a tabbed panel beside the 3D view.
  const panelLayout = (shopper && fill) || details !== undefined;
  if (dock) {
    // Customers: the 3D view and the inspector side by side, never on top of each other. Wide screens: a top bar
    // (name, view tools, history, Save, Get offers), then the inspector column (RTL start, 360 px, or a 56 px rail)
    // beside the 3D view. Narrow screens: the same bar, the 3D view, then the inspector as a bottom drawer (peek /
    // half / full) that takes its height from the view. Either way the view resizes and the camera re-frames the whole
    // model (the effect above). The parts list is a popup from the toolbar; right-click / long-press a part for the
    // quick menu.
    const counts = { body: 0, doors: 0, drawers: 0 } as Record<PartKind, number>;
    for (const item of list) counts[kindOf(item)] += 1;
    const ids = new Set(selection.map((item) => item.id));
    const group = (of: (item: PartInfo) => boolean) => list.filter(of).map((item) => item.id);
    /** Select these parts together (the part already selected stays first: its settings are the ones shown). */
    const selectAll = (members: string[]) => {
      if (!members.length) return;
      const first = selected && members.includes(selected) ? selected : members[0];
      setSelected(first);
      setAlso(new Set(members.filter((id) => id !== first)));
    };
    const same = (members: string[]) => members.length === ids.size && members.every((id) => ids.has(id));
    const selKind = slot ? kindOf(slot) : null;
    const applyTo: { label: string; members: string[] }[] = slot ? [
      { label: "This part", members: [slot.id] },
      ...(selKind && selKind !== "body" && counts[selKind] > 1 ? [{ label: selKind === "doors" ? "All doors" : "All drawers", members: group((item) => kindOf(item) === selKind) }] : []),
      ...(selKind && selKind !== "body" && counts.doors && counts.drawers ? [{ label: "All fronts", members: group((item) => kindOf(item) !== "body") }] : []),
    ] : [];
    const resetParts = (members: string[]) => {
      history.current.push(snap());
      ahead.current = [];
      dirty.current = true;
      const next = { ...editsRef.current };
      for (const id of members) delete next[id];
      applyAll(next);
      setEdits(next);
      setPast(history.current.length);
      setFuture(0);
    };
    const open = (next: Tab) => {
      setRailed(false);
      setPartsOpen(false);
      openTab(next);
    };
    const close = () => {
      setTab("parts");
      setSheet("peek");
    };
    // The parts list opens inside the panel (phones: the drawer, raised so the list shows).
    const showParts = () => {
      setRailed(false);
      setTab((now) => (now === "parts" ? "properties" : now));
      setSheet((now) => (now === "peek" ? "half" : now));
      setPartsOpen(true);
    };
    const menuSlot = menu ? slots.find((s) => s.id === menu.id) ?? null : null;
    const menuMover = menu ? anim?.animations.find((a) => a.enabled && a.component === menu.id) : undefined;
    const menuKind = menuSlot ? kindOf(menuSlot) : null;
    const history2 = (
      <>
        <CamButton icon={Undo2} label="Undo" hint="Ctrl+Z / ⌘Z" onClick={undo} off={past === 0} mirror />
        <CamButton icon={Redo2} label="Redo" hint={future ? "Ctrl+Shift+Z / ⌘⇧Z" : "Nothing to redo"} onClick={redo} off={future === 0} mirror />
      </>
    );
    // The panel's title; the part itself is named on the "now editing" card below it.
    const name = selection.length > 1 ? t("{n} parts selected", { n: selection.length }) : t("Customise your piece");
    const DRAWER_H = { peek: slot ? "max-lg:h-[7.25rem]" : "max-lg:h-[8.5rem]", /* room for the two-line tap-a-part hint */ half: "max-lg:h-[46%]", full: "max-lg:h-[70%]" } as const;
    const step = (dir: 1 | -1) => setSheet((now) => (["peek", "half", "full"] as const)[Math.min(2, Math.max(0, ["peek", "half", "full"].indexOf(now) + dir))]);
    // The inspector: what the selected part is made of decides its actions; the whole piece's are kept apart.
    const openView = (id: string | null) => {
      open("properties");
      setView(id);
      if (id) setSheet("full");
    };
    const familyOf = (item: Slot) => {
      const why = woodBlock(item, false); // what its file is made of, not what the customer put on it
      return partFamily(`${item.name} ${item.nameAr ?? ""}`, !SOFT.test(item.name) && !NOT_WOOD.test(item.name) && (!why || boardOnly(why)), why);
    };
    const family = slot ? familyOf(slot) : null;
    const own = slot ? edits[slot.id] : undefined;
    const coat = paintOf(own?.material);
    const woodName = woodEdit?.material?.name ? t(woodEdit.material.name) : t("As made");
    const lookName = !own ? t("Original finish")
      : coat ? (own.material?.kind === "wood" ? t("{colour} paint on {wood}", { colour: t(coat.color_name ?? coat.color ?? ""), wood: t(own.material.name) }) : t("{colour} paint", { colour: t(coat.color_name ?? coat.color ?? "") }))
      : own.fit && own.mapUrl ? t("Your own texture")
      : own.material ? t(own.material.name)
      : t("Custom colour");
    const ownImage = Boolean(own?.fit && own.mapUrl);
    const fabricAction: InspectorAction = {
      id: "fabric", icon: SwatchBook, label: "Fabric",
      value: own?.material?.kind === "fabric" ? t(own.material.name) : ownImage ? t("Your own texture") : t("Upload a photo of your fabric"),
      swatch: own?.material?.kind === "fabric" || ownImage ? { url: own!.mapUrl } : null,
      body: (
        <MaterialPicker plain mode="fabric" edit={partEdit} area={area} onPick={(next) => onLibrary(next.mapUrl!, next.tile ?? 0.3, next)} onClear={onResetPart}
          upload={
            <div className="space-y-3">
              <CustomTexture quiet edit={partEdit} onApply={(patch) => onLibrary(patch.mapUrl!, patch.tile ?? 0.3, patch)} onTile={onTile} onPreview={onPreview} onEndPreview={endPreview} />
              {ownImage && partEdit?.fit === "tile" && (
                <details className="group rounded-xl border border-slate-200">
                  <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2.5 text-xs font-semibold text-slate-600 [&::-webkit-details-marker]:hidden">
                    {t("Advanced settings")}
                    <ChevronDown className="size-3.5 transition group-open:rotate-180" aria-hidden />
                  </summary>
                  <div className="px-2.5 pb-2.5"><PatternPlacement edit={partEdit} onPattern={onPattern} /></div>
                </details>
              )}
            </div>
          } />
      ),
    };
    const paintAction: InspectorAction = {
      id: "paint", icon: Paintbrush, label: family === "wood" ? "Paint & colour" : family === "fabric" ? "Fabric colour" : "Colour",
      value: coat ? t(coat.color_name ?? coat.color ?? "") : t(family === "fabric" ? "The fabric's own colour" : "No paint"),
      swatch: coat?.color ? { color: coat.color } : null,
      body: <MaterialPicker plain mode="paint" terms={family === "fabric" ? "fabric" : "paint"} edit={partEdit} area={area} onPick={onPaintPart} onUnpaint={onUnpaint} onLive={previewColour} />,
    };
    const woodBody = (
      <div className="space-y-3">
        {woodParts.length === 0 && boardParts.length > 0 && <p className="text-xs text-slate-500">{t("The painted parts keep their paint: the wood you choose is what they are made of (and priced as).")}</p>}
        {woodParts.length > 0 && woodKept > 0 && <p className="text-xs text-slate-500">{t("Wood goes on the wooden parts only: {n} painted or other-material parts keep their finish.", { n: woodKept })}</p>}
        <MaterialPicker plain mode="wood" edit={woodEdit} area={woodArea} woodVendor={woodVendor} woodModel={woodModel} onPick={onWood} />
      </div>
    );
    const offered = slot && selection.length === 1 && takesVariants(slot) ? (slot.variants ?? []).filter((v) => v.offered !== false) : [];
    const shapeAction: InspectorAction | null = slot && offered.length ? {
      id: "shape", icon: Shapes, label: "Shape",
      value: t(offered.find((v) => v.id === choices[slot.id])?.name ?? "Original"),
      body: <PartVariants key={slot.id} flat variants={offered} onValidate={(url) => variantFileProblem(slot, url, slot.variants ?? [], t)} chosen={choices[slot.id] ?? null} busy={variantBusy} error={variantError} onChoose={(variant) => chooseVariant(slot, variant)} onChange={(next) => setPartVariants(slot.id, next)} />,
    } : null;
    const customSlot = slot && selection.length === 1 ? customSlots.get(slot.id) ?? null : null;
    const replacing = customSlot && slot ? texts.find((e) => e.replaces && e.target === slot.id) ?? null : null;
    const textAction: InspectorAction | null = shopper && slot && customSlot ? {
      id: "change-text", icon: Type, label: "Change text", value: replacing?.text ?? customSlot.default_text,
      body: <CustomTextPanel key={slot.id} slot={customSlot} text={replacing}
        onChange={(patch) => replacing ? editText(replacing.id, patch) : changeTexts([...textsRef.current, replacementText(customSlot, slot.id, patch)])}
        onReset={() => { changeTexts(textsRef.current.filter((e) => e !== replacing)); say(t("Back to the original text"), true); }} />,
    } : null;
    const partActions = (
      family === "wood" ? [{ id: "part-wood", icon: Trees, label: "Wood type", value: woodName, note: "All wooden parts", swatch: woodEdit?.mapUrl ? { url: woodEdit.mapUrl } : null, body: woodBody } as InspectorAction, paintAction]
      : family === "fabric" ? [fabricAction, paintAction]
      : family ? [paintAction] // glass, metal, stone: their colour only
      : []
    ).concat(shapeAction ? [shapeAction] : []).concat(textAction ? [textAction] : []);
    const pieceActions: InspectorAction[] = [
      ...(woodParts.length + boardParts.length > 0 && family !== "wood" ? [{ id: "wood", icon: Trees, label: "Wood type", value: woodName, note: "All wooden parts", swatch: woodEdit?.mapUrl ? { url: woodEdit.mapUrl } : null, body: woodBody }] : []),
      ...(actions ? [{ id: "size", icon: Ruler, label: "Dimensions", value: size ? `${sizeCm(size)} ${t("cm")}` : null, body: actions }] : []),
      ...(shopper ? [{
        id: "add", icon: SquarePlus, label: "Add parts", value: partsEditor.added.length ? t("{n} added", { n: partsEditor.added.length }) : t("Shelves, drawers, legs…"),
        body: (
          <AddComponentsPanel allowed={addable} editor={partsEditor} selected={selected} mpu={realScale} unit={guideUnit} focus={dimFocus}
            onPaint={() => openView(null)}
            parts={slots.map((item) => ({ id: item.id, name: item.name, box: new Box3().setFromObject(item.mesh) }))}
            movers={(anim?.animations ?? []).filter((a) => a.enabled && !partsEditor.added.some((x) => x.id === a.component && x.type === "custom_piece")).map((a) => ({ id: a.component, label: a.label }))}
            onCopyMaterial={copyMaterial} />
        ),
      } as InspectorAction] : []),
      ...(shopper ? [{
        id: "text", icon: Type, label: "Add text", value: texts.length ? t("{n} texts", { n: texts.length }) : t("Names, initials, messages"),
        body: (
          <TextPanel texts={texts.filter((e) => !e.replaces)} selected={textPick} placing={placing} moving={Boolean(moving)} orphans={orphans} problems={textProblems}
            partName={(id) => slots.find((item) => item.id === id)?.name ?? t("Part")}
            onSelect={setTextPick}
            onStart={(draft) => addTextNow(draft)}
            pending={pendingText}
            onConfirm={confirmText}
            onCancel={cancelText}
            onMove={(id) => { setMoving(id); setPlacing(null); if (dock) setSheet("peek"); }}
            onChange={editText}
            onDuplicate={(id) => { const e = textsRef.current.find((x) => x.id === id); if (e) { const copy = duplicateText(e, crypto.randomUUID()); changeTexts([...textsRef.current, copy]); setTextPick(copy.id); } }}
            onDelete={(id) => { changeTexts(textsRef.current.filter((x) => x.id !== id)); setTextPick(null); say(t("Text deleted"), true); }}
            onPreviewColor={(id, hex) => textGroups.current.find((g) => g.userData.sha2tyText === id)?.traverse((n) => {
              const m = (n as Mesh).material as MeshStandardMaterial | undefined;
              if ((n as Mesh).isMesh && m?.color) m.color.set(hex);
            })} />
        ),
      } as InspectorAction] : []),
      ...(shopper && lightingTool ? [{
        id: "light", icon: Lightbulb, label: "Lighting", value: lighting.on ? t("On") : t("Off"), note: dark ? "Dark room" : undefined,
        body: <LightingPanel lighting={lighting} dark={dark} onDark={setDark} onChange={(patch) => { dirty.current = true; setLighting((now) => ({ ...now, ...patch })); }} />,
      } as InspectorAction] : []),
    ];
    return (
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[radial-gradient(ellipse_at_50%_40%,#ffffff_0%,#f8fafc_55%,#f1f5f9_100%)]">
        {/* One slim top bar (never over the 3D view). Start: the title. Centre: the view tools, grouped. End: Save, Get
            offers and the account menu. Phones: the tools wrap to a second row under the title. */}
        <header className="relative z-30 flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-[#E5E7EB] bg-white px-3 py-2 max-[359px]:px-2 lg:h-16 lg:flex-nowrap lg:px-4 lg:py-0">
          {dockTitle && <div className="flex min-w-0 flex-1 items-center gap-1 lg:basis-0">{dockTitle}</div>}
          <div role="toolbar" aria-label={t("View controls")} className="flex h-12 items-center gap-0.5 overflow-x-auto rounded-full bg-[#F3F4F6] px-1 [scrollbar-width:none] max-lg:order-last max-lg:w-full max-lg:justify-between">
            {history2}
            {/* Personalised text: one tap from anywhere (opens its panel; the text is then placed with a click). */}
            <span className="mx-1 h-6 w-px shrink-0 bg-slate-300/70" aria-hidden />
            <CamButton icon={Type} label="Add text" hint="Write a name or message, then click where it goes" onClick={() => { if (!(view === "text" && tab === "properties" && !partsOpen)) openView("text"); if (!pendingText) addTextNow({ ...NEW_TEXT, text: t("Your text") }); }} on={view === "text" && tab === "properties" && !partsOpen} />
            {/* Phones: the drawer can be closed, so these reopen it (wide screens: the panel is always there). */}
            <span className="mx-1 h-6 w-px shrink-0 bg-slate-300/70 lg:hidden" aria-hidden />
            <span className="flex lg:hidden">
              <CamButton icon={Layers} label="Parts" hint="Every part: pick, hide or remove" onClick={() => (partsOpen && inspectorOpen ? close() : showParts())} on={partsOpen && inspectorOpen} />
              <CamButton icon={Palette} label="Customise" onClick={() => (tab === "properties" && !partsOpen && view !== "size" ? close() : openView(null))} on={tab === "properties" && !partsOpen && view !== "size"} />
              {actions && <CamButton icon={SlidersHorizontal} label="Dimensions" onClick={() => (view === "size" && tab === "properties" && !partsOpen ? close() : openView("size"))} on={view === "size" && tab === "properties" && !partsOpen} />}
            </span>
            <span className="mx-1 h-6 w-px shrink-0 bg-slate-300/70" aria-hidden />
            <CamButton icon={ZoomOut} label="Zoom out" hint={tablet ? undefined : "Or pinch / scroll"} onClick={() => zoom(false)} wide="md" />
            <CamButton icon={ZoomIn} label="Zoom in" hint={tablet ? undefined : "Or pinch / scroll"} onClick={() => zoom(true)} wide="md" />
            <CamButton icon={Focus} label="Fit the whole model" hint="Reset the view" onClick={() => setFitKey((k) => k + 1)} />
            <CamButton icon={Rotate3d} label={spin ? "Stop rotating" : "Rotate"} hint="A slow turn all the way round; touch the model to stop" onClick={() => setSpin((on) => !on)} on={spin} />
            <span className="mx-1 hidden h-6 w-px shrink-0 bg-slate-300/70 lg:block" aria-hidden />
            {designSize && onDesignSize && <CamButton icon={Ruler} label={guides ? "Hide dimensions" : "Show dimensions"} hint="Width, height and depth on the model" onClick={() => showGuides(!guides)} on={guides} />}
            {icons.length > 0 && <CamButton icon={DoorOpen} label={hands ? "Hide hand icons" : "Show hand icons"} hint="Tap an icon to open or close a door or drawer" onClick={() => showHands(!hands)} on={hands} wide />}
            <CamButton icon={fullscreen ? Minimize : Maximize} label={fullscreen ? "Exit full screen" : "Full screen"} onClick={toggleFullscreen} wide />
            {/* The piece's size sits with the view tools (wide screens; phones show it on the model with the ruler). */}
            {size && <span className="ms-1 hidden h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-white px-3 text-xs font-medium tabular-nums text-slate-600 shadow-[0_1px_2px_rgba(27,34,48,0.06)] xl:flex" title={t("W × H × D")}><bdi>{sizeCm(size)}</bdi> {t("cm")}</span>}
          </div>
          <div className="flex shrink-0 items-center justify-end gap-2 lg:flex-1 lg:basis-0">{phoneAction}</div>
        </header>

        <div className="relative flex min-h-0 flex-1 flex-col lg:flex-row">
          {/* The inspector: the RTL start column on wide screens, the bottom drawer on narrow ones. */}
          {inspectorOpen && (
            <aside aria-label={t("Customise")} className={`z-20 flex min-h-0 flex-col bg-white motion-safe:animate-in fade-in duration-300 ease-out max-lg:starting:h-0 lg:overflow-hidden lg:transition-[width] lg:starting:w-0 max-lg:order-last max-lg:shrink-0 max-lg:rounded-t-3xl max-lg:shadow-[0_-12px_32px_-12px_rgba(15,23,42,0.25)] max-lg:transition-[height] max-lg:duration-300 ${DRAWER_H[sheet]} lg:m-3 lg:me-0 lg:shrink-0 lg:rounded-[20px] lg:shadow-[0_1px_2px_rgba(27,34,48,0.06),0_10px_30px_rgba(27,34,48,0.10)] ${railed ? "lg:w-14" : "lg:w-[360px] lg:*:min-w-[360px]"}`}>
              <button
                type="button"
                onClick={() => step(sheet === "full" ? -1 : 1)}
                onPointerDown={(e) => (sheetDrag.current = e.clientY)}
                onPointerUp={(e) => {
                  const start = sheetDrag.current;
                  sheetDrag.current = null;
                  if (start !== null && Math.abs(e.clientY - start) > 30) {
                    e.preventDefault();
                    if (e.clientY > start && sheet === "peek") close(); // swipe down from the lowest height: closes the drawer
                    else step(e.clientY < start ? 1 : -1);
                  }
                }}
                aria-label={t(sheet === "full" ? "Collapse panel" : "Expand panel")}
                className="flex h-6 shrink-0 touch-none items-center justify-center lg:hidden"
              >
                <span className="h-1.5 w-10 rounded-full bg-slate-300" aria-hidden />
              </button>
              {/* Folded (wide screens): an icon rail. */}
              <div className={`hidden flex-col items-center gap-1 py-2 ${railed ? "lg:flex" : ""}`}>
                <PanelIcon icon={PanelRightOpen} label="Expand panel" onClick={() => setRailed(false)} mirror />
                <PanelIcon icon={Layers} label="Parts" onClick={showParts} on={partsOpen} />
                <PanelIcon icon={Palette} label="Customise" onClick={() => openView(null)} on={tab === "properties" && view !== "size"} />
                {actions && <PanelIcon icon={SlidersHorizontal} label="Dimensions" onClick={() => openView("size")} on={view === "size"} />}
              </div>
              <div className={`flex min-h-0 flex-1 flex-col ${railed ? "lg:hidden" : ""}`}>
                {partsOpen ? (
                  <>
                    <div className="flex shrink-0 items-center gap-1.5 px-3 pb-2 lg:pt-3">
                      <button type="button" onClick={() => setPartsOpen(false)} className="flex h-9 shrink-0 items-center gap-1 rounded-lg bg-slate-100 pe-3 ps-1.5 text-[13px] font-semibold text-brand-navy transition hover:bg-slate-200"><ChevronRight className="size-4 ltr:rotate-180" aria-hidden />{t("Back")}</button>
                      <p className="flex min-w-0 flex-1 items-center gap-2 truncate text-[15px] font-semibold text-brand-navy">{t("Parts")}<span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-slate-500">{list.length}</span></p>
                      <span className="max-lg:hidden"><PanelIcon icon={PanelRightClose} label="Fold the panel" onClick={() => setRailed(true)} mirror /></span>
                      <span className="lg:hidden"><PanelIcon icon={X} label="Close" onClick={close} /></span>
                    </div>
                    <div className={`min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-4 [scrollbar-width:thin] motion-safe:animate-in fade-in slide-in-from-end-4 duration-200 ${sheet === "peek" ? "max-lg:hidden" : ""}`}>
                      <PartList parts={list} selected={selected} also={also} onSelectAll={slots.length > 1 ? selectAllParts : undefined} limits={slots.length > 1 ? null : WHOLE} onSelect={(id, add) => { pick(id, add); if (!add) open("properties"); }} hidden={hidden} onToggle={slots.length > 1 ? toggle : undefined} flat
                        {...(removedParts !== undefined && slots.length > 1 ? { onRemove: removePart, canRemove: removable, removedCount: removed.size, onRestore: restoreParts, removal } : {})} />
                      {partsFooter && <div className="mt-4">{partsFooter}</div>}
                    </div>
                  </>
                ) : (
                <>
                {/* Phones: inside an action the subpage's own header takes this row's place (room for its controls). */}
                <div className={`flex shrink-0 items-center gap-1.5 px-3 pb-2 lg:pt-3 ${view ? "max-lg:hidden" : ""}`}>
                  <button type="button" onClick={showParts} title={t("Every part: pick, hide or remove")} className="flex h-10 shrink-0 items-center gap-2 rounded-xl bg-brand-navy pe-2 ps-3 text-[13px] font-semibold text-white shadow-[0_4px_12px_rgba(27,34,48,0.18)] transition hover:bg-brand-navy-hover"><Layers className="size-4" aria-hidden />{t("Parts")}<span className="rounded-md bg-white/15 px-1.5 text-[11px] tabular-nums">{list.length}</span></button>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-semibold text-brand-navy">{name}</p>
                    {!slot && (
                      <p className="mt-0.5 flex items-start gap-1.5 text-xs font-medium leading-snug text-slate-600 lg:hidden">
                        <MousePointerClick className="mt-px size-3.5 shrink-0 text-brand-amber motion-safe:animate-pulse" aria-hidden />
                        {t("Tap any part of the model to edit its colour and material")}
                      </p>
                    )}
                  </div>
                  <span className="max-lg:hidden"><PanelIcon icon={PanelRightClose} label="Fold the panel" onClick={() => setRailed(true)} mirror /></span>
                  <span className="lg:hidden"><PanelIcon icon={X} label="Close" onClick={close} /></span>
                </div>
                <div key={view ?? "home"} className={`min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 pt-2 [scrollbar-width:thin] ${sheet === "peek" ? "max-lg:hidden" : ""}`}>
                  <Inspector
                    view={view}
                    // Phones: an action gets the drawer's tall height (the model stays in view above it); its home, half.
                    onView={(id) => { setView(id); setSheet(id ? "full" : "half"); }}
                    part={slot ? { name: selection.length > 1 ? t("{n} parts selected", { n: selection.length }) : partLabel(t, slot.name, slot.nameAr), kind: t(family === "wood" ? "Wood" : family === "glass" ? "Glass" : family === "metal" ? "Metal" : family === "stone" ? "Stone" : "Upholstery"), value: lookName, swatch: own?.mapUrl ? { url: own.mapUrl } : own?.color ? { color: own.color } : family === "wood" && woodEdit?.mapUrl ? { url: woodEdit.mapUrl } : { color: `#${standard(slotMaterial(slot))?.color.getHexString() ?? "cccccc"}` } } : null}
                    partActions={partActions}
                    pieceActions={pieceActions}
                    empty={<PartControls flat name={null} edit={null} onLibrary={onLibrary} onReset={onResetPart} canUndo={false} canRedo={false} onBrowse={showParts} />}
                    top={applyTo.length > 1 && (
                      <div className="space-y-1.5">
                        <p className="text-xs font-semibold text-slate-500">{t("Apply to")}</p>
                        <div role="radiogroup" aria-label={t("Apply to")} className="flex gap-1 rounded-xl bg-slate-100 p-1">
                          {applyTo.map((option) => (
                            <button key={option.label} type="button" role="radio" aria-checked={same(option.members)} onClick={() => selectAll(option.members)} className={`flex h-9 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg px-2 text-[13px] transition ${same(option.members) ? "bg-white font-semibold text-brand-navy shadow-[0_1px_2px_rgba(27,34,48,0.08)] ring-2 ring-brand-amber" : "text-slate-500 hover:bg-white/60 hover:text-brand-navy"}`}>
                              {same(option.members) && <Check className="size-3.5 shrink-0 text-brand-amber" strokeWidth={3} aria-hidden />}
                              <span className="truncate">{t(option.label)}</span>
                              {option.members.length > 1 && <span className="rounded-full bg-slate-200/80 px-1.5 text-[11px] tabular-nums text-slate-600">{option.members.length}</span>}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    partFooter={own && (
                      <button type="button" onClick={onResetPart} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-brand-navy">
                        <RotateCcw className="size-3.5" aria-hidden /> {t("Back to its original look")}
                      </button>
                    )}
                  />
                </div>
                </>
                )}
                {priceGuide !== undefined && (
                  <p className={`shrink-0 border-t border-[#E5E7EB] bg-[#F8F9FA] px-4 pb-4 pt-3 text-xs leading-relaxed text-slate-500 lg:rounded-b-[20px] ${sheet === "peek" ? "max-lg:hidden" : ""}`} aria-live="polite" title={estimate ? t("From {n} vendor bids on {r} earlier requests for this model, adjusted to your size. An estimate only: the final price comes from vendors' bids.", { n: priceGuide!.count, r: priceGuide!.requests }) : t("Not enough earlier bids on this model to estimate a price yet.")}>
                    {t("Estimated price")} ·{" "}
                    <span className="font-semibold text-brand-navy">{estimate ? <bdi className="tabular-nums">{formatPrice(estimate.low)} – {formatPrice(estimate.high)} {t("per piece")}</bdi> : t("Price determined by vendor bids")}</span>
                  </p>
                )}
              </div>
            </aside>
          )}
          {/* The 3D view: whatever the inspector leaves; under it, in its own row, the page's floating action (phones:
              only while the drawer is closed, so the model keeps the room). */}
          <div className="relative flex min-h-0 flex-1 flex-col">
            {/* Guidance in its own row, centred above the model (never over it); gone once a part is being edited. */}
            {!inspectorOpen && (
              <p className="mx-auto mt-1 flex w-fit max-w-[calc(100%-1.5rem)] shrink-0 items-center gap-2 rounded-full bg-white/90 px-3.5 py-2 text-center text-[13px] font-medium text-brand-navy shadow-[0_1px_2px_rgba(27,34,48,0.06),0_6px_20px_rgba(27,34,48,0.08)] motion-safe:animate-in fade-in slide-in-from-top-2 duration-300">
                <MousePointerClick className="size-4 shrink-0 text-brand-amber motion-safe:animate-pulse" aria-hidden />
                {t("Tap any part of the model to edit its colour and material")}
              </p>
            )}
            <div className="relative min-h-0 flex-1">
              <div className="absolute inset-0">{canvas}</div>
              {/* Undo, always at hand while there are changes (also Ctrl+Z / ⌘Z). */}
              {past > 0 && (
                <div className="absolute start-3 top-3 z-20 flex items-center gap-0.5 rounded-full border border-white/70 bg-white/85 p-1 shadow-lg shadow-slate-900/10 backdrop-blur-md">
                  <button type="button" onClick={undo} title={t("Ctrl+Z / ⌘Z")} className="inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-semibold text-brand-navy transition hover:bg-white">
                    <Undo2 className="size-4 rtl:-scale-x-100" aria-hidden /> {t("Undo")}
                    <span className="rounded-md bg-slate-900/5 px-1.5 text-[11px] tabular-nums text-slate-500">{past}</span>
                  </button>
                  {future > 0 && (
                    <button type="button" onClick={redo} title={t("Ctrl+Shift+Z / ⌘⇧Z")} aria-label={t("Redo")} className="inline-flex size-9 items-center justify-center rounded-full text-slate-600 transition hover:bg-white hover:text-brand-navy">
                      <Redo2 className="size-4 rtl:-scale-x-100" aria-hidden />
                    </button>
                  )}
                </div>
              )}
              {/* After picking one part: how to add another. */}
              {slot && also.size === 0 && !addHintDone && slots.length > 1 && (
                <p role="note" className="absolute inset-x-0 bottom-3 z-20 mx-auto flex w-fit max-w-[calc(100%-1.5rem)] items-center gap-2 rounded-full bg-brand-navy/90 py-1.5 pe-1.5 ps-4 text-xs font-medium text-white shadow-lg backdrop-blur motion-safe:animate-in fade-in slide-in-from-bottom-2">
                  <span>{t("Hold Ctrl (⌘ on Mac) and click to select more than one part.")}</span>
                  <button type="button" onClick={endAddHint} aria-label={t("Close")} className="rounded-full p-1 hover:bg-white/15"><X className="size-3.5" aria-hidden /></button>
                </p>
              )}
            </div>
            {/* Under the model, in its own row: the page's one floating action. */}
            {dockAside && <div className={`flex shrink-0 justify-center px-3 pb-4 pt-1 [&_button]:rounded-full [&_button]:shadow-[0_8px_24px_rgba(27,34,48,0.16)] ${inspectorOpen && sheet !== "peek" ? "max-lg:hidden" : ""}`}>{dockAside}</div>}
          </div>
        </div>

        {/* Quick menu at the pointer */}
        {menu && menuSlot && (
          <>
            <div className="fixed inset-0 z-40" onPointerDown={() => setMenu(null)} onContextMenu={(e) => { e.preventDefault(); setMenu(null); }} aria-hidden />
            <div
              role="menu"
              aria-label={partLabel(t, menuSlot.name, menuSlot.nameAr)}
              className="fixed z-50 flex w-60 flex-col gap-px rounded-xl bg-white p-1.5 motion-safe:animate-in fade-in zoom-in-95 duration-150 ease-out shadow-[0_12px_32px_rgba(27,34,48,0.18)]"
              style={{ left: Math.min(menu.x, window.innerWidth - 252), top: Math.min(menu.y, window.innerHeight - 340) }}
            >
              <p className="px-2.5 pb-1 pt-1.5 text-[11px] font-semibold text-slate-500">{selection.length > 1 ? t("{n} parts selected", { n: selection.length }) : partLabel(t, menuSlot.name, menuSlot.nameAr)}</p>
              <MenuItem onDone={() => setMenu(null)} icon={Palette} label={t("Change material and colour")} onClick={() => openView(null)} on />
              {actions && <MenuItem onDone={() => setMenu(null)} icon={Ruler} label={t("Dimensions")} onClick={() => openView("size")} />}
              {menuMover && <MenuItem onDone={() => setMenu(null)} icon={DoorOpen} label={t(shownOpen(menuMover, openTarget[menuMover.id] ?? 0) ? "Close" : "Open")} onClick={() => toggleOpen(menuMover.id)} />}
              <MenuItem onDone={() => setMenu(null)} icon={EyeOff} label={t("Hide")} onClick={() => { toggle(menu.id, false); pick(null); setSheet("peek"); }} />
              <span className="mx-1.5 my-1 h-px bg-slate-100" aria-hidden />
              {menuKind && menuKind !== "body" && counts[menuKind] > 1 && <MenuItem onDone={() => setMenu(null)} icon={Layers} label={t(menuKind === "doors" ? "Select all doors ({n})" : "Select all drawers ({n})", { n: counts[menuKind] })} onClick={() => { selectAll(group((item) => kindOf(item) === menuKind)); open("properties"); }} />}
              {edits[menu.id] && <MenuItem onDone={() => setMenu(null)} icon={RotateCcw} label={t("Reset part")} onClick={() => resetParts([menu.id])} />}
              {canDelete && removable(menu.id) && <MenuItem onDone={() => setMenu(null)} icon={Trash2} label={t("Remove")} keyHint="Del" onClick={() => {
                const label = partLabel(t, menuSlot.name, menuSlot.nameAr);
                if (window.confirm(t("Remove “{name}” from your design only? Other people still see it on the original model. You can restore it.", { name: label }))) removePart(menu.id);
              }} />}
            </div>
          </>
        )}
      </div>
    );
  }
  const TABS = [...(details !== undefined ? [["details", "Details"]] : []), ["parts", "Parts"], ["properties", panelLayout ? "Materials & colours" : "Properties"], ...(actions ? [["actions", actionsLabel]] : [])] as [Tab, string][];
  if (panelLayout) {
    const SHEET_H = { peek: "", half: "max-lg:h-[55%]", full: "max-lg:h-[calc(100%-3.5rem)]" } as const;
    const step = (dir: 1 | -1) => setSheet((now) => (["peek", "half", "full"] as const)[Math.min(2, Math.max(0, ["peek", "half", "full"].indexOf(now) + dir))]);
    const tip = !shopper ? null : tab === "parts" && !slot
      ? t("Tap a part on the model or in the list to change its look.")
      : past > 0 && tab !== "parts"
        ? t("Done? Save your design, then request offers from the bar below.")
        : null;
    const priceLine = priceGuide !== undefined && (
      <div className="min-w-0 max-lg:flex max-lg:items-baseline max-lg:gap-1.5" title={estimate ? t("From {n} vendor bids on {r} earlier requests for this model, adjusted to your size. An estimate only: the final price comes from vendors' bids.", { n: priceGuide!.count, r: priceGuide!.requests }) : t("Not enough earlier bids on this model to estimate a price yet.")}>
        <p className="shrink-0 text-[11px] font-medium text-slate-500 lg:text-xs">{t("Estimated price")}</p>
        <p className="truncate text-sm font-bold tabular-nums text-brand-navy lg:text-lg" aria-live="polite">
          {estimate ? <><bdi>{formatPrice(estimate.low)} – {formatPrice(estimate.high)}</bdi> <span className="text-xs font-medium text-slate-500">{t("per piece")}</span></> : <span className="text-sm">{t("Price determined by vendor bids")}</span>}
        </p>
      </div>
    );
    const bar = (priceLine || phoneAction) && (
      <div className="flex w-full items-center gap-4 max-lg:flex-col max-lg:items-stretch max-lg:gap-1.5">
        <div className="min-w-0 flex-1">{priceLine}</div>
        {phoneAction && <div className="shrink-0 lg:w-[28rem]">{phoneAction}</div>}
      </div>
    );
    const historyTools = (
      <div className="flex items-center gap-1" role="toolbar" aria-label={t("Edit history")}>
        <PanelIcon icon={Undo2} label="Undo" onClick={undo} off={past === 0} mirror />
        <PanelIcon icon={Redo2} label="Redo" onClick={redo} off={future === 0} mirror />
        <PanelIcon icon={Eraser} label="Reset looks" hint="Put back the original colours and materials (you can undo this)" onClick={resetLooks} off={!Object.keys(edits).length} />
        <PanelIcon icon={CircleHelp} label="How it works" onClick={() => setGuideOpen(!guideOpen)} on={guideOpen} />
      </div>
    );
    return (
      // Wide screens: the customisation panel (a third) beside the 3D view (the rest), a bar with the price, Save and
      // Request offers under both. Phones: the view fills the screen and the panel is a bottom sheet.
      <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="relative min-h-0 flex-1 lg:grid lg:grid-rows-[minmax(0,1fr)] lg:[grid-template-columns:var(--cols)]" style={{ "--cols": panelOpen ? "minmax(20rem,32%) minmax(0,1fr)" : "0px minmax(0,1fr)" } as CSSProperties}>
          <section aria-label={t("Customise")} className={`z-20 flex flex-col bg-white max-lg:absolute max-lg:inset-x-0 max-lg:bottom-0 max-lg:rounded-t-3xl max-lg:border-t max-lg:border-slate-200/70 max-lg:shadow-[0_-12px_32px_-12px_rgba(15,23,42,0.25)] max-lg:transition-[height] max-lg:duration-300 ${SHEET_H[sheet]} lg:h-full lg:min-h-0 lg:border-e lg:border-slate-200 ${panelOpen ? "" : "lg:invisible"}`}>
            <button
              type="button"
              onClick={() => step(sheet === "full" ? -1 : 1)}
              onPointerDown={(e) => (sheetDrag.current = e.clientY)}
              onPointerUp={(e) => {
                const start = sheetDrag.current;
                sheetDrag.current = null;
                if (start !== null && Math.abs(e.clientY - start) > 30) {
                  e.preventDefault();
                  step(e.clientY < start ? 1 : -1);
                }
              }}
              aria-label={t(sheet === "full" ? "Collapse panel" : "Expand panel")}
              className="flex h-6 shrink-0 touch-none items-center justify-center lg:hidden"
            >
              <span className="h-1.5 w-10 rounded-full bg-slate-300" aria-hidden />
            </button>
            <div className="relative hidden shrink-0 items-center justify-between gap-2 px-5 pb-1 pt-4 lg:flex">
              <div className="min-w-0">
                <p className="text-base font-bold tracking-tight text-brand-navy">{t(shopper ? "Customise your piece" : "Edit the model")}</p>
                <p className="truncate text-xs text-slate-500">{slot ? t("Customising {part}", { part: selection.length > 1 ? t("{n} parts selected", { n: selection.length }) : partLabel(t, slot.name, slot.nameAr) }) : t("No part selected")}</p>
              </div>
              {historyTools}
            </div>
            {guideOpen && (
              <div className="relative z-10 mx-3 mb-2 rounded-2xl bg-brand-navy p-4 text-white shadow-xl lg:mx-5">
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold">{t("How it works")}</p>
                  <button type="button" onClick={() => setGuideOpen(false)} aria-label={t("Close")} className="rounded-md p-1 text-white/70 hover:bg-white/10 hover:text-white"><X className="size-4" aria-hidden /></button>
                </div>
                <ol className="mt-2 space-y-1.5 text-[13px] text-white/85">
                  {(["Tap a part on the model or in the list.", "Choose its wood, fabric or colour.", "Turn the model to see it from every side.", "Save your design.", "Request offers: makers reply with a price and a timeline."] as const).map((line, i) => (
                    <li key={line} className="flex gap-2"><span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-brand-amber text-[11px] font-bold text-brand-navy tabular-nums">{i + 1}</span>{t(line)}</li>
                  ))}
                </ol>
              </div>
            )}
            <div className="flex shrink-0 border-b border-slate-200 px-2 lg:px-4" role="tablist">
              {TABS.map(([id, label]) => {
                const Icon = TAB_ICON[id];
                const on = tab === id;
                return (
                  <button key={id} type="button" role="tab" aria-selected={on} onClick={() => (on && sheet !== "peek" && window.matchMedia("(max-width: 1023px)").matches ? setSheet("peek") : openTab(id))} className={`relative flex h-12 min-w-0 flex-1 items-center justify-center gap-1.5 px-1.5 text-[13px] font-semibold transition-colors after:absolute after:inset-x-3 after:-bottom-px after:h-0.5 after:rounded-full after:transition-colors ${on ? "text-brand-navy after:bg-brand-amber" : "text-slate-500 after:bg-transparent hover:text-brand-navy"}`}>
                    <Icon className={`size-4 shrink-0 lg:max-xl:hidden ${on ? "text-brand-amber" : ""}`} aria-hidden />
                    <span className="truncate max-sm:hidden">{t(label)}</span>
                    <span className="truncate sm:hidden">{t(({ details: "Details", parts: "Parts", properties: "Materials", actions: "Dimensions" } as const)[id])}</span>
                  </button>
                );
              })}
            </div>
            <div className={`min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-5 pt-4 [scrollbar-width:thin] lg:px-5 ${sheet === "peek" ? "max-lg:hidden" : ""}`}>
              {tip && tipHidden !== tip && (
                <p className="mb-4 flex items-start gap-2 rounded-xl bg-slate-50 px-3 py-2.5 text-xs leading-relaxed text-slate-600">
                  <Lightbulb className="mt-px size-4 shrink-0 text-brand-amber" aria-hidden />
                  <span className="flex-1">{tip}</span>
                  <button type="button" onClick={() => setTipHidden(tip)} aria-label={t("Hide")} className="-m-1 rounded-md p-1 text-slate-400 hover:bg-white hover:text-slate-600"><X className="size-3.5" aria-hidden /></button>
                </p>
              )}
              {/* One workspace: sections divided by hairlines, not cards. */}
              <div className="divide-y divide-slate-100 [&>*:empty]:hidden [&>*]:py-5 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0">
                {tab === "details" && details}
                {tab === "parts" && partsPanel}
                {tab === "properties" && controls}
                {tab === "actions" && actions}
              </div>
            </div>
            {bar && <div className="mx-3 mb-[max(0.75rem,env(safe-area-inset-bottom))] mt-1 shrink-0 lg:hidden">{bar}</div>}
          </section>
          <div className={`relative max-lg:absolute max-lg:inset-x-0 max-lg:top-0 max-lg:transition-[bottom] max-lg:duration-300 ${sheet === "peek" ? (bar ? "max-lg:bottom-[11.5rem]" : "max-lg:bottom-[5.5rem]") : "max-lg:bottom-[55%]"} lg:h-full lg:min-h-0`}>
            {canvas}
            {overlay}
          </div>
        </div>
        {bar && <div className="hidden shrink-0 border-t border-slate-200 bg-white px-6 py-3 shadow-[0_-8px_24px_-16px_rgba(15,23,42,0.25)] lg:flex">{bar}</div>}
      </div>
    );
  }
  const SHEET = { peek: "", half: "max-lg:h-[52%]", full: "max-lg:h-[calc(100%-3.5rem)]" } as const;
  const sheetStep = (dir: 1 | -1) => setSheet((s) => (["peek", "half", "full"] as const)[Math.min(2, Math.max(0, ["peek", "half", "full"].indexOf(s) + dir))]);
  return (
    // Desktop: parts | canvas | properties (+ the page's actions), side panels collapsible. Below 1024 px with `fill`
    // (the editor pages, the app): the canvas fills the screen and the panels sit in a bottom sheet (peek / half /
    // full; drag or tap its handle) with a floating toolbar for the selected part. Without `fill`: the canvas on top
    // and one panel under it, chosen with tabs.
    <div
      className={`flex flex-col gap-3 lg:grid lg:gap-4 lg:[grid-template-columns:var(--cols)] ${fill ? "max-lg:relative max-lg:min-h-0 max-lg:flex-1 max-lg:gap-0 max-lg:overflow-hidden lg:min-h-0 lg:flex-1 lg:grid-rows-[minmax(0,1fr)]" : "lg:items-start"}`}
      style={{ "--cols": columns.replace(/_/g, " ") } as CSSProperties}
    >
      {/* Full height: no scroll of its own, only the parts list inside scrolls. */}
      <div className={`hidden ${fill ? "lg:flex lg:h-full lg:min-h-0 lg:flex-col lg:overflow-y-auto lg:overscroll-contain [scrollbar-width:thin]" : `lg:block ${panel}`} ${leftOpen ? "" : "lg:invisible lg:w-0"}`}>{leftOpen && partsPanel}</div>
      {/* Phones: the 3D view ends where the sheet starts (full: stays above the half height), so the camera fits
          the model into what is visible and a selected part is never under the sheet. */}
      <div className={`relative ${fill ? `max-lg:absolute max-lg:inset-x-0 max-lg:top-0 max-lg:transition-[bottom] max-lg:duration-300 ${sheet === "peek" ? (phoneAction ? "max-lg:bottom-[9rem]" : "max-lg:bottom-[5.5rem]") : "max-lg:bottom-[52%]"} lg:h-full lg:min-h-0` : "max-lg:sticky max-lg:top-16 max-lg:z-10"}`}>
        {canvas}
        <div className="absolute bottom-3 end-3 hidden gap-1.5 lg:flex">
          <button type="button" onClick={() => setLeftOpen((o) => !o)} title={leftOpen ? t("Hide parts") : t("Show parts")} className="rounded-lg border border-white/70 bg-white/85 p-1.5 text-slate-600 shadow-sm backdrop-blur transition hover:text-brand-navy">
            {leftOpen ? <PanelLeftClose className="size-4 rtl:-scale-x-100" aria-hidden /> : <PanelLeftOpen className="size-4 rtl:-scale-x-100" aria-hidden />}
          </button>
          <button type="button" onClick={() => setRightOpen((o) => !o)} title={rightOpen ? t("Hide properties") : t("Show properties")} className="rounded-lg border border-white/70 bg-white/85 p-1.5 text-slate-600 shadow-sm backdrop-blur transition hover:text-brand-navy">
            {rightOpen ? <PanelRightClose className="size-4 rtl:-scale-x-100" aria-hidden /> : <PanelRightOpen className="size-4 rtl:-scale-x-100" aria-hidden />}
          </button>
        </div>
      </div>
      {/* Phones with `fill`: the bottom sheet. Wide screens: its wrappers vanish (contents), so its panels are the grid's. */}
      <div
        className={fill ? `max-lg:absolute max-lg:inset-x-0 max-lg:bottom-0 max-lg:z-20 max-lg:flex max-lg:flex-col max-lg:rounded-t-3xl max-lg:border-t max-lg:border-slate-200/70 max-lg:bg-white/95 max-lg:shadow-[0_-12px_32px_-12px_rgba(15,23,42,0.25)] max-lg:backdrop-blur-xl max-lg:transition-[height] max-lg:duration-300 ${SHEET[sheet]} lg:contents` : "contents"}
      >
        {fill && (
          <button
            type="button"
            onClick={() => sheetStep(sheet === "full" ? -1 : 1)}
            onPointerDown={(e) => (sheetDrag.current = e.clientY)}
            onPointerUp={(e) => {
              const start = sheetDrag.current;
              sheetDrag.current = null;
              if (start !== null && Math.abs(e.clientY - start) > 30) {
                e.preventDefault();
                sheetStep(e.clientY < start ? 1 : -1);
              }
            }}
            aria-label={t(sheet === "full" ? "Collapse panel" : "Expand panel")}
            className="flex h-6 shrink-0 touch-none items-center justify-center lg:hidden"
          >
            <span className="h-1.5 w-10 rounded-full bg-slate-300" aria-hidden />
          </button>
        )}
        {/* Segmented control: a soft track, the open tab a raised white pill; icon + one-line label each. */}
        <div className={`flex gap-1 rounded-2xl bg-slate-100 p-1 lg:hidden ${fill ? "mx-3 mb-3 shrink-0" : ""}`} role="tablist">
          {TABS.map(([id, label]) => {
            const Icon = TAB_ICON[id];
            const on = tab === id;
            return (
              <button key={id} type="button" role="tab" aria-selected={on} onClick={() => (fill ? (on && sheet !== "peek" ? setSheet("peek") : openTab(id)) : setTab(id))} className={`flex h-11 flex-auto items-center justify-center gap-1.5 rounded-xl px-3 text-[13px] font-semibold transition ${on ? "bg-white text-brand-navy shadow-[0_1px_3px_rgba(15,23,42,0.12)]" : "text-slate-500 active:bg-white/60"}`}>
                <Icon className={`size-4 shrink-0 ${on ? "text-brand-amber" : ""}`} aria-hidden />
                <span className="whitespace-nowrap">{t(label)}</span>
              </button>
            );
          })}
        </div>
        <div className={fill ? `max-lg:min-h-0 max-lg:flex-1 max-lg:overflow-y-auto max-lg:overscroll-contain max-lg:px-3 max-lg:pb-[max(1rem,env(safe-area-inset-bottom))] lg:contents ${sheet === "peek" ? "max-lg:hidden" : ""}` : "contents"}>
          <div className="lg:hidden">{tab === "parts" && partsPanel}</div>
          <div className={`space-y-3 lg:block ${panel} ${tab === "parts" ? "max-lg:hidden" : ""} ${rightOpen ? "" : "lg:invisible lg:w-0"}`}>
          <div className={`space-y-3 ${tab === "actions" ? "max-lg:hidden" : ""}`}>{controls}</div>
          {actions && <div className={tab === "properties" ? "max-lg:hidden" : ""}>{actions}</div>}
          </div>
        </div>
        {fill && phoneAction && <div className="mx-3 mb-[max(0.75rem,env(safe-area-inset-bottom))] mt-1 shrink-0 lg:hidden">{phoneAction}</div>}
      </div>
    </div>
  );
}

/** Vendors: which parts customers may add to this model (none ticked: they add nothing), and what each adds to
 * the price. Saved with the model's part list; the backend refuses customer designs with anything else. */
function AddableEditor({ value, onChange }: { value: AddablePart[]; onChange: (next: AddablePart[]) => void }) {
  const t = useT();
  const ar = t("Part") === "جزء";
  const on = new Map(value.map((a) => [a.type, a]));
  return (
    <section className="space-y-2 rounded-2xl border border-slate-200/80 bg-white p-3 text-sm shadow-sm">
      <p className="text-[13px] font-semibold text-brand-navy">{t("Parts customers can add")}</p>
      <p className="text-[11px] text-slate-500">{t("Only what you can make and price. Customers see these as optional parts with your price difference.")}</p>
      <ul className="space-y-1.5">
        {REGISTRY.map((d) => {
          const entry = on.get(d.type);
          return (
            <li key={d.type} className="flex items-center gap-2">
              <label className="flex flex-1 items-center gap-2 text-xs text-slate-700">
                <input type="checkbox" checked={Boolean(entry)} onChange={(e) => onChange(e.target.checked ? [...value, { type: d.type }] : value.filter((a) => a.type !== d.type))} className="size-4 accent-brand-amber" />
                {ar ? d.nameAr : t(d.name)}
              </label>
              {entry && (
                <input
                  type="number"
                  inputMode="decimal"
                  placeholder={t("± EGP")}
                  aria-label={t("Price difference (EGP)")}
                  value={entry.price_delta ?? ""}
                  onChange={(e) => onChange(value.map((a) => (a.type === d.type ? { ...a, price_delta: e.target.value === "" ? null : Number(e.target.value) } : a)))}
                  className="h-8 w-24 rounded-lg border border-slate-200 px-2 text-xs tabular-nums"
                />
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}


/** A camera button over the 3D view: its name in a tooltip (wide screens), large enough for a finger. `wide`: wide
 * screens only (phones have no side panel); "md": tablets and up (phones pinch to zoom). */
function CamButton({ icon: Icon, label, hint, onClick, on = false, off = false, wide = false, mirror = false }: { icon: typeof Undo2; label: string; hint?: string; onClick: () => void; on?: boolean; off?: boolean; wide?: boolean | "md"; mirror?: boolean }) {
  const t = useT();
  return (
    <button type="button" onClick={onClick} disabled={off} aria-label={t(label)} aria-pressed={on || undefined} className={`group relative size-10 shrink-0 items-center justify-center rounded-full text-[#111827] transition hover:bg-white hover:shadow-[0_1px_2px_rgba(27,34,48,0.08)] active:scale-95 disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:shadow-none max-[379px]:size-9 max-[359px]:size-8 ${wide === "md" ? "hidden md:flex" : wide ? "hidden xl:flex" : "flex"} ${on ? "bg-white text-[#EA580C] shadow-[0_1px_2px_rgba(27,34,48,0.08)]" : ""}`}>
      <Icon className={`size-[18px] ${mirror ? "rtl:-scale-x-100" : ""}`} aria-hidden />
      {/* Under the toolbar: the name, and the gesture that does the same. */}
      <span role="tooltip" className="pointer-events-none absolute left-1/2 top-full z-50 mt-2 hidden w-max max-w-56 -translate-x-1/2 flex-col gap-0.5 rounded-lg bg-brand-navy px-3 py-2 text-start text-xs text-white opacity-0 shadow transition group-hover:opacity-100 group-focus-visible:opacity-100 lg:flex">
        <strong className="text-[13px] font-semibold">{t(label)}</strong>
        {hint && <span className="text-slate-300">{t(hint)}</span>}
      </span>
    </button>
  );
}

/** A small icon button in the panel's header, named in its tooltip. */
function PanelIcon({ icon: Icon, label, hint, onClick, off = false, on = false, mirror = false }: { icon: typeof Undo2; label: string; hint?: string; onClick: () => void; off?: boolean; on?: boolean; mirror?: boolean }) {
  const t = useT();
  return (
    <button type="button" onClick={onClick} disabled={off} title={t(hint ?? label)} aria-label={t(label)} aria-pressed={on || undefined} className={`flex size-9 items-center justify-center rounded-lg text-slate-600 transition hover:bg-slate-100 hover:text-brand-navy disabled:opacity-35 disabled:hover:bg-transparent ${on ? "bg-brand-amber-soft text-brand-navy" : ""}`}>
      <Icon className={`size-[18px] ${mirror ? "rtl:-scale-x-100" : ""}`} aria-hidden />
    </button>
  );
}

/** One row of the Focus Dock's quick menu: closes the menu, then acts. */
function MenuItem({ icon: Icon, label, keyHint, onClick, onDone, on = false }: { icon: typeof Undo2; label: string; keyHint?: string; onClick: () => void; onDone: () => void; on?: boolean }) {
  return (
    <button type="button" role="menuitem" onClick={() => { onDone(); onClick(); }} className={`flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-start text-[13px] text-brand-navy transition hover:bg-slate-100 ${on ? "bg-slate-100" : ""}`}>
      <Icon className="size-4 shrink-0" aria-hidden />
      <span className="flex-1">{label}</span>
      {keyHint && <kbd dir="ltr" className="font-sans text-[11px] text-slate-500">{keyHint}</kbd>}
    </button>
  );
}
