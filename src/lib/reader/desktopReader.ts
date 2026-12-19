import { useEffect, useState } from "react";

/**
 * Desktop/laptop-only reader rules. Everything here applies from 1024px of
 * window width; phones and tablets keep their own code paths untouched.
 */
export const DESKTOP_READER_MIN_WIDTH = 1024;

export function isDesktopReader(width?: number): boolean {
  const w = width ?? (typeof window === "undefined" ? 0 : window.innerWidth);
  return w >= DESKTOP_READER_MIN_WIDTH;
}

/** Live desktop flag; re-evaluated on window resize. */
export function useIsDesktopReader(): boolean {
  const [desktop, setDesktop] = useState(() => isDesktopReader());
  useEffect(() => {
    const sync = () => setDesktop(isDesktopReader());
    sync();
    window.addEventListener("resize", sync);
    return () => window.removeEventListener("resize", sync);
  }, []);
  return desktop;
}

export const DESKTOP_MIN_ZOOM = 0.5;
export const DESKTOP_MAX_ZOOM = 3;
/** Button and keyboard zoom stops on desktop (1 = fit width). */
export const DESKTOP_ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3] as const;

export function clampDesktopZoom(next: number): number {
  const v = Number.isFinite(next) ? Math.round(next * 100) / 100 : 1;
  return Math.min(DESKTOP_MAX_ZOOM, Math.max(DESKTOP_MIN_ZOOM, v));
}

/** The next zoom stop above (dir 1) or below (dir -1) the current zoom. */
export function nextDesktopZoomStep(zoom: number, dir: 1 | -1): number {
  if (dir > 0) return DESKTOP_ZOOM_STEPS.find((s) => s > zoom + 0.005) ?? DESKTOP_MAX_ZOOM;
  return [...DESKTOP_ZOOM_STEPS].reverse().find((s) => s < zoom - 0.005) ?? DESKTOP_MIN_ZOOM;
}

/** Widest a fit-width page gets on desktop, so lines of text stay readable. */
export const DESKTOP_FIT_MAX_WIDTH = 1400;
export const DESKTOP_FIT_SIDE_PADDING = 24;

/** Fit-width page width on desktop: the reader's width minus a small padding on each side. */
export function computeDesktopFitWidth(containerWidth: number): number {
  const cw = Math.max(0, Math.floor(containerWidth || 0));
  return Math.max(240, Math.min(cw - DESKTOP_FIT_SIDE_PADDING * 2, DESKTOP_FIT_MAX_WIDTH));
}

/** Autoscroll speeds offered on desktop. */
export const DESKTOP_SPEED_STEPS = [0.5, 1, 1.5, 2, 3] as const;

/** One stop faster (dir 1) or slower (dir -1); stays on the last stop at either end. */
export function stepDesktopSpeed(speed: number, dir: 1 | -1): number {
  if (dir > 0) return DESKTOP_SPEED_STEPS.find((s) => s > speed + 0.005) ?? DESKTOP_SPEED_STEPS[DESKTOP_SPEED_STEPS.length - 1]!;
  return [...DESKTOP_SPEED_STEPS].reverse().find((s) => s < speed - 0.005) ?? DESKTOP_SPEED_STEPS[0];
}

/** The reader publishes its zoom on the scroller so autoscroll can keep the same reading pace. */
export const READER_ZOOM_ATTR = "data-nb-reader-zoom";

/**
 * Autoscroll pixels-per-second multiplier: on desktop the page is `zoom` times
 * taller, so the scroll moves `zoom` times faster and the text passes at the same pace.
 */
export function autoscrollZoomFactor(el: HTMLElement | null | undefined): number {
  if (!el || !isDesktopReader()) return 1;
  const z = parseFloat(el.getAttribute(READER_ZOOM_ATTR) || "");
  return Number.isFinite(z) && z > 0 ? z : 1;
}
