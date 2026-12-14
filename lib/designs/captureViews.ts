import { Box3, BufferAttribute, BufferGeometry, DirectionalLight, DoubleSide, EdgesGeometry, Group, LineBasicMaterial, LineSegments, Mesh, MeshStandardMaterial, NeutralToneMapping, OrthographicCamera, PerspectiveCamera, PMREMGenerator, Raycaster, SRGBColorSpace, Scene, Vector3, WebGLRenderer, LoaderUtils, type Material, type Object3D } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { replayEdits, type Slot } from "@/components/vendor/ModelViewer";
import { fitScale, normalizeModel, reconcileCatalogSize } from "@/lib/plan/modelNormalization";
import { applyAnimations, attachmentsFrom, enabledAnimations, refine } from "@/lib/vendor/animation";
import type { ItemDesign } from "@/lib/designs/schema";
import { checkMeasurements, componentFrame, componentFrameOf, orientedSize, partSize, type Check, type ComponentFrame, type RestBox } from "@/lib/designs/measure";
import { isFitting, isSoft } from "@/lib/designs/partNames";
import { partsTable, type ViewPart } from "@/lib/designs/viewParts";
import { capturePlan, complexity, connectedPieces, constructionSpecs, cutRows, edgesAlong, endDiameters, familyOf, familySpecs, roleOf, schedule, stateDims, WORK_ORDER_VERSION, type Box, type Complexity, type Dim3, type Family, type PartInput, type Piece, type ScheduleRow, type Spec, type StatePlan, type V3 } from "@/lib/designs/workOrder";
import { isTextNode } from "@/lib/designs/textGeometry";
import { componentDef, missingPartIds, partIdsOf, restoreAdded, type AddedSpec } from "@/lib/vendor/parts3d";

/** The carpenter work order's drawings of a saved customised model (backend services/work_order.py): each state the
 * capture plan asks for (closed and opened for complex furniture; a main view and supporting orthographic ones for
 * simpler pieces) rendered clean — no dimension drawn into the picture — at the aspect of its region on the A4
 * landscape page, with a margin around the model for the dimension lanes. Every dimension is sent as data: its true
 * value (lib/designs/workOrder.ts) and the measured edge's two ends projected onto that picture; the PDF draws them as
 * vector lines and text, so they stay sharp and are laid out against the page itself. Rendered from the request's
 * own frozen file in a scene of its own (the editor and its state are never touched). Throws when the file or a saved
 * part is missing: a request never goes out with an incomplete work order. */
export type DrawnDim = Omit<Dim3, "edges"> & { a: [number, number]; b: [number, number]; n: [number, number]; visible: boolean };
/** `blocks`: where hardware shows on the picture (px boxes): no label may cover a handle or a lock. */
/** Where one visible instance of a component is on an elevation (px box) and its size along the picture's own
 * axes (cm, across then up): a room report draws it enlarged beside the drawings. */
export type PartOnView = { ref: string; box: [number, number, number, number]; size: [number, number] };
export type CapturedView = { key: StatePlan["key"]; image: Blob; width: number; height: number; camera: "ortho" | "perspective"; title: StatePlan["title"]; technical?: StatePlan["technical"]; dims: DrawnDim[]; blocks: [number, number, number, number][]; parts?: PartOnView[] };
export type ComponentRole = "context" | "detail" | "isolated" | "section";
export type ComponentMeasure = { label: Dim3["label"]; value: number; unit: "cm" | "mm"; approximate?: boolean };
/** One picture of a component: where it sits, the piece alone, or a section of that same piece. */
export type ComponentView = { role: ComponentRole; image: Blob; width: number; height: number; dims: DrawnDim[]; summary: ComponentMeasure[]; mark?: [number, number] };
/** One manufacturing component. Its pictures share this id: the furniture around it, then the piece itself. */
export type CapturedComponent = {
  ref: string;
  views: ComponentView[];
  /** How much of a landscape page this card needs to stay readable. */
  room: "quarter" | "half" | "full";
  /** A thickness the chosen view shows end-on, so it is named beside the drawing instead of as a line. */
  detail: { label: "thickness"; value: number; unit: "mm" } | null;
};
/** What is stored after the pictures are uploaded. Older captures keep one picture on the component itself. */
export type StoredComponentView = Omit<ComponentView, "image"> & { url: string };
export type StoredComponent = {
  ref: string;
  room?: CapturedComponent["room"];
  detail?: CapturedComponent["detail"];
  views?: StoredComponentView[];
  url?: string;
  width?: number;
  height?: number;
  dims?: DrawnDim[];
  summary?: ComponentMeasure[];
  extra?: boolean;
};
/** What the capture checked before the report goes out (backend work_order.readiness reads it): never a verdict
 * that the piece is buildable, only that its geometry was measured and drawn consistently. */
export type CaptureValidation = {
  family: Family;
  scale_known: boolean;
  /** Requested (the customer's) and measured (the drawn model's) overall sizes, cm. */
  requested: { width: number; height: number; depth: number } | null;
  measured: { width: number; height: number; depth: number };
  /** Manufacturing components without a drawing, or without a number on the assembly. */
  undrawn: string[];
  unmarked: string[];
  /** Rows whose sizes are an envelope or an estimate, not a cutting size. */
  estimated: string[];
};
/** What the catalogue says the piece is (its category, the listing's furniture type), when the caller knows it. */
export type FamilyHints = { category?: string | null; furnitureType?: string | null };
export type CapturedWorkOrder = {
  version: number;
  complexity: Complexity;
  family: Family;
  validation: CaptureValidation;
  views: CapturedView[];
  components: CapturedComponent[];
  appearance: Blob;
  schedule: ScheduleRow[];
  /** What the design states about its construction (door types, hinge sides, clearances…). */
  specs: Spec[];
  overall: { width: number; height: number; depth: number };
  scaleKnown: boolean;
  /** For the legacy record and internal checks (never printed). */
  parts: ViewPart[];
  checks: Check[];
  opened: number;
};

/** The saved part's material: the body's, or metal, then the colour the customer picked. */
function lookOf(spec: AddedSpec, body: Material, edit?: { color?: string; roughness?: number; metalness?: number }): Material {
  const mat = (componentDef(spec.type)?.material === "metal"
    ? new MeshStandardMaterial({ color: "#c9ccd1", metalness: 0.9, roughness: 0.3 })
    : body.clone()) as MeshStandardMaterial;
  if (edit?.color && mat.color) mat.color.set(edit.color);
  if (edit?.roughness != null) mat.roughness = edit.roughness;
  if (edit?.metalness != null) mat.metalness = edit.metalness;
  return mat;
}

/** Which material of a mesh a saved part id belongs to (one id per material; a single-material mesh is the first). */
function materialIndexOf(mesh: Mesh, id: string): number {
  const many = mesh.userData.partIds;
  if (Array.isArray(many)) {
    const at = many.indexOf(id);
    if (at >= 0) return at;
  }
  return 0;
}

const LONG = 1800; // px on the long side of a view: ~300 dpi on its 15 cm region
const ROOM_LONG = 1400; // a room's piece page shares its drawings with a component table: smaller regions

// Each file is downloaded once per page visit (a room has the same model at several sizes, repeated downloads).
// ponytail: last 6 files kept in memory, an LRU by size if rooms grow large
const files = new Map<string, Promise<ArrayBuffer>>();
function fileOf(url: string): Promise<ArrayBuffer> {
  let got = files.get(url);
  if (!got) {
    got = fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`Could not read the model (${r.status}).`))));
    got.catch(() => files.delete(url));
    files.set(url, got);
    if (files.size > 6) files.delete(files.keys().next().value!);
  }
  return got;
}
const FILL = 0.74; // the model's share of the picture: the rest is the dimension lanes' margin
const OUTLINE = "#1f2a3d";

/** `room`: a room report's piece page: the views, appearance, schedule and specs only, no per-component drawings
 * (the slow part), at a smaller size. */
