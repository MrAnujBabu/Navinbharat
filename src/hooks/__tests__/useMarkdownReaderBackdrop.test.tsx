import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { useMarkdownReaderBackdrop } from "../useMarkdownReaderBackdrop";

afterEach(() => {
  cleanup();
  document.body.classList.remove("nb-markdown-reader-open", "nb-markdown-reader-sepia");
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
});