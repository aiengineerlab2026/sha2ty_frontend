"use client";

/** The selected text's handles, in the 3D view: drag the text to move it over the surfaces (onto another part too),
 * drag the round corner handle or turn the wheel over it to resize, drag the amber top handle to turn it. While dragging only the built letters move (no
 * rebuild); the change is saved once, on release, as one undo step. The view does not turn while a handle is held. */

import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { BufferAttribute, BufferGeometry, type Group, Line, LineBasicMaterial, LineDashedMaterial, Matrix3, Mesh, Plane, Raycaster, Vector2, Vector3 } from "three";
import { isTextNode, poseGroup, textCorners } from "@/lib/designs/textGeometry";
import { TEXT_LIMITS, type TextElement } from "@/lib/designs/text";

type Part = { id: string; mesh: Mesh };
type Controls = { enabled: boolean; enableZoom: boolean } | null;

export function TextHandles({ text, parts, findGroup, onCommit, tone = null, onClick }: {
  text: TextElement;
  parts: Part[];
  /** The built letters (none for an incision cut into the part: only the outline moves then). */
  findGroup: () => Group | null;
  onCommit: (patch: Partial<TextElement>) => void;
  /** Highlighted: the frame is dotted, a little clear of the letters, in this colour (the letters' own). */
  tone?: string | null;
  /** A click on the text (pressed and released without moving it). */
  onClick?: () => void;
}) {
  const { camera, gl } = useThree();
  const get = useThree((state) => state.get);
  // The view's orbit controls (makeDefault): off while a handle is held, no zoom while the pointer is on the text.
  const controls = () => get().controls as unknown as Controls;
  const setControls = (patch: Partial<NonNullable<Controls>>) => {
    const c = controls();
    if (c) Object.assign(c, patch);
  };
  const part = parts.find((p) => p.id === text.target)?.mesh ?? null;
  const frame = useMemo(() => {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(12), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    return g;
  }, []);
  const outline = useMemo(() => {
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(new Float32Array(15), 3));
    const l = new Line(g, new LineBasicMaterial({ color: "#f2a33a", depthTest: false }));
    l.renderOrder = 10;
    return l;
  }, []);
  // The highlighted frame: the same corners, dotted.
  const dotted = useMemo(() => {
    const l = new Line(outline.geometry, new LineDashedMaterial({ depthTest: false }));
    l.renderOrder = 10;
    l.frustumCulled = false; // its corners move every frame
    return l;
  }, [outline]);
  const handle = useRef<Mesh>(null);
  const turner = useRef<Mesh>(null);
  // The drag under way: the element as it will be saved, and how the drag started.
  const drag = useRef<{ kind: "move" | "size" | "turn"; draft: TextElement; size0: number; dist0: number; plane: Plane; axis: Vector3; angle0: number } | null>(null);
  const draft = () => drag.current?.draft ?? text;

  const scaleOf = (mesh: Mesh) => (mesh.updateWorldMatrix(true, false), mesh.getWorldScale(new Vector3()));
  // The text's size on the part: as measured, else from the built letters, else a guess from its length.
  const dims = () => {
    const built = findGroup()?.userData.textSize as { width: number; height: number } | undefined;
    return { width: text.width ?? built?.width ?? text.size * text.text.length * 0.6, height: text.height ?? built?.height ?? text.size };
  };

  // The outline and the handle follow the (dragged) text every frame.
  useFrame(() => {
    if (!part) return;
    const e = draft();
    const k = e.size / text.size;
    const { width, height } = dims();
    const corners = textCorners(e, width * k, height * k, scaleOf(part)).map((c) => c.applyMatrix4(part.matrixWorld));
    const n = new Vector3(...e.normal).applyMatrix3(new Matrix3().getNormalMatrix(part.matrixWorld)).normalize().multiplyScalar(0.002);
    // Highlighted: the frame stands a little clear of the letters.
    const pad = tone ? height * k * 0.25 : 0;
    const u = corners[1].clone().sub(corners[0]).normalize().multiplyScalar(pad);
    const v = corners[3].clone().sub(corners[0]).normalize().multiplyScalar(pad);
    const lifted = corners.map((c, i) => c.clone().add(n).addScaledVector(u, i === 0 || i === 3 ? -1 : 1).addScaledVector(v, i < 2 ? -1 : 1));
    const f = frame.getAttribute("position") as BufferAttribute;
    lifted.forEach((c, i) => f.setXYZ(i, c.x, c.y, c.z));
    f.needsUpdate = true;
    frame.computeBoundingSphere();
    const l = outline.geometry.getAttribute("position") as BufferAttribute;
    [...lifted, lifted[0]].forEach((c, i) => l.setXYZ(i, c.x, c.y, c.z));
    l.needsUpdate = true;
    if (tone) {
      const dash = Math.max(0.0015, height * k * 0.1);
      (dotted.material as LineDashedMaterial).setValues({ color: tone, dashSize: dash, gapSize: dash });
      dotted.computeLineDistances();
    }
    handle.current?.position.copy(lifted[2]);
    const r = Math.max(0.006, Math.min(0.02, height * k * 0.18));
    if (handle.current) handle.current.scale.setScalar(r);
    // The turn handle: above the middle of the top edge.
    if (turner.current) {
      const top = lifted[2].clone().add(lifted[3]).multiplyScalar(0.5);
      const up = top.clone().sub(lifted[0].clone().add(lifted[1]).multiplyScalar(0.5)).normalize();
      turner.current.position.copy(top.add(up.multiplyScalar(r * 3)));
      turner.current.scale.setScalar(r);
    }
  });

  // Window-wide pointer moves while a handle is held (the pointer may leave the text).
  useEffect(() => {
    const ray = new Raycaster();
    const at = (ev: PointerEvent) => {
      const r = gl.domElement.getBoundingClientRect();
      ray.setFromCamera(new Vector2(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1), camera);
      return ray;
    };
    const move = (ev: PointerEvent) => {
      const d = drag.current;
      if (!d || !part) return;
      const r = at(ev);
      if (d.kind === "move") {
        // The nearest part surface under the pointer (never a text): the text follows it, onto another part too.
        // Removed and hidden parts are not visible: never a place for text.
        const hit = r.intersectObjects(parts.map((p) => p.mesh), false).find((h) => h.object.visible && !isTextNode(h.object) && h.face);
        if (!hit) return;
        const onto = parts.find((p) => p.mesh === hit.object)!;
        const local = onto.mesh.worldToLocal(hit.point.clone());
        const n = hit.face!.normal.clone().normalize();
        d.draft = { ...d.draft, target: onto.id, position: [local.x, local.y, local.z], normal: [n.x, n.y, n.z] };
        // The preview: the built letters moved, in their own part's space.
        const group = findGroup();
        if (group && part) {
          const inOwn = part.worldToLocal(hit.point.clone());
          const worldN = n.clone().applyMatrix3(new Matrix3().getNormalMatrix(onto.mesh.matrixWorld)).normalize();
          const ownN = worldN.applyMatrix3(new Matrix3().getNormalMatrix(part.matrixWorld).invert()).normalize();
          poseGroup(group, { position: [inOwn.x, inOwn.y, inOwn.z], normal: [ownN.x, ownN.y, ownN.z], rotation: d.draft.rotation });
        }
      } else if (d.kind === "turn") {
        // The angle of the pointer around the centre, on the surface, from where the drag began.
        const p = r.ray.intersectPlane(d.plane, new Vector3());
        if (!p) return;
        const centre = new Vector3(...text.position).applyMatrix4(part.matrixWorld);
        const n = d.plane.normal;
        const a = (v: Vector3) => { const x = d.axis.clone(); const y = n.clone().cross(x); const w = v.clone().sub(centre); return Math.atan2(w.dot(y), w.dot(x)); };
        let deg = text.rotation + ((a(p) - d.angle0) * 180) / Math.PI;
        deg = ((Math.round(deg) % 360) + 360) % 360;
        for (const snap of [0, 90, 180, 270, 360]) if (Math.abs(deg - snap) < 4) deg = snap % 360; // square to the edges
        d.draft = { ...d.draft, rotation: deg };
        const group = findGroup();
        if (group) poseGroup(group, { position: text.position, normal: text.normal, rotation: deg });
      } else {
        const p = r.ray.intersectPlane(d.plane, new Vector3());
        if (!p) return;
        const centre = new Vector3(...text.position).applyMatrix4(part.matrixWorld);
        const size = Math.min(TEXT_LIMITS.size[1], Math.max(TEXT_LIMITS.size[0], d.size0 * (p.distanceTo(centre) / Math.max(1e-6, d.dist0))));
        d.draft = { ...d.draft, size };
        const group = findGroup();
        if (group) group.scale.setScalar(1).divide(scaleOf(part)).multiplyScalar(size / text.size);
      }
    };
    const up = () => {
      const d = drag.current;
      if (!d) return;
      drag.current = null;
      setControls({ enabled: true });
      const { target, position, normal, size } = d.draft;
      const moved = target !== text.target || position.some((v, i) => Math.abs(v - text.position[i]) > 1e-6);
      if (d.kind === "move" && moved) onCommit({ target, position, normal, width: undefined, placement: undefined });
      if (d.kind === "move" && !moved) onClick?.();
      if (d.kind === "turn" && d.draft.rotation !== text.rotation) onCommit({ rotation: d.draft.rotation, width: undefined, height: undefined, placement: undefined });
      if (d.kind === "size" && Math.abs(size - text.size) > 1e-5) onCommit({ size, width: undefined, height: undefined, placement: undefined });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- setControls reads the store when called
  }, [camera, gl, part, parts, findGroup, text, onCommit, onClick]);

  if (!part) return null;
  const begin = (kind: "move" | "size" | "turn", ev: ThreeEvent<PointerEvent>) => {
    ev.stopPropagation();
    const centre = new Vector3(...text.position).applyMatrix4(part.matrixWorld);
    const worldN = new Vector3(...text.normal).applyMatrix3(new Matrix3().getNormalMatrix(part.matrixWorld)).normalize();
    // Any fixed direction on the surface measures the turn.
    const axis = (Math.abs(worldN.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0)).projectOnPlane(worldN).normalize();
    const w = ev.point.clone().sub(centre);
    const angle0 = Math.atan2(w.dot(worldN.clone().cross(axis)), w.dot(axis));
    drag.current = { kind, draft: { ...text }, size0: text.size, dist0: ev.point.distanceTo(centre), plane: new Plane().setFromNormalAndCoplanarPoint(worldN, centre), axis, angle0 };
    setControls({ enabled: false });
  };
  // The wheel over the text resizes it (the view's zoom is off while the pointer is on it).
  const wheel = (ev: ThreeEvent<WheelEvent>) => {
    ev.stopPropagation();
    const size = Math.min(TEXT_LIMITS.size[1], Math.max(TEXT_LIMITS.size[0], text.size * (ev.deltaY < 0 ? 1.06 : 1 / 1.06)));
    onCommit({ size, width: undefined, height: undefined, placement: undefined });
  };
  return (
    <group>
      <mesh geometry={frame} onPointerDown={(ev) => begin("move", ev)} onWheel={wheel}
        onPointerOver={() => { setControls({ enableZoom: false }); document.body.style.cursor = "move"; }}
        onPointerOut={() => { setControls({ enableZoom: true }); document.body.style.cursor = ""; }}>
        <meshBasicMaterial transparent opacity={0.06} color="#f2a33a" depthTest={false} />
      </mesh>
      <primitive object={outline} visible={!tone} />
      <primitive object={dotted} visible={Boolean(tone)} />
      <mesh ref={handle} onPointerDown={(ev) => begin("size", ev)}
        onPointerOver={() => (document.body.style.cursor = "nwse-resize")} onPointerOut={() => (document.body.style.cursor = "")}>
        <sphereGeometry args={[1, 16, 12]} />
        <meshBasicMaterial color="#0f1b2d" depthTest={false} />
      </mesh>
      <mesh ref={turner} onPointerDown={(ev) => begin("turn", ev)}
        onPointerOver={() => (document.body.style.cursor = "grab")} onPointerOut={() => (document.body.style.cursor = "")}>
        <sphereGeometry args={[1, 16, 12]} />
        <meshBasicMaterial color="#f2a33a" depthTest={false} />
      </mesh>
    </group>
  );
}

