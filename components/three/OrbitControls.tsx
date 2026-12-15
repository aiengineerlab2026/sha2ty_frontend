"use client";

/** drei's <OrbitControls>, on three's own OrbitControls instead of three-stdlib's: a pinch zooms towards the point
 * between the two fingers (zoomToCursor, on by default here); three-stdlib's zooms towards a stale mouse point.
 * Touch by default: one finger pans, two fingers turn and pinch to zoom. Mouse buttons stay three's (left turns,
 * right pans, wheel zooms). Same props as drei's (a subset). */

import { forwardRef, useEffect, useMemo } from "react";
import { useFrame, useThree, type ThreeElement } from "@react-three/fiber";
import { TOUCH } from "three";
import { OrbitControls as Impl } from "three/examples/jsm/controls/OrbitControls.js";

const FINGERS = { ONE: TOUCH.PAN, TWO: TOUCH.DOLLY_ROTATE };

/** Fingers on the screen now, and whether this gesture has had two or more (window capture: seen before any canvas). */
const fingers = new Set<number>();
let several = false;
if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "touch") return;
    if (!fingers.size) several = false;
    fingers.add(e.pointerId);
    if (fingers.size > 1) several = true;
  }, true);
  const lift = (e: PointerEvent) => fingers.delete(e.pointerId);
  window.addEventListener("pointerup", lift, true);
  window.addEventListener("pointercancel", lift, true);
  // A pinch or two-finger turn is not a tap: a click the browser sends after it never picks a part.
  window.addEventListener("click", (e) => {
    if (!several || !(e.target instanceof HTMLCanvasElement)) return;
    several = false;
    e.stopImmediatePropagation();
  }, true);
  // iPad Safari: a pinch on the 3D view never zooms the page (touch-action: none, which three sets, covers the rest).
  window.addEventListener("gesturestart", (e) => { if (e.target instanceof HTMLCanvasElement) e.preventDefault(); });
}
/** Two or more fingers are down: a second finger landing on a piece is part of a pinch, not a press on the piece. */
export const multiTouch = () => fingers.size > 1;

type Props = Omit<ThreeElement<typeof Impl>, "args" | "object"> & {
  makeDefault?: boolean;
  onChange?: (event?: { target: Impl }) => void;
  onStart?: (event?: { target: Impl }) => void;
  onEnd?: (event?: { target: Impl }) => void;
};

export const OrbitControls = forwardRef<Impl, Props>(function OrbitControls(
  { makeDefault, onChange, onStart, onEnd, enableDamping = true, zoomToCursor = true, touches = FINGERS, ...props },
  ref,
) {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const events = useThree((s) => s.events);
  const invalidate = useThree((s) => s.invalidate);
  const set = useThree((s) => s.set);
  const get = useThree((s) => s.get);
  const element = (events.connected as HTMLElement | undefined) ?? gl.domElement;
  const controls = useMemo(() => new Impl(camera), [camera]);

  useFrame(() => {
    if (controls.enabled) controls.update();
  }, -1);
  useEffect(() => {
    controls.connect(element);
    return () => controls.dispose();
  }, [controls, element]);
  useEffect(() => {
    const change = (e: { target: Impl }) => { invalidate(); onChange?.(e); };
    const start = (e: { target: Impl }) => onStart?.(e);
    const end = (e: { target: Impl }) => onEnd?.(e);
    controls.addEventListener("change", change);
    controls.addEventListener("start", start);
    controls.addEventListener("end", end);
    return () => {
      controls.removeEventListener("change", change);
      controls.removeEventListener("start", start);
      controls.removeEventListener("end", end);
    };
  }, [controls, invalidate, onChange, onStart, onEnd]);
  useEffect(() => {
    if (!makeDefault) return;
    const old = get().controls;
    set({ controls });
    return () => set({ controls: old });
  }, [makeDefault, controls, get, set]);

  return <primitive ref={ref} object={controls} enableDamping={enableDamping} zoomToCursor={zoomToCursor} touches={touches} {...props} />;
});
