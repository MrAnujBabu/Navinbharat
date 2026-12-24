import { afterEach, describe, expect, it } from "vitest";
import { isIncomingMarkdown, parseIncomingMarkdown, takeIncomingMarkdown } from "../incomingMarkdown";
import { toInternalPath } from "@/config/deepLinks";

const setBridge = (queue: string[]) => {
  (window as unknown as { AndroidIncomingFile?: unknown }).AndroidIncomingFile = { take: () => queue.shift() ?? "" };
};

afterEach(() => {
  delete (window as unknown as { AndroidIncomingFile?: unknown }).AndroidIncomingFile;
});

describe("files opened with the app", () => {
  it("accepts only Markdown, by extension in any case", () => {
    expect(isIncomingMarkdown("notes.md", "text/plain")).toBe(true);
    expect(isIncomingMarkdown("NOTES.MD", "application/octet-stream")).toBe(true);
    expect(isIncomingMarkdown("chapter.Markdown", null)).toBe(true);
    expect(isIncomingMarkdown("notes.txt", "text/plain")).toBe(false);
    expect(isIncomingMarkdown("paper.pdf", "application/pdf")).toBe(false);
  });

  it("never treats a PDF as Markdown, even when the sender labels it so", () => {
    expect(isIncomingMarkdown("paper.pdf", "text/markdown")).toBe(false);
    expect(parseIncomingMarkdown(JSON.stringify({ name: "paper.pdf", mime: "text/markdown", text: "# x" }))).toBeNull();
  });

  it("accepts a nameless file only when its type is Markdown", () => {
    expect(isIncomingMarkdown("12345", "text/x-markdown")).toBe(true);
    expect(isIncomingMarkdown("12345", "text/plain")).toBe(false);
    const parsed = parseIncomingMarkdown(JSON.stringify({ name: "12345", mime: "text/markdown", text: "# Hi" }));
    expect(parsed).toEqual({ ok: true, name: "12345.md", title: "12345", text: "# Hi" });
  });

  it("keeps the real file name as the title and drops a byte-order mark", () => {
    const parsed = parseIncomingMarkdown(
      JSON.stringify({ name: "Download/Physics notes.md", mime: "text/plain", text: "\uFEFF# Physics" }),
    );
    expect(parsed).toEqual({ ok: true, name: "Physics notes.md", title: "Physics notes", text: "# Physics" });
  });

  it("reports a file the phone could not read or that is too large", () => {
    expect(parseIncomingMarkdown(JSON.stringify({ name: "a.md", error: "too_large" }))).toEqual({
      ok: false, name: "a.md", reason: "too_large",
    });
    expect(parseIncomingMarkdown(JSON.stringify({ name: "a.md" }))).toEqual({
      ok: false, name: "a.md", reason: "unreadable",
    });
  });

  it("skips buffered files that are not Markdown and hands out each file once", () => {
    setBridge([
      JSON.stringify({ name: "paper.pdf", mime: "application/pdf", text: "%PDF" }),
      "not json",
      JSON.stringify({ name: "b.md", text: "B" }),
    ]);
    expect(takeIncomingMarkdown()).toMatchObject({ ok: true, name: "b.md", text: "B" });
    expect(takeIncomingMarkdown()).toBeNull();
  });

  it("returns nothing in a browser without the Android shell", () => {
    expect(takeIncomingMarkdown()).toBeNull();
  });

  it("does not let the file's address drive in-app navigation", () => {
    expect(toInternalPath("content://com.android.providers.downloads.documents/document/library.md")).toBeNull();
    expect(toInternalPath("file:///storage/emulated/0/Download/library/notes.md")).toBeNull();
  });
});
