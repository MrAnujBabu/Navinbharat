import "fake-indexeddb/auto";
import { File, Blob } from "node:buffer";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/sentry", () => ({ reportError: vi.fn() }));
vi.mock("@/lib/playerBusy", () => ({ waitForPlayerIdle: async () => {} }));
vi.mock("@/lib/fetchDocumentBlob", () => ({
  documentSourceCandidates: (url: string) => [`https://relay.test/document?url=${encodeURIComponent(url)}`, url],
  fetchDocumentBlob: vi.fn(),
}));
vi.mock("@/lib/pdfViewerUrl", () => ({ isNotion: () => false, cleanNotionUrl: (s: string) => s }));
vi.mock("@/lib/linkSources", () => ({ canSaveOffline: () => true, classifyLink: () => "cdn" }));
vi.mock("@/lib/refreshSignedStorageUrl", () => ({ parseStorageUrl: () => null, refreshSignedStorageUrl: async (s: string) => s }));
vi.mock("@/lib/pdfProxyAuthRetry", () => ({ fetchWithAuthRetry: (url: string, init: RequestInit) => fetch(url, init) }));

import * as lib from "../personalLibrary";
import { itemDB, fileDB } from "@/lib/personalLibraryDB";
import { fetchCapped, saveLinkOffline } from "@/lib/linkOfflineSave";
import { fetchDocumentBlob } from "@/lib/fetchDocumentBlob";
import { resetBandwidthStats } from "@/lib/bandwidthGuard";

const URL = "https://prod-recordings.vedantu.com/NOTES/PROD/6aeaddc616902948637f074f.pdf";
const pdf = () => new File(["%PDF-1.4\nchemistry"], "6aeaddc61690294863.pdf", { type: "application/pdf" }) as unknown as globalThis.File;
const response = () => new Response("%PDF-1.4\nchemistry", { headers: { "content-type": "application/pdf", "content-length": "18" } });

beforeEach(() => {
  resetBandwidthStats();
  vi.stubGlobal("File", File);
  vi.stubGlobal("Blob", Blob);
  vi.stubGlobal("fetch", vi.fn(async () => response()));
});
afterEach(() => vi.unstubAllGlobals());

