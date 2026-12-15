"use client";

/** drei's <OrbitControls>, on three's own OrbitControls instead of three-stdlib's: a pinch zooms towards the point
 * between the two fingers (zoomToCursor, on by default here); three-stdlib's zooms towards a stale mouse point.
 * Touch by default: one finger pans, two fingers turn and pinch to zoom; damping 0.08 (three's 0.05 drifts long). Mouse buttons stay three's (left turns,
 * right pans, wheel zooms). Same props as drei's (a subset). */

import { forwardRef, useEffect, useMemo } from "react";
import { useFrame, useThree, type ThreeElement } from "@react-three/fiber";
import { TOUCH } from "three";
import { OrbitControls as Impl } from "three/examples/jsm/controls/OrbitControls.js";

const FINGERS = { ONE: TOUCH.PAN, TWO: TOUCH.DOLLY_ROTATE };
/** Two fingers turn this much slower than three's default (a full turn per screen height is twitchy on a tablet). */
const TOUCH_TURN = 0.6;
/** Two fingers zoom only once their spread changes by this much (8%): turning with two fingers never zooms by accident. */
const PINCH = 0.08;

type Pointer = { pageX: number; pageY: number; pointerId: number };
/** three's touch handlers (underscored, not in its types). */
type Touch = {
  _handleTouchStartDolly(e: Pointer): void;
  _handleTouchMoveDolly(e: Pointer): void;
  _handleTouchMoveRotate(e: Pointer): void;
  _getSecondPointerPosition(e: Pointer): { x: number; y: number };
  _dollyStart: { y: number; set(x: number, y: number): void };
};
const base = Impl.prototype as unknown as Touch;

/** three's controls with a gentler two-finger turn and a pinch dead zone. */
class Controls extends Impl {
  private spreadFrom = 0;
  private pinching = false;
  _handleTouchStartDolly(e: Pointer) {
    base._handleTouchStartDolly.call(this, e);
    this.spreadFrom = (this as unknown as Touch)._dollyStart.y;
    this.pinching = false;
  }
  _handleTouchMoveDolly(e: Pointer) {
    if (!this.pinching) {
      const other = (this as unknown as Touch)._getSecondPointerPosition(e);
      const spread = Math.hypot(e.pageX - other.x, e.pageY - other.y);
      if (!this.spreadFrom || Math.abs(spread / this.spreadFrom - 1) < PINCH) return;
      this.pinching = true;
      (this as unknown as Touch)._dollyStart.set(0, spread); // zoom from here on, no jump by the dead zone
      return;
    }
    base._handleTouchMoveDolly.call(this, e);
  }
  _handleTouchMoveRotate(e: Pointer) {
    const speed = this.rotateSpeed;
    this.rotateSpeed = speed * TOUCH_TURN;
    base._handleTouchMoveRotate.call(this, e);
    this.rotateSpeed = speed;
  }
}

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

export const OrbitControls = forwardRef<Controls, Props>(function OrbitControls(
  { makeDefault, onChange, onStart, onEnd, enableDamping = true, dampingFactor = 0.08, zoomToCursor = true, touches = FINGERS, ...props },
  ref,
) {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const events = useThree((s) => s.events);
  const invalidate = useThree((s) => s.invalidate);
  const set = useThree((s) => s.set);
  const get = useThree((s) => s.get);
  const element = (events.connected as HTMLElement | undefined) ?? gl.domElement;
  const controls = useMemo(() => new Controls(camera), [camera]);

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

  return <primitive ref={ref} object={controls} enableDamping={enableDamping} dampingFactor={dampingFactor} zoomToCursor={zoomToCursor} touches={touches} {...props} />;
});
