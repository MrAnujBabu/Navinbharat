import { measureScreenPageBoxes } from "./pageLayout";

/** Metadata is authoritative; canvas count is only a legacy fallback. */
export function resolveDocumentPageCount(root: HTMLElement | null | undefined, bridgeTotal = 0): number {
  const metadata = Number(root?.dataset.pdfPageCount);
  if (Number.isSafeInteger(metadata) && metadata > 0) return metadata;
  if (Number.isSafeInteger(bridgeTotal) && bridgeTotal > 0) return bridgeTotal;
  const screenPages = root ? measureScreenPageBoxes(root) : null;
  if (screenPages?.length) return screenPages.length;
  let total = 0;
  root?.querySelectorAll<HTMLElement>("[data-page]").forEach((node) => {
    const page = Number(node.dataset.page);
    if (Number.isSafeInteger(page) && page > total) total = page;
  });
  return total || root?.querySelectorAll(".react-pdf__Page").length || 0;
}