export async function captureViews({ glbUrl, item, hints, room = false }: { glbUrl: string; item: ItemDesign; lang?: "ar" | "en"; hints?: FamilyHints; room?: boolean }): Promise<CapturedWorkOrder> {
  const gltf = await new GLTFLoader().parseAsync(await fileOf(glbUrl), LoaderUtils.extractUrlBase(glbUrl));
  const long = room ? ROOM_LONG : LONG;
  const source = item.source;
  const original = source.width_m && source.height_m && source.depth_m ? { width: source.width_m, height: source.height_m, depth: source.depth_m } : null;
  const { object, report } = normalizeModel(gltf.scene, original);
  // The catalogue size is reconciled inside normalizeModel. The request's own size is reconciled the same way,
  // against the model's authored size, and applied once (metres in, centimetres only when the picture is measured).
  const stated = item.dimensions ?? original;
  const dims = stated ? reconcileCatalogSize(stated, report.orientedSize) : null;
  if (dims) object.scale.set(...fitScale(dims, report.finalSize, item.resize_mode === "independent"));
  const sized = new Group().add(object);
  sized.updateMatrixWorld(true);
  const model = (object.children[0]?.children[0]?.children[0] ?? object) as Object3D;

  const doc = item.components;
  const comps = doc?.components ?? [];
  const removed = new Set(item.removed_parts ?? []);
  const meshes: Mesh[] = [];
  model.traverse((o) => (o as Mesh).isMesh && !isTextNode(o) && meshes.push(o as Mesh));
  const byId = new Map(comps.map((c) => [c.id, c]));
  const slotOf = (mesh: Mesh, id: string, fallbackName: string) => {
    const info = byId.get(id);
    return { id, mesh, name: info?.name ?? fallbackName, nameAr: info?.nameAr ?? null };
  };
  // Every id on a mesh. A multi-material mesh names each of its parts, not only the first.
  const slots = meshes.flatMap((mesh, i) => {
    const ids = partIdsOf(mesh);
    const fallback = (byId.has(mesh.name) ? mesh.name : comps.find((c) => c.name === mesh.name)?.id) ?? comps[i]?.id ?? mesh.name;
    return (ids.length ? ids : [fallback]).map((id) => slotOf(mesh, id, mesh.name));
  });
  const found = new Set(slots.map((s) => s.id));
  const added = (doc?.added ?? []).filter((a) => !removed.has(a.id));
  // A file saved before a part carried its id, or one that skipped a hidden mesh, is rebuilt from the saved size,
  // place, turn, material and parent. One the file already has is not built again.
  const mpu = new Vector3().setFromMatrixScale(model.matrixWorld);
  const donor = [...meshes].sort((a, b) => {
    const vol = (m: Mesh) => { if (!m.geometry.boundingBox) m.geometry.computeBoundingBox(); const s = m.geometry.boundingBox!.getSize(new Vector3()); return s.x * s.y * s.z; };
    return vol(b) - vol(a);
  })[0];
  const body = donor ? ((Array.isArray(donor.material) ? donor.material[0] : donor.material) as Material) : new MeshStandardMaterial({ color: "#e8e0d0", roughness: 0.7 });
  const restored = restoreAdded(model, added.filter((spec) => !found.has(spec.id)), mpu, (spec) => lookOf(spec, body, item.material_edits?.[spec.id]));
  for (const mesh of restored) {
    meshes.push(mesh);
    const spec = added.find((a) => a.id === mesh.userData.partId);
    if (!spec) continue;
    slots.push(slotOf(mesh, spec.id, spec.name || mesh.name));
    found.add(spec.id);
  }
  for (const mesh of [...meshes]) {
    const ids = partIdsOf(mesh);
    if (ids.length > 0 && ids.every((id) => removed.has(id))) mesh.removeFromParent();
  }
  const named = meshes.some((m) => partIdsOf(m).length > 0);
  const missing = missingPartIds(found, added.map((a) => a.id), comps.map((c) => c.id), removed, named);
  if (missing.length) throw new Error(`The saved model file is missing ${missing.length} part(s) (${missing.slice(0, 3).join(", ")}). Save the design again, then send the request.`);
  const live = slots.filter((s) => !removed.has(s.id));

  const scaleKnown = Boolean(original);
  const whole = new Box3().setFromObject(sized);
  const config = doc?.animation?.authoritative ? doc.animation : refine(doc?.animation, live, model, attachmentsFrom(doc));
  const movers = enabledAnimations(config);
  const carried = new Set(movers.flatMap((a) => a.follow));
  const moving = new Map(movers.map((a) => [a.component, a.type] as const));
  const decorative = new Set(comps.filter((c) => c.class === "decorative").map((c) => c.id));
  const classOf = new Map(comps.map((c) => [c.id, c.class] as const));
  const names = new Map(live.map((s) => [s.id, s.name]));
  const namesAr = new Map(live.map((s) => [s.id, s.nameAr]));
  const parts = partsTable({ moving, bounds: whole, slots: live, names, namesAr, added, mpu, edits: item.material_edits ?? {}, accessories: carried, whole: whole.getSize(new Vector3()), decorative });

  // ---- the measurement model: each part at rest, its own axes, and the pieces a fused mesh is made of ----
  const meshesOf = new Map<string, Mesh[]>();
  for (const s of live) meshesOf.set(s.id, [...(meshesOf.get(s.id) ?? []), s.mesh]);
  const addedType = new Map(added.map((a) => [a.id, a.type]));
  const toBox = (b: Box3): Box => ({ min: b.min.toArray() as V3, max: b.max.toArray() as V3 });
  const separated = new Map<string, PreparedPiece[]>();
  const inputs: PartInput[] = [...meshesOf].map(([id, ms]) => {
    const box = ms.reduce((b, m) => b.union(new Box3().setFromObject(m)), new Box3());
    const { size, quantity } = partSize(ms);
    const groupFrame = ms.length ? componentFrameOf(ms) : null;
    const split = separatePieces(ms);
    const row = parts.find((p) => p.id === id);
    const name = names.get(id) ?? id;
    if (split) separated.set(id, split);
    const one = split?.[0];
    const cloth = item.material_edits?.[id]?.material?.kind === "fabric";
    const measured = cloth && groupFrame && !split ? frameWorldSize(groupFrame) : size.toArray() as V3;
    return {
      id, name, nameAr: row?.name_ar ?? name, box: toBox(box), size: measured,
      shape: one ? [one.piece.length, one.piece.cross[0], one.piece.cross[1]] as V3 : groupFrame ? [...groupFrame.extent] as V3 : undefined,
      quantity,
      pieces: split ? split.map((s) => s.piece) : null,
      moving: moving.get(id) ?? null, added: addedType.has(id), addedType: addedType.get(id), decorative: decorative.has(id),
      soft: isSoft(name) || isSoft(row?.name_ar ?? ""), fitting: isFitting(name) || isFitting(row?.name_ar ?? ""),
      material: item.material_edits?.[id]?.material?.kind ?? null,
      finish: [item.material_edits?.[id]?.material?.kind ?? "", item.material_edits?.[id]?.color ?? "", item.material_edits?.[id]?.mapUrl ? "map" : ""].join("|"),
      carried: carried.has(id),
      cls: classOf.get(id),
    };
  });
  // The family first (catalogue metadata, the model's own type, its title, then its part names), then each part's
  // role in it: the schedule, the views and the construction details all follow from these.
  const family = familyOf({ category: hints?.category, furnitureType: hints?.furnitureType, modelType: doc?.modelType, title: source.title, names: [...names.values()], opens: movers.length > 0 });
  for (const p of inputs) p.role = roleOf(p, family);
  const rows = schedule(inputs);
  const kind = complexity(inputs, movers.length);
  const sliding = movers.some((a) => a.type === "translation" && a.axis === "x");
  const s = whole.getSize(new Vector3());
  const storage = inputs.some((p) => p.moving) || family === "storage";
  // Closed, opened and interior views only for a piece that opens: never from its part count alone.
  const familyPlan = movers.length === 0;
  const plan = capturePlan(kind, { sliding, category: `${source.title ?? ""} ${[...names.values()].join(" ")}`, tall: s.y > 1.4 * Math.max(s.x, s.z), storage, family, opens: movers.length });
  // Doors and drawer fronts (and the glass, mirror, frame and handle on that face) are hidden for the interior
  // view only. A drawer box that reaches behind the front stays, so the carpenter sees the box. The saved model
  // is not written.
  const riders = (ids: string[]) => {
    const boxes = ids.map((id) => inputs.find((p) => p.id === id)?.box).filter((b): b is Box => Boolean(b));
    const inside = (b: Box) => boxes.some((m) => [0, 1, 2].every((k) => (b.min[k] + b.max[k]) / 2 >= m.min[k] - 0.03 && (b.min[k] + b.max[k]) / 2 <= m.max[k] + 0.03));
    return inputs.filter((p) => p.fitting && inside(p.box)).map((p) => p.id);
  };
  const inputById = new Map(inputs.map((p) => [p.id, p]));
  const faceIds: string[] = [];
  for (const a of movers) {
    faceIds.push(a.component);
    const host = inputById.get(a.component);
    for (const id of a.follow) {
      const part = inputById.get(id);
      const behind = host && part ? host.box.min[2] - part.box.min[2] : 0;
      if (!part || part.fitting || behind < 0.06) faceIds.push(id);
    }
  }
  const frontSet = new Set([...faceIds, ...riders(movers.map((a) => a.component))]);

  // The saved file often has only the colour under a picture (the picture is in the edits). The drawings, and the
  // appearance photo made from them, show the picture on the mesh.
  const edits = item.material_edits;
  if (edits && Object.values(edits).some((edit) => edit?.color || edit?.mapUrl || edit?.material)) {
    const targets: Slot[] = live.filter((slot) => edits[slot.id]).map((slot) => ({
      id: slot.id, name: slot.name, nameAr: slot.nameAr, mesh: slot.mesh, materialIndex: materialIndexOf(slot.mesh, slot.id),
    }));
    await replayEdits(targets, edits);
    sized.updateMatrixWorld(true);
  }

  const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  const pmrem = new PMREMGenerator(renderer);
  const environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  try {
    renderer.setPixelRatio(1);
    renderer.setClearColor(0xffffff, 1);
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.toneMapping = NeutralToneMapping;
    const scene = new Scene();
    scene.environment = environment;
    scene.environmentIntensity = 0.95;
    const key = new DirectionalLight(0xffffff, 1.1);
    key.position.set(4, 8, 6);
    const fill = new DirectionalLight(0xffffff, 0.45);
    fill.position.set(-5, 3, 4);
    const rim = new DirectionalLight(0xffffff, 0.4);
    rim.position.set(0, 5, -7);
    scene.add(key, fill, rim, sized);
    const all = live.map((sl) => sl.mesh);

    // The expected final appearance: the closed model, shaded, no lines (a reference, never measured from).
    const appearance = await shot(renderer, scene, perspective(whole, [0.9, 0.5, 1.6], 1.25, 0.82), 1000, 800);

    const views: CapturedView[] = [];
    let compartments: Dim3[] = [];
    // How much room the doors and drawers need in front when open (their envelope with them open), the model put
    // back at rest straight after: never the cabinet's depth.
    // (movements apply from the current pose: the model is put back by its saved transforms, exactly)
    const rest = all.map((m) => ({ m, position: m.position.clone(), quaternion: m.quaternion.clone() }));
    const atRest = () => {
      for (const r of rest) {
        r.m.position.copy(r.position);
        r.m.quaternion.copy(r.quaternion);
      }
      sized.updateMatrixWorld(true);
    };
    const envelopeDepth = (open: Record<string, number>) => {
      if (!Object.keys(open).length) return null;
      applyAnimations(live, model, config, open);
      sized.updateMatrixWorld(true);
      const depth = new Box3().setFromObject(sized).getSize(new Vector3()).z;
      atRest();
      return depth;
    };
    const openDepth = envelopeDepth(Object.fromEntries(movers.filter((a) => a.type === "rotation").map((a) => [a.id, 1])));
    const drawerDepth = envelopeDepth(Object.fromEntries(movers.filter((a) => a.type === "translation" && a.axis !== "x").map((a) => [a.id, 1])));
    for (const state of plan.states) {
      // The pose: at rest; opened (doors their full turn, drawers half out: everything inside in view); or the
      // interior with sliding doors taken off (labelled a technical representation by the plan).
      const open = state.key === "open";
      const hidden = new Set<Mesh>();
      if (open) applyAnimations(live, model, config, Object.fromEntries(movers.map((a) => [a.id, a.type === "rotation" ? 1 : 0.5])));
      if (state.key === "interior") for (const id of frontSet) for (const m of meshesOf.get(id) ?? []) hidden.add(m);
      sized.updateMatrixWorld(true);
      const frame = new Box3();
      for (const m of all) if (!hidden.has(m)) frame.union(new Box3().setFromObject(m));
      const [w, h] = state.aspect >= 1 ? [long, Math.round(long / state.aspect)] : [Math.round(long * state.aspect), long];
      // a family piece's perspective carries component numbers only: no dimension lanes, so it fills its picture; a
      // room report crops every view to the piece and reserves its own lanes, so all of them fill theirs
      const fill = room || (familyPlan && state.key === "main") ? 0.9 : FILL;
      const camera = state.camera === "ortho" ? orthographic(frame, state.dir, w / h, fill) : perspective(frame, state.dir, w / h, fill + 0.06);
      const cornersOf = (id: string): V3[] | null => {
        const ms = meshesOf.get(id);
        if (!ms?.length || ms.some((m) => hidden.has(m))) return null;
        const m = ms[0];
        if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
        m.updateWorldMatrix(true, false);
        const b = m.geometry.boundingBox!;
        return [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(m.matrixWorld).toArray() as V3);
      };
      const axesOf = (id: string) => orientedSize(meshesOf.get(id)![0]).axes as [number, number, number];
      // the cabinet's own sizes always come from its closed structure: an open door never makes it deeper
      const dims3 = stateDims(state.key, inputs, rows, toBox(whole), cornersOf, axesOf, state.dir, familyPlan ? family : undefined);
      if (state.key === "interior" || open) compartments = dims3.filter((d) => d.label.startsWith("compartment"));
      const restore = outline(scene, all, hidden);
      const image = await shot(renderer, scene, camera, w, h);
      // A component number only where that component is seen: never one floating over whatever hides it.
      const drawn = dims3.map((d) => project(d, camera, w, h, all, hidden, new Set(meshesOf.get(d.part ?? d.id.split(":")[0]) ?? []))).filter((d): d is DrawnDim => d !== null && (!d.marker || d.visible));
      const blocks = inputs.filter((p) => p.fitting && !(meshesOf.get(p.id) ?? []).some((m) => hidden.has(m))).map((p) => screenBox(p.box, camera, w, h));
      const parts = room && state.camera === "ortho" ? viewParts(cutRows(rows), inputs, meshesOf, all, hidden, camera as OrthographicCamera, state.dir, w, h) : undefined;
      restore();
      views.push({ key: state.key, image, width: w, height: h, camera: state.camera, title: state.title, technical: state.technical, dims: drawn, blocks, ...(parts ? { parts } : {}) });
      atRest();
    }

    const size = s.clone().multiplyScalar(100);
    const overall = { width: Math.round(size.x * 10) / 10, height: Math.round(size.y * 10) / 10, depth: Math.round(size.z * 10) / 10 };
    const requested = dims ? { width: dims.width * 100, height: dims.height * 100, depth: (dims.depth ?? 0) * 100 } : null;
    const restBoxes = new Map<string, RestBox>(inputs.map((p) => [p.id, { min: p.box.min.map((v) => v * 100) as RestBox["min"], max: p.box.max.map((v) => v * 100) as RestBox["max"] }]));
    const checks = checkMeasurements({ parts, model: overall, requested, scaleKnown, boxes: restBoxes });
    // A cabinet's details (doors, drawers, shelves, clearances) only for storage; every other family its own.
    const cabinet = family === "storage" || (family === "other" && movers.length > 0);
    const specs = cabinet
      ? constructionSpecs(inputs, movers.map((a) => ({ component: a.component, type: a.type, axis: a.axis, hinge: a.hinge })), rows, toBox(whole), openDepth, drawerDepth, compartments)
      : familySpecs(family, inputs, rows, toBox(whole));
    const components = room ? [] : await componentShots(renderer, scene, all, rows, meshesOf, frontSet, separated);
    const drawnRefs = new Set(components.filter((c) => c.views.length).map((c) => c.ref));
    const marked = new Set(views.flatMap((v) => v.dims.filter((d) => d.marker || d.ref).map((d) => d.ref!)));
    const cut = cutRows(rows);
    const validation: CaptureValidation = {
      family, scale_known: scaleKnown, requested, measured: overall,
      undrawn: room ? [] : cut.filter((r) => !drawnRefs.has(r.ref)).map((r) => r.ref),
      unmarked: cut.filter((r) => !marked.has(r.ref)).map((r) => r.ref),
      estimated: rows.filter((r) => r.verify || r.envelope).map((r) => r.ref),
    };
    return { version: WORK_ORDER_VERSION, complexity: plan.complexity, family, validation, views, components, appearance, schedule: rows, specs, overall, scaleKnown, parts, checks, opened: movers.length };
  } finally {
    environment.dispose();
    pmrem.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }
}

