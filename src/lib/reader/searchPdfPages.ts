export interface SearchablePdfDocument {
  getPage: (pageNumber: number) => Promise<{
    getTextContent: () => Promise<{ items: unknown[] }>;
  }>;
}

/** Search extracted PDF text without blocking the reader on long documents. */
export async function searchPdfPages(
  document: SearchablePdfDocument,
  pageCount: number,
  query: string,
  textCache: Map<number, string>,
  yieldToUi: () => Promise<void> = () => new Promise((resolve) => setTimeout(resolve, 0)),
): Promise<number[]> {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];

  const hits: number[] = [];
  for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
    let text = textCache.get(pageNumber);
    if (text === undefined) {
      try {
        const page = await document.getPage(pageNumber);
        const content = await page.getTextContent();
        text = content.items
          .map((item) => {
            if (typeof item !== "object" || item === null || !("str" in item)) return "";
            return typeof item.str === "string" ? item.str : "";
          })
          .join(" ")
          .toLowerCase();
      } catch {
        text = "";
      }
      textCache.set(pageNumber, text);
    }
    if (text.includes(needle)) hits.push(pageNumber);
    if (pageNumber % 8 === 0 && pageNumber < pageCount) await yieldToUi();
  }
  return hits;
}