import type { PageBox } from "./dwellEngine";

/**
 * Computed positions of every PDF page slot.
 *
 * Only the pages near the viewport exist in the DOM, so anything that needs
 * the position of a far page (jumps, the page pill, revision ranges) reads it
 * from here instead of measuring elements.
 */
export interface SlotLayout {
  count: number;
  /** `tops[i]` is the offset of page i (0-based); `tops[count]` is the total height. */
  tops: number[];
}

export function buildSlotLayout(count: number, heightAt: (index: number) => number): SlotLayout {
  const tops = new Array<number>(count + 1);
  let y = 0;
  for (let i = 0; i < count; i += 1) {
    tops[i] = y;
    const h = heightAt(i);
    y += Number.isFinite(h) && h > 0 ? h : 0;
  }
  tops[count] = y;
  return { count, tops };
}

export const slotTop = (layout: SlotLayout, index: number): number => layout.tops[index] ?? 0;
export const slotHeight = (layout: SlotLayout, index: number): number =>
  (layout.tops[index + 1] ?? 0) - (layout.tops[index] ?? 0);
export const layoutHeight = (layout: SlotLayout): number => layout.tops[layout.count] ?? 0;

/** Index of the slot containing offset `y` (clamped to the document). */
export function slotIndexAt(layout: SlotLayout, y: number): number {
  if (layout.count <= 0) return 0;
  let lo = 0;
  let hi = layout.count - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (slotTop(layout, mid) <= y) lo = mid; else hi = mid - 1;
  }
  return lo;
}

export interface PageWindow { start: number; end: number }

/**
 * Pages to keep in the DOM: everything touching the viewport, plus at least
 * `minPages` and `overscanPx` on each side. Both ends are inclusive.
 */
export function visibleWindow(layout: SlotLayout, scrollTop: number, viewportHeight: number, overscanPx: number, minPages = 2): PageWindow {
  if (layout.count <= 0) return { start: 0, end: -1 };
  const first = slotIndexAt(layout, Math.max(0, scrollTop));
  const last = slotIndexAt(layout, Math.max(0, scrollTop + Math.max(0, viewportHeight)));
  const start = Math.min(slotIndexAt(layout, Math.max(0, scrollTop - overscanPx)), first - minPages);
  const end = Math.max(slotIndexAt(layout, scrollTop + viewportHeight + overscanPx), last + minPages);
  return { start: Math.max(0, start), end: Math.min(layout.count - 1, end) };
}

/**
 * Stretches the window in the direction of travel by `leadPx` (signed: positive
 * is downwards), at most `maxExtraPages` further, so a fast fling or a scrub
 * lands on placeholders that already exist instead of an empty gap.
 */
export function leadWindow(layout: SlotLayout, win: PageWindow, scrollTop: number, viewportHeight: number, leadPx: number, maxExtraPages = 30): PageWindow {
  if (!leadPx || layout.count <= 0) return win;
  if (leadPx > 0) {
    const end = slotIndexAt(layout, scrollTop + viewportHeight + leadPx);
    return { start: win.start, end: Math.min(layout.count - 1, Math.max(win.end, Math.min(end, win.end + maxExtraPages))) };
  }
  const start = slotIndexAt(layout, Math.max(0, scrollTop + leadPx));
  return { start: Math.max(0, Math.min(win.start, Math.max(start, win.start - maxExtraPages))), end: win.end };
}

export type WindowItem = { kind: "page"; index: number } | { kind: "gap"; key: string; height: number };

