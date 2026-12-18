import { describe, expect, it } from "vitest";
import { shouldShowAutoScrollFab } from "../chromeVisibility";

describe("auto-scroll idle visibility", () => {
  it("hides after the reader chrome timer even while auto-scroll is active", () => {
    expect(shouldShowAutoScrollFab(false, true, false)).toBe(false);
  });

  it("keeps controls visible while the reader chrome is visible", () => {
    expect(shouldShowAutoScrollFab(true, false, false)).toBe(true);
  });

  it("keeps controls available while the settings panel is open", () => {
    expect(shouldShowAutoScrollFab(false, true, true)).toBe(true);
  });
});