type PreparedPiece = { piece: Piece; mesh: Mesh; frame: ComponentFrame };

/** Every disconnected physical piece in this part, each as its own mesh measured on its own axes. Touching shells
 * stay one piece. One piece, or a mesh too large to split, is null (the part is measured whole). */
function separatePieces(meshes: Mesh[]): PreparedPiece[] | null {
  let count = 0;
  for (const m of meshes) {
    const pos = m.geometry.getAttribute("position");
    if (!pos) return null;
    count += pos.count;
  }
  if (!count || count > 200_000) return null;
  const positions = new Float32Array(count * 3);
  const indices: number[] = [];
  let base = 0;
  const v = new Vector3();
  for (const m of meshes) {
    const pos = m.geometry.getAttribute("position");
    if (!pos) return null;
    m.updateWorldMatrix(true, false);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld);
      positions.set([v.x, v.y, v.z], (base + i) * 3);
    }
    const idx = m.geometry.index;
    if (idx) for (let i = 0; i < idx.count; i++) indices.push(base + idx.getX(i));
    else for (let i = 0; i < pos.count; i++) indices.push(base + i);
    base += pos.count;
  }
  const found = connectedPieces(positions, new Uint32Array(indices));
  if (!found) return null;
  const longest = Math.max(...found.map((p) => p.length));
  const kept = found.filter((p) => p.length >= Math.max(0.012, longest * 0.2) && (p.faces?.length ?? 0) >= 9);
  if (kept.length < 2) return null;
  return kept.map((piece) => {
    const mesh = meshFromFaces(positions, piece.faces ?? []);
    const frame = componentFrame(mesh);
    const pts = uniquePoints(positions, piece.faces ?? []);
    piece.length = frame.extent[0];
    piece.cross = [frame.extent[1], frame.extent[2]];
    piece.center = frame.center.toArray() as V3;
    piece.axis = frame.axes[0].toArray() as V3;
    piece.ends = endDiameters(pts, piece.axis, piece.center, piece.length, frame.axes[1].toArray() as V3, frame.axes[2].toArray() as V3);
    return { piece, mesh, frame };
  });
}

