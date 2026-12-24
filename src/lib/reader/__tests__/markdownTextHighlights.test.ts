import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import {
  markdownDocumentKey,
  markdownRangeFromOffsets,
  readMarkdownHighlights,
  reanchorMarkdownHighlights,
  selectionToMarkdownOffsets,
  writeMarkdownHighlights,
  type MarkdownTextHighlight,
} from "../markdownTextHighlights";

describe("Markdown text highlights", () => {
  it("converts a selection across nested Markdown text into stable text offsets", () => {
    const root = document.createElement("article");
    root.innerHTML = "<p>Read <strong>selected</strong> here</p>";
    const selected = root.querySelector("strong")?.firstChild;
    expect(selected).toBeTruthy();
    const range = document.createRange();
    range.selectNodeContents(selected!);

    const offsets = selectionToMarkdownOffsets(root, range);
    expect(offsets).toMatchObject({ start: 5, end: 13, text: "selected" });
    const restored = markdownRangeFromOffsets(root, offsets!.start, offsets!.end);
    expect(restored?.toString()).toBe("selected");
  });

  it("keeps highlights anchored to their quote when text is inserted before them", () => {
    const highlight: MarkdownTextHighlight = {
      id: "h1",
      start: 5,
      end: 11,
      text: "planet",
      prefix: "old ",
      suffix: " shines",
      color: "yellow",
    };

    expect(reanchorMarkdownHighlights("new intro: old planet shines", [highlight])).toEqual([
      { ...highlight, start: 15, end: 21 },
    ]);
  });

  it("stores and reloads highlights by a private, device-local document key", async () => {
    const url = "https://notes.example/private.md?token=do-not-store";
    const documentKey = markdownDocumentKey(url);
    const highlight: MarkdownTextHighlight = {
      id: "local-highlight",
      start: 0,
      end: 5,
      text: "Hello",
      prefix: "",
      suffix: " world",
      color: "blue",
    };

    expect(documentKey).not.toContain("do-not-store");
    expect(markdownDocumentKey(url)).toBe(documentKey);
    await writeMarkdownHighlights(documentKey, [highlight]);
    await expect(readMarkdownHighlights(documentKey)).resolves.toEqual([highlight]);
  });
});
