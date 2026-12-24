import { describe, expect, it } from "vitest";
import { leadWindow, buildSlotLayout, layoutHeight, layoutPageBoxes, measureScreenPageBoxes, publishPageLayout, readPageLayout, slotIndexAt, visibleWindow, windowItems } from "../pageLayout";

const uniform = (count: number, h = 500) => buildSlotLayout(count, () => h);

describe("virtual page layout", () => {
  it("maps continuous Markdown content to viewport-sized pages, including the final scroll position", () => {
    const root = document.createElement("div");
    root.dataset.autoscrollScreenPages = "true";
    Object.defineProperty(root, "clientHeight", { value: 50 });
    Object.defineProperty(root, "scrollHeight", { value: 125, configurable: true });
    expect(measureScreenPageBoxes(root)).toEqual([
      { page: 1, top: 0, height: 50 },
      { page: 2, top: 50, height: 25 },
      { page: 3, top: 75, height: 50 },
    ]);
    Object.defineProperty(root, "scrollHeight", { value: 101, configurable: true });
    expect(measureScreenPageBoxes(root)?.map(({ top }) => top)).toEqual([0, 50]);
    delete root.dataset.autoscrollScreenPages;
    expect(measureScreenPageBoxes(root)).toBeNull();
  });

  it("places every page from its own height, so the total never depends on what is mounted", () => {
    const layout = buildSlotLayout(4, (i) => [500, 300, 500, 700][i] ?? 0);
    expect(layout.tops).toEqual([0, 500, 800, 1300, 2000]);
    expect(layoutHeight(layout)).toBe(2000);
    expect(slotIndexAt(layout, 0)).toBe(0);
    expect(slotIndexAt(layout, 799)).toBe(1);
    expect(slotIndexAt(layout, 800)).toBe(2);
    expect(slotIndexAt(layout, 99999)).toBe(3);
  });

  it("keeps only the pages near the viewport of a 2450-page document", () => {
    const layout = uniform(2450);
    // Reading page 216 (index 215) on an 800px-tall screen.
    const win = visibleWindow(layout, 215 * 500, 800, 800, 2);
    expect(win).toEqual({ start: 213, end: 218 });
    const pages = windowItems(layout, [win]).filter((item) => item.kind === "page");
    expect(pages.length).toBe(6);
  });

  it("always includes two pages above and below the page in view", () => {
    const layout = uniform(100, 2000);
    expect(visibleWindow(layout, 50 * 2000, 800, 0, 2)).toEqual({ start: 48, end: 52 });
    expect(visibleWindow(layout, 0, 800, 0, 2)).toEqual({ start: 0, end: 2 });
    expect(visibleWindow(layout, 99 * 2000, 800, 0, 2)).toEqual({ start: 97, end: 99 });
  });

  it("mounts placeholders ahead of a fast scroll, in the direction of travel only", () => {
    const layout = uniform(2450);
    const win = { start: 213, end: 218 };
    // 2400px per frame downwards, three frames of lead.
    expect(leadWindow(layout, win, 215 * 500, 800, 7200)).toEqual({ start: 213, end: 231 });
    expect(leadWindow(layout, win, 215 * 500, 800, -7200)).toEqual({ start: 200, end: 218 });
    // A jump of thousands of pages never mounts more than the cap.
    expect(leadWindow(layout, win, 215 * 500, 800, 900000)).toEqual({ start: 213, end: 248 });
    expect(leadWindow(layout, win, 215 * 500, 800, 0)).toBe(win);
  });

  it("fills unmounted runs with spacers of exactly their height", () => {
    const layout = uniform(10, 100);
    const items = windowItems(layout, [{ start: 3, end: 4 }, { start: 7, end: 7 }]);
    expect(items).toEqual([
      { kind: "gap", key: "gap-0", height: 300 },
      { kind: "page", index: 3 },
      { kind: "page", index: 4 },
      { kind: "gap", key: "gap-3", height: 200 },
      { kind: "page", index: 7 },
      { kind: "gap", key: "gap-5", height: 200 },
    ]);
    const total = items.reduce((sum, item) => sum + (item.kind === "gap" ? item.height : 100), 0);
    expect(total).toBe(layoutHeight(layout));
  });

  it("merges overlapping ranges without mounting a page twice", () => {
    const items = windowItems(uniform(10, 100), [{ start: 2, end: 5 }, { start: 4, end: 6 }]);
    expect(items.filter((i) => i.kind === "page").map((i) => (i.kind === "page" ? i.index : -1))).toEqual([2, 3, 4, 5, 6]);
  });

  it("publishes far-page positions for jumps and revision ranges", () => {
    const root = document.createElement("div");
    expect(readPageLayout(root)).toBeNull();
    const layout = uniform(2000, 600);
    publishPageLayout(root, () => layoutPageBoxes(layout, 10));
    const boxes = readPageLayout(root);
    expect(boxes?.length).toBe(2000);
    expect(boxes?.[1499]).toEqual({ page: 1500, top: 10 + 1499 * 600, height: 600 });
    publishPageLayout(root, null);
    expect(readPageLayout(root)).toBeNull();
  });
});