function uniquePoints(positions: Float32Array, faces: number[]): V3[] {
  const seen = new Set<number>();
  const out: V3[] = [];
  for (const i of faces) {
    if (seen.has(i)) continue;
    seen.add(i);
    out.push([positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]]);
  }
  return out;
}

/** One physical piece, in world space, ready to draw on its own. */
function meshFromFaces(positions: Float32Array, faces: number[]): Mesh {
  const pos = new Float32Array(faces.length * 3);
  for (let i = 0; i < faces.length; i++) {
    const at = faces[i] * 3;
    pos[i * 3] = positions[at];
    pos[i * 3 + 1] = positions[at + 1];
    pos[i * 3 + 2] = positions[at + 2];
  }
  const geo = new BufferGeometry();
  geo.setAttribute("position", new BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  const mesh = new Mesh(geo);
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrixWorld(true);
  return mesh;
}

/** The schedule row's own piece: the same geometry its length was measured from. */
function pieceForRow(group: PreparedPiece[] | undefined, row: ScheduleRow): PreparedPiece | null {
  if (!group?.length) return null;
  const length = row.dims.length;
  if (length == null) return null;
  const cm = (m: number) => Math.round(m * 1000) / 10;
  const second = row.dims.cross_a ?? row.dims.width;
  const hits = group.filter((g) => Math.abs(cm(g.piece.length) - length) <= 0.2 && (second == null || Math.abs(cm(g.piece.cross[0]) - second) <= 0.4));
  return (hits[0] ?? group.find((g) => Math.abs(cm(g.piece.length) - length) <= 0.2)) ?? null;
}

/** A world box's outline on the picture (px): min / max of its projected corners. */
function screenBox(b: Box, camera: PerspectiveCamera | OrthographicCamera, w: number, h: number): [number, number, number, number] {
  const pts = cornersOfBox(new Box3(new Vector3(...b.min), new Vector3(...b.max))).map((c) => { const v = c.project(camera); return [((v.x + 1) / 2) * w, ((1 - v.y) / 2) * h]; });
  return [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
}

const cornersOfBox = (b: Box3) => [0, 1, 2, 3, 4, 5, 6, 7].map((i) => new Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z));

/** An orthographic camera looking along `dir` with the box filling `fill` of the picture. */
function orthographic(box: Box3, dir: V3, aspect: number, fill: number): OrthographicCamera {
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, 1000);
  const center = box.getCenter(new Vector3());
  const reach = box.getSize(new Vector3()).length();
  const d = new Vector3(...dir).normalize();
  camera.up.set(0, d.y > 0.9 ? 0 : 1, d.y > 0.9 ? -1 : 0);
  camera.position.copy(center).addScaledVector(d, reach * 2);
  camera.lookAt(center);
  camera.near = reach * 0.5;
  camera.far = reach * 4;
  camera.updateMatrixWorld(true);
  const local = cornersOfBox(box).map((c) => c.applyMatrix4(camera.matrixWorldInverse));
  const hx = Math.max(...local.map((c) => Math.abs(c.x))), hy = Math.max(...local.map((c) => Math.abs(c.y)));
  const half = Math.max(hx / aspect, hy) / fill;
  [camera.left, camera.right, camera.top, camera.bottom] = [-half * aspect, half * aspect, half, -half];
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  return camera;
}

/** A perspective camera from `dir`, as close as keeps the box within `fill` of the picture both ways. */
function perspective(box: Box3, dir: V3, aspect: number, fill: number): PerspectiveCamera {
  const camera = new PerspectiveCamera(28, aspect, 0.01, 1000);
  const center = box.getCenter(new Vector3());
  const d = new Vector3(...dir).normalize();
  let distance = (box.getSize(new Vector3()).length() / 2 / Math.tan((camera.fov * Math.PI) / 360)) * 1.2;
  const cs = cornersOfBox(box);
  for (let i = 0; i < 8; i++) {
    camera.position.copy(center).addScaledVector(d, distance);
    camera.near = distance / 100;
    camera.far = distance * 10;
    camera.lookAt(center);
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
    const reach = Math.max(...cs.map((c) => { const p = c.clone().project(camera); return Math.max(Math.abs(p.x), Math.abs(p.y)) / fill; }));
    distance *= 1 + (reach - 1) * 0.9;
  }
  camera.position.copy(center).addScaledVector(d, distance);
  camera.lookAt(center);
  camera.updateMatrixWorld(true);
  return camera;
}

/** Edges drawn on every shown part (a technical drawing's contrast); returns what removes them and shows all again. */
function outline(scene: Scene, all: Mesh[], hidden: Set<Mesh>): () => void {
  const lines: LineSegments[] = [];
  const was = all.map((m) => m.visible);
  for (const m of all) {
    m.visible = !hidden.has(m);
    if (!m.visible) continue;
    const edges = new LineSegments(new EdgesGeometry(m.geometry, 30), new LineBasicMaterial({ color: OUTLINE }));
    m.updateWorldMatrix(true, false);
    edges.matrixAutoUpdate = false;
    edges.matrix.copy(m.matrixWorld);
    scene.add(edges);
    lines.push(edges);
  }
  return () => {
    all.forEach((m, i) => (m.visible = was[i]));
    for (const e of lines) {
      scene.remove(e);
      e.geometry.dispose();
      (e.material as LineBasicMaterial).dispose();
    }
  };
}

const COMP_LONG = 1100;
const CONTEXT_LONG = 1100;
/** The report overview's three-quarter view: front-right, above, furniture upright. */
const OVERVIEW_DIR = new Vector3(0.82, 0.78, 1.2);

/** One card per cut piece. The small picture is the whole piece of furniture, this component orange, so its place
 * is obvious. The large picture is that component alone, measured on its own axes. A section, when one picture
 * cannot show a real rectangular end, stays on the same card. */
