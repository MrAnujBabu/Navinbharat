import { describe, expect, it } from "vitest";
import { anchorScrollTop, averageLuminance, findReadingAnchor, slotRatio, toneFromLuminance, type SlotBox } from "../pageSlots";

const layout = (count: number, width: number, ratio: number): SlotBox[] =>
  Array.from({ length: count }, (_, i) => ({ top: i * width * ratio, height: width * ratio }));

describe("page slot estimates", () => {
  it("uses measured 16:9 slide size instead of A4 for unrendered slots", () => {
    const slide = 9 / 16;
    expect(slotRatio([], 99, slide)).toBeCloseTo(0.5625);
    // Page 100 of a slide deck must sit where 99 slide heights end, not 141.
    const boxes = layout(2004, 400, slotRatio([], 0, slide));
    expect(findReadingAnchor(boxes.length, (i) => boxes[i] ?? null, boxes[99]!.top)?.index).toBe(99);
  });

  it("keeps a page's own size for mixed-size documents", () => {
    expect(slotRatio([undefined, 0.7], 1, 1.414)).toBe(0.7);
    expect(slotRatio([undefined, 0.7], 0, 1.414)).toBe(1.414);
  });
});

describe("rotation reading anchor", () => {
  it("returns to the same page and relative position after width change", () => {
    const portrait = layout(2004, 400, 0.5625);
    const before = portrait[152]!.top + portrait[152]!.height * 0.25;
    const anchor = findReadingAnchor(portrait.length, (i) => portrait[i] ?? null, before)!;
    expect(anchor.index).toBe(152);
    const landscape = layout(2004, 800, 0.5625);
    const after = anchorScrollTop(anchor, landscape[anchor.index] ?? null)!;
    const restored = findReadingAnchor(landscape.length, (i) => landscape[i] ?? null, after)!;
    expect(restored.index).toBe(152);
    expect(restored.fraction).toBeCloseTo(0.25, 2);
  });

  it("has no page-count ceiling", () => {
    const boxes = layout(250000, 10, 1);
    expect(findReadingAnchor(boxes.length, (i) => boxes[i] ?? null, boxes[200050]!.top)?.index).toBe(200050);
  });
});

describe("placeholder tone", () => {
  it("is dark for chalkboard pages and light for white pages", () => {
    expect(toneFromLuminance(averageLuminance([[20, 24, 22], [30, 30, 30]]))).toBe("dark");
    expect(toneFromLuminance(averageLuminance([[250, 250, 250]]))).toBe("light");
    expect(toneFromLuminance(averageLuminance([]))).toBeNull();
  });
});
