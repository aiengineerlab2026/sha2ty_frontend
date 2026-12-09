import { Box3, Group, Matrix4, Object3D, Vector3 } from "three";

/** Physical size in metres. X = width, Y = height, Z = depth; 1 world unit = 1 m. */
export type Dimensions = { width: number; height: number; depth: number };
/** Catalogue size: width and height are required, depth is optional (the GLB's own depth is used). */
export type CatalogSize = { width: number; height: number; depth?: number };

export type Orientation = "as-authored" | "z-up→y-up" | "yaw-90" | "z-up→y-up+yaw-90";

export interface NormalizationReport {
  modelId?: string;
  /** World-space size of the authored model, including every nested node transform. */
  originalSize: Dimensions;
  /** Size after orientation normalisation, before scaling. */
  orientedSize: Dimensions;
  orientation: Orientation;
  target: CatalogSize | null;
  scale: [number, number, number];
  finalSize: Dimensions;
  /** max/min of the per-axis catalogue/model ratios: 1 = GLB proportions match the catalogue. */
  distortion: number;
  /** Rendered height/depth vs the database values (fractions; 0.12 = 12% off). Validation only. */
  heightError: number;
  depthError: number;
  rootTransform: { position: number[]; rotation: number[]; scale: number[] };
  nestedTransforms: number;
  warnings: string[];
  /** Sized axis by axis (Keep proportions off). */
  stretch?: boolean;
}

/** Per-axis stretch (max/min factor − 1) beyond which the GLB's own shape is reported as off. */
export const STRETCH_TOLERANCE = 0.25;
/** No single piece of furniture is longer than this. A stored "metre" above it, whose centimetre reading is a real piece, was entered in centimetres. */
export const FURNITURE_MAX_M = 30;

/** Metres for one stated length. Compared with the model's own size (glTF, metres) when that is known: a value about
 * 100× the model was centimetres written into a metres field. Without a model, only a length no piece can be is read
 * as centimetres. A real metre value is never divided. */
export function reconcileMetres(stated: number, natural?: number | null): number {
  if (!(stated > 0) || !Number.isFinite(stated)) return stated;
  if (natural && natural > 0.02 && natural < FURNITURE_MAX_M) {
    const ratio = stated / natural;
    if (ratio > 50 && ratio < 150) return stated / 100;
  }
  if (stated > FURNITURE_MAX_M && stated / 100 >= 0.05 && stated / 100 <= FURNITURE_MAX_M) return stated / 100;
  return stated;
}

/** A saved width/height/depth, in metres, after centimetres-stored-as-metres are read back. */
export function physicalDimensions(stated: { width: number; height: number; depth: number } | null | undefined): { width: number; height: number; depth: number } | null {
  if (!stated) return null;
  const next = reconcileCatalogSize(stated);
  return { width: next.width, height: next.height, depth: next.depth ?? stated.depth };
}

/** The same reading on every side of a catalogue or request size. */
export function reconcileCatalogSize<T extends { width: number; height: number; depth?: number }>(stated: T, natural?: { width: number; height: number; depth?: number } | null): T {
  return {
    ...stated,
    width: reconcileMetres(stated.width, natural?.width),
    height: reconcileMetres(stated.height, natural?.height),
    ...(stated.depth ? { depth: reconcileMetres(stated.depth, natural?.depth) } : {}),
  };
}
const ORIENTATIONS: { name: Orientation; matrix: Matrix4 }[] = [
  { name: "as-authored", matrix: new Matrix4() },
  { name: "z-up→y-up", matrix: new Matrix4().makeRotationX(-Math.PI / 2) },
  { name: "yaw-90", matrix: new Matrix4().makeRotationY(Math.PI / 2) },
  { name: "z-up→y-up+yaw-90", matrix: new Matrix4().makeRotationY(Math.PI / 2).multiply(new Matrix4().makeRotationX(-Math.PI / 2)) },
];

/** One scale for every axis: the geometric mean of the per-axis ratios. Never a different factor per axis. */
export function uniformFactor(ratios: number[]): number {
  const usable = ratios.filter((r) => r > 0 && Number.isFinite(r));
  if (!usable.length) return 1;
  return Math.exp(usable.reduce((sum, r) => sum + Math.log(r), 0) / usable.length);
}