async function componentShots(renderer: WebGLRenderer, scene: Scene, all: Mesh[], rows: ScheduleRow[], meshesOf: Map<string, Mesh[]>, frontSet: Set<string>, separated: Map<string, PreparedPiece[]>): Promise<CapturedComponent[]> {
  const orange = new MeshStandardMaterial({ color: "#E36A12", roughness: 0.38, metalness: 0.04, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const ghost = new MeshStandardMaterial({ color: "#8E8880", roughness: 0.72, metalness: 0.02, side: DoubleSide });
  const veil = new MeshStandardMaterial({ color: "#C4BEB6", transparent: true, opacity: 0.2, roughness: 0.85, depthWrite: false, side: DoubleSide });
  const out: CapturedComponent[] = [];
  const whole = unionBox(all);
  try {
    for (const row of cutRows(rows)) {
      const ids = row.ids.filter((id) => (meshesOf.get(id) ?? []).length);
      const copies = ids.flatMap((id) => meshesOf.get(id) ?? []);
      const one = pieceForRow(separated.get(ids[0]), row);
      const piece = one ? [one.mesh] : (meshesOf.get(ids[0]) ?? []);
      if (!copies.length || !piece.length || whole.isEmpty()) continue;
      const own = new Set(piece);
      const shown = new Set(copies);
      const frame = one ? one.frame : componentFrameOf(piece);
      const narrow = frame.extent[0] >= 2.8 * Math.max(frame.extent[1], 1e-4) && frame.extent[1] <= 0.16;
      const dims3 = row.kind === "upholstery" ? upholsteryPieceDims(ids[0], row.ref, frame) : pieceDims(ids[0], row.ref, frame, narrow, row.envelope, one?.piece.ends ?? null);
      if (one) {
        one.mesh.visible = false;
        scene.add(one.mesh);
      }
      const shotAll = one ? [...all, one.mesh] : all;
      const alone = new Set(shotAll.filter((m) => !own.has(m)));
      const doors = new Set<Mesh>();
      for (const id of frontSet) for (const m of meshesOf.get(id) ?? []) if (!shown.has(m)) doors.add(m);
      const context = placeInFurniture(whole, copies, all, doors);
      const made = bestPieceView(frame, piece, shotAll, alone, narrow);
      if (!made || !context) {
        if (one) scene.remove(one.mesh);
        continue;
      }
      const endOn = [1, 2].some((axis) => frame.extent[axis] > 0.012 && axisScreen(frame, axis, made.camera) < 0.08);
      // A section only when it is a real rectangle. A sculpted end stays an envelope in the summary.
      const section = endOn && leans(frame) && !frame.approximate[1] ? sectionView(frame, narrow) : null;
      const share = projectedArea(unionBox(copies), context.camera) / Math.max(projectedArea(whole, context.camera), 1e-6);
      const detail = share < 0.1 || frame.extent[0] < 0.22 || context.hidden.size > 0 ? installationDetail(whole, piece, context.dir) : null;
      // A wide assembly, a zoom, or a section needs the page. A compact piece can share one.
      const room: CapturedComponent["room"] = section || detail || context.aspect >= 1.15 || frame.extent[0] >= 1 ? "full" : "half";
      const views: ComponentView[] = [];
      const take = async (role: ComponentRole, camera: OrthographicCamera, aspect: number, hidden: Set<Mesh>, highlight: Set<Mesh>, measure: boolean, long: number, members: Mesh[], veiled: Set<Mesh> = new Set(), seen: boolean = false) => {
        const restore = showPiece(scene, members, highlight, hidden, orange, ghost, veil, veiled);
        try {
          const [w, h] = aspect >= 1 ? [long, Math.round(long / aspect)] : [Math.round(long * aspect), long];
          const image = await shot(renderer, scene, camera, w, h);
          const projected = measure ? dims3.map((d) => project(d, camera, w, h, members, hidden, own, "piece")) : [];
          const dims = projected.filter((d): d is DrawnDim => d !== null && d.visible);
          const summary = measure ? dims3.filter((d) => !dims.some((x) => x.id === d.id)).map((d) => ({ label: d.label, value: d.value, unit: d.unit, approximate: d.approximate })) : [];
          const onPiece = (separated.get(ids[0]) ?? []).map((p) => p.frame.center);
          const mark = measure ? undefined : seen ? visiblePixel(highlight, camera, w, h, members, hidden, onPiece) : screenPoint(piece, camera, w, h);
          views.push({ role, image, width: w, height: h, dims, summary, ...(mark ? { mark } : {}) });
        } finally {
          restore();
        }
      };
      await take("context", context.camera, context.aspect, context.hidden, shown, false, CONTEXT_LONG, all, new Set(), true);
      if (detail) {
        const covered = visibleShare(copies, detail.camera, all, context.hidden) < 0.4 ? occluders(copies, detail.camera, all, context.hidden) : new Set<Mesh>();
        for (const m of context.hidden) covered.delete(m);
        for (const m of shown) covered.delete(m);
        await take("detail", detail.camera, detail.aspect, context.hidden, shown, false, CONTEXT_LONG, all, covered);
      }
      await take("isolated", made.camera, made.aspect, alone, own, true, COMP_LONG, shotAll);
      if (section) await take("section", section.camera, section.aspect, alone, own, true, COMP_LONG, shotAll);
      if (one) scene.remove(one.mesh);
      const thin = views.find((v) => v.role === "isolated")?.summary.find((d) => d.label === "thickness" && d.unit === "mm");
      out.push({ ref: row.ref, views, room, detail: thin ? { label: "thickness", value: thin.value, unit: "mm" } : null });
    }
  } finally {
    orange.dispose();
    ghost.dispose();
    veil.dispose();
    for (const group of separated.values()) for (const prepared of group) {
      prepared.mesh.removeFromParent();
      prepared.mesh.geometry.dispose();
    }
  }
  return out;
}

/** The overview angle, furniture upright. Another three-quarter view, the doors taken off, or a lower angle,
 * only when this component cannot be seen from that angle. */
function placeInFurniture(whole: Box3, copies: Mesh[], all: Mesh[], doors: Set<Mesh>): { camera: OrthographicCamera; aspect: number; hidden: Set<Mesh>; dir: Vector3 } | null {
  const upright = [OVERVIEW_DIR, new Vector3(-0.82, 0.78, 1.2), new Vector3(0.82, 0.78, -1.2), new Vector3(-0.82, 0.78, -1.2)];
  // Still upright, but low enough to see a rail or stretcher the top hides.
  const lower = [new Vector3(1.05, 0.24, 0.85), new Vector3(-1.05, 0.24, 0.85), new Vector3(0.7, 0.22, 1.15), new Vector3(-0.7, 0.22, -1.15)];
  const aim = (dir: Vector3, hidden: Set<Mesh>) => {
    const box = hidden.size ? unionBox(all.filter((m) => !hidden.has(m))) : whole;
    const frame = box.isEmpty() ? whole : box;
    const probe = orthographic(frame, dir.toArray() as V3, 1, 0.96);
    const aspect = modelAspect(cornersOfBox(frame), probe);
    const camera = orthographic(frame, dir.toArray() as V3, aspect, 0.96);
    return { camera, aspect, hidden, dir, seen: visibleShare(copies, camera, all, hidden) };
  };
  const consider = (best: ReturnType<typeof aim>, dir: Vector3, hidden: Set<Mesh>) => {
    const shot = aim(dir, hidden);
    return shot.seen > best.seen ? shot : best;
  };
  const primary = aim(upright[0], new Set());
  if (primary.seen >= 0.42) return primary;
  // A door in the way: same upright angle, the front taken off, so the inside reads as an interior.
  const opened = doors.size ? aim(upright[0], doors) : null;
  if (opened && opened.seen >= 0.42) return opened;
  let best = opened && opened.seen > primary.seen ? opened : primary;
  for (const dir of upright.slice(1)) {
    best = consider(best, dir, new Set());
    if (doors.size) best = consider(best, dir, doors);
    if (best.seen >= 0.42) return best;
  }
  for (const dir of lower) {
    best = consider(best, dir, new Set());
    if (doors.size) best = consider(best, dir, doors);
  }
  // A lower angle only when it actually reveals the piece. The whole piece of furniture stays in the drawing.
  if (best.seen >= 0.3 && best.seen > primary.seen) return best;
  return !opened || primary.seen >= opened.seen ? primary : opened;
}

/** Meshes the orthographic view hits before it reaches this component. */
function occluders(highlight: Mesh[], camera: OrthographicCamera, all: Mesh[], hidden: Set<Mesh>): Set<Mesh> {
  const own = new Set(highlight);
  const extra = new Set(hidden);
  const box = unionBox(highlight);
  if (box.isEmpty()) return extra;
  const ndc = box.getCenter(new Vector3()).project(camera);
  if (Math.abs(ndc.x) > 1.02 || Math.abs(ndc.y) > 1.02) return extra;
  const near = new Vector3(ndc.x, ndc.y, -1).unproject(camera);
  const far = new Vector3(ndc.x, ndc.y, 1).unproject(camera);
  const dir = far.clone().sub(near);
  if (dir.lengthSq() < 1e-10) return extra;
  const hits = new Raycaster(near, dir.normalize()).intersectObjects(all.filter((m) => !extra.has(m)), false);
  for (const hit of hits) {
    if (own.has(hit.object as Mesh)) break;
    extra.add(hit.object as Mesh);
    if (extra.size > hidden.size + 3) break;
  }
  return extra;
}

/** The piece alone, filling its picture, on the view that shows its shape. */
function bestPieceView(frame: ComponentFrame, piece: Mesh[], all: Mesh[], hidden: Set<Mesh>, narrow: boolean): { camera: OrthographicCamera; aspect: number } | null {
  const fill = narrow ? 0.58 : 0.74;
  const curved = frame.approximate.some(Boolean);
  let best: { score: number; camera: OrthographicCamera; aspect: number } | null = null;
  for (const dir of viewDirs(frame)) {
    const probe = frameCamera(frame, dir, 1, fill);
    const aspect = projectedAspect(frame.corners, probe);
    const camera = frameCamera(frame, dir, aspect, fill);
    const seen = visibleShare(piece, camera, all, hidden);
    const long = Math.min(axisScreen(frame, 0, camera) / 0.5, 1);
    const mid = Math.min(axisScreen(frame, 1, camera) / 0.14, 1);
    const shape = curved ? Math.min(axisScreen(frame, 0, camera) / 0.35, 1) * Math.min(axisScreen(frame, 1, camera) / 0.12, 1) : 0;
    const score = seen * (0.3 + 0.5 * long + 0.2 * mid + 0.35 * shape);
    if (!best || score > best.score) best = { score, camera, aspect };
  }
  return best;
}

function sectionView(frame: ComponentFrame, narrow: boolean): { camera: OrthographicCamera; aspect: number } {
  const fill = narrow ? 0.62 : 0.72;
  const dir = frame.axes[0].clone();
  const aspect = projectedAspect(frame.corners, frameCamera(frame, dir, 1, fill));
  return { camera: frameCamera(frame, dir, aspect, fill), aspect };
}

/** The same upright angle as the whole drawing, framed on the component and the structure it meets. */
function installationDetail(whole: Box3, piece: Mesh[], dir: Vector3): { camera: OrthographicCamera; aspect: number } | null {
  const box = unionBox(piece);
  if (box.isEmpty()) return null;
  const pad = Math.max(0.05, Math.min(whole.getSize(new Vector3()).length() * 0.1, 0.28));
  box.expandByScalar(pad);
  const limit = whole.clone().expandByScalar(0.03);
  box.min.max(limit.min);
  box.max.min(limit.max);
  if (box.isEmpty()) return null;
  const v = dir.toArray() as V3;
  const probe = orthographic(box, v, 1, 0.9);
  // The closer view sits in a wide pane. A taller frame leaves empty sides, so widen it and keep the piece whole.
  const aspect = Math.max(modelAspect(cornersOfBox(box), probe), 1.75);
  return { camera: orthographic(box, v, aspect, 0.9), aspect };
}

function screenPoint(meshes: Mesh[], camera: OrthographicCamera, w: number, h: number): [number, number] {
  const p = unionBox(meshes).getCenter(new Vector3()).project(camera);
  return [((p.x + 1) / 2) * w, ((1 - p.y) / 2) * h];
}

/** A pixel of this component the orthographic view actually reaches, so the ID marker is not left on whatever hides it. */
function visiblePixel(highlight: Set<Mesh>, camera: OrthographicCamera, w: number, h: number, all: Mesh[], hidden: Set<Mesh>, extra: Vector3[] = []): [number, number] | undefined {
  const own = highlight;
  const open = all.filter((m) => !hidden.has(m));
  for (const mesh of highlight) {
    const box = new Box3().setFromObject(mesh);
    if (box.isEmpty()) continue;
    const c = box.getCenter(new Vector3());
    const s = box.getSize(new Vector3());
    const pts = [c.clone(), ...extra];
    for (let axis = 0; axis < 3; axis++) for (const sign of [-1, 1]) {
      const p = c.clone();
      p.setComponent(axis, c.getComponent(axis) + sign * s.getComponent(axis) * 0.35);
      pts.push(p);
    }
    // A grouped mesh's box centre is the empty space between its pieces. Sample the surface itself.
    const pos = mesh.geometry.getAttribute("position");
    if (pos && pos.count) {
      const step = Math.max(1, Math.floor(pos.count / 16));
      const v = new Vector3();
      mesh.updateWorldMatrix(true, false);
      for (let i = 0; i < pos.count; i += step) pts.push(v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld).clone());
    }
    for (const p of pts) {
      const ndc = p.clone().project(camera);
      if (ndc.z < -1 || ndc.z > 1 || Math.abs(ndc.x) > 1 || Math.abs(ndc.y) > 1) continue;
      const near = new Vector3(ndc.x, ndc.y, -1).unproject(camera);
      const far = new Vector3(ndc.x, ndc.y, 1).unproject(camera);
      const dir = far.clone().sub(near);
      if (dir.lengthSq() < 1e-10) continue;
      const hit = new Raycaster(near, dir.normalize()).intersectObjects(open, false)[0];
      if (hit && own.has(hit.object as Mesh)) return [((ndc.x + 1) / 2) * w, ((1 - ndc.y) / 2) * h];
    }
  }
  return undefined;
}

/** The model's own proportions, so the context picture letterboxes instead of cutting the furniture off. */
function modelAspect(points: Vector3[], camera: OrthographicCamera): number {
  const ps = points.map((p) => p.clone().project(camera));
  const w = Math.max(...ps.map((p) => p.x)) - Math.min(...ps.map((p) => p.x));
  const h = Math.max(...ps.map((p) => p.y)) - Math.min(...ps.map((p) => p.y));
  return Math.min(4, Math.max(0.28, w / (h || 1)));
}

/** Directions that show the part's own faces, plus one three-quarter view along those same axes. */
function viewDirs(frame: ComponentFrame): Vector3[] {
  const [a, b, c] = frame.axes;
  const three = (side: number) => c.clone().addScaledVector(b, side * 0.55).addScaledVector(a, 0.28).normalize();
  return [c.clone(), c.clone().negate(), b.clone(), b.clone().negate(), three(1), three(-1)];
}

function leans(frame: ComponentFrame): boolean {
  const long = frame.axes[0];
  const world = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)];
  return world.every((axis) => Math.abs(long.dot(axis)) < 0.97);
}

