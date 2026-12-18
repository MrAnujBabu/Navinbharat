/** Close a reader sentinel first; its popstate handler closes the viewer afterwards. */
export function closeReaderHistory(
  state: { pdfFullscreen?: boolean; readerToken?: string } | null,
  ownToken: string | null,
  back: () => void,
  close: () => void,
): void {
  if (ownToken && state?.pdfFullscreen && state.readerToken === ownToken) {
    // Do not also close now: the parent may navigate, and the pending back would then pop that destination.
    back();
    return;
  }
  close();
}
