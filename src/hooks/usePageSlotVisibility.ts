import { useEffect, useRef, useState, type RefObject } from "react";
import { isRevisionRetained, REVISION_RETAIN_EVENT } from "../lib/reader/revisionRange";

/**
 * IntersectionObserver-driven mount state for one PDF page slot.
 *
 * `render === false` means the page canvas is unmounted (bitmap released) while
 * a placeholder keeps the scroll height stable. Extracted from FastPdfReader so
 * the release behavior can be asserted at runtime.
 */
export function usePageSlotVisibility({
  pageNumber,
  elementRef,
  rootRef,
  releaseWhenDistant,
  retainInRevision = true,
  onVisible,
}: {
  pageNumber: number;
  elementRef: RefObject<HTMLElement | null>;
  rootRef: RefObject<HTMLElement | null>;
  releaseWhenDistant: boolean;
  /** Pages inside an active revision range keep their canvas (see revisionRange.ts). */
  retainInRevision?: boolean;
  onVisible: (page: number) => void;
}): boolean {
  const [render, setRender] = useState(pageNumber <= 2);
  const intersecting = useRef(pageNumber <= 2);

  useEffect(() => {
    const el = elementRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          intersecting.current = e.isIntersecting;
          if (e.isIntersecting) {
            setRender(true);
            onVisible(pageNumber);
          } else if (releaseWhenDistant && !(retainInRevision && isRevisionRetained(rootRef.current, pageNumber))) {
            setRender(false);
          }
        }
      },
      // All four sides: in the CSS-rotated reader the scroll axis is horizontal on
      // screen, and a vertical-only margin mounted pages only once they were visible.
      { root: rootRef.current ?? null, rootMargin: "1200px" },
    );
    io.observe(el);
    // The retained range ended or moved: pages kept only for it give their canvas back.
    const root = rootRef.current;
    const onRetainChange = () => {
      if (releaseWhenDistant && !intersecting.current && !(retainInRevision && isRevisionRetained(root, pageNumber))) setRender(false);
    };
    root?.addEventListener(REVISION_RETAIN_EVENT, onRetainChange);
    return () => {
      io.disconnect();
      root?.removeEventListener(REVISION_RETAIN_EVENT, onRetainChange);
    };
  }, [pageNumber, releaseWhenDistant, retainInRevision, rootRef, elementRef, onVisible]);

  return render;
}