/** The camera looks along `dir` with the part's long edge upright, and the part filling `fill` of the picture. */
function frameCamera(frame: ComponentFrame, dir: Vector3, aspect: number, fill: number): OrthographicCamera {
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, 1000);
  const center = frame.center.clone();
  const reach = Math.max(...frame.extent, 0.05);
  const d = dir.clone().normalize();
  const up = Math.abs(frame.axes[0].dot(d)) < 0.92 ? frame.axes[0].clone() : frame.axes[1].clone();
  camera.up.copy(up);
  camera.position.copy(center).addScaledVector(d, reach * 4);
  camera.lookAt(center);
  camera.near = reach * 0.05;
  camera.far = reach * 20;
  camera.updateMatrixWorld(true);
  const local = frame.corners.map((p) => p.clone().applyMatrix4(camera.matrixWorldInverse));
  const hx = Math.max(...local.map((c) => Math.abs(c.x)), 1e-4);
  const hy = Math.max(...local.map((c) => Math.abs(c.y)), 1e-4);
  const half = Math.max(hx / aspect, hy) / fill;
  camera.left = -half * aspect;
  camera.right = half * aspect;
  camera.top = half;
  camera.bottom = -half;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  return camera;
}

function projectedAspect(points: Vector3[], camera: OrthographicCamera): number {
  const ps = points.map((p) => p.clone().project(camera));
  const w = Math.max(...ps.map((p) => p.x)) - Math.min(...ps.map((p) => p.x));
  const h = Math.max(...ps.map((p) => p.y)) - Math.min(...ps.map((p) => p.y));
  return Math.min(1.7, Math.max(0.62, w / (h || 1)));
}

