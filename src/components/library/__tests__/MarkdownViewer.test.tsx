import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import MarkdownViewer from "../MarkdownViewer";

vi.mock("../../notes/SmartNotesReader", () => ({
  default: ({
    markdown,
    onSaveToLibrary,
    savedToLibrary,
  }: {
    markdown: string;
    onSaveToLibrary?: () => void | Promise<void>;
    savedToLibrary?: boolean;
  }) => (
    <div>
      <p>{markdown}</p>
      <button onClick={() => { void onSaveToLibrary?.(); }}>
        {savedToLibrary ? "Saved to My Library" : "Save to My Library"}
      </button>
    </div>
  ),
}));

afterEach(cleanup);

describe("MarkdownViewer incoming-file support", () => {
  it("uses supplied text and forwards the My Library save action", async () => {
    const onSaveToLibrary = vi.fn();
    render(
      <MarkdownViewer
        url="blob:incoming-markdown"
        text="From the incoming file"
        title="incoming.md"
        onBack={() => {}}
        onSaveToLibrary={onSaveToLibrary}
        savedToLibrary={false}
      />,
    );

    expect(await screen.findByText("From the incoming file")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save to My Library" }));
    expect(onSaveToLibrary).toHaveBeenCalledOnce();
  });
});