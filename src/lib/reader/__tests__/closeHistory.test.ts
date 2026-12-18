import { describe, expect, it, vi } from "vitest";
import { closeReaderHistory } from "../closeHistory";
describe("reader Back", () => {
  it("pops its own sentinel without navigating the parent at the same time", () => {
    const back = vi.fn(), close = vi.fn();
    closeReaderHistory({ pdfFullscreen: true, readerToken: "own" }, "own", back, close);
    expect(back).toHaveBeenCalledOnce();
    expect(close).not.toHaveBeenCalled();
  });
  it("closes directly when the sentinel has already been popped", () => {
    const back = vi.fn(), close = vi.fn();
    closeReaderHistory(null, "own", back, close);
    expect(back).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
  });
  it("does not pop another reader's history entry", () => {
    const back = vi.fn(), close = vi.fn();
    closeReaderHistory({ pdfFullscreen: true, readerToken: "other" }, "own", back, close);
    expect(back).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledOnce();
  });
});
