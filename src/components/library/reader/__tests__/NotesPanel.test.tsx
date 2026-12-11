import "fake-indexeddb/auto";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("@/services/personalLibrary", () => ({ listAllFolders: async () => [], listItems: async () => [] }));
vi.mock("../NoteToolbar", () => ({ default: () => null, STYLE_PREFIX: { text: "" } }));
vi.mock("../MarkdownPreview", () => ({ default: ({ markdown }: { markdown: string }) => <div>{markdown}</div> }));
import NotesPanel from "../NotesPanel";
import { getNote } from "@/services/libraryNotes";
afterEach(cleanup);
describe("Notes sheet persistence", () => {
  it("saves the latest text when closed before its 800 ms autosave", async () => {
    const view = render(<NotesPanel itemId="closed-pdf-note" title="Botany" />);
    const editor = await screen.findByRole("textbox");
    fireEvent.change(editor, { target: { value: "Respiration revision — remember ATP" } });
    view.unmount();
    await act(async () => { await Promise.resolve(); });
    expect(await getNote("closed-pdf-note")).toBe("Respiration revision — remember ATP");
  });
});
