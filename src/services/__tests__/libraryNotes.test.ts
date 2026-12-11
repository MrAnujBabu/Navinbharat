import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getNote, saveNote, preserveNoteDraft } from "../libraryNotes";
beforeEach(() => { localStorage.clear(); });
afterEach(() => vi.restoreAllMocks());
describe("per-document offline notes", () => {
  it("persists arbitrary typed Markdown and Unicode with its PDF id offline", async () => {
    const md = "# Respiration\n**ATP** [[Botany]]\nहिंदी notes\n- [x] revise 1500–1580";
    await saveNote("botany-pdf", md);
    expect(localStorage.getItem("nb:note-draft:botany-pdf")).toBeNull();
    expect(await getNote("botany-pdf")).toBe(md);
    expect(await getNote("different-pdf")).toBe("");
  });
  it("recovers the latest typing even when the sheet closes before the debounce", async () => {
    await saveNote("quick-close", "Earlier saved note");
    preserveNoteDraft("quick-close", "Latest uncommitted typing");
    expect(await getNote("quick-close")).toBe("Latest uncommitted typing");
    await saveNote("quick-close", "Latest uncommitted typing");
    expect(localStorage.getItem("nb:note-draft:quick-close")).toBeNull();
    expect(await getNote("quick-close")).toBe("Latest uncommitted typing");
  });
  it("serializes rapid writes without letting an older save overwrite the new note", async () => {
    preserveNoteDraft("race-note", "Newest note");
    await Promise.all([saveNote("race-note", "Older note"), saveNote("race-note", "Newest note")]);
    expect(await getNote("race-note")).toBe("Newest note");
    expect(localStorage.getItem("nb:note-draft:race-note")).toBeNull();
  });
  it("does not acknowledge a request before its write transaction has committed", async () => {
    const put = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, value, key) {
      const request = key === undefined ? put.call(this, value) : put.call(this, value, key);
      request.addEventListener("success", () => { request.transaction?.abort(); });
      return request;
    });
    await expect(saveNote("aborted-note", "Keep this draft")).rejects.toThrow();
    expect(await getNote("aborted-note")).toBe("Keep this draft");
  });
});
