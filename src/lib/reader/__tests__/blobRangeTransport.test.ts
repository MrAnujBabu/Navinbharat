import { describe, expect, it } from "vitest";
import { blobLooksLikePdf, createBlobRangeTransport, type RangeTransportLike } from "../blobRangeTransport";

class FakeTransport implements RangeTransportLike {
  received: Array<{ begin: number; bytes: number[] }> = [];
  aborted = false;
  constructor(public length: number, public initialData: Uint8Array | null) {}
  requestDataRange(_begin: number, _end: number): void { throw new Error("not overridden"); }
  onDataRange(begin: number, chunk: Uint8Array): void { this.received.push({ begin, bytes: Array.from(chunk) }); }
  abort(): void { this.aborted = true; }
}

const bytes = (n: number) => new Blob([new Uint8Array(Array.from({ length: n }, (_, i) => i % 251))]);
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

describe("blob range transport", () => {
  it("serves exactly the requested slice and never the whole file", async () => {
    const t = createBlobRangeTransport(FakeTransport, bytes(1000));
    expect(t.length).toBe(1000);
    expect(t.initialData).toBeNull();
    t.requestDataRange(100, 104);
    await settle();
    expect(t.received).toEqual([{ begin: 100, bytes: [100, 101, 102, 103] }]);
  });

  it("delivers nothing after abort", async () => {
    const t = createBlobRangeTransport(FakeTransport, bytes(1000));
    t.requestDataRange(0, 10);
    t.abort();
    await settle();
    expect(t.aborted).toBe(true);
    expect(t.received).toEqual([]);
  });

  it("recognises a PDF header from the first five bytes", async () => {
    expect(await blobLooksLikePdf(new Blob(["%PDF-1.7 rest"]))).toBe(true);
    expect(await blobLooksLikePdf(new Blob(["<html>"]))).toBe(false);
    expect(await blobLooksLikePdf(new Blob(["%P"]))).toBe(false);
  });
});