/** Mounted pages in order, with one spacer for every run of unmounted pages. */
export function windowItems(layout: SlotLayout, ranges: ReadonlyArray<PageWindow>): WindowItem[] {
  const sorted = ranges
    .map((r) => ({ start: Math.max(0, r.start), end: Math.min(layout.count - 1, r.end) }))
    .filter((r) => r.end >= r.start)
    .sort((a, b) => a.start - b.start);
  const items: WindowItem[] = [];
  let next = 0;
  const gap = (from: number, to: number) => {
    const height = slotTop(layout, to) - slotTop(layout, from);
    if (to > from) items.push({ kind: "gap", key: `gap-${items.length}`, height });
  };
  for (const range of sorted) {
    const start = Math.max(range.start, next);
    if (start > range.end) continue;
    gap(next, start);
    for (let i = start; i <= range.end; i += 1) items.push({ kind: "page", index: i });
    next = range.end + 1;
  }
  gap(next, layout.count);
  return items;
}

/** Page boxes in scroller content coordinates, as the DOM measurement used to return them. */
export function layoutPageBoxes(layout: SlotLayout, originTop: number): PageBox[] {
  const boxes = new Array<PageBox>(layout.count);
  for (let i = 0; i < layout.count; i += 1) {
    boxes[i] = { page: i + 1, top: originTop + slotTop(layout, i), height: slotHeight(layout, i) };
  }
  return boxes;
}

const registry = new WeakMap<HTMLElement, () => PageBox[] | null>();

/** The reader publishes its computed layout on its scroller; `null` withdraws it. */
export function publishPageLayout(root: HTMLElement, read: (() => PageBox[] | null) | null): void {
  if (read) registry.set(root, read); else registry.delete(root);
}

/** Computed page boxes for a scroller, or null when its pages are all in the DOM. */
export function readPageLayout(root: HTMLElement | null | undefined): PageBox[] | null {
  if (!root) return null;
  const boxes = registry.get(root)?.() ?? null;
  return boxes && boxes.length ? boxes : null;
}

/** Fired on the reader scroller whenever page positions change (parsed, zoom, rotation, corrected size). */
export const PAGE_LAYOUT_EVENT = "nb:page-layout";

/** Constant-time lookups over the computed layout, in scroller content coordinates. */
export interface PageGeometry {
  count: number;
  height: number;
  boxAt: (index: number) => { top: number; height: number } | null;
  indexAt: (y: number) => number;
}

/** Treat a continuous Markdown document as viewport-sized reading pages. */
export function measureScreenPageBoxes(root: HTMLElement): PageBox[] | null {
  if (root.dataset.autoscrollScreenPages !== "true") return null;
  const viewport = root.clientHeight;
  const documentHeight = root.scrollHeight;
  if (viewport <= 0 || documentHeight <= 0) return null;

  const maxScroll = Math.max(0, documentHeight - viewport);
  const tops = Array.from({ length: Math.floor(maxScroll / viewport) + 1 }, (_, index) => index * viewport);
  const lastTop = tops[tops.length - 1] ?? 0;
  if (maxScroll - lastTop >= viewport / 2) tops.push(maxScroll);
  return tops.map((top, index) => {
    const nextTop = tops[index + 1] ?? documentHeight;
    return { page: index + 1, top, height: Math.max(0, nextTop - top) };
  });
}

export function layoutGeometry(layout: SlotLayout, originTop: number): PageGeometry {
  return {
    count: layout.count,
    height: layoutHeight(layout),
    boxAt: (index) =>
      index >= 0 && index < layout.count ? { top: originTop + slotTop(layout, index), height: slotHeight(layout, index) } : null,
    indexAt: (y) => slotIndexAt(layout, y - originTop),
  };
}

const geometryRegistry = new WeakMap<HTMLElement, () => PageGeometry | null>();

/** The reader publishes its geometry on its scroller; `null` withdraws it. */
export function publishPageGeometry(root: HTMLElement, read: (() => PageGeometry | null) | null): void {
  if (read) geometryRegistry.set(root, read); else geometryRegistry.delete(root);
}

export function readPageGeometry(root: HTMLElement | null | undefined): PageGeometry | null {
  if (!root) return null;
  const geometry = geometryRegistry.get(root)?.() ?? null;
  return geometry && geometry.count ? geometry : null;
}