/** The scale on top of a normalised model (`size`) that shows it at `target`, so the 3D model and the numbers on
 * screen are the same: one factor per axis when its shape is within STRETCH_TOLERANCE of the target, or when
 * `stretch` (the customer sized each side on purpose); otherwise one factor for all (the planner's rule: no visible
 * stretching of a model whose shape differs a lot). A target without depth keeps the model's own depth ratio. */
export function fitScale(target: CatalogSize | null | undefined, size: Dimensions, stretch = false): [number, number, number] {
  if (!target) return [1, 1, 1];
  const w = target.width / size.width;
  const h = target.height / size.height;
  const k = uniformFactor([w, h, ...(target.depth ? [target.depth / size.depth] : [])]);
  const d = target.depth ? target.depth / size.depth : k;
  const ratios: [number, number, number] = [w, h, d];
  if (!ratios.every((r) => r > 0 && Number.isFinite(r))) return [1, 1, 1];
  return stretch || Math.max(...ratios) / Math.min(...ratios) <= 1 + STRETCH_TOLERANCE ? ratios : [k, k, k];
}

/**
 * Wrap a loaded model at its real size, Y-up, standing on Y = 0 and centred on X/Z. When the
 * catalogue size matches the model's proportions, one factor makes it that size. When it does not,
 * the same factor is still used (the geometric mean), so the mesh is never stretched, and the
 * difference is reported for review. Orientation is corrected first, as its own step, so scaling
 * never compensates for a rotated model. The result is a fresh hierarchy:
 *
 *   wrapper (identity — the caller positions/rotates this)
 *    └─ fit    (position: centring offset, scale: one factor per axis, world-aligned)
 *        └─ orient (rotation: authored axes → X width, Y up, Z depth)
 *            └─ clone of source (its own node transforms untouched)
 *
 * The source is never modified (cached GLTF scenes stay pristine), so normalising the same source
 * again yields the same result — the database scale can never be applied twice.
 *
 * With `target = null` (size unknown) only orientation and placement are normalised: the model
 * keeps its authored size, read as metres per the glTF spec.
 */
/** `stretch`: the size is set axis by axis (the user turned "Keep proportions" off): the mesh really takes that width,
 * height and depth. Default: one factor on every axis, a mismatch flagged rather than stretched. */
export function normalizeModel(source: Object3D, target: CatalogSize | null, modelId?: string, stretch = false): { object: Group; report: NormalizationReport } {
  const model = source.clone(true); // geometry/materials shared, transforms copied — source untouched
  const orient = new Group();
  orient.name = "orient";
  const fit = new Group();
  fit.name = "fit";
  const wrapper = new Group();
  wrapper.name = "normalized-model";
  orient.add(model);
  fit.add(orient);
  wrapper.add(fit);

  const originalSize = measure(wrapper);
  const orientation = chooseOrientation(model, target);
  orient.quaternion.setFromRotationMatrix(orientation.matrix);
  const orientedSize = measure(wrapper);
  assertFinite(orientedSize);
  // Centimetres saved in the metres field (a 190 cm table stored as 190) are read back before anything is scaled.
  const physical = target ? reconcileCatalogSize(target, orientedSize) : null;

  const { scale, finalSize, distortion, heightError, depthError, warnings } = place(wrapper, fit, orientedSize, physical, stretch);

  let nestedTransforms = 0;
  source.traverse((node) => {
    // node.matrix is stale until updateMatrix(); compose from the live TRS instead.
    if (node !== source && !new Matrix4().compose(node.position, node.quaternion, node.scale).equals(IDENTITY)) nestedTransforms += 1;
  });

  const report: NormalizationReport = {
    modelId,
    originalSize,
    orientedSize,
    orientation: orientation.name,
    target: physical,
    scale,
    finalSize,
    distortion,
    heightError,
    depthError,
    rootTransform: {
      position: source.position.toArray(),
      rotation: [source.rotation.x, source.rotation.y, source.rotation.z],
      scale: source.scale.toArray(),
    },
    nestedTransforms,
    warnings,
    ...(stretch ? { stretch: true } : {}),
  };
  wrapper.userData.normalization = report;
  return { object: wrapper, report };
}