function axisScreen(frame: ComponentFrame, axis: number, camera: OrthographicCamera): number {
  const half = frame.extent[axis] / 2;
  const a = frame.center.clone().addScaledVector(frame.axes[axis], -half).project(camera);
  const b = frame.center.clone().addScaledVector(frame.axes[axis], half).project(camera);
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function nearPiece(all: Mesh[], own: Set<Mesh>, corners: Vector3[], pad: number): Set<Mesh> {
  const box = new Box3().setFromPoints(corners).expandByScalar(pad);
  const keep = new Set<Mesh>(own);
  for (const m of all) if (!own.has(m) && new Box3().setFromObject(m).intersectsBox(box)) keep.add(m);
  return keep;
}

const unionBox = (meshes: Mesh[]) => meshes.reduce((b, m) => b.union(new Box3().setFromObject(m)), new Box3());

/** How much of the piece an orthographic camera actually sees. Rays run parallel to the view, through the
 * picture, not from the camera's position (that is a perspective ray and misses what the drawing shows). */
function visibleShare(highlight: Mesh[], camera: OrthographicCamera, all: Mesh[], hidden: Set<Mesh>): number {
  const own = new Set(highlight);
  const open = all.filter((m) => !hidden.has(m));
  let hits = 0;
  let total = 0;
  for (const mesh of highlight) {
    const box = new Box3().setFromObject(mesh);
    if (box.isEmpty()) continue;
    const c = box.getCenter(new Vector3());
    const s = box.getSize(new Vector3());
    const pts = [c.clone()];
    for (let axis = 0; axis < 3; axis++) for (const sign of [-1, 1]) {
      const p = c.clone();
      p.setComponent(axis, c.getComponent(axis) + sign * s.getComponent(axis) * 0.35);
      pts.push(p);
    }
    for (const p of pts) {
      const ndc = p.clone().project(camera);
      if (ndc.z < -1 || ndc.z > 1 || Math.abs(ndc.x) > 1.02 || Math.abs(ndc.y) > 1.02) continue;
      total++;
      const near = new Vector3(ndc.x, ndc.y, -1).unproject(camera);
      const far = new Vector3(ndc.x, ndc.y, 1).unproject(camera);
      const dir = far.clone().sub(near);
      if (dir.lengthSq() < 1e-10) continue;
      const hit = new Raycaster(near, dir.normalize()).intersectObjects(open, false)[0];
      if (hit && own.has(hit.object as Mesh)) hits++;
    }
  }
  return total ? hits / total : 0;
}

function axisSpan(box: Box3, camera: OrthographicCamera, axis: number): number {
  const c = box.getCenter(new Vector3());
  const s = box.getSize(new Vector3());
  const a = c.clone();
  const b = c.clone();
  a.setComponent(axis, c.getComponent(axis) - s.getComponent(axis) / 2);
  b.setComponent(axis, c.getComponent(axis) + s.getComponent(axis) / 2);
  const pa = a.project(camera);
  const pb = b.project(camera);
  return Math.hypot(pa.x - pb.x, pa.y - pb.y);
}

/** How many of the box's axes read on screen (a flat elevation shows two; a three-quarter view shows three). */
function axesShown(box: Box3, camera: OrthographicCamera): number {
  if (box.isEmpty()) return 0;
  return [0, 1, 2].filter((axis) => axisSpan(box, camera, axis) > 0.05).length;
}

/** The two long edges of one piece (not its thickness) that a carpenter has to read. */
function longAxesShown(box: Box3, camera: OrthographicCamera): number {
  if (box.isEmpty()) return 0;
  const s = box.getSize(new Vector3());
  const axes = [0, 1, 2].sort((a, b) => s.getComponent(b) - s.getComponent(a));
  return [axes[0], axes[1]].filter((axis) => axisSpan(box, camera, axis) > 0.045).length;
}

function projectedArea(box: Box3, camera: OrthographicCamera): number {
  if (box.isEmpty()) return 0;
  const pts = cornersOfBox(box).map((p) => p.project(camera));
  const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
  return Math.max(0, Math.max(...xs) - Math.min(...xs)) * Math.max(0, Math.max(...ys) - Math.min(...ys));
}

/** The piece's own edges put back on the furniture's width, height and depth. */
function upholsteryPlacement(frame: ComponentFrame): { axis: 0 | 1 | 2; world: 0 | 1 | 2; metres: number }[] {
  const worldOf = (i: number): 0 | 1 | 2 => {
    const a = frame.axes[i];
    const ax = Math.abs(a.x), ay = Math.abs(a.y), az = Math.abs(a.z);
    return ay >= ax && ay >= az ? 1 : ax >= az ? 0 : 2;
  };
  const used = new Set<number>();
  const placed: { axis: 0 | 1 | 2; world: 0 | 1 | 2; metres: number }[] = [];
  const order = [0, 1, 2].sort((i, j) => Math.max(Math.abs(frame.axes[j].x), Math.abs(frame.axes[j].y), Math.abs(frame.axes[j].z)) - Math.max(Math.abs(frame.axes[i].x), Math.abs(frame.axes[i].y), Math.abs(frame.axes[i].z)));
  for (const i of order) {
    let world = worldOf(i);
    if (used.has(world)) world = ([0, 1, 2] as const).find((k) => !used.has(k)) ?? world;
    used.add(world);
    placed.push({ axis: i as 0 | 1 | 2, world, metres: frame.extent[i] });
  }
  return placed;
}

/** Width, height and depth from the same edges the upholstery drawing measures. */
function frameWorldSize(frame: ComponentFrame): V3 {
  const size: V3 = [0, 0, 0];
  for (const p of upholsteryPlacement(frame)) size[p.world] = p.metres;
  return size;
}

/** An upholstered part on the furniture's axes: width, height and depth. The thin side is its padding thickness,
 * in centimetres, so it is not read as a board to cut. */
function upholsteryPieceDims(id: string, ref: string, frame: ComponentFrame): Dim3[] {
  const corners: V3[] = frame.corners.map((p) => p.toArray() as V3);
  const placed = upholsteryPlacement(frame);
  const names = ["width", "height", "depth"] as const;
  const ranked = [...placed].sort((a, b) => a.metres - b.metres);
  const padding = ranked[0] && ranked[1] && ranked[0].metres <= 0.12 && ranked[0].metres <= ranked[1].metres * 0.5;
  return placed.flatMap((p) => {
    if (p.metres < 1e-4) return [];
    const label = padding && p.axis === ranked[0].axis ? "thickness" as const : names[p.world];
    return [{
      id: `${id}:uph:${label}:${p.axis}`, ref, label,
      value: Math.round(p.metres * 1000) / 10, unit: "cm" as const,
      edges: edgesAlong(corners, p.axis),
      priority: 1 as const, chain: "inside" as const, rank: p.world, placement: "inside" as const, approximate: false,
    }];
  });
}

/** The piece's three edges on its own axes. A narrow piece (a leg, a bar) is measured outside the part. A thin
 * board's smallest edge is its thickness. An envelope axis is labelled as one, not as a cutting size. */
function pieceDims(id: string, ref: string, frame: ComponentFrame, narrow: boolean, envelope: boolean, ends: { upper: number; lower: number } | null): Dim3[] {
  const corners: V3[] = frame.corners.map((p) => p.toArray() as V3);
  const [e0, e1, e2] = frame.extent;
  // A sheet is thin against both other edges. A leg is long and slim on both, so it is not a board.
  const sheet = !narrow && e2 <= 0.09 && e1 >= Math.max(e2 * 3, 0.08) && e0 >= e2 * 4;
  const rail = narrow && e2 <= Math.min(e1 * 0.55, 0.045);
  const labels: Dim3["label"][] = sheet ? ["length", "width", "thickness"] : narrow ? ["length", "cross", rail ? "thickness" : "cross"] : ["length", "width", "depth"];
  const chains: Dim3["chain"][] = ["y:left", "x:bottom", "z:side"];
  const body = (ends ? [0] as const : [0, 1, 2] as const).flatMap((axis) => {
    const metres = frame.extent[axis];
    if (metres < 1e-4) return [];
    const label = labels[axis];
    const thin = label === "thickness";
    const approximate = envelope || frame.approximate[axis];
    return [{
      id: `${id}:${label}:${axis}`, ref, label,
      value: thin ? Math.round(metres * 1000) : Math.round(metres * 1000) / 10,
      unit: thin ? "mm" as const : "cm" as const,
      edges: edgesAlong(corners, axis),
      priority: thin ? 2 as const : 1 as const,
      chain: narrow ? chains[axis] : "inside" as const,
      rank: axis, placement: narrow ? "outside" as const : "inside" as const,
      approximate,
    }];
  });
  if (!ends) return body;
  const same = Math.abs(ends.upper - ends.lower) <= 0.001;
  const across = (which: "upper" | "lower" | "mid", diameter: number): [V3, V3] => {
    const axis = frame.axes[0];
    const side = frame.axes[1];
    const sign = axis.y >= 0 ? 1 : -1;
    const along = which === "mid" ? 0 : (which === "upper" ? sign : -sign) * frame.extent[0] / 2;
    const c = frame.center.clone().addScaledVector(axis, along);
    const r = diameter / 2;
    return [c.clone().addScaledVector(side, -r).toArray() as V3, c.clone().addScaledVector(side, r).toArray() as V3];
  };
  const diameter = (which: "upper" | "lower" | "mid", metres: number, rank: number): Dim3 => ({
    id: `${id}:diameter:${which}`, ref, label: "diameter",
    value: Math.round(metres * 1000) / 10, unit: "cm",
    edges: [across(which, metres)],
    priority: 1, chain: "x:bottom", rank, placement: "outside", approximate: false,
  });
  return same ? [...body, diameter("mid", ends.upper, 1)] : [...body, diameter("upper", ends.upper, 1), diameter("lower", ends.lower, 2)];
}

/** The piece in solid orange with a dark outline. The rest of the furniture stays a readable neutral grey. */
function showPiece(scene: Scene, all: Mesh[], highlight: Set<Mesh>, hidden: Set<Mesh>, orange: MeshStandardMaterial, ghost: MeshStandardMaterial, veil: MeshStandardMaterial, veiled: Set<Mesh>): () => void {
  const saved = all.map((m) => ({ m, visible: m.visible, material: m.material, order: m.renderOrder }));
  const lines: LineSegments[] = [];
  for (const m of all) {
    const on = highlight.has(m);
    const glassy = veiled.has(m);
    m.visible = on || glassy || !hidden.has(m);
    if (!m.visible) continue;
    m.material = on ? orange : glassy ? veil : ghost;
    m.renderOrder = on ? 2 : glassy ? 5 : 0;
    if (glassy) continue;
    const edges = new LineSegments(
      new EdgesGeometry(m.geometry, 28),
      new LineBasicMaterial({ color: on ? "#4A1808" : "#2A2622" }),
    );
    m.updateWorldMatrix(true, false);
    edges.matrixAutoUpdate = false;
    edges.matrix.copy(m.matrixWorld);
    edges.renderOrder = on ? 3 : 4;
    scene.add(edges);
    lines.push(edges);
  }
  return () => {
    for (const s of saved) {
      s.m.visible = s.visible;
      s.m.material = s.material;
      s.m.renderOrder = s.order;
    }
    for (const e of lines) {
      scene.remove(e);
      e.geometry.dispose();
      (e.material as LineBasicMaterial).dispose();
    }
  };
}

async function shot(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera | OrthographicCamera, w: number, h: number): Promise<Blob> {
  renderer.setSize(w, h, false);
  if ("aspect" in camera) {
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  renderer.render(scene, camera);
  const blob = await new Promise<Blob | null>((resolve) => renderer.domElement.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("This browser could not encode the model views.");
  return blob;
}

/** A dimension on one picture (`own`: the measured part's meshes): the candidate edge that suits its lane (the outer side of its chain; for a size on
 * the part itself, the edge nearest the camera that is not hidden), its two ends in picture pixels and the outward
 * normal its lanes step along. An edge seen end-on (the axis toward the camera) is not drawn on this view (null). */
/** Each cut component's nearest visible instance on an elevation (its own piece of a fused part: one leg of four),
 * its px box and its size along the picture's axes. A component hidden at its centre on this view is left out. */
function viewParts(cut: ScheduleRow[], inputs: PartInput[], meshesOf: Map<string, Mesh[]>, all: Mesh[], hidden: Set<Mesh>, camera: OrthographicCamera, dir: V3, w: number, h: number): PartOnView[] {
  const d = new Vector3(...dir).normalize();
  // the picture's across and up axes in the world: front x/y, side z/y, top x/z
  const across = Math.abs(d.x) > 0.5 ? 2 : 0;
  const up = Math.abs(d.y) > 0.5 ? 2 : 1;
  const out: PartOnView[] = [];
  for (const row of cut) {
    const p = inputs.find((x) => row.ids.includes(x.id) && !(meshesOf.get(x.id) ?? []).some((m) => hidden.has(m)));
    if (!p) continue;
    let box = p.box;
    const near = p.pieces && p.pieces.length > 1 ? [...p.pieces].sort((a, b) => d.dot(new Vector3(...b.center)) - d.dot(new Vector3(...a.center)))[0] : null;
    if (near) {
      const half = [0, 1, 2].map((i) => {
        const a = Math.abs(near.axis?.[i] ?? (i === 1 ? 1 : 0));
        return (a * near.length + (1 - a) * Math.max(...near.cross)) / 2;
      });
      box = { min: near.center.map((c, i) => c - half[i]) as V3, max: near.center.map((c, i) => c + half[i]) as V3 };
    }
    const centre = new Vector3(...box.min).add(new Vector3(...box.max)).multiplyScalar(0.5);
    const from = centre.clone().add(new Vector3(0, 0, 1).applyQuaternion(camera.quaternion).multiplyScalar(50));
    const hit = new Raycaster(from, centre.clone().sub(from).normalize()).intersectObjects(all.filter((m) => !hidden.has(m)), false)[0];
    if (hit && !(meshesOf.get(p.id) ?? []).includes(hit.object as Mesh)) continue;
    const size = (i: number) => Math.round((box.max[i] - box.min[i]) * 1000) / 10;
    out.push({ ref: row.ref, box: screenBox(box, camera, w, h), size: [size(across), size(up)] });
  }
  return out;
}

function project(d: Dim3, camera: PerspectiveCamera | OrthographicCamera, w: number, h: number, all: Mesh[], hidden: Set<Mesh>, own: Set<Mesh>, outward: "piece" | "scene" = "scene"): DrawnDim | null {
  const px = (p: V3): [number, number] => {
    const v = new Vector3(...p).project(camera);
    return [((v.x + 1) / 2) * w, ((1 - v.y) / 2) * h];
  };
  const centre = new Box3();
  const basis = outward === "piece" && own.size ? [...own] : all.filter((m) => !hidden.has(m) && m.visible !== false);
  for (const m of basis) centre.union(new Box3().setFromObject(m));
  const c = px(centre.getCenter(new Vector3()).toArray() as V3);
  const edges = d.edges.map(([a, b]) => ({ a: px(a), b: px(b), mid: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2] as V3 }))
    .filter((e) => Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]) >= 0.012 * Math.max(w, h));
  if (!edges.length) return null;
  const score = (e: (typeof edges)[number]) => {
    const mx = (e.a[0] + e.b[0]) / 2, my = (e.a[1] + e.b[1]) / 2;
    switch (d.chain) {
      case "x:bottom": return my;
      case "x:top": return -my;
      case "y:left": return -mx;
      case "y:right": return mx;
      case "z:side": return Math.hypot(mx - c[0], my - c[1]);
      default: return -new Vector3(...e.mid).distanceTo(camera.position);
    }
  };
  const ranked = [...edges].sort((p, q) => score(q) - score(p));
  const seen = (e: (typeof edges)[number]) => {
    const target = new Vector3(...e.mid);
    const from = "isOrthographicCamera" in camera ? target.clone().add(new Vector3(0, 0, 1).applyQuaternion(camera.quaternion).multiplyScalar(50)) : camera.position.clone();
    const ray = new Raycaster(from, target.clone().sub(from).normalize());
    // the part itself never hides its own size (a leg's length runs along its axis, inside it)
    const hit = ray.intersectObjects(all.filter((m) => !hidden.has(m) && !own.has(m)), false)[0];
    return !hit || hit.distance >= from.distanceTo(target) - 0.012;
  };
  const best = ranked.find(seen) ?? ranked[0];
  const len = Math.hypot(best.b[0] - best.a[0], best.b[1] - best.a[1]) || 1;
  let n: [number, number] = [-(best.b[1] - best.a[1]) / len, (best.b[0] - best.a[0]) / len];
  const mx = (best.a[0] + best.b[0]) / 2, my = (best.a[1] + best.b[1]) / 2;
  if (n[0] * (mx - c[0]) + n[1] * (my - c[1]) < 0) n = [-n[0], -n[1]];
  const { edges: _edges, ...rest } = d;
  void _edges;
  return { ...rest, a: best.a, b: best.b, n, visible: seen(best) };
}
