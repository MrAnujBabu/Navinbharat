import "fake-indexeddb/auto";
import { Blob, File, Buffer } from "node:buffer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const disk = vi.hoisted(() => ({ writes: [] as string[], active: 0, peak: 0, deleted: [] as string[] }));
vi.mock("@capacitor/core", () => ({ Capacitor: { isNativePlatform: () => true } }));
vi.mock("@capacitor/filesystem", () => ({ Directory: { Data: "DATA" }, Filesystem: {
  mkdir: async () => {},
  writeFile: async ({ data }: { data: string }) => { disk.active++; disk.peak = Math.max(disk.peak, disk.active); disk.writes.push(data); await Promise.resolve(); disk.active--; },
  appendFile: async ({ data }: { data: string }) => { disk.active++; disk.peak = Math.max(disk.peak, disk.active); disk.writes.push(data); await Promise.resolve(); disk.active--; },
  deleteFile: async ({ path }: { path: string }) => { disk.deleted.push(path); },
} }));
vi.mock("@/lib/sentry", () => ({ reportError: vi.fn() }));
vi.mock("@/lib/playerBusy", () => ({ waitForPlayerIdle: async () => {} }));
vi.mock("@/lib/pdfViewerUrl", () => ({ cleanNotionUrl: (url: string) => url, isNotion: () => false }));
import { addFilesToFolder, createFolder, listItems, getPendingBytes } from "../personalLibrary";
beforeEach(() => {
  disk.writes = []; disk.deleted = []; disk.active = 0; disk.peak = 0;
  vi.stubGlobal("FileReader", class {
    result = ""; onload?: () => void;
    readAsDataURL(blob: Blob) { void blob.arrayBuffer().then((ab) => { this.result = `data:application/pdf;base64,${Buffer.from(ab).toString("base64")}`; this.onload?.(); }); }
  });
});
afterEach(() => vi.unstubAllGlobals());
describe("native import writer", () => {
  it("writes actual bytes sequentially and acknowledges the final byte count", async () => {
    const folder = await createFolder("Native bytes");
    const file = new File([new Uint8Array(2 * 1024 * 1024 + 123).fill(42)], "test.pdf") as unknown as globalThis.File;
    const progress = vi.fn();
    const result = await addFilesToFolder(folder.id, [file], "device", progress);
    expect(result.added).toHaveLength(1);
    expect(disk.peak).toBe(1);
    const bytes = Buffer.concat(disk.writes.map((chunk) => Buffer.from(chunk, "base64")));
    expect(bytes.length).toBe(file.size);
    expect(bytes.every((byte) => byte === 42)).toBe(true);
    expect(progress).toHaveBeenCalledWith(0, 1, file.name, { writtenBytes: file.size, totalBytes: file.size, phase: "saved" });
  });
  it("cancel after a native chunk deletes the incomplete file and never publishes metadata", async () => {
    const folder = await createFolder("Native cancellation");
    const file = new File([new Uint8Array(3 * 1024 * 1024)], "cancel.pdf") as unknown as globalThis.File;
    const controller = new AbortController();
    const result = await addFilesToFolder(folder.id, [file], "device", (_done, _total, _name, bytes) => {
      if (bytes?.phase === "writing") controller.abort();
    }, controller.signal);
    expect(result.cancelled).toEqual(["cancel.pdf"]);
    expect(disk.writes).toHaveLength(1);
    expect(disk.deleted).toHaveLength(1);
    expect(await listItems(folder.id)).toHaveLength(0);
    expect(getPendingBytes()).toBe(0);
  });
});