/** Scales `fit` to the catalogue size (one factor on every axis: a catalogue size with different proportions is
 * flagged, not stretched into) and stands the model centred on the floor. */
function place(wrapper: Group, fit: Object3D, orientedSize: Dimensions, target: CatalogSize | null, stretch = false) {
  const perAxis = target
    ? [target.width / orientedSize.width, target.height / orientedSize.height, ...(target.depth ? [target.depth / orientedSize.depth] : [])]
    : [1, 1, 1];
  const k = uniformFactor(perAxis);
  // Stretched: each axis its own factor (no depth given: the uniform one), so the drawn size is exactly the target.
  const scale: [number, number, number] = stretch && target ? [perAxis[0], perAxis[1], perAxis[2] ?? k] : [k, k, k];
  fit.scale.set(...scale);
  fit.position.set(0, 0, 0);
  // Centre on X/Z, bottom on the floor.
  const box = worldBox(wrapper);
  const center = box.getCenter(new Vector3());
  fit.position.set(-center.x, -box.min.y, -center.z);
  const finalSize = measure(wrapper);
  const warnings: string[] = [];
  const distortion = Math.max(...perAxis) / Math.min(...perAxis);
  const heightError = target ? Math.abs(finalSize.height - target.height) / target.height : 0;
  const depthError = target?.depth ? Math.abs(finalSize.depth - target.depth) / target.depth : 0;
  if (target && !stretch && distortion > 1 + STRETCH_TOLERANCE) {
    const listed = [target.width, target.height, target.depth].filter((v): v is number => Boolean(v)).map((v) => Number(v).toFixed(2)).join(" × ");
    warnings.push(`The model's proportions differ from the catalogue size ${listed} m by ${((distortion - 1) * 100).toFixed(0)}%. It was scaled uniformly; review the dimensions.`);
  }
  return { scale, finalSize, distortion, heightError, depthError, warnings };
}

/** Fits a normalized model again as the furniture really is, its movable parts shut (`shut` poses them, `rest` puts
 * them back): a file that shows a door open measures deeper than the furniture, which shrank it to the catalogue
 * depth. The new report, or null when `wrapper` is no normalized model. */
export function refitShut(wrapper: Object3D, shut: () => void, rest: () => void): NormalizationReport | null {
  const report = wrapper.userData.normalization as NormalizationReport | undefined;
  const fit = wrapper.getObjectByName("fit");
  if (!report || !fit || wrapper.name !== "normalized-model") return null;
  shut();
  fit.scale.set(1, 1, 1);
  fit.position.set(0, 0, 0);
  const orientedSize = measure(wrapper);
  const placed = place(wrapper as Group, fit, orientedSize, report.target, Boolean(report.stretch));
  rest();
  wrapper.updateMatrixWorld(true);
  const next: NormalizationReport = { ...report, orientedSize, ...placed };
  wrapper.userData.normalization = next;
  return next;
}

/** Another state of the same product (an open wardrobe) placed with exactly the transform `reference` got from
 * normalizeModel: never fitted to its own box, which open doors make wider and deeper, so it keeps the closed
 * model's scale, orientation and origin and lines up with it (both states are built on the same origin). */
export function alignLike(source: Object3D, reference: Group): Group {
  const refOrient = reference.getObjectByName("orient");
  const refFit = reference.getObjectByName("fit");
  const model = source.clone(true);
  const orient = new Group();
  orient.name = "orient";
  const fit = new Group();
  fit.name = "fit";
  const wrapper = new Group();
  wrapper.name = "normalized-model";
  orient.add(model);
  fit.add(orient);
  wrapper.add(fit);
  if (refOrient) orient.quaternion.copy(refOrient.quaternion);
  if (refFit) {
    fit.scale.copy(refFit.scale);
    fit.position.copy(refFit.position);
  }
  wrapper.userData.normalization = reference.userData.normalization;
  return wrapper;
}

