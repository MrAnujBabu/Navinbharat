import { describe, expect, it } from "vitest";
import { pageAtMidpoint, steppedPage } from "../PageIndicatorPill";

// 21 pages of 1000px with a 12px gap; the last page is short (300px).
const pages = Array.from({ length: 21 }, (_, i) => {
  const top = i * 1012;
  return { page: i + 1, top, bottom: top + (i === 20 ? 300 : 1000) };
});
const viewport = 800;
const maxScroll = pages[20].bottom - viewport;

describe("page counter", () => {
  it("names the page under the middle of the viewport, not the sliver at the top edge", () => {
    // Top edge still shows the last 100px of page 7; the middle is on page 8.
    expect(pageAtMidpoint(pages, 6 * 1012 + 900, viewport, maxScroll)).toBe(8);
  });

  it("shows 1 at the very top and N/N at the very end, even with a short last page", () => {
    expect(pageAtMidpoint(pages, 0, viewport, maxScroll)).toBe(1);
    expect(pageAtMidpoint(pages, maxScroll, viewport, maxScroll)).toBe(21);
  });

  it("uses the nearest page when the middle falls in the gap between pages", () => {
    expect(pageAtMidpoint(pages, 1003 - viewport / 2, viewport, maxScroll)).toBe(1);
    expect(pageAtMidpoint(pages, 1010 - viewport / 2, viewport, maxScroll)).toBe(2);
  });

  it("steps from the displayed page and stays within the document", () => {
    expect(steppedPage(1, 1, 21)).toBe(2);
    expect(steppedPage(8, -1, 21)).toBe(7);
    expect(steppedPage(1, -1, 21)).toBe(1);
    expect(steppedPage(21, 1, 21)).toBe(21);
  });
});
