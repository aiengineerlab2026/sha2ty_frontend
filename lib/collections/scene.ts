/** The furniture of a room scene (PlanSnapshot items), pure. Conventions (requirements.md §5): metres, Y up, every
 * instance stands on its bottom-centre at (x, y, z), turned rotation_y degrees counter-clockwise seen from above. */

export type SceneItem = {
  instanceId: string;
  modelId: string;
  title?: string;
  glbUrl: string;
  width_m: number;
  height_m: number;
  depth_m: number;
  x: number;
  y?: number;
  z: number;
  rotation_y: number;
  mount?: "floor" | "wall" | "ceiling";
  support_id?: string | null;
  /** Sized axis by axis (Keep proportions off in the planner). */
  stretch?: boolean;
};

/** The room's footprint of the furniture: the box (on the floor) around every piece, turned as it stands. */
export function footprint(items: SceneItem[]): { minX: number; maxX: number; minZ: number; maxZ: number; cx: number; cz: number; width: number; depth: number } | null {
  if (!items.length) return null;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const it of items) {
    const a = (it.rotation_y * Math.PI) / 180;
    const hx = (Math.abs(Math.cos(a)) * it.width_m + Math.abs(Math.sin(a)) * it.depth_m) / 2;
    const hz = (Math.abs(Math.sin(a)) * it.width_m + Math.abs(Math.cos(a)) * it.depth_m) / 2;
    minX = Math.min(minX, it.x - hx); maxX = Math.max(maxX, it.x + hx);
    minZ = Math.min(minZ, it.z - hz); maxZ = Math.max(maxZ, it.z + hz);
  }
  return { minX, maxX, minZ, maxZ, cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2, width: maxX - minX, depth: maxZ - minZ };
}

/** Each piece relative to the furniture's centre on the floor (what AR places around its one room point):
 * [x, y, z, rotation_y]. Relative distances and turns are exactly the saved ones. */
export function centred(items: SceneItem[]): Record<string, [number, number, number, number]> {
  const f = footprint(items);
  const out: Record<string, [number, number, number, number]> = {};
  for (const it of items) out[it.instanceId] = [it.x - (f?.cx ?? 0), it.y ?? 0, it.z - (f?.cz ?? 0), it.rotation_y];
  return out;
}

/** Back from AR: pieces moved around the room point (centred) to room coordinates, keeping the original centre, so
 * a group move (aligning with the real room) never changes the saved layout. */
export function uncentred(items: SceneItem[], local: Record<string, [number, number, number, number]>): SceneItem[] {
  const f = footprint(items);
  return items.map((it) => {
    const l = local[it.instanceId];
    return l ? { ...it, x: l[0] + (f?.cx ?? 0), y: l[1], z: l[2] + (f?.cz ?? 0), rotation_y: ((l[3] % 360) + 360) % 360 } : it;
  });
}
