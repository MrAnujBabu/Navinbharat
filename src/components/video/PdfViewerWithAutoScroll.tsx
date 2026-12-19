import { useEffect, useRef, useState } from "react";
import PdfViewer, { type PdfViewerHandle } from "./PdfViewer";
import ReaderOverlays from "../viewer/ReaderOverlays";
import ReaderZoomControls from "../library/reader/ReaderZoomControls";
import type { ReadingPosition } from "../../lib/reader/readingPosition";

import { useReaderChrome } from "../../hooks/useReaderChrome";
import { isGoogleDocs, isNotion } from "../../lib/pdfViewerUrl";
import { useIsDesktopReader } from "../../lib/reader/desktopReader";



interface Props {
  url: string;
  title?: string;
  filename?: string;
  chromeVisible?: boolean;
  onDownloaded?: (info: { title: string; url: string; filename: string }) => void;
  onFirstByte?: () => void;
  /** FAB bottom offset in px (default 24 to sit just above the viewer bottom). */
  fabBottomOffset?: number;
  /** Page to restore on open (1-based). */
  initialPage?: number;
  initialPosition?: ReadingPosition | null;
  onPositionChange?: (position: ReadingPosition) => void;
  topControlsPadding?: number;
  bottomControlsPadding?: number;
  /** Notified when the most-visible page changes (1-based). */
  onPageChange?: (page: number) => void;
  /** Fires once when the active reader surface is ready. */
  onReady?: () => void;
  /** Disable the nested loader when a parent shell renders progress. */
  showLoadingOverlay?: boolean;
  /** Places the floating control above the mobile browser gesture bar. */
  alwaysShowFab?: boolean;
  /** Stable identity used to isolate lifecycle events from other mounted readers. */
  readerId?: string;
}

/**
 * Wraps PdfViewer + AutoScrollFab. Auto-hides the FAB after 2.5s of idle
 * (matches reader-mode chrome behaviour). Tap or scroll brings it back.
 */
export default function PdfViewerWithAutoScroll({
  url,
  title,
  filename,
  chromeVisible = true,
  onDownloaded,
  onFirstByte,
  fabBottomOffset,
  initialPage,
  initialPosition,
  onPositionChange,
  topControlsPadding,
  bottomControlsPadding,
  onPageChange,
  onReady,
  showLoadingOverlay = true,
  alwaysShowFab = false,
  readerId,
}: Props) {
  // When always-visible, sit well above the mobile browser gesture bar and
  // any dev badges (default 24 hid the FAB under Chrome's URL bar / Lovable badge).
  const effectiveFabOffset = fabBottomOffset ?? (alwaysShowFab ? 96 : 24);
  const viewerRef = useRef<PdfViewerHandle>(null);
  const scrollRef = useRef<HTMLElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [, force] = useState(0);
  const chrome = useReaderChrome(3000);
  const [zoom, setZoom] = useState(1);
  const [ready, setReady] = useState(false);
  // Desktop only: mouse movement and clicks over the reader also restart the three-second timer.
  const desktop = useIsDesktopReader();

  // Sync the imperative refs into local refs the hook can read.
  useEffect(() => {
    let alive = true;
    let tries = 0;
    const tick = () => {
      if (!alive) return;
      const s = viewerRef.current?.getScrollEl() ?? null;
      const i = viewerRef.current?.getIframeEl() ?? null;
      const changed = s !== scrollRef.current || i !== iframeRef.current;
      scrollRef.current = s;
      iframeRef.current = i;
      if (changed) force((n) => n + 1);
      if (++tries < 40 && !s && !i) setTimeout(tick, 100);
    };
    tick();
    return () => {
      alive = false;
    };
  }, [url]);

  return (
    <div
      className={chromeVisible ? "relative h-full w-full" : "absolute inset-0"}
      onPointerDownCapture={chrome.show}
      onPointerUpCapture={chrome.show}
      onWheelCapture={chrome.show}
      data-reader-zoom-scope="true"
      {...(desktop ? { onMouseMoveCapture: chrome.show, onClickCapture: chrome.show } : {})}
    >
      <PdfViewer
        ref={viewerRef}
        url={url}
        title={title}
        filename={filename || title}
        chromeVisible={chromeVisible}
        onDownloaded={onDownloaded}
        onSurfaceTap={chrome.show}
        onFirstByte={onFirstByte}
        initialPage={initialPage}
        initialPosition={initialPosition}
        onPositionChange={onPositionChange}
        topControlsPadding={topControlsPadding}
        bottomControlsPadding={bottomControlsPadding}
        onZoomChange={setZoom}
        onPageChange={onPageChange}
        onReady={() => { setReady(true); onReady?.(); }}
        showLoadingOverlay={showLoadingOverlay}
        readerId={readerId}
      />
      {ready && (
        <ReaderZoomControls
          zoom={zoom}
          visible={chrome.visible}
          allowZoomIn
          onZoomBy={(factor) => viewerRef.current?.zoomBy(factor)}
          onFitWidth={() => viewerRef.current?.fitWidth()}
        />
      )}
      {/* Hide FAB only for non-PDF web documents. Drive PDFs are single-path
          proxied canvas now, so autoscroll is always available there. */}
      {(() => {
        const hideFab = isGoogleDocs(url) || isNotion(url);
        if (hideFab) return null;
        return (
          <ReaderOverlays
            targetRef={scrollRef}
            iframeRef={iframeRef}
            bottomOffset={effectiveFabOffset}
            visible={ready && chrome.visible}
            pinned={ready && chrome.visible}
            docKey={url}
          />
        );

      })()}

    </div>

  );
}
