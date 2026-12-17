"use client";

/** drei's <OrbitControls>, on three's own OrbitControls instead of three-stdlib's: a pinch zooms towards the point
 * between the two fingers (zoomToCursor, on by default here); three-stdlib's zooms towards a stale mouse point.
 * Touch by default: one finger pans, two fingers turn and pinch to zoom. Collection and model viewers pass
 * `TURN_AND_PINCH`: one finger turns, two fingers (including two hands far apart) pinch-zoom at the point between them
 * and the view follows that point. Tablets on the default map: two fingers pan together or turn the view by twisting,
 * a pinch does nothing, and zoom buttons over the view do it instead (`zoomButtons`). Damping 0.08 (three's 0.05 drifts
 * long). Mouse buttons stay three's (left turns, right pans, wheel zooms). Same props as drei's (a subset). */

import { forwardRef, useEffect, useMemo, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { useFrame, useThree, type ThreeElement } from "@react-three/fiber";
import { TOUCH, type Vector3 } from "three";
import { OrbitControls as Impl } from "three/examples/jsm/controls/OrbitControls.js";
import { useT } from "@/lib/i18n";
import { moveTwoFingers, SLOP, twoFingers, type Finger, type TwoFingers } from "@/lib/plan/twoFingers";
import { isTablet, useTablet } from "./tablet";
import { ViewOverlay } from "./ViewOverlay";

const FINGERS = { ONE: TOUCH.PAN, TWO: TOUCH.DOLLY_ROTATE };
/** The mobile app's viewers, phones and tablets: one finger only turns, two only zoom, at the point between them, which
 * stays under the fingers as they move (`touches={TURN_AND_PINCH}`). */
export const TURN_AND_PINCH = { ONE: TOUCH.ROTATE, TWO: TOUCH.DOLLY_PAN };
/** Two fingers turn this much slower than three's default (a full turn per screen height is twitchy on a tablet). */
const TOUCH_TURN = 0.6;
/** Two fingers zoom once their spread changes by this much (8%), but never more than 24 px so two hands far apart still pinch. */
const PINCH = 0.08;
const PINCH_PX = 24;

type Pointer = { pageX: number; pageY: number; pointerId: number };
/** three's touch handlers (underscored, not in its types). */
type Touch = {
  _handleTouchStartDolly(e: Pointer): void;
  _handleTouchMoveDolly(e: Pointer): void;
  _handleTouchMoveRotate(e: Pointer): void;
  _handleTouchMovePan(e: Pointer): void;
  _handleTouchStartPan(e: Pointer): void;
  _handleTouchStartDollyRotate(e: Pointer): void;
  _handleTouchMoveDollyRotate(e: Pointer): void;
  _removePointer(e: Pointer): void;
  _onTouchStart(e: Pointer): void;
  _pan(x: number, y: number): void;
  _panOffset: Vector3;
  _updateZoomParameters(x: number, y: number): void;
  _rotateLeft(angle: number): void;
  _pointers: number[];
  _pointerPositions: Record<number, Finger>;
  _panStart: { x: number; y: number; set(x: number, y: number): void };
  _getSecondPointerPosition(e: Pointer): { x: number; y: number };
  _dollyStart: { y: number; set(x: number, y: number): void };
};
const base = Impl.prototype as unknown as Touch;

/** three's controls with a gentler two-finger turn and a pinch dead zone; on tablets, with pan and twist for two fingers. */
class Controls extends Impl {
  private spreadFrom = 0;
  private pinching = false;
  private two: TwoFingers | null = null; // tablets: the two-finger gesture going on
  private frame = 0;
  private left = false; // tablets: the one finger still down after a two-finger gesture
  private get own() { return this as unknown as Touch; }
  private pair(): [Finger, Finger] {
    const { _pointers: ids, _pointerPositions: at } = this.own;
    return [at[ids[0]], at[ids[1]]];
  }
  _handleTouchStartDollyRotate(e: Pointer) {
    this.two = isTablet() ? twoFingers(...this.pair()) : null;
    if (!this.two) base._handleTouchStartDollyRotate.call(this, e);
  }
  _handleTouchMoveDollyRotate(e: Pointer) {
    if (!this.two) return base._handleTouchMoveDollyRotate.call(this, e);
    // Once a frame, with both fingers' newest places: the browser reports them one by one, and half a drag looks like a twist.
    this.frame ||= requestAnimationFrame(() => {
      this.frame = 0;
      if (!this.two || !this.enabled || this.own._pointers.length !== 2) return;
      const step = moveTwoFingers(this.two, ...this.pair());
      if (this.enablePan && (step.x || step.y)) this.own._pan(step.x * this.panSpeed, step.y * this.panSpeed);
      if (this.enableRotate && step.turn) this.own._rotateLeft(-step.turn * this.rotateSpeed); // the model follows the fingers
      this.update(); // the damping eases both in and out
    });
  }
  _handleTouchMovePan(e: Pointer) {
    if (this.left) {
      // Fingers never lift together: the last one pans only once it clearly moves, and from there.
      const from = this.own._panStart;
      if (Math.hypot(e.pageX - from.x, e.pageY - from.y) < SLOP) return;
      from.set(e.pageX, e.pageY);
      this.left = false;
    }
    base._handleTouchMovePan.call(this, e);
  }
  _removePointer(e: Pointer) {
    const { _pointers: ids, _pointerPositions: at } = this.own;
    const before = ids.length;
    base._removePointer.call(this, e);
    if (!isTablet()) return;
    this.two = null;
    this.left = ids.length === 1;
    // A third finger (or a palm) lifted: the two still down go on from where they are (three would drop them).
    if (before === 3 && ids.length === 2) this.own._onTouchStart({ pointerId: ids[0], pageX: at[ids[0]].x, pageY: at[ids[0]].y });
  }
  dispose() {
    cancelAnimationFrame(this.frame);
    super.dispose();
  }
  _handleTouchStartDolly(e: Pointer) {
    base._handleTouchStartDolly.call(this, e);
    this.spreadFrom = (this as unknown as Touch)._dollyStart.y;
    this.pinching = false;
  }
  _handleTouchMoveDolly(e: Pointer) {
    if (!this.pinching) {
      const other = (this as unknown as Touch)._getSecondPointerPosition(e);
      const spread = Math.hypot(e.pageX - other.x, e.pageY - other.y);
      if (!this.spreadFrom || Math.abs(spread - this.spreadFrom) < Math.min(this.spreadFrom * PINCH, PINCH_PX)) return;
      this.pinching = true;
      (this as unknown as Touch)._dollyStart.set(0, spread); // zoom from here on, no jump by the dead zone
      return;
    }
    base._handleTouchMoveDolly.call(this, e);
    // three reads the middle of the fingers in page coordinates: on a scrolled page it zoomed somewhere else.
    const other = this.own._getSecondPointerPosition(e);
    this.own._updateZoomParameters((e.pageX + other.x) / 2 - window.scrollX, (e.pageY + other.y) / 2 - window.scrollY);
  }
  /** TURN_AND_PINCH: nothing moves before the fingers pinch; from then on the view also follows their middle. */
  _handleTouchMoveDollyPan(e: Pointer) {
    const was = this.pinching;
    if (this.enableZoom) this._handleTouchMoveDolly(e);
    if (!this.pinching || !this.enablePan) return;
    if (!was) return this.own._handleTouchStartPan(e); // from here on, no jump
    base._handleTouchMovePan.call(this, e);
    // At once, not eased in: the point zoomed at stays between the fingers.
    const { _panOffset: by } = this.own;
    this.target.add(by);
    this.object.position.add(by);
    by.set(0, 0, 0);
  }
  _handleTouchMoveRotate(e: Pointer) {
    const speed = this.rotateSpeed;
    // One finger (TURN_AND_PINCH) keeps full speed; two-finger twist on the default map stays gentle.
    if (this.own._pointers.length > 1) this.rotateSpeed = speed * TOUCH_TURN;
    base._handleTouchMoveRotate.call(this, e);
    this.rotateSpeed = speed;
  }
}

/** Fingers on the screen now, and whether this gesture has had two or more (window capture: seen before any canvas). */
const fingers = new Set<number>();
let several = false;
let pressed = { x: 0, y: 0 }; // where the last press began
if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", (e) => {
    pressed = { x: e.clientX, y: e.clientY };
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
  // A long press with several fingers down opens no part's menu.
  window.addEventListener("contextmenu", (e) => {
    if (fingers.size < 2 || !(e.target instanceof HTMLCanvasElement)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);
  // iPad Safari: a pinch on the 3D view never zooms the page (touch-action: none, which three sets, covers the rest).
  window.addEventListener("gesturestart", (e) => { if (e.target instanceof HTMLCanvasElement) e.preventDefault(); });
}
/** Two or more fingers are down: a second finger landing on a piece is part of a pinch, not a press on the piece. */
export const multiTouch = () => fingers.size > 1;
/** This click ended a drag of the view (over 4 px): it picks and deselects nothing. */
export const dragged = (e: MouseEvent) => Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) > 4;

/** The tablet gestures' hint goes for good (until the page is loaded again) after the first touch on a 3D view. */
let hinted = false;

type Props = Omit<ThreeElement<typeof Impl>, "args" | "object"> & {
  makeDefault?: boolean;
  /** Zoom buttons over the view. A place (classes): there, on every device. Default: at the side, on tablets, where a pinch
   * does not zoom. `false`: the page has its own. */
  zoomButtons?: string | boolean;
  onChange?: (event?: { target: Impl }) => void;
  onStart?: (event?: { target: Impl }) => void;
  onEnd?: (event?: { target: Impl }) => void;
};

export const OrbitControls = forwardRef<Controls, Props>(function OrbitControls(
  { makeDefault, zoomButtons = true, onChange, onStart, onEnd, enableDamping = true, dampingFactor = 0.08, zoomToCursor = true, touches = FINGERS, ...props },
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

  const t = useT();
  const tablet = useTablet();
  const over = tablet || typeof zoomButtons === "string";
  const [hint, setHint] = useState(!hinted);
  const overlay = useRef<Root | null>(null);
  useEffect(() => {
    if (!over) return;
    const host = document.createElement("div");
    element.append(host);
    const root = (overlay.current = createRoot(host));
    const start = () => { hinted = true; setHint(false); };
    controls.addEventListener("start", start);
    return () => {
      controls.removeEventListener("start", start);
      overlay.current = null;
      host.remove();
      setTimeout(() => root.unmount()); // not while React is still rendering
    };
  }, [over, controls, element]);
  useEffect(() => {
    overlay.current?.render(<ViewOverlay t={t} hint={tablet && hint && touches === FINGERS} at={zoomButtons} onZoom={(closer) => (closer ? controls.dollyOut(1.25) : controls.dollyIn(1.25))} />);
  }, [over, tablet, controls, element, t, hint, zoomButtons, touches]);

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
