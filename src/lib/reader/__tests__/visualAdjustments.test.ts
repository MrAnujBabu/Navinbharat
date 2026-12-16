import { describe, expect, it } from "vitest";
import { DEFAULT_VISUAL_ADJUSTMENTS, normalizeVisualAdjustments, visualFilter } from "../visualAdjustments";
describe("reader visual adjustments", () => {
  it("defaults and reset leave the document unaltered", () => {
    expect(normalizeVisualAdjustments(null)).toEqual(DEFAULT_VISUAL_ADJUSTMENTS);
    expect(visualFilter(DEFAULT_VISUAL_ADJUSTMENTS)).toBe("brightness(100%) contrast(100%) invert(0) grayscale(0)");
  });
  it("applies each choice independently", () => {
    expect(visualFilter({ brightness: 80, contrast: 130, invert: true, grayscale: true })).toBe("brightness(80%) contrast(130%) invert(1) grayscale(1)");
  });
  it("clamps damaged saved preferences to supported ranges", () => {
    expect(normalizeVisualAdjustments({ brightness: -8, contrast: 900, invert: "yes", grayscale: false })).toEqual({ brightness: 40, contrast: 180, invert: false, grayscale: false });
    expect(normalizeVisualAdjustments({ brightness: NaN })).toEqual(DEFAULT_VISUAL_ADJUSTMENTS);
  });
});
