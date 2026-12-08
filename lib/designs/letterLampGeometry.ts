/** The letter lamp in 3D (browser only), from its settings (letterLamp.ts): no AI generation, rebuilt in a moment when
 * the text changes. Four parts, each its own mesh and named so the editor, the GLB and the vendor's report list them:
 *
 *   Front panel   the letter's outline, the name and decorations cut through it (exact: shape holes, not booleans)
 *   Back panel    the letter's outline, solid
 *   Diffuser      fills the letter between the panels; its faces glow with the lamp's light, its sides are the body
 *   LED light     a thin glowing strip inside the bottom, and a point light for the room (not exported)
 *
 * The letter is drawn by the browser (any script, shaped) and traced, then stretched to the lamp's width and height. */

import { Color, ExtrudeGeometry, Group, Mesh, MeshStandardMaterial, PointLight, type Shape } from "three";
import type { Outline } from "./glyphs";
import { MARGIN, PANEL, placeCutouts, type LetterLamp } from "./letterLamp";
import type { Lighting } from "./text";
import { lightMaterial, textOutlines, toShapes } from "./textGeometry";

const bodyMaterial = (lamp: LetterLamp) =>
  new MeshStandardMaterial({ color: new Color(lamp.body_color), roughness: lamp.body_material === "acrylic" ? 0.15 : 0.7, metalness: 0 });

/** The letter's outlines stretched to width × height, centred at (0, height / 2). */
async function letterShapes(lamp: LetterLamp): Promise<Outline[]> {
  const traced = await textOutlines({ id: "letter", text: lamp.letter, font: lamp.font, style: "raised", orientation: "horizontal", target: "", position: [0, 0, 0], normal: [0, 0, 1], rotation: 0, size: 1, depth: 0.003, spacing: 0, align: "center", finish: "match" });
  if (!traced || !traced.shapes.length) return [];
  const kx = lamp.width / Math.max(1e-6, traced.width), ky = lamp.height / Math.max(1e-6, traced.height);
  const map = (l: Outline["outer"]) => l.map(([x, y]) => [x * kx, y * ky + lamp.height / 2] as [number, number]);
  return traced.shapes.map((s) => ({ outer: map(s.outer), holes: s.holes.map(map) }));
}

async function nameShapes(lamp: LetterLamp): Promise<Outline[]> {
  if (!lamp.name.trim()) return [];
  const traced = await textOutlines({ id: "name", text: lamp.name, font: lamp.font, style: "raised", orientation: lamp.name_orientation, target: "", position: [0, 0, 0], normal: [0, 0, 1], rotation: 0, size: 0.05, depth: 0.003, spacing: 0.05, align: "center", finish: "match" });
  return traced?.shapes ?? [];
}

export type BuiltLamp = { group: Group; dropped: string[]; cuts: number };

/** The lamp, its base on the floor of its own space (y = 0), the front facing +z. */
export async function buildLetterLamp(lamp: LetterLamp, lighting: Lighting): Promise<BuiltLamp | null> {
  const body = await letterShapes(lamp);
  if (!body.length) return null;
  const { cuts, region, dropped } = placeCutouts(body, await nameShapes(lamp), lamp.decorations);
  // Cut-outs become holes of the region they sit in; the letter's own counters (the inside of an "O") stay.
  const front: Shape[] = toShapes(body.map((o, i) => (i === region ? { outer: o.outer, holes: [...o.holes, ...cuts.map((c) => [...c.outer].reverse())] } : o)));
  const solid: Shape[] = toShapes(body);
  const mat = bodyMaterial(lamp);
  const group = new Group();
  group.name = "Letter lamp";
  const part = (name: string, mesh: Mesh) => {
    mesh.name = name;
    mesh.userData.partId = name.toLowerCase().replace(/\s+/g, "_");
    group.add(mesh);
    return mesh;
  };
  const frontPanel = part("Front panel", new Mesh(new ExtrudeGeometry(front, { depth: PANEL, bevelEnabled: false, curveSegments: 2 }), mat));
  frontPanel.position.z = lamp.depth - PANEL;
  part("Back panel", new Mesh(new ExtrudeGeometry(solid, { depth: PANEL, bevelEnabled: false, curveSegments: 2 }), mat));
  // The diffuser's caps (group 0) glow; its sides (group 1) are the lamp's walls, in the body's material.
  const glowColor = lighting.color;
  const glow = lightMaterial("#fff7ea", { color: glowColor, intensity: lighting.intensity }, lighting);
  glow.userData.light = { color: glowColor, intensity: lighting.intensity };
  const diffuser = part("Diffuser", new Mesh(new ExtrudeGeometry(solid, { depth: lamp.depth - 2 * PANEL, bevelEnabled: false, curveSegments: 2 }), [glow, mat]));
  diffuser.position.z = PANEL;
  const strip = lightMaterial("#ffffff", { color: glowColor, intensity: lighting.intensity }, lighting);
  strip.userData.light = { color: glowColor, intensity: lighting.intensity };
  const ledShape = toShapes([{ outer: [[-lamp.width * 0.3, MARGIN], [lamp.width * 0.3, MARGIN], [lamp.width * 0.3, MARGIN + 0.004], [-lamp.width * 0.3, MARGIN + 0.004]], holes: [] }]);
  const led = part("LED light", new Mesh(new ExtrudeGeometry(ledShape, { depth: 0.004, bevelEnabled: false }), strip));
  led.position.z = lamp.depth / 2 - 0.002;
  // The light it casts in the room (previews only: lights are not part of the product's file).
  const bulb = new PointLight(new Color(glowColor), lighting.on ? lighting.intensity * 1.6 : 0, Math.max(lamp.width, lamp.height) * 6, 2);
  bulb.position.set(0, lamp.height / 2, lamp.depth + 0.02);
  bulb.userData.previewOnly = true;
  group.add(bulb);
  return { group, dropped, cuts: cuts.length };
}
