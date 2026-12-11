/**
 * Pure helpers for the virtualized PDF page slots: size estimates from real
 * page dimensions, the reading anchor kept across width changes (rotation),
 * and the placeholder tone learned from rendered pages.
 */

export const A4_RATIO = 1.414;

/** Height/width ratio for one slot: its own measured size, else the document default. */
export function slotRatio(ratios: ReadonlyArray<number | undefined>, index: number, fallback: number): number {
  const own = ratios[index];
  return own && own > 0 && Number.isFinite(own) ? own : fallback > 0 ? fallback : A4_RATIO;
}

export interface SlotBox { top: number; height: number }

export interface ReadingAnchor { index: number; fraction: number }

/** Slot under the top edge of the viewport and how far into it we are (0..1). */
export function findReadingAnchor(count: number, boxAt: (index: number) => SlotBox | null, scrollTop: number): ReadingAnchor | null {
  if (count <= 0) return null;
  let lo = 0;
  let hi = count - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if ((boxAt(mid)?.top ?? 0) <= scrollTop) lo = mid; else hi = mid - 1;
  }
  const box = boxAt(lo);
  if (!box) return null;
  const fraction = box.height > 0 ? Math.min(1, Math.max(0, (scrollTop - box.top) / box.height)) : 0;
  return { index: lo, fraction };
}

/** Scroll offset that puts the same page and relative position at the top again. */
export function anchorScrollTop(anchor: ReadingAnchor, box: SlotBox | null): number | null {
  if (!box) return null;
  return Math.round(box.top + anchor.fraction * box.height);
}

/** Relative luminance (0 dark … 1 light) of averaged RGB samples. */
export function averageLuminance(samples: ReadonlyArray<readonly [number, number, number]>): number | null {
  if (!samples.length) return null;
  let sum = 0;
  for (const [r, g, b] of samples) sum += (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return sum / samples.length;
}

export type SlotTone = "dark" | "light";

/** Dark documents get dark placeholders; anything else keeps the light ones. */
export function toneFromLuminance(lum: number | null): SlotTone | null {
  if (lum == null) return null;
  return lum < 0.35 ? "dark" : "light";
}
