"use client";

/** drei's <OrbitControls>, on three's own OrbitControls instead of three-stdlib's. three's follows the fingers on a
 * touch screen: a pinch zooms towards the point between the two fingers (zoomToCursor, on by default here) and two
 * fingers pan reliably; three-stdlib's pinch zooms towards a stale mouse point. Same props as drei's (a subset). */

import { forwardRef, useEffect, useMemo } from "react";
import { useFrame, useThree, type ThreeElement } from "@react-three/fiber";
import { OrbitControls as Impl } from "three/examples/jsm/controls/OrbitControls.js";

type Props = Omit<ThreeElement<typeof Impl>, "args" | "object"> & {
  makeDefault?: boolean;
  onChange?: (event?: { target: Impl }) => void;
  onStart?: (event?: { target: Impl }) => void;
  onEnd?: (event?: { target: Impl }) => void;
};

export const OrbitControls = forwardRef<Impl, Props>(function OrbitControls(
  { makeDefault, onChange, onStart, onEnd, enableDamping = true, zoomToCursor = true, ...props },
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

  return <primitive ref={ref} object={controls} enableDamping={enableDamping} zoomToCursor={zoomToCursor} {...props} />;
});
