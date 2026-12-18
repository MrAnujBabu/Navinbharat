import { describe, expect, it, vi } from "vitest";
import { searchPdfPages, type SearchablePdfDocument } from "../searchPdfPages";

function makeDocument(pages: string[][]): SearchablePdfDocument & { getPage: ReturnType<typeof vi.fn> } {
  return {
    getPage: vi.fn(async (pageNumber: number) => ({
      getTextContent: async () => ({ items: (pages[pageNumber - 1] ?? []).map((str) => ({ str })) }),
    })),
  };
}

describe("PDF page text search", () => {
  it("matches case-insensitively across extracted text items and returns 1-based pages", async () => {
    const pdf = makeDocument([["Basics of", "Genetics"], ["Chemistry"], ["BASICS OF GENETICS"]]);

    await expect(searchPdfPages(pdf, 3, " genetics ", new Map())).resolves.toEqual([1, 3]);
  });

  it("matches multi-word phrases without matching text on a different page", async () => {
    const pdf = makeDocument([["Assertion", "(A): true"] , ["Reason (R): false"]]);

    await expect(searchPdfPages(pdf, 2, "assertion (a): true", new Map())).resolves.toEqual([1]);
  });

  it("returns no matches for a blank query without reading pages", async () => {
    const pdf = makeDocument([["Genetics"]]);

    await expect(searchPdfPages(pdf, 1, "   ", new Map())).resolves.toEqual([]);
    expect(pdf.getPage).not.toHaveBeenCalled();
  });

  it("caches extracted text and yields every eight newly read pages", async () => {
    const pdf = makeDocument(Array.from({ length: 10 }, (_, index) => [`term ${index + 1}`]));
    const cache = new Map<number, string>();
    const yieldToUi = vi.fn(async () => {});

    await expect(searchPdfPages(pdf, 10, "term", cache, yieldToUi)).resolves.toEqual(
      Array.from({ length: 10 }, (_, index) => index + 1),
    );
    expect(yieldToUi).toHaveBeenCalledTimes(1);
    expect(pdf.getPage).toHaveBeenCalledTimes(10);

    await searchPdfPages(pdf, 10, "term 10", cache, yieldToUi);
    expect(pdf.getPage).toHaveBeenCalledTimes(10);
  });

  it("continues after an unreadable page", async () => {
    const pdf = makeDocument([["term"]]);
    pdf.getPage.mockRejectedValueOnce(new Error("unreadable"));
    pdf.getPage.mockResolvedValueOnce({ getTextContent: async () => ({ items: [{ str: "term" }] }) });

    await expect(searchPdfPages(pdf, 2, "term", new Map())).resolves.toEqual([2]);
  });
});