import "fake-indexeddb/auto";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SmartNotesReader from "../SmartNotesReader";
import { markdownDocumentKey } from "../../../lib/reader/markdownTextHighlights";

vi.mock("../../../hooks/useSmartNote", () => ({
  useSmartNote: () => ({ note: { content_md: "", title: "" }, loading: false, saving: false, save: vi.fn(), scheduleAutoSave: vi.fn() }),
}));
vi.mock("../../viewer/AutoScrollFab", () => ({ default: () => null }));
vi.mock("../ObsidianMarkdown", () => ({ default: ({ children }: { children: string }) => <article>{children}</article> }));

class TestHighlight {
  ranges: Range[];
  constructor(...ranges: Range[]) { this.ranges = ranges; }
}

let registry: Map<string, TestHighlight>;
let originalCss: unknown;
let originalHighlight: unknown;

const selectText = (text: string) => {
  const node = screen.getByText(text).firstChild;
  if (!node) throw new Error("Markdown text node was not rendered");
  const range = document.createRange();
  range.selectNodeContents(node);
  const selection = window.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
  fireEvent(document, new Event("selectionchange"));
};

const registeredText = () => [...registry.values()].flatMap((entry) => entry.ranges.map((range) => range.toString()));

beforeEach(() => {
  registry = new Map();
  originalCss = window.CSS;
  originalHighlight = (window as Window & { Highlight?: unknown }).Highlight;
  Object.defineProperty(window, "CSS", { configurable: true, value: { highlights: registry } });
  Object.defineProperty(window, "Highlight", { configurable: true, value: TestHighlight });
});

afterEach(() => {
  cleanup();
  Object.defineProperty(window, "CSS", { configurable: true, value: originalCss });
  Object.defineProperty(window, "Highlight", { configurable: true, value: originalHighlight });
});

describe("Markdown Kindle-style text highlights", () => {
  it("offers colors for selected text and applies the chosen passage highlight", async () => {
    render(<SmartNotesReader title="Notes" markdown="Read this selected passage." onBack={() => {}} />);
    selectText("Read this selected passage.");

    // The colour bar waits for the selection to rest, so it never chases a moving finger.
    expect(screen.queryByTestId("markdown-highlight-popover")).toBeNull();
    expect(await screen.findByTestId("markdown-highlight-popover")).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Highlight in Yellow" })); });

    await waitFor(() => expect(screen.queryByTestId("markdown-highlight-popover")).toBeNull());
    expect(registeredText()).toContain("Read this selected passage.");
  });

  it("saves highlights locally and offers removal after the same Markdown reopens", async () => {
    const key = markdownDocumentKey("highlight-test:local-note");
    const props = { title: "Notes", markdown: "Read this selected passage.", onBack: () => {}, documentKey: key };
    const first = render(<SmartNotesReader {...props} />);
    selectText("Read this selected passage.");
    const blueButton = await screen.findByRole("button", { name: "Highlight in Blue" });
    await act(async () => { fireEvent.click(blueButton); });
    await waitFor(() => expect(screen.queryByTestId("markdown-highlight-popover")).toBeNull());
    first.unmount();

    render(<SmartNotesReader {...props} />);
    await waitFor(() => expect(registeredText()).toContain("Read this selected passage."));
    selectText("Read this selected passage.");
    expect(await screen.findByRole("button", { name: "Remove highlight" })).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Remove highlight" })); });
    await waitFor(() => expect(registeredText()).toHaveLength(0));
  });

  it("reopens the colour bar when a saved highlight is tapped, to change its colour or delete it", async () => {
    const key = markdownDocumentKey("highlight-test:tap-note");
    render(<SmartNotesReader title="Notes" markdown="Read this selected passage." onBack={() => {}} documentKey={key} />);
    selectText("Read this selected passage.");
    const yellowButton = await screen.findByRole("button", { name: "Highlight in Yellow" });
    await act(async () => { fireEvent.click(yellowButton); });
    await waitFor(() => expect(screen.queryByTestId("markdown-highlight-popover")).toBeNull());

    const textNode = screen.getByText("Read this selected passage.").firstChild!;
    const doc = document as unknown as { caretRangeFromPoint?: unknown };
    doc.caretRangeFromPoint = () => {
      const caret = document.createRange();
      caret.setStart(textNode, 6);
      return caret;
    };
    try {
      await act(async () => { fireEvent.click(screen.getByText("Read this selected passage.")); });
      expect(screen.getByRole("toolbar", { name: "Change or remove highlight" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Highlight in Yellow" }).getAttribute("aria-pressed")).toBe("true");

      await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Highlight in Pink" })); });
      await waitFor(() => expect(screen.queryByTestId("markdown-highlight-popover")).toBeNull());
      expect([...registry.keys()].filter((name) => name.endsWith("pink"))).toHaveLength(1);
      expect([...registry.keys()].filter((name) => name.endsWith("yellow"))).toHaveLength(0);

      await act(async () => { fireEvent.click(screen.getByText("Read this selected passage.")); });
      await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Remove highlight" })); });
      await waitFor(() => expect(registeredText()).toHaveLength(0));
    } finally {
      delete doc.caretRangeFromPoint;
    }
  });
});
