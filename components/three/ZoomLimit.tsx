"use client";

import { useRef, type ReactNode, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { Box3, Sphere, type Group, type Object3D, type PerspectiveCamera } from "three";

type Orbit = { maxDistance: number };

/** Caps how far the default orbit camera zooms out: `factor` times the distance that just fits what it shows (its
 * children, or `of`), so a model never shrinks to a speck. Re-measured twice a second, as models load and change.
 * Put it inside the Canvas with an OrbitControls `makeDefault`. */
// ponytail: measures twice a second; an event from Bounds would be exact, but this needs no wiring per viewer.
export function ZoomLimit({ children, of, factor = 1.2 }: { children?: ReactNode; of?: RefObject<Object3D | null>; factor?: number }) {
  const own = useRef<Group>(null);
  const measured = useRef(-1);
  useFrame((state) => {
    const target = of?.current ?? own.current;
    const controls = state.controls as unknown as Orbit | null;
    if (!controls || !target || state.clock.elapsedTime - measured.current < 0.5) return;
    measured.current = state.clock.elapsedTime;
    const box = new Box3().setFromObject(target);
    if (box.isEmpty()) return;
    const radius = box.getBoundingSphere(new Sphere()).radius;
    controls.maxDistance = zoomLimitDistance(radius, (state.camera as PerspectiveCamera).fov ?? 50, factor);
  });
  return of ? null : <group ref={own}>{children}</group>;
}

/** The farthest the camera may be: `factor` times the distance at which a sphere of `radius` just fills the view. */
export function zoomLimitDistance(radius: number, fovDeg: number, factor = 1.2) {
  return Math.max((radius / Math.sin((fovDeg * Math.PI) / 360)) * factor, 1);
}
