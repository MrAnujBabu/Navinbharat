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

export type Rgb = readonly [number, number, number];

const median = (values: number[]): number => {
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 255;
};

/**
 * Background colour of a rendered page, from the outer ring of a small
 * `size`×`size` RGBA thumbnail of it. The per-channel median ignores the few
 * edge pixels that land on text or a logo.
 */
export function dominantEdgeColor(pixels: ArrayLike<number>, size: number): Rgb | null {
  if (size < 2 || pixels.length < size * size * 4) return null;
  const r: number[] = [];
  const g: number[] = [];
  const b: number[] = [];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (x !== 0 && y !== 0 && x !== size - 1 && y !== size - 1) continue;
      const i = (y * size + x) * 4;
      r.push(pixels[i] ?? 255);
      g.push(pixels[i + 1] ?? 255);
      b.push(pixels[i + 2] ?? 255);
    }
  }
  return [median(r), median(g), median(b)];
}

export interface ColorVote { count: number; rgb: Rgb; page: number }

/**
 * Records one page's background and returns the document's most common one:
 * the colour an unpainted page is most likely to have. Each page votes once;
 * a tie goes to the later page, so a cover never outvotes the body.
 */
export function voteSlotColor(votes: Map<string, ColorVote>, seen: Set<number>, rgb: Rgb, page: number): Rgb {
  if (!seen.has(page)) {
    seen.add(page);
    // Near-identical shades count as one colour.
    const key = rgb.map((c) => c >> 4).join(",");
    const prev = votes.get(key);
    votes.set(key, { count: (prev?.count ?? 0) + 1, rgb, page: Math.max(page, prev?.page ?? 0) });
  }
  let best: ColorVote | null = null;
  for (const vote of votes.values()) {
    if (!best || vote.count > best.count || (vote.count === best.count && vote.page > best.page)) best = vote;
  }
  return best?.rgb ?? rgb;
}

export const rgbCss = (rgb: Rgb): string => `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;

/** Parses the `rgb(r, g, b)` strings this module writes; anything else is null. */
export function parseRgbCss(value: string | null | undefined): Rgb | null {
  const m = value?.match(/^rgb\((\d{1,3}), (\d{1,3}), (\d{1,3})\)$/);
  if (!m) return null;
  const rgb = [Number(m[1]), Number(m[2]), Number(m[3])] as const;
  return rgb.every((c) => c >= 0 && c <= 255) ? rgb : null;
}

/** Older saves hold only a page number: reopen at its top edge. Page 1 (or nothing) needs no jump. */
export function anchorFromSavedPage(page: number | null | undefined, pageCount = 0): ReadingAnchor | null {
  if (typeof page !== "number" || !Number.isFinite(page)) return null;
  const whole = Math.floor(page);
  if (whole <= 1) return null;
  return { index: (pageCount > 0 ? Math.min(whole, pageCount) : whole) - 1, fraction: 0 };
}

/** Page number (1-based) stored for a top-edge anchor. */
export function savedPageFromAnchor(anchor: ReadingAnchor | null | undefined): number {
  return anchor ? Math.max(1, Math.floor(anchor.index) + 1) : 1;
}
