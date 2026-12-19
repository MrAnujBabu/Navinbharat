import { describe, expect, it } from "vitest";
import {
  DESKTOP_SPEED_STEPS,
  clampDesktopZoom,
  computeDesktopFitWidth,
  isDesktopReader,
  nextDesktopZoomStep,
  stepDesktopSpeed,
} from "@/lib/reader/desktopReader";
import { clampZoom } from "@/lib/pdfZoom";
import { computeFitPageWidth } from "@/lib/pdfFit";

describe("desktop reader rules", () => {
  it("applies from 1024px of width only", () => {
    expect(isDesktopReader(1023)).toBe(false);
    expect(isDesktopReader(390)).toBe(false);
    expect(isDesktopReader(1024)).toBe(true);
    expect(isDesktopReader(1920)).toBe(true);
  });

  it("fits the reader width with small side padding, at most 1400px", () => {
    expect(computeDesktopFitWidth(1366)).toBe(1318);
    expect(computeDesktopFitWidth(1536)).toBe(1400);
    expect(computeDesktopFitWidth(1920)).toBe(1400);
  });

  it("zooms from 50% to 300% on desktop", () => {
    expect(clampDesktopZoom(0.2)).toBe(0.5);
    expect(clampDesktopZoom(0.75)).toBe(0.75);
    expect(clampDesktopZoom(5)).toBe(3);
    expect(nextDesktopZoomStep(1, -1)).toBe(0.75);
    expect(nextDesktopZoomStep(1, 1)).toBe(1.25);
    expect(nextDesktopZoomStep(0.5, -1)).toBe(0.5);
    expect(nextDesktopZoomStep(3, 1)).toBe(3);
  });

  it("offers 0.5x, 1x, 1.5x, 2x and 3x and steps without wrapping", () => {
    expect([...DESKTOP_SPEED_STEPS]).toEqual([0.5, 1, 1.5, 2, 3]);
    expect(stepDesktopSpeed(1, 1)).toBe(1.5);
    expect(stepDesktopSpeed(1, -1)).toBe(0.5);
    expect(stepDesktopSpeed(3, 1)).toBe(3);
    expect(stepDesktopSpeed(0.5, -1)).toBe(0.5);
  });

  it("leaves the phone and tablet rules as they were", () => {
    expect(clampZoom(0.5)).toBe(1);
    expect(clampZoom(5)).toBe(4);
    expect(computeFitPageWidth(390, 390)).toBe(390);
    expect(computeFitPageWidth(1920, 1920)).toBe(1100);
  });
});
