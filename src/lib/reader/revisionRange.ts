import { measureScreenPageBoxes, readPageLayout } from "./pageLayout";
import type { PageBox } from "./dwellEngine";
export type RevisionRange = { from: number; to: number };
export function parseRevisionRange(from: string, to: string, total: number): RevisionRange {
  if (!total) throw new Error("Pages are still loading. Try again in a moment.");
  const first = Number(from), last = Number(to);
  if (!/^\d+$/.test(from.trim()) || !/^\d+$/.test(to.trim()) || !Number.isInteger(first) || !Number.isInteger(last) || first < 1 || last > total || last < first) {
    throw new Error(`Choose pages from 1 to ${total}, with the end after the start.`);
  }
  return { from: first, to: last };
}
export function revisionScrollBounds(range: RevisionRange | null, pages: PageBox[], viewportHeight: number, maxScroll: number): { min: number; max: number } | null {
  if (!range) return { min: 0, max: Math.max(0, maxScroll) };
  const first = pages.find((page) => page.page === range.from);
  const last = pages.find((page) => page.page === range.to);
  if (!first || !last) return null;
  const min = Math.max(0, Math.min(maxScroll, first.top));
  return { min, max: Math.max(min, Math.min(maxScroll, last.top + last.height - viewportHeight)) };
}
/** Persistent virtual page slots are available even before their canvases render. */
export function measureRevisionPages(root: HTMLElement): PageBox[] {
  // Virtualized reader: far pages are not in the DOM, their positions are computed.
  const computed = readPageLayout(root);
  if (computed) return computed;
  const screenPages = measureScreenPageBoxes(root);
  if (screenPages) return screenPages;
  const origin = root.getBoundingClientRect().top - root.scrollTop;
  const slots = root.querySelectorAll<HTMLElement>("[data-page]");
  const nodes = slots.length ? slots : root.querySelectorAll<HTMLElement>(".react-pdf__Page");
  return Array.from(nodes, (node, index) => {
    const rect = node.getBoundingClientRect();
    return { page: Number(node.dataset.page || node.dataset.pageNumber) || index + 1, top: rect.top - origin, height: rect.height };
  }).sort((a, b) => a.top - b.top);
}
export function revisionDwell<T extends { route: number[]; pages: number[] }>(settings: T, range: RevisionRange | null): T {
  if (!range) return settings;
  const includes = (page: number) => page >= range.from && page <= range.to;
  return { ...settings, route: settings.route.filter(includes), pages: settings.pages.filter(includes) };
}
/** Fired on the reader scroller whenever the retained revision range changes. */
export const REVISION_RETAIN_EVENT = "nb:revision-retain";
/**
 * Tell the page slots which range keeps its canvases while revision autoscroll runs.
 * Published only when every page of the range is measured and `fits` accepts the
 * summed height; otherwise slots fall back to releasing distant pages.
 */
export function publishRevisionRetention(root: HTMLElement, range: RevisionRange | null, pages: PageBox[], fits: (rangeHeightPx: number) => boolean): void {
  let next = "";
  if (range) {
    let height = 0, found = 0;
    for (const page of pages) if (page.page >= range.from && page.page <= range.to) { height += page.height; found += 1; }
    if (found === range.to - range.from + 1 && fits(height)) next = `${range.from}-${range.to}`;
  }
  if ((root.dataset.revisionRetain ?? "") === next) return;
  if (next) root.dataset.revisionRetain = next; else delete root.dataset.revisionRetain;
  root.dispatchEvent(new Event(REVISION_RETAIN_EVENT));
}
export function isRevisionRetained(root: HTMLElement | null | undefined, page: number): boolean {
  const match = /^(\d+)-(\d+)$/.exec(root?.dataset.revisionRetain ?? "");
  return !!match && page >= Number(match[1]) && page <= Number(match[2]);
}

/** A saved range is kept only when well-formed and, once the page count is known, inside the document. */
export function validRevisionRange(range: RevisionRange | null | undefined, total?: number): RevisionRange | null {
  if (!range || !Number.isInteger(range.from) || !Number.isInteger(range.to)) return null;
  if (range.from < 1 || range.to < range.from) return null;
  if (total && total > 0 && range.to > total) return null;
  return range;
}
