import { describe, expect, it } from "vitest";
import { notesSheetMetrics } from "../notesSheetMetrics";
describe("Notes keyboard geometry", () => {
  it("keeps the composer wholly above the keyboard on short landscape viewports", () => {
    const metrics = notesSheetMetrics(432, 240);
    expect(metrics.bottom + metrics.height).toBeLessThanOrEqual(420);
    expect(metrics.height).toBeGreaterThan(0);
  });
  it("does not let a transient large inset push the sheet outside the screen", () => {
    const metrics = notesSheetMetrics(300, 800);
    expect(metrics.bottom + metrics.height).toBeLessThanOrEqual(288);
    expect(metrics.height).toBeGreaterThan(0);
  });
});
