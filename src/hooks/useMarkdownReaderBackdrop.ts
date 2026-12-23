import { useEffect } from "react";

/** Keeps the native/WebView floor behind a Markdown reader in the same paper tone. */
export function useMarkdownReaderBackdrop(sepia = false): void {
  useEffect(() => {
    const body = document.body;
    body.classList.add("nb-markdown-reader-open");
    return () => {
      body.classList.remove("nb-markdown-reader-open", "nb-markdown-reader-sepia");
    };
  }, []);

  useEffect(() => {
    document.body.classList.toggle("nb-markdown-reader-sepia", sepia);
  }, [sepia]);
}
