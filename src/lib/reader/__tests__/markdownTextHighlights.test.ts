import "fake-indexeddb/auto";
import { describe, expect, it } from "vitest";
import {
  addMarkdownHighlight,
  eraseMarkdownHighlightRange,
  placeHighlightPopover,
  snapMarkdownOffsetsToWords,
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

  describe("Kindle-style rules", () => {
    const text = "Drosophila melanogaster ki life cycle 2 weeks hoti hai";
    let counter = 0;
    const makeId = () => `id${(counter += 1)}`;
    const ranges = (items: MarkdownTextHighlight[]) => items.map((item) => [item.color, item.text]);

    it("grows a partial selection to whole words and drops the spaces around it", () => {
      // " melanogas" -> "melanogaster"
      expect(snapMarkdownOffsetsToWords(text, 10, 20)).toEqual({ start: 11, end: 23 });
      expect(snapMarkdownOffsetsToWords(text, 10, 11)).toBeNull();
      const hindi = "उतना ज़्यादा crossing";
      const snapped = snapMarkdownOffsetsToWords(hindi, 6, 9)!;
      expect(hindi.slice(snapped.start, snapped.end)).toBe("ज़्यादा");
    });

    it("joins a new highlight with same-colour highlights it touches", () => {
      const first = addMarkdownHighlight(text, [], { start: 0, end: 10, color: "yellow" }, makeId);
      const joined = addMarkdownHighlight(text, first, { start: 10, end: 23, color: "yellow" }, makeId);
      expect(ranges(joined)).toEqual([["yellow", "Drosophila melanogaster"]]);
      // A gap of only spaces still joins; a word in between does not.
      const spaced = addMarkdownHighlight(text, joined, { start: 24, end: 37, color: "yellow" }, makeId);
      expect(ranges(spaced)).toEqual([["yellow", "Drosophila melanogaster ki life cycle"]]);
      const apart = addMarkdownHighlight(text, joined, { start: 27, end: 37, color: "yellow" }, makeId);
      expect(ranges(apart)).toEqual([["yellow", "Drosophila melanogaster"], ["yellow", "life cycle"]]);
    });

    it("paints over only the overlapping part of a highlight in another colour", () => {
      const first = addMarkdownHighlight(text, [], { start: 0, end: 23, color: "yellow" }, makeId);
      const mixed = addMarkdownHighlight(text, first, { start: 11, end: 26, color: "blue" }, makeId);
      expect(ranges(mixed)).toEqual([["yellow", "Drosophila "], ["blue", "melanogaster ki"]]);
    });

    it("erases only the chosen part and keeps both sides", () => {
      const first = addMarkdownHighlight(text, [], { start: 0, end: 37, color: "green" }, makeId);
      const erased = eraseMarkdownHighlightRange(text, first, 11, 23, makeId);
      expect(ranges(erased)).toEqual([["green", "Drosophila "], ["green", " ki life cycle"]]);
      expect(new Set(erased.map((item) => item.id)).size).toBe(2);
    });

    it("places the colour bar clear of the reader bar and the screen edges", () => {
      const viewport = { width: 760, height: 340 };
      const size = { width: 184, height: 52 };
      // Room above: sits above the text.
      expect(placeHighlightPopover({ anchor: { left: 300, top: 200, right: 400, bottom: 220 }, viewport, size, topInset: 108 }))
        .toEqual({ left: 258, top: 138 });
      // Under the reader bar: drops below the text instead of covering the bar.
      expect(placeHighlightPopover({ anchor: { left: 300, top: 120, right: 400, bottom: 140 }, viewport, size, topInset: 108 }).top).toBe(150);
      // Touch selection: below the handles, and never off the right edge.
      expect(placeHighlightPopover({ anchor: { left: 700, top: 120, right: 750, bottom: 140 }, viewport, size, topInset: 108, preferBelow: true, gapBelow: 30 }))
        .toEqual({ left: 568, top: 170 });
    });
  });
});
