import { describe, expect, it } from "vitest";
import { MANUAL_SCROLL_RESUME_MS, SPEED_STEPS, nextSpeedStep } from "../speedSteps";

describe("autoscroll speed steps", () => {
  it("offers 0.5x, 1x, 2x and 3x", () => {
    expect([...SPEED_STEPS]).toEqual([0.5, 1, 2, 3]);
  });
  it("steps up and wraps back to the slowest", () => {
    expect(nextSpeedStep(0.5)).toBe(1);
    expect(nextSpeedStep(1)).toBe(2);
    expect(nextSpeedStep(2)).toBe(3);
    expect(nextSpeedStep(3)).toBe(0.5);
  });
  it("moves a custom speed to the next step above it", () => {
    expect(nextSpeedStep(0.2)).toBe(0.5);
    expect(nextSpeedStep(1.5)).toBe(2);
    expect(nextSpeedStep(10)).toBe(0.5);
  });
  it("resumes 1.5 s after the reader lets go", () => {
    expect(MANUAL_SCROLL_RESUME_MS).toBe(1500);
  });
});
