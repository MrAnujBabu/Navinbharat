import type { SlotBox } from "./pageSlots";

/**
 * Where the reader is: the page under the middle of the viewport and how far
 * into that page the middle sits (0 = its top edge, just under 1 = its bottom).
 *
 * The page counter and the saved "last read" position both come from
 * `positionAtCenter`, so the number on screen is always the page that reopens.
 */
export interface ReadingPosition { page: number; offset: number }

const clampOffset = (value: number): number => Math.min(0.99999, Math.max(0, Math.round(value * 100000) / 100000));

/** `boxAt` returns a page's box in scroller content coordinates (0-based index). */
export function positionAtCenter(
  count: number,
  boxAt: (index: number) => SlotBox | null,
  scrollTop: number,
  viewportHeight: number,
  maxScroll?: number,
): ReadingPosition | null {
  if (count <= 0) return null;
  const mid = scrollTop + Math.max(0, viewportHeight) / 2;
  let lo = 0;
  let hi = count - 1;
  while (lo < hi) {
    const probe = (lo + hi + 1) >> 1;
    if ((boxAt(probe)?.top ?? 0) <= mid) lo = probe; else hi = probe - 1;
  }
  // Same edge rule as the counter: even a short final page is N/N at the end.
  let index = maxScroll != null && maxScroll > 2 && scrollTop >= maxScroll - 1
    ? count - 1
    : scrollTop <= 0 ? 0 : lo;
  let box = boxAt(index);
  if (!box) return null;
  // In the inter-page gap, use the same nearest-page rule as the visible counter.
  if (mid > box.top + box.height && index + 1 < count) {
    const next = boxAt(index + 1);
    if (next && next.top - mid < mid - (box.top + box.height)) {
      index += 1;
      box = next;
    }
  }
  // Outside the document or in a gap counts at the nearest page edge.
  return { page: index + 1, offset: box.height > 0 ? clampOffset((mid - box.top) / box.height) : 0 };
}

/** Scroll offset that puts the same point of the same page back under the middle of the viewport. */
export function scrollTopForPosition(position: ReadingPosition, box: SlotBox | null, viewportHeight: number): number | null {
  if (!box) return null;
  return Math.max(0, Math.round(box.top + clampOffset(position.offset) * box.height - Math.max(0, viewportHeight) / 2));
}

/** Accepts only a usable saved value; a page past the end reopens on the last page. */
export function normalizePosition(value: unknown, pageCount = 0): ReadingPosition | null {
  const raw = value as { page?: unknown; offset?: unknown } | null | undefined;
  const page = typeof raw?.page === "number" ? Math.floor(raw.page) : NaN;
  if (!Number.isFinite(page) || page < 1) return null;
  if (pageCount > 0 && page > pageCount) return { page: pageCount, offset: 0 };
  const offset = typeof raw?.offset === "number" && Number.isFinite(raw.offset) ? raw.offset : 0;
  return { page, offset: clampOffset(offset) };
}
