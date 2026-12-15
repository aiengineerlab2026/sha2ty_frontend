"use client";

import { useSyncExternalStore } from "react";

/** A tablet: fingers are its main pointer and its short side is 600 px or more (iPads, Android tablets). Phones, desktops and
 * laptops with a touch screen are not. */
export const isTablet = () => typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) >= 600;

const never = () => () => undefined;
/** isTablet for rendering (false on the server). */
export const useTablet = () => useSyncExternalStore(never, isTablet, () => false);
