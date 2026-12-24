import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useMarkdownReaderBackdrop } from "../useMarkdownReaderBackdrop";
import * as nativeChrome from "../../lib/nativeChrome";

vi.mock("../../lib/nativeChrome", () => ({
  applyStatusBarForTheme: vi.fn(async () => {}),
  hideStatusBar: vi.fn(async () => {}),
  setStatusBarBackground: vi.fn(async () => {}),
  setStatusBarOverlay: vi.fn(async () => {}),
  showStatusBar: vi.fn(async () => {}),
}));

const bridge = { enter: vi.fn(), exit: vi.fn() };
const root = document.documentElement;
const paper = () => root.style.getPropertyValue("--nb-markdown-paper");

beforeEach(() => {
  vi.clearAllMocks();
  root.style.setProperty("--background", "38 30% 97.5%");
  (window as unknown as { AndroidImmersive?: unknown }).AndroidImmersive = bridge;
});

afterEach(() => {
  cleanup();
  document.body.classList.remove("nb-markdown-reader-open", "nb-markdown-reader-sepia");
  root.removeAttribute("style");
  delete (window as unknown as { AndroidImmersive?: unknown }).AndroidImmersive;
});

describe("Markdown reader backdrop", () => {
  it("matches the reader theme behind the status inset and restores classes on close", () => {
    const { rerender, unmount } = renderHook(({ sepia }) => useMarkdownReaderBackdrop(sepia), {
      initialProps: { sepia: false },
    });
    expect(document.body.classList.contains("nb-markdown-reader-open")).toBe(true);
    expect(document.body.classList.contains("nb-markdown-reader-sepia")).toBe(false);

    act(() => rerender({ sepia: true }));
    expect(document.body.classList.contains("nb-markdown-reader-sepia")).toBe(true);

    act(() => rerender({ sepia: false }));
    expect(document.body.classList.contains("nb-markdown-reader-sepia")).toBe(false);
    unmount();
    expect(document.body.classList.contains("nb-markdown-reader-open")).toBe(false);
  });

  it("goes edge-to-edge in the paper colour, and restores the app's status bar on close", () => {
    const { rerender, unmount } = renderHook(
      ({ sepia }) => useMarkdownReaderBackdrop(sepia, { ownSystemBars: true }),
      { initialProps: { sepia: false } },
    );
    expect(root.classList.contains("nb-markdown-reader-surface")).toBe(true);
    expect(bridge.enter).toHaveBeenCalled();
    // One owner of the system bars, as in the PDF reader.
    expect(nativeChrome.hideStatusBar).not.toHaveBeenCalled();
    expect(nativeChrome.setStatusBarOverlay).not.toHaveBeenCalled();
    const normal = paper();
    expect(nativeChrome.setStatusBarBackground).toHaveBeenLastCalledWith(normal);

    act(() => rerender({ sepia: true }));
    expect(paper()).not.toBe(normal);
    expect(nativeChrome.setStatusBarBackground).toHaveBeenLastCalledWith(paper());

    unmount();
    expect(bridge.exit).toHaveBeenCalled();
    expect(nativeChrome.applyStatusBarForTheme).toHaveBeenLastCalledWith("light");
    expect(paper()).toBe("");
    expect(root.classList.contains("nb-markdown-reader-surface")).toBe(false);
  });

  it("hides the bars again after a rotation", () => {
    vi.useFakeTimers();
    renderHook(() => useMarkdownReaderBackdrop(false, { ownSystemBars: true }));
    bridge.enter.mockClear();
    window.dispatchEvent(new Event("orientationchange"));
    vi.advanceTimersByTime(120);
    expect(bridge.enter).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it("uses the status-bar plugin only where there is no Android bridge", () => {
    delete (window as unknown as { AndroidImmersive?: unknown }).AndroidImmersive;
    const { unmount } = renderHook(() => useMarkdownReaderBackdrop(false, { ownSystemBars: true }));
    expect(nativeChrome.hideStatusBar).toHaveBeenCalled();
    unmount();
    expect(nativeChrome.showStatusBar).toHaveBeenCalled();
  });

  it("leaves the system bars alone when the viewer sits inside another reader", () => {
    renderHook(() => useMarkdownReaderBackdrop()).unmount();
    expect(root.classList.contains("nb-markdown-reader-surface")).toBe(false);
    expect(bridge.enter).not.toHaveBeenCalled();
    expect(nativeChrome.hideStatusBar).not.toHaveBeenCalled();
    expect(nativeChrome.applyStatusBarForTheme).not.toHaveBeenCalled();
  });
});
