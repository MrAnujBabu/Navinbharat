import { describe, expect, it, vi } from "vitest";
import { isRevisionRetained, publishRevisionRetention, REVISION_RETAIN_EVENT } from "../revisionRange";
import { revisionRangeFitsMemory, revisionRetainBudgetMb } from "../../pdfCanvasBudget";

const pages = Array.from({ length: 100 }, (_, index) => ({ page: index + 1, top: index * 220, height: 220 }));

describe("revision range canvas retention", () => {
  it("keeps every page of a 15–28 loop range and nothing outside it", () => {
    const root = document.createElement("div");
    const changed = vi.fn();
    root.addEventListener(REVISION_RETAIN_EVENT, changed);
    publishRevisionRetention(root, { from: 15, to: 28 }, pages, () => true);
    expect(isRevisionRetained(root, 15)).toBe(true);
    expect(isRevisionRetained(root, 28)).toBe(true);
    expect(isRevisionRetained(root, 14)).toBe(false);
    expect(isRevisionRetained(root, 29)).toBe(false);
    // Re-publishing the same range every 500 ms must not wake every page slot.
    publishRevisionRetention(root, { from: 15, to: 28 }, pages, () => true);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("releases the range when revision stops", () => {
    const root = document.createElement("div");
    const changed = vi.fn();
    publishRevisionRetention(root, { from: 15, to: 28 }, pages, () => true);
    root.addEventListener(REVISION_RETAIN_EVENT, changed);
    publishRevisionRetention(root, null, [], () => false);
    expect(isRevisionRetained(root, 20)).toBe(false);
    expect(changed).toHaveBeenCalledTimes(1);
  });

  it("does not retain when a page of the range is not measured or memory would not fit", () => {
    const root = document.createElement("div");
    publishRevisionRetention(root, { from: 95, to: 120 }, pages, () => true);
    expect(isRevisionRetained(root, 96)).toBe(false);
    publishRevisionRetention(root, { from: 15, to: 28 }, pages, () => false);
    expect(isRevisionRetained(root, 20)).toBe(false);
  });

  it("passes the summed slot height of the range to the memory check", () => {
    const fits = vi.fn(() => true);
    publishRevisionRetention(document.createElement("div"), { from: 15, to: 28 }, pages, fits);
    expect(fits).toHaveBeenCalledWith(14 * 220);
  });

  it("fits 14 slide pages on a 4GB phone but not an 81-page chapter of A4 scans", () => {
    expect(revisionRetainBudgetMb(4)).toBe(96);
    // 14 slides, 390px wide, 220px tall, 2x screen: about 18 MB.
    expect(revisionRangeFitsMemory(14 * 220, 390, 2, 4)).toBe(true);
    // 81 A4 pages (551px tall) at 3x: about 600 MB.
    expect(revisionRangeFitsMemory(81 * 551, 390, 3, 4)).toBe(false);
    expect(revisionRangeFitsMemory(0, 390, 2, 4)).toBe(false);
  });
});