/** World-space axis-aligned size of an object, including all nested transforms. */
export function measure(object: Object3D): Dimensions {
  const size = worldBox(object).getSize(new Vector3());
  return { width: size.x, height: size.y, depth: size.z };
}

export function worldBox(object: Object3D): Box3 {
  object.updateMatrixWorld(true);
  // precise: vertex-level box. The default uses each child's local bounding box, which grows when
  // a nested node is rotated and would shrink the model after scaling.
  return new Box3().setFromObject(object, true);
}

/**
 * glTF is Y-up, but CAD conversions often arrive Z-up, and models are not always authored with
 * their long side on X. Keep the authored orientation unless a 90° re-orientation explains the
 * catalogue proportions clearly better (height is the strongest cue, then width ≥ depth).
 */
function chooseOrientation(model: Object3D, target: CatalogSize | null) {
  const probe = new Group();
  const inner = new Group();
  probe.add(inner);
  inner.add(model.clone(true));
  const score = (matrix: Matrix4) => {
    inner.quaternion.setFromRotationMatrix(matrix);
    const s = measure(probe);
    if (!target) return 0;
    // Log-ratio error per axis, invariant to overall scale (depth only when the catalogue has one).
    const k = target.depth
      ? Math.cbrt((target.width * target.height * target.depth) / Math.max(s.width * s.height * s.depth, 1e-12))
      : Math.sqrt((target.width * target.height) / Math.max(s.width * s.height, 1e-12));
    return (
      Math.abs(Math.log((s.width * k) / target.width)) +
      2 * Math.abs(Math.log((s.height * k) / target.height)) +
      (target.depth ? Math.abs(Math.log((s.depth * k) / target.depth)) : 0)
    );
  };
  if (!target) return ORIENTATIONS[0];
  const authored = score(ORIENTATIONS[0].matrix);
  let best = { ...ORIENTATIONS[0], score: authored };
  for (const o of ORIENTATIONS.slice(1)) {
    const s = score(o.matrix);
    if (s < best.score) best = { ...o, score: s };
  }
  // Only re-orient on clear evidence: a near-cube gives no reliable cue.
  return best.name !== "as-authored" && best.score < authored * 0.5 && authored > 0.25 ? best : ORIENTATIONS[0];
}

const IDENTITY = new Matrix4();

function assertFinite(size: Dimensions) {
  const ok = [size.width, size.height, size.depth].every((v) => Number.isFinite(v) && v > 0);
  if (!ok) throw new Error("Invalid model bounding box: the model has no measurable geometry.");
}

export function sameSize(a: Dimensions, b: Dimensions, tolerance = 5e-4) {
  return Math.abs(a.width - b.width) <= tolerance && Math.abs(a.height - b.height) <= tolerance && Math.abs(a.depth - b.depth) <= tolerance;
}

/** Catalogue dimensions, or null when any is missing (never invent a size). */
export function catalogDimensions(model: { width_m: number | null; height_m: number | null; depth_m: number | null; shape?: string | null; length2_m?: number | null }): CatalogSize | null {
  const { width_m, height_m, depth_m } = model;
  if (!width_m || !height_m || width_m <= 0 || height_m <= 0) return null;
  // L-shaped corner unit: its bounding box is wall-A length × wall-B length; depth_m is the arm depth (needed).
  const l = model.shape === "l_left" || model.shape === "l_right";
  if (l) return Number(model.length2_m) > 0 && Number(depth_m) > 0 ? { width: Number(width_m), height: Number(height_m), depth: Number(model.length2_m) } : null;
  return { width: Number(width_m), height: Number(height_m), ...(Number(depth_m) > 0 ? { depth: Number(depth_m) } : {}) };
}

/** "W × H m", with "× D" when the catalogue has a depth. */
export function sizeLabel(model: { width_m: number | null; height_m: number | null; depth_m?: number | null }): string | null {
  if (!model.width_m || !model.height_m) return null;
  return [model.width_m, model.height_m, model.depth_m].filter((v): v is number => Boolean(v)).map((v) => Number(v).toFixed(2)).join(" × ") + " m";
}
