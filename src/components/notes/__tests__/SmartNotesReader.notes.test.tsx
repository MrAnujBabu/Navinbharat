import "fake-indexeddb/auto";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import SmartNotesReader from "../SmartNotesReader";

vi.mock("../../../hooks/useSmartNote", () => ({
  useSmartNote: () => ({ note: { content_md: "", title: "" }, loading: false, saving: false, save: vi.fn(), scheduleAutoSave: vi.fn() }),
}));
vi.mock("../../viewer/AutoScrollFab", () => ({ default: () => null }));
vi.mock("../ObsidianMarkdown", () => ({ default: ({ children }: { children: string }) => <p>{children}</p> }));
vi.mock("../../../services/personalLibrary", () => ({ listAllFolders: async () => [], listItems: async () => [] }));
vi.mock("../../library/reader/NoteToolbar", () => ({ default: () => null, STYLE_PREFIX: { text: "" } }));
vi.mock("../../library/reader/MarkdownPreview", () => ({ default: ({ markdown }: { markdown: string }) => <div>{markdown}</div> }));

afterEach(cleanup);

describe("Markdown reader Notes action", () => {
  it("opens Notes and retains the latest edit after closing and reopening the reader", async () => {
    const props = { title: "Recall verification", markdown: "Original recall answer", documentKey: "markdown-notes-verification", onBack: () => {} };
    const first = render(<SmartNotesReader {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Toggle notes" }));
    const editor = await screen.findByRole("textbox");
    fireEvent.change(editor, { target: { value: "Remember ATP during respiration" } });
    fireEvent.click(screen.getByRole("button", { name: "Close notes" }));
    first.unmount();

    render(<SmartNotesReader {...props} />);
    fireEvent.click(screen.getByRole("button", { name: "Toggle notes" }));
    const panel = await screen.findByRole("dialog", { name: "Notes" });
    expect(await within(panel).findByText("Remember ATP during respiration")).toBeVisible();
    expect(within(panel).queryByRole("textbox")).toBeNull();
    fireEvent.click(within(panel).getByRole("button", { name: "Write" }));
    expect(await within(panel).findByRole("textbox")).toHaveValue("Remember ATP during respiration");
    expect(screen.getByText("Original recall answer")).toBeInTheDocument();
  });
});