import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("../../lib/nativeChrome", () => ({ setStatusBarBackground: vi.fn(async () => {}) }));
import { setStatusBarBackground } from "../../lib/nativeChrome";
import { cssColorToHex, useMarkdownReaderBackdrop } from "../useMarkdownReaderBackdrop";

afterEach(() => {
  cleanup();
  document.querySelector(".nb-markdown-reader-surface")?.remove();
  vi.clearAllMocks();
  document.body.classList.remove("nb-markdown-reader-open", "nb-markdown-reader-sepia");
  document.body.style.removeProperty("background-color");
});

describe("Markdown reader backdrop", () => {
  it("converts the browser's CSS background colors to Android status-bar colors", () => {
    expect(cssColorToHex("rgb(251, 249, 247)")).toBe("#fbf9f7");
    expect(cssColorToHex("color(srgb 0.977885 0.947964 0.894997)")).toBe("#f9f2e4");
    expect(cssColorToHex("transparent")).toBeNull();
  });

  it("matches the native status bar to the Markdown surface and restores it on close", async () => {
    document.body.style.backgroundColor = "rgb(251, 249, 247)";
    const surface = document.createElement("div");
    surface.className = "nb-markdown-reader-surface";
    surface.style.backgroundColor = "rgb(255, 252, 240)";
    document.body.appendChild(surface);

    const { rerender, unmount } = renderHook(({ sepia }) => useMarkdownReaderBackdrop(sepia), {
      initialProps: { sepia: false },
    });
    await waitFor(() => expect(setStatusBarBackground).toHaveBeenLastCalledWith("#fffcf0"));

    rerender({ sepia: true });
    await waitFor(() => expect(setStatusBarBackground).toHaveBeenLastCalledWith("#fffcf0"));

    surface.remove();
    unmount();
    await waitFor(() => expect(setStatusBarBackground).toHaveBeenLastCalledWith("#fbf9f7"));
  });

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
});