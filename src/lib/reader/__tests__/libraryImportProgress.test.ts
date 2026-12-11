import { describe, expect, it } from "vitest";
import { libraryWriteChunkBytes } from "../libraryImportProgress";
const MB = 1024 * 1024;
describe("heavy selected-file imports", () => {
  it("uses 4 MB chunks for a 337 MB file on unknown Android RAM (85 writes)", () => {
    const chunk = libraryWriteChunkBytes(337 * MB);
    expect(chunk).toBe(4 * MB);
    expect(Math.ceil(337 * MB / chunk)).toBe(85);
  });
  it("uses 8 MB chunks on 8 GB devices (43 writes for 337 MB)", () => {
    const chunk = libraryWriteChunkBytes(337 * MB, 8);
    expect(chunk).toBe(8 * MB);
    expect(Math.ceil(337 * MB / chunk)).toBe(43);
  });
  it("bounds base64 payloads to 1 MB on 2 GB devices", () => {
    expect(libraryWriteChunkBytes(337 * MB, 2)).toBe(MB);
  });
});
