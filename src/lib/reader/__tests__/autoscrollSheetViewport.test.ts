import { describe, expect, it } from "vitest";
import { autoscrollSheetViewport } from "../autoscrollSheetViewport";
describe("autoscroll keyboard coordinate bounds", () => {
  it("uses remaining visual viewport in landscape without an artificial minimum", () => {
    expect(autoscrollSheetViewport(120, 30, 360)).toEqual({ height: 120, top: 30 });
  });
  it("clamps portrait offsets within the actual layout viewport", () => {
    expect(autoscrollSheetViewport(400, 600, 800)).toEqual({ height: 400, top: 400 });
  });
  it("uses rotated frame local height rather than unrotated viewport height", () => {
    expect(autoscrollSheetViewport(800, 100, 800, 360)).toEqual({ height: 360, top: 0 });
  });
});