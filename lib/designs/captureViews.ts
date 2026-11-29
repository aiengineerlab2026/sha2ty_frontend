import { Box3, DirectionalLight, EdgesGeometry, Group, LineBasicMaterial, LineSegments, Mesh, NeutralToneMapping, OrthographicCamera, PerspectiveCamera, PMREMGenerator, Raycaster, SRGBColorSpace, Scene, Vector3, WebGLRenderer, type Object3D } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { fitScale, normalizeModel } from "@/lib/plan/modelNormalization";
import { applyAnimations, attachmentsFrom, enabledAnimations, refine } from "@/lib/vendor/animation";
import type { ItemDesign } from "@/lib/designs/schema";
import { checkMeasurements, orientedSize, partSize, type Check, type RestBox } from "@/lib/designs/measure";
import { isFitting, isSoft } from "@/lib/designs/partNames";
import { partsTable, type ViewPart } from "@/lib/designs/viewParts";
import { capturePlan, complexity, connectedPieces, constructionSpecs, schedule, stateDims, WORK_ORDER_VERSION, type Box, type Complexity, type Dim3, type PartInput, type ScheduleRow, type Spec, type StatePlan, type V3 } from "@/lib/designs/workOrder";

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
export type CapturedView = { key: StatePlan["key"]; image: Blob; width: number; height: number; camera: "ortho" | "perspective"; title: StatePlan["title"]; technical?: StatePlan["technical"]; dims: DrawnDim[]; blocks: [number, number, number, number][] };
export type CapturedWorkOrder = {
  version: number;
  complexity: Complexity;
  views: CapturedView[];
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

const LONG = 1800; // px on the long side of a view: ~300 dpi on its 15 cm region
const FILL = 0.74; // the model's share of the picture: the rest is the dimension lanes' margin
const OUTLINE = "#1f2a3d";

export async function captureViews({ glbUrl, item }: { glbUrl: string; item: ItemDesign; lang?: "ar" | "en" }): Promise<CapturedWorkOrder> {
  const gltf = await new GLTFLoader().loadAsync(glbUrl);
  const source = item.source;
  const original = source.width_m && source.height_m && source.depth_m ? { width: source.width_m, height: source.height_m, depth: source.depth_m } : null;
  const { object, report } = normalizeModel(gltf.scene, original);
  const dims = item.dimensions ?? original;
  if (dims) object.scale.set(...fitScale(dims, report.finalSize, item.resize_mode === "independent"));
  const sized = new Group().add(object);
  sized.updateMatrixWorld(true);
  const model = (object.children[0]?.children[0]?.children[0] ?? object) as Object3D;

  const doc = item.components;
  const comps = doc?.components ?? [];
  const removed = new Set(item.removed_parts ?? []);
  const meshes: Mesh[] = [];
  model.traverse((o) => (o as Mesh).isMesh && meshes.push(o as Mesh));
  const byId = new Map(comps.map((c) => [c.id, c]));
  const slots = meshes.map((mesh, i) => {
    const saved = (mesh.userData.partId as string | undefined) ?? (mesh.userData.partIds as string[] | undefined)?.[0];
    const id = saved ?? (byId.has(mesh.name) ? mesh.name : comps.find((c) => c.name === mesh.name)?.id) ?? comps[i]?.id ?? mesh.name;
    const info = byId.get(id);
    return { id, mesh, name: info?.name ?? mesh.name, nameAr: info?.nameAr ?? null };
  });
  const found = new Set(slots.map((s) => s.id));
  const added = doc?.added ?? [];
  const missing = [...added.map((a) => a.id), ...(meshes.some((m) => m.userData.partId) ? comps.map((c) => c.id).filter((id) => !removed.has(id)) : [])].filter((id) => !found.has(id));
  if (missing.length) throw new Error(`The saved model file is missing ${missing.length} part(s) (${missing.slice(0, 3).join(", ")}). Save the design again, then send the request.`);

  const scaleKnown = Boolean(original);
  const mpu = new Vector3().setFromMatrixScale(model.matrixWorld);
  const whole = new Box3().setFromObject(sized);
  const config = doc?.animation?.authoritative ? doc.animation : refine(doc?.animation, slots, model, attachmentsFrom(doc));
  const movers = enabledAnimations(config);
  const carried = new Set(movers.flatMap((a) => a.follow));
  const moving = new Map(movers.map((a) => [a.component, a.type] as const));
  const decorative = new Set(comps.filter((c) => c.class === "decorative").map((c) => c.id));
  const names = new Map(slots.map((s) => [s.id, s.name]));
  const namesAr = new Map(slots.map((s) => [s.id, s.nameAr]));
  const parts = partsTable({ moving, bounds: whole, slots, names, namesAr, added, mpu, edits: item.material_edits ?? {}, accessories: carried, whole: whole.getSize(new Vector3()), decorative });

  // ---- the measurement model: each part at rest, its own axes, and the pieces a fused mesh is made of ----
  const meshesOf = new Map<string, Mesh[]>();
  for (const s of slots) meshesOf.set(s.id, [...(meshesOf.get(s.id) ?? []), s.mesh]);
  const addedType = new Map(added.map((a) => [a.id, a.type]));
  const toBox = (b: Box3): Box => ({ min: b.min.toArray() as V3, max: b.max.toArray() as V3 });
  const inputs: PartInput[] = [...meshesOf].map(([id, ms]) => {
    const box = ms.reduce((b, m) => b.union(new Box3().setFromObject(m)), new Box3());
    const { size, quantity } = partSize(ms);
    const row = parts.find((p) => p.id === id);
    const name = names.get(id) ?? id;
    return {
      id, name, nameAr: row?.name_ar ?? name, box: toBox(box), size: size.toArray() as V3, quantity,
      pieces: ms.length === 1 ? piecesOf(ms[0]) : null,
      moving: moving.get(id) ?? null, added: addedType.has(id), addedType: addedType.get(id), decorative: decorative.has(id),
      soft: isSoft(name) || isSoft(row?.name_ar ?? ""), fitting: isFitting(name) || isFitting(row?.name_ar ?? ""),
      material: item.material_edits?.[id]?.material?.kind ?? null, carried: carried.has(id),
    };
  });
  const rows = schedule(inputs);
  const kind = complexity(inputs, movers.length);
  const sliding = movers.some((a) => a.type === "translation" && a.axis === "x");
  const s = whole.getSize(new Vector3());
  const storage = inputs.some((p) => p.moving) || /wardrobe|cabinet|closet|dresser|خزانة|دولاب|كومود|نيش/i.test(source.title ?? "");
  const plan = capturePlan(kind, { sliding, category: `${source.title ?? ""} ${[...names.values()].join(" ")}`, tall: s.y > 1.4 * Math.max(s.x, s.z), storage });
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
    const all = slots.map((sl) => sl.mesh);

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
      applyAnimations(slots, model, config, open);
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
      if (open) applyAnimations(slots, model, config, Object.fromEntries(movers.map((a) => [a.id, a.type === "rotation" ? 1 : 0.5])));
      if (state.key === "interior") for (const id of frontSet) for (const m of meshesOf.get(id) ?? []) hidden.add(m);
      sized.updateMatrixWorld(true);
      const frame = new Box3();
      for (const m of all) if (!hidden.has(m)) frame.union(new Box3().setFromObject(m));
      const [w, h] = state.aspect >= 1 ? [LONG, Math.round(LONG / state.aspect)] : [Math.round(LONG * state.aspect), LONG];
      const camera = state.camera === "ortho" ? orthographic(frame, state.dir, w / h, FILL) : perspective(frame, state.dir, w / h, FILL + 0.06);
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
      const dims3 = stateDims(state.key, inputs, rows, toBox(whole), cornersOf, axesOf, state.dir);
      if (state.key === "interior" || open) compartments = dims3.filter((d) => d.label.startsWith("compartment"));
      const restore = outline(scene, all, hidden);
      const image = await shot(renderer, scene, camera, w, h);
      const drawn = dims3.map((d) => project(d, camera, w, h, all, hidden, new Set(meshesOf.get(d.id.split(":")[0]) ?? []))).filter((d): d is DrawnDim => d !== null);
      const blocks = inputs.filter((p) => p.fitting && !(meshesOf.get(p.id) ?? []).some((m) => hidden.has(m))).map((p) => screenBox(p.box, camera, w, h));
      restore();
      views.push({ key: state.key, image, width: w, height: h, camera: state.camera, title: state.title, technical: state.technical, dims: drawn, blocks });
      atRest();
    }

    const size = s.clone().multiplyScalar(100);
    const overall = { width: Math.round(size.x * 10) / 10, height: Math.round(size.y * 10) / 10, depth: Math.round(size.z * 10) / 10 };
    const requested = item.dimensions ? { width: item.dimensions.width * 100, height: item.dimensions.height * 100, depth: item.dimensions.depth * 100 } : null;
    const restBoxes = new Map<string, RestBox>(inputs.map((p) => [p.id, { min: p.box.min.map((v) => v * 100) as RestBox["min"], max: p.box.max.map((v) => v * 100) as RestBox["max"] }]));
    const checks = checkMeasurements({ parts, model: overall, requested, scaleKnown, boxes: restBoxes });
    const specs = constructionSpecs(inputs, movers.map((a) => ({ component: a.component, type: a.type, axis: a.axis, hinge: a.hinge })), rows, toBox(whole), openDepth, drawerDepth, compartments);
    return { version: WORK_ORDER_VERSION, complexity: kind, views, appearance, schedule: rows, specs, overall, scaleKnown, parts, checks, opened: movers.length };
  } finally {
    environment.dispose();
    pmrem.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }
}