describe("personal library saves and names", () => {
  it("cancel stops remaining selected files and keeps previously saved files", async () => {
    const folder = await lib.createFolder("Cancel batch");
    const controller = new AbortController();
    const files = [pdf(), pdf(), pdf()];
    const result = await lib.addFilesToFolder(folder.id, files, "device", (_done, _total, _name, bytes) => {
      if (bytes?.phase === "saved") controller.abort();
    }, controller.signal);
    expect(result.added).toHaveLength(1);
    expect(result.cancelled).toHaveLength(2);
    expect(await lib.listItems(folder.id)).toHaveLength(1);
    expect(lib.getPendingBytes()).toBe(0);
  });
  it("cancel during the web commit phase leaves no partially saved item", async () => {
    const folder = await lib.createFolder("Cancel web commit");
    const controller = new AbortController();
    const result = await lib.addFilesToFolder(folder.id, [pdf()], "device", (_done, _total, _name, bytes) => {
      if (bytes?.phase === "committing") controller.abort();
    }, controller.signal);
    expect(result.added).toHaveLength(0);
    expect(result.cancelled).toHaveLength(1);
    expect(await lib.listItems(folder.id)).toHaveLength(0);
    expect(lib.getPendingBytes()).toBe(0);
  });

  it("reports web commit separately and only acknowledges bytes after atomic persistence", async () => {
    const folder = await lib.createFolder("Web progress");
    const progress = vi.fn();
    const file = pdf();
    const result = await lib.addFilesToFolder(folder.id, [file], "device", progress);
    expect(progress).toHaveBeenCalledWith(0, 1, file.name, { writtenBytes: 0, totalBytes: file.size, phase: "committing" });
    expect(progress).toHaveBeenCalledWith(0, 1, file.name, { writtenBytes: file.size, totalBytes: file.size, phase: "saved" });
    const item = result.added[0];
    if (!item) throw new Error("Import failed");
    expect((await fileDB.get(item.id))?.blob.size).toBe(file.size);
  });

  it("reads saved bytes and metadata offline without fetching a remote document", async () => {
    const folder = await lib.createFolder("Offline chemistry");
    const item = await lib.addFileToFolder(folder.id, pdf());
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("Offline"); }));
    expect((await lib.listItems(folder.id)).map((r) => r.id)).toContain(item.id);
    expect((await fileDB.get(item.id))?.blob.size).toBe(item.size_bytes);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("saves all 51 selected files instead of dropping files after 25", async () => {
    const folder = await lib.createFolder("Unlimited batch");
    const files = Array.from({ length: 51 }, (_, i) => new File([`file ${i}`], `${i}.pdf`) as unknown as globalThis.File);
    const progress = vi.fn();
    const result = await lib.addFilesToFolder(folder.id, files, "device", progress);
    expect(result.added).toHaveLength(51);
    expect(result.skipped).toEqual([]);
    expect(result.failed).toEqual([]);
    expect(await lib.listItems(folder.id)).toHaveLength(51);
    expect(progress).toHaveBeenCalledWith(2, 51, "2.pdf");
    expect(progress).toHaveBeenLastCalledWith(51, 51, "");
    for (const item of result.added) expect((await fileDB.get(item.id))?.blob.size).toBe(item.size_bytes);
  }, 20000);

  it("does not reject a selected file above 300 MB or a batch above 300 MB", async () => {
    const folder = await lib.createFolder("Large files");
    // Synthetic size avoids allocating hundreds of MB in the test runner;
    // exercise the real import and quota decisions with small backing bytes.
    const files = ["large.pdf", "second.pdf"].map((name) => {
      const file = new File(["%PDF test"], name) as unknown as globalThis.File;
      Object.defineProperty(file, "size", { value: 301 * 1024 * 1024 });
      return file;
    });
    const result = await lib.addFilesToFolder(folder.id, files);
    expect(result.added.map((item) => item.size_bytes)).toEqual([301 * 1024 * 1024, 301 * 1024 * 1024]);
    expect(result.skipped).toEqual([]);
    expect(result.failed).toEqual([]);
  });

  it("attempts same-name selected files and waits at least 100 ms between sequential writes", async () => {
    const folder = await lib.createFolder("Sequential imports");
    const starts: number[] = [];
    const progress = vi.fn((done: number, total: number, _name: string, bytes?: unknown) => {
      if (!bytes && done < total) starts.push(performance.now());
    });
    const result = await lib.addFilesToFolder(folder.id, [pdf(), pdf()], "device", progress);
    expect(result.added).toHaveLength(2);
    expect(result.skipped).toEqual([]);
    const first = starts[0];
    const second = starts[1];
    expect(first).toBeTypeOf("number");
    expect(second).toBeTypeOf("number");
    if (first === undefined || second === undefined) throw new Error("Missing import progress");
    expect(second - first).toBeGreaterThanOrEqual(100);
  });

  it("reports actual device quota exhaustion and still attempts the next selected file", async () => {
    const folder = await lib.createFolder("Full device");
    vi.stubGlobal("navigator", { storage: { estimate: async () => ({ quota: 1, usage: 1 }) } });
    const result = await lib.addFilesToFolder(folder.id, [pdf(), pdf()]);
    expect(result.added).toEqual([]);
    expect(result.failed).toEqual([]);
    expect(result.skipped).toEqual([
      { name: pdf().name, reason: "quota" },
      { name: pdf().name, reason: "quota" },
    ]);
  });

  it("notifies mounted lists immediately after file bytes and metadata are committed", async () => {
    const folder = await lib.createFolder("Immediate refresh");
    const listener = vi.fn();
    window.addEventListener("personalLibrary:refresh", listener);
    try {
      const item = await lib.addFileToFolder(folder.id, pdf());
      expect(listener).toHaveBeenCalledTimes(1);
      expect((await itemDB.get(item.id))?.title).toBe("6aeaddc61690294863");
      expect((await fileDB.get(item.id))?.blob.size).toBe(item.size_bytes);
    } finally { window.removeEventListener("personalLibrary:refresh", listener); }
  });

  it("failed replacement keeps the previous file and title intact", async () => {
    const folder = await lib.createFolder("Safe replacement");
    const item = await lib.addFileToFolder(folder.id, pdf());
    const failing = vi.spyOn(itemDB, "update").mockRejectedValueOnce(new Error("Storage write failed"));
    try {
      await expect(lib.replaceItem(item.id, new File(["different"], "new.pdf", { type: "application/pdf" }) as unknown as globalThis.File)).rejects.toThrow("Storage write failed");
      expect((await itemDB.get(item.id))?.title).toBe(item.title);
      expect((await fileDB.get(item.id))?.blob.size).toBe(item.size_bytes);
    } finally { failing.mockRestore(); }
  });

  it("saves chemistry in the chosen folder, not the extracted PDF name, with a single GET", async () => {
    const folder = await lib.createFolder("4 Dec");
    const progress = vi.fn();
    const result = await saveLinkOffline({ url: URL, title: "chemistry", source: "cdn", folderId: folder.id, onProgress: progress });
    const saved = await itemDB.get(result.itemId);
    expect(saved?.title).toBe("chemistry");
    expect(saved?.file_name).toBe("chemistry.pdf");
    expect(saved?.folder_id).toBe(folder.id);
    expect((await fileDB.get(result.itemId))?.blob.size).toBeGreaterThan(0);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(vi.mocked(fetch).mock.calls[0]?.[0]).toBe(URL);
    expect(vi.mocked(fetch).mock.calls[0]?.[1]?.method).not.toBe("HEAD");
    expect(progress).toHaveBeenLastCalledWith(expect.any(Number), expect.any(Number), "save");
  });

  it("Add preserves local PDF bytes and persists rename for both library and exported filename", async () => {
    const folder = await lib.createFolder("Device files");
    const item = await lib.addFileToFolder(folder.id, pdf());
    await lib.renameItem(item.id, "Chemistry revised");
    const reread = (await lib.listItems(folder.id)).find((r) => r.id === item.id);
    expect(reread?.title).toBe("Chemistry revised");
    expect(reread?.file_name).toBe("Chemistry revised.pdf");
    expect((await fileDB.get(item.id))?.blob.size).toBe(item.size_bytes);
  });

  it("Save to folder keeps a dotted custom title and adds a link without downloading", async () => {
    const folder = await lib.createFolder("Link folder");
    const item = await lib.addLinkToFolder(folder.id, { url: URL, title: "Chemistry 1.2", source: "cdn", kind: "PDF" });
    expect((await itemDB.get(item.id))?.title).toBe("Chemistry 1.2");
    expect(await lib.getItemUri(item.id)).toBe(URL);
    expect(fetch).not.toHaveBeenCalled();
    expect(await fileDB.get(item.id)).toBeUndefined();
  });

  it("renamed links upgrade offline in place keeping the name, folder and order", async () => {
    const folder = await lib.createFolder("Upgrade");
    const link = await lib.addLinkToFolder(folder.id, { url: URL, title: "Original", source: "cdn", kind: "PDF" });
    await lib.renameItem(link.id, "Zoology");
    await saveLinkOffline({ url: URL, title: "Original", source: "cdn", itemId: link.id });
    const saved = await itemDB.get(link.id);
    expect(saved?.title).toBe("Zoology");
    expect(saved?.file_name).toBe("Zoology.pdf");
    expect(saved?.folder_id).toBe(folder.id);
    expect(saved?.sort_index).toBe(link.sort_index);
    expect(saved?.source).toBe("device");
    expect(saved?.link_source).toBeUndefined();
    expect(await lib.listItems(folder.id)).toHaveLength(1);
  });

  it("a rename during replacement is not overwritten by stale metadata", async () => {
    const folder = await lib.createFolder("Concurrent");
    const item = await lib.addFileToFolder(folder.id, pdf());
    await Promise.all([lib.replaceItem(item.id, pdf()), lib.renameItem(item.id, "Latest chemistry")]);
    expect((await itemDB.get(item.id))?.title).toBe("Latest chemistry");
    expect((await itemDB.get(item.id))?.file_name).toBe("Latest chemistry.pdf");
  });

  it("move and duplicate retain local bytes and renamed title", async () => {
    const folder = await lib.createFolder("Source");
    const dest = await lib.createFolder("Destination");
    const item = await lib.addFileToFolder(folder.id, pdf());
    await lib.renameItem(item.id, "Chemistry");
    await lib.moveItem(item.id, dest.id);
    await lib.duplicateItem(item.id, dest.id);
    const items = await lib.listItems(dest.id);
    expect(items.map((row) => row.title)).toEqual(["Chemistry", "Chemistry (copy)"]);
    for (const row of items) expect((await fileDB.get(row.id))?.blob.size).toBe(item.size_bytes);
  });

  it("cancel never retries/downloads in the background or changes the saved link", async () => {
    const folder = await lib.createFolder("Cancelled");
    const item = await lib.addLinkToFolder(folder.id, { url: URL, title: "Chemistry", source: "cdn", kind: "PDF" });
    const controller = new AbortController();
    controller.abort();
    await expect(saveLinkOffline({ url: URL, title: "Chemistry", source: "cdn", itemId: item.id, signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect((await itemDB.get(item.id))?.source).toBe("link");
    expect(fetch).not.toHaveBeenCalled();
    expect(fetchDocumentBlob).not.toHaveBeenCalled();
  });

  it("rejects oversized response before reading bytes", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("huge", { headers: { "content-length": "1000" } })));
    await expect(fetchCapped(URL, 100)).rejects.toThrow("larger than");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("caps unknown-size streams and rejects HTML instead of saving a fake PDF", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("0123456789", { headers: { "content-type": "application/pdf" } })));
    await expect(fetchCapped(URL, 5)).rejects.toThrow("larger than");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>sign in</html>", { headers: { "content-type": "text/html" } })));
    expect(await fetchCapped(URL, 100)).toBeNull();
  });
});
