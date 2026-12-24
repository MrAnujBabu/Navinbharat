import { afterEach, describe, expect, it, vi } from "vitest";

const { setBackgroundColor, setOverlaysWebView, setStyle } = vi.hoisted(() => ({
  setBackgroundColor: vi.fn(async () => {}),
  setOverlaysWebView: vi.fn(async () => {}),
  setStyle: vi.fn(async () => {}),
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: {
    isNativePlatform: () => true,
    getPlatform: () => "android",
  },
}));
vi.mock("@capacitor/status-bar", () => ({
  StatusBar: { setBackgroundColor, setOverlaysWebView, setStyle },
  Style: { Dark: "DARK", Light: "LIGHT" },
}));
vi.mock("../../lib/androidImmersive", () => ({ isImmersiveOwned: () => false }));

import { applyStatusBarForTheme } from "../../lib/nativeChrome";

afterEach(() => {
  document.body.classList.remove("nb-markdown-reader-open");
  vi.clearAllMocks();
});

describe("native status bar while Markdown is open", () => {
  it("does not let the app theme overwrite the Markdown-owned status bar", async () => {
    document.body.classList.add("nb-markdown-reader-open");

    await applyStatusBarForTheme("light");

    expect(setOverlaysWebView).not.toHaveBeenCalled();
    expect(setStyle).not.toHaveBeenCalled();
    expect(setBackgroundColor).not.toHaveBeenCalled();
  });
});