/** A mesh's connected pieces in world metres (a fused set of legs), or null. */
function piecesOf(mesh: Mesh): PartInput["pieces"] {
  const pos = mesh.geometry.getAttribute("position");
  if (!pos || pos.count > 200_000) return null;
  mesh.updateWorldMatrix(true, false);
  const world = new Float32Array(pos.count * 3);
  const v = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
    world.set([v.x, v.y, v.z], 3 * i);
  }
  return connectedPieces(world, mesh.geometry.index ? mesh.geometry.index.array : null);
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
function project(d: Dim3, camera: PerspectiveCamera | OrthographicCamera, w: number, h: number, all: Mesh[], hidden: Set<Mesh>, own: Set<Mesh>): DrawnDim | null {
  const px = (p: V3): [number, number] => {
    const v = new Vector3(...p).project(camera);
    return [((v.x + 1) / 2) * w, ((1 - v.y) / 2) * h];
  };
  const centre = new Box3();
  for (const m of all) if (!hidden.has(m) && m.visible !== false) centre.union(new Box3().setFromObject(m));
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
  const best = d.placement === "inside" ? ranked.find(seen) ?? ranked[0] : ranked[0];
  const len = Math.hypot(best.b[0] - best.a[0], best.b[1] - best.a[1]) || 1;
  let n: [number, number] = [-(best.b[1] - best.a[1]) / len, (best.b[0] - best.a[0]) / len];
  const mx = (best.a[0] + best.b[0]) / 2, my = (best.a[1] + best.b[1]) / 2;
  if (n[0] * (mx - c[0]) + n[1] * (my - c[1]) < 0) n = [-n[0], -n[1]];
  const { edges: _edges, ...rest } = d;
  void _edges;
  return { ...rest, a: best.a, b: best.b, n, visible: d.placement === "outside" || seen(best) };
}
