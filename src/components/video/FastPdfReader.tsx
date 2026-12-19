import {
  createContext,
  forwardRef,
  useContext,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { Document, Page, pdfjs } from "react-pdf";
import pdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { createBlobRangeTransport } from "../../lib/reader/blobRangeTransport";
import { ExternalLink } from "lucide-react";
import ReaderProgress from "../course/ReaderProgress";

import "react-pdf/dist/Page/AnnotationLayer.css";
import "react-pdf/dist/Page/TextLayer.css";
import { useLocalPdfSource } from "../../hooks/useLocalPdfSource";
import { usePageSlotVisibility } from "../../hooks/usePageSlotVisibility";
import { clampCanvasDpr, shouldReleaseDistantPages } from "../../lib/pdfCanvasBudget";
import { classifyPdfError, getPdfHttpStatus, isRetryablePdfHttpStatus } from "../../lib/pdfErrors";
import { pdfLog, pdfLogError } from "../../lib/pdfLog";
import { cn } from "../../lib/utils";
import { readerRouteForUrl, traceReader } from "../../lib/readerDiagnostics";
import { downloadFile } from "../../utils/fileUtils";
import { addBreadcrumb, captureException } from "../../lib/sentry";
import { isResolvableStorageViewerUrl, resolveStorageBytes } from "@/lib/native/naveenStoragePdf";
import { isKnownNonPdfWebUrl } from "../../lib/detectFileType";
import { openResource } from "../../lib/openResource";
import { requestPdfViaNativeHttp } from "../../lib/nativePdfHttp";
import { friendlyPdfErrorMessage } from "../../lib/pdfErrorMessage";
import { MAX_ZOOM, MIN_ZOOM, clampZoom } from "../../lib/pdfZoom";
import { READER_ZOOM_ATTR, clampDesktopZoom, computeDesktopFitWidth, isDesktopReader, nextDesktopZoomStep, useIsDesktopReader } from "../../lib/reader/desktopReader";
import { probeDriveBlock, drivePreviewFromViewUrl, drivePreviewFromSource } from "../../lib/driveBlockDiagnosis";
import { supabase } from "@/integrations/supabase/client";
import { emitPdfLifecycle } from "../../lib/pdfLifecycle";
import { suppressCrashShield } from "../../lib/crashShield";
import { searchPdfPages } from "../../lib/reader/searchPdfPages";


// Guard worker assignment for SSR / non-browser execution.
if (typeof window !== "undefined") {
  pdfjs.GlobalWorkerOptions.workerSrc = pdfWorker;
  // Silence noisy "Cannot load system font: TimesNewRomanPSMT" warnings.
  // pdf.js falls back to bundled standard fonts (Foxit/Liberation) automatically;
  // the warning is informational and clutters the console on every PDF open.
  try {
    // 0=errors, 1=warnings, 5=infos. Default is 1 → drop to 0 to mute font warnings.
    const pdfjsAny = pdfjs as unknown as Record<string, unknown>;
    pdfjsAny.verbosity = 0;
  } catch { /* noop */ }

}

export type FastPdfReaderHandle = {
  getScrollEl: () => HTMLElement | null;
  getIframeEl: () => HTMLIFrameElement | null;
  /** Current committed zoom factor (1 = fit width). */
  getZoom: () => number;
  /** Multiply the current zoom, anchored on the viewport centre. */
  zoomBy: (factor: number) => void;
  /** Reset to fit-width (zoom = 1). */
  fitWidth: () => void;
  getNumPages: () => number;
  /** Scroll a 1-based page into view. */
  goToPage: (page: number) => void;
  /** Pages (1-based, ascending) whose text contains `query`. */
  findPages: (query: string) => Promise<number[]>;
};


/** Per-URL cache of the probed total file size (bytes). */
const pdfTotalBytesCache = new Map<string, number>();

interface Props {
  url: string;
  /** Optional title shown in the loading overlay ("Opening <title> — NN%"). */
  title?: string;
  /** Parent reader shells may own the single blocking progress overlay. */
  showLoadingOverlay?: boolean;
  /** Called when user taps the document (used to toggle reader chrome). */
  onSurfaceTap?: () => void;
  /** Called as soon as pdf.js receives bytes, before first page render. */
  onFirstByte?: () => void;
  /** Page to scroll to on first render (1-based). */
  initialPage?: number;
  /** Notified when the most-visible page changes (1-based). */
  onPageChange?: (page: number) => void;
  /** Saved position to open at: the page under the middle of the screen and the offset inside it. Wins over `initialPage`. */
  initialPosition?: ReadingPosition | null;
  /** Reported on every scroll frame: the page under the middle of the screen and the offset inside it. */
  onPositionChange?: (position: ReadingPosition) => void;
  /** Fired once after mount when scroll/iframe refs are ready to read. */
  onReady?: () => void;
  /** Notified whenever the committed zoom factor changes. */
  onZoomChange?: (zoom: number) => void;
  /** Extra scrollable space after the last page for floating reader controls. */
  bottomControlsPadding?: number;
  /** Space kept above the first page so a floating toolbar never covers its first lines. */
  topControlsPadding?: number;
  /** Stable identity that keeps lifecycle events scoped to this reader. */
  readerId?: string;

}

/**
 * PDF.js loader params, memoised so React-PDF doesn't re-create the loader on
 * every render. Streaming + incremental fetch are enabled so large PDFs (>50MB)
 * load page-by-page over range requests instead of buffering the whole file.
 */
const PDF_OPTIONS = {
  cMapUrl: "/pdfjs/web/cmaps/",
  cMapPacked: true,
  standardFontDataUrl: "/pdfjs/web/standard_fonts/",
  // JPEG2000 (JPX) / colour-profile decoders. Archive.org book scans store
  // page images as JPX; without this URL pdf.js can't init OpenJPEG and every
  // page renders BLANK white. Files are copied to public/pdfjs/wasm/.
  wasmUrl: "/pdfjs/wasm/",
  // Keep pdf.js incremental auto-fetch enabled. Range chunks remain small and
  // only visible canvases mount, while unusual exported PDFs (notably Sheets)
  // can still fetch the cross-reference objects needed to finish parsing.
  disableAutoFetch: true,
  disableStream: true,
  rangeChunkSize: 1 << 19, // targeted 512 KB ranges, no whole-file background download
  // Silence "Cannot load system font: TimesNewRomanPSMT" warnings emitted by
  // the pdf.js worker. The worker reads verbosity from the loader params; the
  // earlier `pdfjs.verbosity = 0` on the main thread had no effect inside the
  // worker, so every PDF open spammed the console.
  verbosity: 0,
  // Prefer pdf.js's bundled Foxit/Liberation standard fonts over the host's
  // system fonts. This avoids the worker probing for TimesNewRomanPS* glyphs
  // that don't exist on Android/Capacitor and ChromeOS at all.
  useSystemFonts: false,
};

/** Blob and data URLs don't support HTTP range requests reliably — load whole buffer. */
const PDF_OPTIONS_LOCAL = {
  cMapUrl: "/pdfjs/web/cmaps/",
  cMapPacked: true,
  standardFontDataUrl: "/pdfjs/web/standard_fonts/",
  wasmUrl: "/pdfjs/wasm/",
  disableAutoFetch: true,
  disableStream: true,
  disableRange: true,
  verbosity: 0,
  useSystemFonts: false,
};

/**
 * Archive.org-only loader params. Internet Archive nodes are throttled and
 * high-latency, so 64 KB chunks + background auto-fetch meant dozens of slow
 * round trips before the first page painted. Larger chunks and visible-page-
 * only fetching cut that by ~8x. No other source uses these options.
 */
const PDF_OPTIONS_ARCHIVE = {
  ...PDF_OPTIONS,
  // IMPORTANT: Archive scans can exceed 1 GB. With streaming left enabled,
  // pdf.js keeps the initial HTTP 200 body alive and downloads the entire
  // document sequentially even though the proxy advertises byte ranges. The
  // UI then appears frozen at 1% for minutes. Disabling progressive streaming
  // makes pdf.js cancel that initial body after headers and use targeted 206
  // Range requests for the xref + visible pages instead. This is Archive-only;
  // every other PDF source retains the default streaming behavior above.
  disableStream: true,
  disableAutoFetch: true,
  rangeChunkSize: 1 << 19, // 512 KB range requests
};

/** Saved library files served slice by slice from a disk-backed Blob. */
const PDF_OPTIONS_BLOB = {
  cMapUrl: "/pdfjs/web/cmaps/",
  cMapPacked: true,
  standardFontDataUrl: "/pdfjs/web/standard_fonts/",
  wasmUrl: "/pdfjs/wasm/",
  disableAutoFetch: true,
  disableStream: true,
  rangeChunkSize: 1 << 20, // local reads are cheap: fewer, larger slices
  verbosity: 0,
  useSystemFonts: false,
};

const isAbortLike = (err: unknown): boolean => {
  const e = err as { name?: string; message?: string } | null | undefined;
  const text = `${e?.name || ""} ${e?.message || String(err || "")}`;
  return /AbortError|AbortException|aborted a request|operation was aborted|worker was terminated|\baborted\b/i.test(text);
};

/**
 * Android kills the WebView's in-flight sockets when the app is backgrounded.
 * A PDF that was mid-download then rejects with a transport-level error
 * ("Software caused connection abort", "Failed to fetch", "Load failed",
 * "ERR_NETWORK_CHANGED"…). That is a suspended download, NOT a broken
 * document: the student switched apps. Never show "Couldn't load the
 * document" for it — mark the load suspended and let the `app:resumed`
 * remount continue from scratch when they come back.
 */
const isTransportDeath = (err: unknown): boolean => {
  const e = err as { name?: string; message?: string } | null | undefined;
  const text = `${e?.name || ""} ${e?.message || String(err || "")}`;
  return /Software caused connection abort|connection (?:abort|reset|closed)|Failed to fetch|Load failed|NetworkError|ERR_NETWORK_CHANGED|ERR_CONNECTION_(?:ABORTED|RESET|CLOSED)|socket|ECONNRESET|TypeError: Network/i.test(
    text,
  );
};


import { computeFitPageWidth } from "../../lib/pdfFit";
import { A4_RATIO, anchorFromSavedPage, anchorScrollTop, savedPageFromAnchor, averageLuminance, findReadingAnchor, parseRgbCss, rgbCss, slotRatio, toneFromLuminance, voteSlotColor, type ColorVote, type ReadingAnchor, type Rgb, type SlotBox, type SlotTone } from "../../lib/reader/pageSlots";
import { PAGE_LAYOUT_EVENT, buildSlotLayout, layoutGeometry, leadWindow, layoutPageBoxes, publishPageGeometry, publishPageLayout, slotHeight, slotTop, visibleWindow, windowItems, type PageWindow } from "../../lib/reader/pageLayout";
import { normalizePosition, positionAtCenter, scrollTopForPosition, type ReadingPosition } from "../../lib/reader/readingPosition";
import { createWeightedCache, offscreenPixelBudget, type WeightedCache } from "../../lib/reader/bitmapCache";
import { isRevisionRetained, REVISION_RETAIN_EVENT } from "../../lib/reader/revisionRange";
import { BufferedPageCanvas, PageSlotContext, RepaintEpochContext, bitmapPixels, emptyBitmapStore, releaseBitmap, type PageBitmapStore, type PageSlotValue } from "./pdf/BufferedPageCanvas";
export { computeFitPageWidth };
import { measureContentBox, fitToContent, type ContentFit } from "../../lib/pdfContentBox";

import { isSheetsSource, isArchiveSource, pdfSizeProbeRange } from "../../lib/pdfSourceKind";
export { isSheetsSource, isArchiveSource };




interface ReaderSlots {
  /** Images of pages that left the screen, handed back when they return. */
  cache: WeightedCache<PageBitmapStore>;
  onColor: (page: number, rgb: Rgb) => void;
  onPageFailure: () => void;
}
const ReaderSlotsContext = createContext<ReaderSlots | null>(null);

/**
 * A single page slot. Its box always has the real page's shape, shows the
 * viewer colour and the page number until an image exists, and owns that
 * image: react-pdf only supplies the drawing and the link layer on top, so a
 * repaint, a width change or a document rebuild never blanks the page.
 */
function LazyPage({
  pageNumber,
  width,
  rootRef,
  onVisible,
  onRendered,
  smartFit = false,
  releaseWhenDistant = false,
  retainInRevision = true,
  pixelRatio,
  estimatedRatio,
  onRatio,
  fixedHeight = false,
}: {
  /** Height/width from the real PDF page size (document default until known). */
  estimatedRatio: number;
  onRatio?: (page: number, ratio: number) => void;
  pageNumber: number;
  width: number;
  rootRef: React.RefObject<HTMLElement | null>;
  onVisible: (page: number) => void;
  onRendered: (page: number) => void;
  smartFit?: boolean;
  releaseWhenDistant?: boolean;
  /** Keep this canvas while it sits inside an active revision range. */
  retainInRevision?: boolean;
  /** Clamped canvas DPR — keeps bitmap bytes bounded while zoomed in. */
  pixelRatio?: number;
  /** Virtualized list: the height comes only from the reader's computed layout. */
  fixedHeight?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const slots = useContext(ReaderSlotsContext);
  const render = usePageSlotVisibility({
    pageNumber,
    elementRef: ref,
    rootRef,
    releaseWhenDistant,
    retainInRevision,
    onVisible,
  });
  const [ownRatio, setOwnRatio] = useState<number | null>(null);
  const pageRatio = fixedHeight ? estimatedRatio : ownRatio ?? estimatedRatio;
  const placeholderHeight = Math.round(width * pageRatio);
  const [fit, setFit] = useState<ContentFit | null>(null);

  // The image this slot shows: taken back from the reader's cache when the page returns.
  const [store] = useState<PageBitmapStore>(() => slots?.cache.take(pageNumber) ?? emptyBitmapStore());
  const hostElRef = useRef<HTMLElement | null>(null);
  const setHost = useCallback((node: HTMLDivElement | null) => {
    hostElRef.current = node;
    if (node && store.canvas && store.canvas.parentElement !== node) node.appendChild(store.canvas);
  }, [store]);
  useEffect(() => {
    // Claim the image again if a previous cleanup of this same slot parked it.
    const parked = slots?.cache.take(pageNumber);
    if (parked && parked !== store) releaseBitmap(parked);
    const host = hostElRef.current;
    if (host && store.canvas && store.canvas.parentElement !== host) host.appendChild(store.canvas);
    return () => {
      if (!store.canvas) return;
      store.canvas.remove();
      if (slots) slots.cache.put(pageNumber, store, bitmapPixels(store));
      else releaseBitmap(store);
    };
  }, [slots, store, pageNumber]);
  // Released while distant (memory guard): the slot falls back to its colour and number.
  useEffect(() => {
    if (render || !releaseWhenDistant) return;
    releaseBitmap(store);
    ref.current?.removeAttribute("data-painted");
  }, [render, store, releaseWhenDistant]);

  const slotValue = useMemo<PageSlotValue>(() => ({
    store,
    slotRef: ref,
    hostRef: hostElRef,
    rootRef,
    pageNumber,
    onColor: slots?.onColor,
  }), [store, rootRef, pageNumber, slots]);

  // Re-measure when the available width changes (rotation / pinch commit).
  useEffect(() => { setFit(null); }, [width, smartFit]);

  const handlePageLoad = useCallback(
    (page: unknown) => {
      const loadedPage = page as { getViewport: (options: { scale: number }) => { width: number; height: number } };
      const viewport = loadedPage.getViewport({ scale: 1 });
      if (viewport.width > 0 && viewport.height > 0) {
        const ratio = viewport.height / viewport.width;
        setOwnRatio(ratio);
        onRatio?.(pageNumber, ratio);
      }
      if (!smartFit) return;
      const p = page as Parameters<typeof measureContentBox>[0];
      void (async () => {
        const box = await measureContentBox(p);
        if (!box) return;
        const vp = p.getViewport({ scale: 1 });
        const next = fitToContent(box, { width: vp.width, height: vp.height }, width);
        if (next) setFit(next);
      })();
    },
    [smartFit, width, onRatio, pageNumber]
  );

  // Fully blank sheet (trailing page of a Sheets export) — collapse it.
  if (fit?.blank) {
    return <div ref={ref} data-page={pageNumber} data-blank="true" className="mx-auto mb-2 h-px w-full bg-border/40" />;
  }

  const slotStyle = store.color ? ({ "--nb-slot-bg": store.color } as React.CSSProperties) : undefined;
  const pageNode = (pageWidth: number) => (
    <PageSlotContext.Provider value={slotValue}>
      <Page
        pageNumber={pageNumber}
        width={pageWidth}
        devicePixelRatio={pixelRatio}
        className="nb-page-layer !max-w-full"
        renderMode="custom"
        customRenderer={BufferedPageCanvas}
        onLoadSuccess={handlePageLoad}
        onLoadError={slots?.onPageFailure}
        onRenderError={slots?.onPageFailure}
        onRenderSuccess={() => onRendered(pageNumber)}
        renderAnnotationLayer
        renderTextLayer={false}
        loading=""
        error=""
      />
    </PageSlotContext.Provider>
  );

  if (fit) {
    return (
      <div
        ref={ref}
        data-page={pageNumber}
        data-page-rendered="true"
        data-painted={store.canvas ? "true" : undefined}
        className="nb-page-slot relative mx-auto overflow-hidden"
        style={{ ...slotStyle, width: fit.cropWidth, height: fit.cropHeight }}
      >
        <span className="nb-slot-num" aria-hidden="true">{pageNumber}</span>
        <div className="relative" style={{ transform: `translate(${-fit.offsetX}px, ${-fit.offsetY}px)`, width: fit.renderWidth, height: Math.round(fit.renderWidth * pageRatio) }}>
          <div ref={setHost} className="nb-page-bitmap" />
          {pageNode(fit.renderWidth)}
        </div>
      </div>
    );
  }

  return (
    <div
      ref={ref}
      data-page={pageNumber}
      data-page-rendered={render ? "true" : "false"}
      data-painted={store.canvas ? "true" : undefined}
      className="nb-page-slot relative mx-auto w-full overflow-hidden"
      style={{ ...slotStyle, maxWidth: width, height: placeholderHeight }}
    >
      <span className="nb-slot-num" aria-hidden="true">{pageNumber}</span>
      <div ref={setHost} className="nb-page-bitmap" />
      {render ? pageNode(width) : null}
    </div>
  );
}

/**
 * Fast, in-React PDF renderer. No iframe, no viewer.html, no postMessage.
 * Local files (capacitor://, file://) are materialised into blob URLs so the
 * pdf.js worker can read them; remote URLs stream via range requests.
 */
/** A position waiting to be put on screen: at the top edge (reloads, older saves) or under the middle (saved position). */
type PendingRestore = ReadingAnchor & { center?: boolean };

type SizedPdfDoc = {
  getPage: (n: number) => Promise<{ getViewport: (o: { scale: number }) => { width: number; height: number } }>;
};

const FastPdfReader = forwardRef<FastPdfReaderHandle, Props>(
  ({ url, title, showLoadingOverlay = true, onSurfaceTap, onFirstByte, initialPage, onPageChange, initialPosition, onPositionChange, onReady, onZoomChange, bottomControlsPadding = 0, topControlsPadding = 0, readerId }, ref) => {
    const scrollRef = useRef<HTMLDivElement>(null);
    /** pdf.js document proxy — used for in-reader text search. */
    const pdfDocRef = useRef<{
      numPages: number;
      getPage: (n: number) => Promise<{ getTextContent: () => Promise<{ items: unknown[] }> }>;
    } | null>(null);

    // State mirror of the scroll surface node: lets effects re-run once the
    // surface actually mounts (it does not exist during the loading branch).
    const [surfaceEl, setSurfaceEl] = useState<HTMLDivElement | null>(null);
    const setScrollEl = useCallback((node: HTMLDivElement | null) => {
      scrollRef.current = node;
      setSurfaceEl(node);
    }, []);

    const [numPages, setNumPages] = useState(0);
    // Real page sizes: page 1 sets the default for every unrendered slot and a
    // background pass fills in mixed-size pages, so jumps land on the right page.
    const ratioKey = `nb-pdf-ratio:${url.slice(0, 200)}`;
    const ratioKeyRef = useRef(ratioKey);
    ratioKeyRef.current = ratioKey;
    // Remembered from the last open so the first frame never lays slots out as A4 and then shrinks.
    const [defaultRatio, setDefaultRatio] = useState(() => {
      try { const v = Number(localStorage.getItem(ratioKey)); return v > 0.1 && v < 10 ? v : A4_RATIO; } catch { return A4_RATIO; }
    });
    const [pageRatios, setPageRatios] = useState<number[]>([]);
    const knownRatiosRef = useRef<number[]>([]);
    const ratioEstimateRef = useRef({ pageRatios, defaultRatio });
    ratioEstimateRef.current = { pageRatios, defaultRatio };
    const ratioFixesRef = useRef<Map<number, number>>(new Map());
    const ratioFixFrameRef = useRef(0);
    const virtualRef = useRef(false);
    const handleRatio = useCallback((page: number, ratio: number) => {
      knownRatiosRef.current[page - 1] = ratio;
      if (!virtualRef.current) return;
      // The computed layout must match the real page: correct a wrong estimate once it is known.
      const estimate = slotRatio(ratioEstimateRef.current.pageRatios, page - 1, ratioEstimateRef.current.defaultRatio);
      if (Math.abs(estimate - ratio) < 0.004) return;
      ratioFixesRef.current.set(page - 1, ratio);
      if (ratioFixFrameRef.current) return;
      ratioFixFrameRef.current = requestAnimationFrame(() => {
        ratioFixFrameRef.current = 0;
        const fixes = Array.from(ratioFixesRef.current);
        ratioFixesRef.current.clear();
        setPageRatios((prev) => {
          const next = prev.slice();
          for (const [index, value] of fixes) next[index] = value;
          return next;
        });
      });
    }, []);
    useEffect(() => () => { if (ratioFixFrameRef.current) cancelAnimationFrame(ratioFixFrameRef.current); }, []);
    // Placeholder tone learned from rendered pages so dark slides never flash white.
    const toneKey = `nb-pdf-tone:${url.slice(0, 200)}`;
    const [slotTone, setSlotTone] = useState<SlotTone | null>(() => {
      try { const v = localStorage.getItem(toneKey); return v === "dark" || v === "light" ? v : null; } catch { return null; }
    });
    const toneSamplesRef = useRef(0);
    // Most common page background of this document: what an unpainted page will most likely look like.
    const docColorKey = `nb-pdf-bg:${url.slice(0, 200)}`;
    const [docColor, setDocColor] = useState<string | null>(() => {
      try { const v = localStorage.getItem(docColorKey); return parseRgbCss(v) ? v : null; } catch { return null; }
    });
    const colorVotesRef = useRef<{ votes: Map<string, ColorVote>; seen: Set<number>; url: string }>({ votes: new Map(), seen: new Set(), url });
    const handleSlotColor = useCallback((page: number, rgb: Rgb) => {
      const state = colorVotesRef.current;
      const css = rgbCss(voteSlotColor(state.votes, state.seen, rgb, page));
      setDocColor((prev) => {
        if (prev === css) return prev;
        try { localStorage.setItem(`nb-pdf-bg:${state.url.slice(0, 200)}`, css); } catch { /* storage full or blocked */ }
        return css;
      });
    }, []);
    // Images of pages that scrolled away, so coming back shows them at once.
    const [bitmapCache] = useState(() =>
      createWeightedCache<PageBitmapStore>(
        offscreenPixelBudget(typeof navigator === "undefined" ? undefined : (navigator as unknown as { deviceMemory?: number }).deviceMemory),
        releaseBitmap,
      ));
    useEffect(() => {
      bitmapCache.clear();
      colorVotesRef.current = { votes: new Map(), seen: new Set(), url };
      try { const v = localStorage.getItem(`nb-pdf-bg:${url.slice(0, 200)}`); setDocColor(parseRgbCss(v) ? v : null); } catch { setDocColor(null); }
      return () => bitmapCache.clear();
    }, [url, bitmapCache]);
    // Bumped on app resume: mounted pages repaint in place, keeping their image until the new one is ready.
    const [repaintEpoch, setRepaintEpoch] = useState(0);
    const lastResumeAtRef = useRef(0);
    const resumeRebuiltRef = useRef(true);
    const [error, setError] = useState<string | null>(null);
    const errorRef = useRef<string | null>(null);
    errorRef.current = error;
    /** Set when the failure can only be resolved outside the app (Drive download disabled). */
    const [errorAction, setErrorAction] = useState<{ label: string; url: string; exclusive?: boolean } | null>(null);
    /**
     * Drive files with downloads disabled can still be READ through Drive's
     * own embeddable preview (`/preview` sends no X-Frame-Options), so instead
     * of a dead-end error we render that preview inline.
     */
    const [drivePreviewUrl, setDrivePreviewUrl] = useState<string | null>(null);

    const [progress, setProgress] = useState<number | null>(null);
    const [fallbackData, setFallbackData] = useState<Uint8Array | null>(null);
    const [fallbackLoading, setFallbackLoading] = useState(false);
    const [accessToken, setAccessToken] = useState<string | null>(null);
    // Bumped on every app resume. Android can evict the WebView's backing
    // canvas while the app is backgrounded (and FLAG_SECURE's privacy
    // overlay can leave a stale black surface behind), so the page canvases
    // come back blank/black. Re-keying <Document> forces a clean repaint.
    const [resumeEpoch, setResumeEpoch] = useState(0);
    /**
     * True while the document load was cut short by the app going to the
     * background (socket death). The overlay shows "paused" copy instead of an
     * error, and the load auto-continues on `app:resumed`.
     */
    const [suspended, setSuspended] = useState(false);
    /** Mirror of `suspended` readable inside async callbacks without stale closures. */
    const suspendedRef = useRef(false);
    useEffect(() => { suspendedRef.current = suspended; }, [suspended]);
    /** Set whenever the page is hidden — proves a later transport error was a background kill. */
    const wentHiddenRef = useRef(false);

    useEffect(() => {
      const onHidden = () => {
        if (document.visibilityState === "hidden") wentHiddenRef.current = true;
      };
      document.addEventListener("visibilitychange", onHidden);
      window.addEventListener("app:paused", onHidden);
      return () => {
        document.removeEventListener("visibilitychange", onHidden);
        window.removeEventListener("app:paused", onHidden);
      };
    }, []);

    useEffect(() => {
      const onResumed = () => {
        wentHiddenRef.current = false;
        // Fresh network on resume → fresh silent-retry budget.
        transportRetriesRef.current = 0;
        // A background-suspended load must be allowed to try the byte
        // fallback again — the previous attempt died with the socket, not
        // because the bytes were bad.
        if (suspended) {
          triedByteFallback.current = false;
          setSuspended(false);
          setError(null);
          setProgress(null);
        }
        lastResumeAtRef.current = Date.now();
        // Images kept for off-screen pages may have been evicted with the surface.
        bitmapCache.clear();
        if (numPagesRef.current > 0 && !suspended && !errorRef.current) {
          // The document is open: repaint its pages where they are instead of
          // tearing the whole reader down (that blanked the screen and lost the page).
          resumeRebuiltRef.current = false;
          setRepaintEpoch((n) => n + 1);
          addBreadcrumb("pdf", "resume:repaint", {});
          return;
        }
        resumeRebuiltRef.current = true;
        setResumeEpoch((n) => n + 1);
        addBreadcrumb("pdf", "resume:remount", { suspended });
      };
      window.addEventListener("app:resumed", onResumed);
      return () => window.removeEventListener("app:resumed", onResumed);
    }, [suspended, bitmapCache]);
    // A page that cannot load or draw shortly after a resume means the document's
    // connection died in the background: rebuild it once, as before.
    const handlePageFailure = useCallback(() => {
      if (resumeRebuiltRef.current || Date.now() - lastResumeAtRef.current > 30_000) return;
      resumeRebuiltRef.current = true;
      setResumeEpoch((n) => n + 1);
      addBreadcrumb("pdf", "resume:remount-after-page-failure", {});
    }, []);
    const readerSlots = useMemo<ReaderSlots>(() => ({ cache: bitmapCache, onColor: handleSlotColor, onPageFailure: handlePageFailure }), [bitmapCache, handleSlotColor, handlePageFailure]);

    // React-PDF performs its own worker requests, so it cannot rely on the
    // async module-level `?token=` cache being ready on the first render.
    // Supplying the current session as an Authorization header closes that
    // startup race and also remounts the document after automatic JWT refresh.
    useEffect(() => {
      let alive = true;
      void supabase.auth.getSession().then(({ data: sessionData }) => {
        if (alive) setAccessToken(sessionData.session?.access_token ?? null);
      }).catch(() => {
        if (alive) setAccessToken(null);
      });
      const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
        if (alive) setAccessToken(session?.access_token ?? null);
      });
      return () => {
        alive = false;
        authListener.subscription.unsubscribe();
      };
    }, []);

    const didJump = useRef(false);
    // Read through refs so the scroll tracker and the document reset see the latest values.
    const initialPageRef = useRef(initialPage);
    initialPageRef.current = initialPage;
    const onPageChangeRef = useRef(onPageChange);
    onPageChangeRef.current = onPageChange;
    const initialPositionRef = useRef(initialPosition);
    initialPositionRef.current = initialPosition;
    const onPositionChangeRef = useRef(onPositionChange);
    onPositionChangeRef.current = onPositionChange;
    /** Where a freshly opened document starts: the saved middle-of-screen position, else the older top-edge page. */
    const initialRestore = useCallback((): PendingRestore | null => {
      const position = normalizePosition(initialPositionRef.current);
      if (position) return { index: position.page - 1, fraction: position.offset, center: true };
      return anchorFromSavedPage(initialPageRef.current);
    }, []);
    const hasSavedStart = () => !!normalizePosition(initialPositionRef.current) || (initialPageRef.current ?? 0) > 1;
    /** True from the moment a document is parsed until its saved position is on screen: the pages stay hidden meanwhile. */
    const [restorePending, setRestorePending] = useState(false);
    /** The first page image of this document is on screen: the single loading state ends here. */
    const [firstPaint, setFirstPaint] = useState(false);
    const lastResetUrlRef = useRef<string | null>(null);
    const loadedDocRef = useRef<string | null>(null);
    const sawFirstByte = useRef(false);
    const triedByteFallback = useRef(false);
    // Total file size in bytes, discovered by a 1-byte Range probe. Used so
    // the reader can show a REAL percentage even when the browser can't read
    // a Content-Length off the streaming response (chunked proxies).
    const probedTotalRef = useRef<number>(0);
    const lastProgressAtRef = useRef<number>(Date.now());
    const readyFiredRef = useRef(false);
    const fallbackAbortRef = useRef<AbortController | null>(null);
    const archiveStallRetriesRef = useRef(0);
    /** Bounded silent retries for transport-level socket deaths (flaky mobile network). */
    const transportRetriesRef = useRef(0);
    const transportRetryTimerRef = useRef<number | null>(null);

    const [retryNonce, setRetryNonce] = useState(0);
    const { src, data, blob: sourceBlob, loading: resolving, error: resolveError } = useLocalPdfSource(url, retryNonce);

    /**
     * Safety net: any terminal error on a Drive-backed source falls back to the
     * read-only Drive preview, even when the typed probe failed (aborted fetch,
     * offline blip, non-JSON gateway error). Without this the second open of a
     * download-disabled file showed a dead-end "Could not load PDF." card.
     */
    useEffect(() => {
      if (!error || drivePreviewUrl) return;
      const preview = drivePreviewFromSource(src);
      if (preview) setDrivePreviewUrl(preview);
    }, [error, drivePreviewUrl, src]);

    /**
     * Once the read-only Drive preview is on screen the failure is fully
     * handled INSIDE the reader. Tell the host shell so it drops its own
     * "Couldn't load the document" overlay + toast, which otherwise covered
     * the perfectly readable preview.
     */
    useEffect(() => {
      if (!drivePreviewUrl) return;
      emitPdfLifecycle("pdf-handled", readerId, { message: error ?? undefined, handled: true });
    }, [drivePreviewUrl, error, readerId]);

    const route = readerRouteForUrl(url);

    useEffect(() => () => {
      if (transportRetryTimerRef.current) window.clearTimeout(transportRetryTimerRef.current);
    }, []);

    /**
     * A socket abort is a network hiccup, not a broken document. Retry silently
     * (max 2) while keeping the progress overlay alive — never dispatch
     * `pdf-error`, so the parent DocumentReader doesn't flash "Couldn't load
     * the document" for a recoverable failure.
     */
    const scheduleTransportRetry = useCallback((message: string): boolean => {
      if (transportRetriesRef.current >= 2) return false;
      transportRetriesRef.current += 1;
      const attempt = transportRetriesRef.current;
      addBreadcrumb("pdf", "transport-retry", { attempt, message: message.slice(0, 120) });
      traceReader(route, "retrying", "transport-death-retry", { attempt, message: message.slice(0, 120) });
      setError(null);
      // Keep the parent's error watchdog fed while we back off.
      try {
        emitPdfLifecycle("pdf-progress", readerId, { percent: -1, phase: "retrying", measured: false });
      } catch { /* noop */ }
      if (transportRetryTimerRef.current) window.clearTimeout(transportRetryTimerRef.current);
      transportRetryTimerRef.current = window.setTimeout(() => {
        transportRetryTimerRef.current = null;
        triedByteFallback.current = false;
        setFallbackData(null);
        setRetryNonce((n) => n + 1);
      }, 800 * attempt);
      return true;
    }, [readerId, route]);

    // NOTE: the imperative handle is installed further down, after the zoom
    // state it exposes exists (see "Reader imperative API").


    // Lazy-init so the very first render already uses the viewport width
    // (avoids the brief 800px overshoot that clipped the page on mobile).
    const [pageWidth, setPageWidth] = useState<number>(() => {
      if (typeof window === "undefined") return 800;
      // Desktop only: fit the reader's width (small side padding) instead of the 1100px mobile cap.
      if (isDesktopReader()) return computeDesktopFitWidth(window.innerWidth);
      return computeFitPageWidth(window.visualViewport?.width ?? window.innerWidth);
    });
    /** Desktop/laptop (>= 1024px) rules live behind this flag; phones and tablets never take them. */
    const desktop = useIsDesktopReader();

    // ── Pinch-to-zoom (2-finger). No UI controls. Smooth: live CSS transform
    // during pinch (no React re-render → no flicker), then commit on release
    // so PDF.js re-rasterises the canvas at the new resolution (crisp, not blurry).
    // Phones and desktops keep separate zoom memories, and a phone always opens at fit-width:
    // a desktop zoom carried onto a 390px screen opened the page wider than the screen.
    const phoneViewport = typeof window !== "undefined" && Math.min(window.innerWidth, window.innerHeight) < 768;
    const ZOOM_KEY = phoneViewport ? "nb_pdf_zoom_phone" : "nb_pdf_zoom";
    const pagesWrapperRef = useRef<HTMLDivElement>(null);
    const [zoom, setZoom] = useState<number>(() => {
      if (typeof window === "undefined" || phoneViewport) return MIN_ZOOM;
      // Desktop always opens at fit width.
      if (isDesktopReader()) return 1;
      const v = parseFloat(localStorage.getItem(ZOOM_KEY) || "");
      // MIN_ZOOM is 1 (= fit width = 100%): below 100% the page renders too
      // small to read on a phone, so 100% is both the default and the floor.
      // Legacy stored values below 1 are normalised up to 1.
      return Number.isFinite(v) && v > 0 ? Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v)) : MIN_ZOOM;
    });
    const commitZoom = useCallback((next: number) => {
      // Desktop allows 50%–300%; phones and tablets keep 100% as the floor.
      const v = isDesktopReader() ? clampDesktopZoom(next) : clampZoom(next);
      setZoom(v);
      try { localStorage.setItem(ZOOM_KEY, String(v)); } catch { /* ignore */ }
    }, []);

    const pinchRef = useRef<{ startDist: number; startZoom: number; live: number } | null>(null);
    // Focal point of the active gesture, expressed in *content* coordinates
    // (unzoomed). On commit we restore this point under the same viewport
    // offset so the page grows around the fingers, Drive-style, instead of
    // around the top-centre of the document.
    const focalRef = useRef<{ cx: number; cy: number; vx: number; vy: number } | null>(null);
    // The focal point is remembered as a page + fraction and put back in the same commit that
    // changes the page sizes (layout effect below). Restoring it a frame later painted one
    // frame of a far-away page at the old scroll offset.
    const zoomAnchorRef = useRef<{ anchor: ReadingAnchor | null; k: number; cx: number; cy: number; vx: number; vy: number } | null>(null);
    const slotBoxAtRef = useRef<(index: number) => SlotBox | null>(() => null);
    const slotCountRef = useRef<() => number>(() => 0);
    const anchorAfterCommit = useCallback((prevZoom: number, nextZoom: number) => {
      const el = scrollRef.current;
      const f = focalRef.current;
      if (!el || !f || prevZoom <= 0) return;
      zoomAnchorRef.current = { ...f, k: nextZoom / prevZoom, anchor: findReadingAnchor(slotCountRef.current(), slotBoxAtRef.current, f.cy) };
    }, []);
    useEffect(() => {
      const el = scrollRef.current;
      const wrap = pagesWrapperRef.current;
      if (!el || !wrap) return;
      const dist = (t: TouchList) => {
        const a = t[0], b = t[1];
        return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      };
      const setFocal = (clientX: number, clientY: number) => {
        const r = el.getBoundingClientRect();
        const vx = clientX - r.left;
        const vy = clientY - r.top;
        focalRef.current = { cx: el.scrollLeft + vx, cy: el.scrollTop + vy, vx, vy };
      };
      // Double-tap to toggle zoom (1x ↔ 2x) — single-hand alternative to pinch.
      let lastTapAt = 0;
      const onTap = (e: TouchEvent) => {
        if (e.touches.length !== 0 || e.changedTouches.length !== 1) return;
        if (pinchRef.current) return;
        const now = Date.now();
        if (now - lastTapAt < 300) {
          lastTapAt = 0;
          const t = e.changedTouches[0];
          setFocal(t.clientX, t.clientY);
          const next = zoom > 1.25 ? 1 : 2;
          anchorAfterCommit(zoom, next);
          commitZoom(next);
        } else {
          lastTapAt = now;
        }
      };
      const onTs = (e: TouchEvent) => {
        if (e.touches.length === 2) {
          pinchRef.current = { startDist: dist(e.touches), startZoom: zoom, live: zoom };
          const a = e.touches[0], b = e.touches[1];
          setFocal((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2);
          wrap.style.willChange = "transform";
        }
      };
      const onTm = (e: TouchEvent) => {
        if (e.touches.length === 2 && pinchRef.current) {
          e.preventDefault();
          const r = dist(e.touches) / pinchRef.current.startDist;
          const live = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, pinchRef.current.startZoom * r));
          pinchRef.current.live = live;
          // Live preview only — relative to the already-committed zoom.
          const rel = live / zoom;
          // The wrapper's transform-origin is top-left, so a bare scale()
          // grows the page away from the fingers and the content visibly
          // jumps back into place on release (the commit re-anchors on the
          // focal point). Counter-translate by the focal point's own growth
          // so the pixel under the fingers stays put during the gesture.
          const f = focalRef.current;
          const tx = f ? -f.cx * (rel - 1) : 0;
          const ty = f ? -f.cy * (rel - 1) : 0;
          wrap.style.transform = `translate(${tx}px, ${ty}px) scale(${rel})`;
        }
      };
      const onTe = () => {
        if (pinchRef.current) {
          const committed = pinchRef.current.live;
          pinchRef.current = null;
          wrap.style.transform = "";
          wrap.style.willChange = "";
          if (Math.abs(committed - zoom) > 0.01) {
            anchorAfterCommit(zoom, committed);
            commitZoom(committed);
          }
        }
      };
      // Trackpad pinch / ctrl+wheel on web. Non-passive so the browser's own
      // page zoom never fires. deltaMode is normalised (Firefox reports lines).
      const onWheel = (e: WheelEvent) => {
        if (!e.ctrlKey) return;
        // Desktop handles Ctrl + wheel for the whole reader in its own effect below.
        if (isDesktopReader()) return;
        e.preventDefault();
        const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1);
        const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom * Math.exp(-dy * 0.002)));
        if (Math.abs(next - zoom) < 0.005) return;
        setFocal(e.clientX, e.clientY);
        anchorAfterCommit(zoom, next);
        commitZoom(next);
      };
      el.addEventListener("touchstart", onTs, { passive: true });
      el.addEventListener("touchmove", onTm, { passive: false });
      el.addEventListener("touchend", onTe, { passive: true });
      el.addEventListener("touchcancel", onTe, { passive: true });
      el.addEventListener("touchend", onTap, { passive: true });
      el.addEventListener("wheel", onWheel, { passive: false });
      return () => {
        el.removeEventListener("touchstart", onTs);
        el.removeEventListener("touchmove", onTm);
        el.removeEventListener("touchend", onTe);
        el.removeEventListener("touchcancel", onTe);
        el.removeEventListener("touchend", onTap);
        el.removeEventListener("wheel", onWheel);
      };
    }, [zoom, commitZoom, anchorAfterCommit]);

    // ── Reader imperative API ───────────────────────────────────────────────
    // Zoom buttons, page jump and text search live in the reader chrome
    // (DocReaderShell), so they drive this component through the handle.
    // Everything reads through refs: the handle is installed once and must not
    // capture stale zoom/page values.
    const zoomRef = useRef(zoom);
    zoomRef.current = zoom;
    const commitZoomRef = useRef(commitZoom);
    commitZoomRef.current = commitZoom;
    const numPagesRef = useRef(0);
    /** Computed slot position for jumps (virtualized list); null when pages are measured in the DOM. */
    const jumpBoxRef = useRef<(index: number) => { top: number; height: number } | null>(() => null);
    const wrapperTopRef = useRef<() => number>(() => 0);
    const textCacheRef = useRef<Map<number, string>>(new Map());

    /** Re-read the committed surface instead of trusting an earlier viewport
     * event. Android's full-screen transition can report the old inset width
     * for several frames after the reader is already visible. */
    const measureFitWidth = useCallback(() => {
      const el = scrollRef.current;
      const visualWidth = window.visualViewport?.width ?? window.innerWidth;
      const visualHeight = window.visualViewport?.height ?? window.innerHeight;
      if (isDesktopReader()) {
        setPageWidth(computeDesktopFitWidth(el?.clientWidth || window.innerWidth));
      } else {
        setPageWidth(computeFitPageWidth(visualWidth, el?.clientWidth ?? 0, visualHeight));
        // A window narrowed from desktop size may still hold a desktop-only zoom below 100%.
        if (zoomRef.current < MIN_ZOOM) commitZoomRef.current(MIN_ZOOM);
      }
      // At 100% the document is exactly as wide as its scroll surface. Clear
      // any offset left by pinch-zoom/rotation or the first letters on the
      // left stay clipped even though the zoom pill reads 100%.
      if (el && zoomRef.current <= MIN_ZOOM) el.scrollLeft = 0;
    }, []);

    useEffect(() => { onZoomChange?.(zoom); }, [zoom, onZoomChange]);
    useEffect(() => { textCacheRef.current = new Map(); }, [src]);

    /** Anchor a programmatic zoom on the centre of the viewport. */
    const zoomAroundCentre = useCallback((next: number) => {
      const el = scrollRef.current;
      const prev = zoomRef.current;
      const v = isDesktopReader() ? clampDesktopZoom(next) : clampZoom(next);
      if (Math.abs(v - prev) < 0.005) return;
      if (el) {
        const vx = el.clientWidth / 2;
        const vy = el.clientHeight / 2;
        focalRef.current = { cx: el.scrollLeft + vx, cy: el.scrollTop + vy, vx, vy };
        anchorAfterCommit(prev, v);
      }
      commitZoom(v);
    }, [anchorAfterCommit, commitZoom]);

    // ── Desktop zoom input ──────────────────────────────────────────────────
    // Ctrl + wheel anywhere over the reader and Ctrl +/-/0 zoom the PDF instead
    // of the browser page. Registered on desktop only.
    useEffect(() => {
      if (!desktop) return;
      const el = surfaceEl;
      if (!el) return;
      const scope = el.closest<HTMLElement>("[data-reader-zoom-scope]") ?? el;
      const usable = () => el.isConnected && el.clientHeight > 0;
      const onWheel = (e: WheelEvent) => {
        if (!e.ctrlKey) return;
        e.preventDefault();
        if (!usable()) return;
        const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 100 : 1);
        const prev = zoomRef.current;
        const next = clampDesktopZoom(prev * Math.exp(-dy * 0.002));
        if (Math.abs(next - prev) < 0.005) return;
        const r = el.getBoundingClientRect();
        const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
        const vx = inside ? e.clientX - r.left : el.clientWidth / 2;
        const vy = inside ? e.clientY - r.top : el.clientHeight / 2;
        focalRef.current = { cx: el.scrollLeft + vx, cy: el.scrollTop + vy, vx, vy };
        anchorAfterCommit(prev, next);
        commitZoom(next);
      };
      const onKey = (e: KeyboardEvent) => {
        if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
        const dir = e.key === "+" || e.key === "=" ? 1 : e.key === "-" || e.key === "_" ? -1 : e.key === "0" ? 0 : null;
        if (dir === null || !usable()) return;
        e.preventDefault();
        if (dir === 0) {
          focalRef.current = null;
          measureFitWidth();
          zoomAroundCentre(1);
        } else {
          zoomAroundCentre(nextDesktopZoomStep(zoomRef.current, dir));
        }
      };
      scope.addEventListener("wheel", onWheel, { passive: false });
      window.addEventListener("keydown", onKey);
      return () => {
        scope.removeEventListener("wheel", onWheel);
        window.removeEventListener("keydown", onKey);
      };
    }, [desktop, surfaceEl, anchorAfterCommit, commitZoom, measureFitWidth, zoomAroundCentre]);

    useImperativeHandle(ref, () => ({
      getScrollEl: () => scrollRef.current,
      getIframeEl: () => null,
      getZoom: () => zoomRef.current,
      zoomBy: (factor: number) => zoomAroundCentre(zoomRef.current * factor),
      fitWidth: () => {
        // Cancel any pending pinch anchor before returning to fit-width. Its
        // queued animation frame could otherwise restore the old zoomed
        // scrollLeft after this reset and clip the left edge at 100%.
        focalRef.current = null;
        if (scrollRef.current) scrollRef.current.scrollLeft = 0;
        measureFitWidth();
        // Always normalise persisted manual zoom on an explicit fit command;
        // zoomAroundCentre intentionally no-ops at 1 and therefore cannot be
        // responsible for the final post-rotation width measurement.
        commitZoom(1);
        requestAnimationFrame(() => {
          if (scrollRef.current && zoomRef.current <= MIN_ZOOM) scrollRef.current.scrollLeft = 0;
        });
      },
      getNumPages: () => numPagesRef.current,
      goToPage: (page: number) => {
        const root = scrollRef.current;
        if (!root) return;
        const target = Math.max(1, Math.min(numPagesRef.current || page, page));
        const box = jumpBoxRef.current(target - 1);
        if (box) {
          // Land the page's first line below the space kept clear for the top bar.
          const top = Math.max(0, box.top - Math.max(8, wrapperTopRef.current()));
          // A long smooth scroll would drag every page in between through the renderer.
          const far = Math.abs(top - root.scrollTop) > root.clientHeight * 3;
          root.scrollTo({ top, behavior: far ? "auto" : "smooth" });
          return;
        }
        const node = root.querySelector<HTMLElement>(`[data-page="${target}"]`);
        if (node) root.scrollTo({ top: Math.max(0, node.offsetTop - 8), behavior: "smooth" });
        else if (numPagesRef.current > 0) {
          // Slot not mounted yet (virtualised): approximate by proportion.
          const max = root.scrollHeight - root.clientHeight;
          root.scrollTo({ top: (max * (target - 1)) / numPagesRef.current });
        }
      },
      findPages: async (query: string) => {
        const doc = pdfDocRef.current;
        if (!doc) return [];
        return searchPdfPages(doc, numPagesRef.current, query, textCacheRef.current);
      },
    }), [commitZoom, measureFitWidth, zoomAroundCentre]);

    const renderWidth = Math.round(pageWidth * zoom);

    // ── Rotation anchor ─────────────────────────────────────────────────────
    // Every slot height scales with width, so a raw scrollTop lands on another
    // page after rotation. Track page + fraction at the top edge and restore it
    // when the width changes (zoom keeps its own focal anchoring).
    const readingAnchorRef = useRef<ReadingAnchor | null>(null);
    // Last real reading position, kept while the document itself reloads (app
    // resume, network retry, switch to the downloaded copy). Those reloads
    // empty the scroller for a moment, which used to leave the reader on page 1.
    const reloadAnchorRef = useRef<ReadingAnchor | null>(null);
    const pendingReloadAnchorRef = useRef<PendingRestore | null>(null);
    const [loadEpoch, setLoadEpoch] = useState(0);
    // ── Virtualized page list ───────────────────────────────────────────────
    // Every page's position is computed from its real shape, so only the pages
    // near the viewport need to exist in the DOM (Sheets exports crop each page
    // to its content, so their heights are not known up front: they stay as-is).
    const virtual = !isSheetsSource(url);
    virtualRef.current = virtual;
    const layout = useMemo(
      () => buildSlotLayout(virtual ? numPages : 0, (i) => Math.round(renderWidth * slotRatio(pageRatios, i, defaultRatio))),
      [virtual, numPages, renderWidth, pageRatios, defaultRatio],
    );
    const layoutRef = useRef(layout);
    layoutRef.current = layout;
    const wrapperTop = useCallback(() => pagesWrapperRef.current?.offsetTop ?? 0, []);
    wrapperTopRef.current = wrapperTop;
    const [pageWindow, setPageWindow] = useState<PageWindow>({ start: 0, end: 3 });
    const [retainedWindow, setRetainedWindow] = useState<PageWindow | null>(null);
    const lastScrollRef = useRef({ y: 0, at: 0 });
    const updateWindow = useCallback(() => {
      const el = scrollRef.current;
      const current = layoutRef.current;
      if (!el || !current.count) return;
      const y = el.scrollTop - wrapperTop();
      const now = performance.now();
      const last = lastScrollRef.current;
      // Distance covered since the previous scroll event: how far ahead the next frames will land.
      const delta = now - last.at < 120 ? y - last.y : 0;
      lastScrollRef.current = { y, at: now };
      const base = visibleWindow(current, y, el.clientHeight, Math.max(600, el.clientHeight), 2);
      const next = leadWindow(current, base, y, el.clientHeight, Math.max(-16000, Math.min(16000, delta * 3)));
      setPageWindow((prev) => (prev.start === next.start && prev.end === next.end ? prev : next));
    }, [wrapperTop]);
    // While a saved position waits to be restored, the restore itself mounts the right pages:
    // deriving the window from scrollTop 0 here would mount page 1 first.
    useLayoutEffect(() => { if (!pendingReloadAnchorRef.current) updateWindow(); }, [layout, surfaceEl, updateWindow]);
    useEffect(() => {
      const el = surfaceEl;
      if (!el) return;
      // Pages inside a running revision range stay mounted so their images survive every round.
      const readRetained = () => {
        const match = /^(\d+)-(\d+)$/.exec(el.dataset.revisionRetain ?? "");
        setRetainedWindow(match ? { start: Number(match[1]) - 1, end: Number(match[2]) - 1 } : null);
      };
      readRetained();
      let settleTimer = 0;
      // A fling can cross several page slots in a frame. Commit the new window
      // before the browser paints, so the viewport never lands in a bare spacer.
      const onScrollWindow = () => {
        flushSync(updateWindow);
        if (settleTimer) window.clearTimeout(settleTimer);
        settleTimer = window.setTimeout(() => {
          settleTimer = 0;
          // Drop the directional lead after motion stops so a long jump never
          // leaves dozens of offscreen slots mounted indefinitely.
          lastScrollRef.current = { y: el.scrollTop - wrapperTop(), at: performance.now() };
          updateWindow();
        }, 120);
      };
      el.addEventListener("scroll", onScrollWindow, { passive: true });
      el.addEventListener(REVISION_RETAIN_EVENT, readRetained);
      window.addEventListener("resize", updateWindow);
      return () => {
        el.removeEventListener("scroll", onScrollWindow);
        el.removeEventListener(REVISION_RETAIN_EVENT, readRetained);
        window.removeEventListener("resize", updateWindow);
        if (settleTimer) window.clearTimeout(settleTimer);
      };
    }, [surfaceEl, updateWindow]);
    useEffect(() => {
      const el = surfaceEl;
      if (!el || !layout.count) return;
      publishPageLayout(el, () => layoutPageBoxes(layoutRef.current, wrapperTop()));
      publishPageGeometry(el, () => layoutGeometry(layoutRef.current, wrapperTop()));
      return () => { publishPageLayout(el, null); publishPageGeometry(el, null); };
    }, [surfaceEl, layout.count, wrapperTop]);
    // Page positions changed (parsed, zoom, rotation, corrected size): the page counter recomputes at once.
    useEffect(() => { surfaceEl?.dispatchEvent(new Event(PAGE_LAYOUT_EVENT)); }, [surfaceEl, layout]);
    const listItems = useMemo(
      () => (layout.count ? windowItems(layout, retainedWindow && zoom <= 1.5 ? [pageWindow, retainedWindow] : [pageWindow]) : null),
      [layout, pageWindow, retainedWindow, zoom],
    );

    const slotBoxAt = useCallback((index: number) => {
      const el = scrollRef.current;
      const current = layoutRef.current;
      if (current.count) {
        if (!el || index < 0 || index >= current.count) return null;
        return { top: wrapperTop() + slotTop(current, index), height: slotHeight(current, index) };
      }
      const child = pagesWrapperRef.current?.children[index] as HTMLElement | undefined;
      if (!el || !child) return null;
      const rect = child.getBoundingClientRect();
      return { top: rect.top - el.getBoundingClientRect().top + el.scrollTop, height: rect.height };
    }, [wrapperTop]);
    useEffect(() => {
      const el = surfaceEl;
      if (!el) return;
      let raf = 0;
      const track = () => {
        raf = 0;
        const count = layoutRef.current.count || (pagesWrapperRef.current?.children.length ?? 0);
        const anchor = findReadingAnchor(count, slotBoxAt, el.scrollTop);
        readingAnchorRef.current = anchor;
        if (anchor && !pendingReloadAnchorRef.current) reloadAnchorRef.current = anchor;
        // Save the exact position (page + how far into it), but never while the
        // saved position is still waiting to be restored: that would overwrite it with page 1.
        const restoring = !!pendingReloadAnchorRef.current || (!didJump.current && hasSavedStart());
        if (restoring) return;
        // Same rule as the page counter: the page under the middle of the screen, plus the offset inside it.
        const position = positionAtCenter(count, slotBoxAt, el.scrollTop, el.clientHeight, el.scrollHeight - el.clientHeight);
        if (position) {
          onPageChangeRef.current?.(position.page);
          onPositionChangeRef.current?.(position);
        }
      };
      const onScroll = () => { if (!raf) raf = requestAnimationFrame(track); };
      el.addEventListener("scroll", onScroll, { passive: true });
      el.addEventListener(PAGE_LAYOUT_EVENT, onScroll);
      const flush = () => { if (raf) cancelAnimationFrame(raf); raf = 0; track(); };
      const onHide = () => { if (document.hidden) flush(); };
      window.addEventListener("pagehide", flush);
      document.addEventListener("visibilitychange", onHide);
      return () => {
        // Close can beat the pending scroll frame; save the actual last position, not its predecessor.
        flush();
        el.removeEventListener("scroll", onScroll);
        el.removeEventListener(PAGE_LAYOUT_EVENT, onScroll);
        window.removeEventListener("pagehide", flush);
        document.removeEventListener("visibilitychange", onHide);
      };
    }, [surfaceEl, slotBoxAt]);
    jumpBoxRef.current = (index) => (layoutRef.current.count ? slotBoxAt(index) : null);
    slotBoxAtRef.current = slotBoxAt;
    slotCountRef.current = () => layoutRef.current.count || (pagesWrapperRef.current?.children.length ?? 0);
    const lastLayoutRef = useRef({ width: renderWidth, zoom });
    useLayoutEffect(() => {
      const prev = lastLayoutRef.current;
      lastLayoutRef.current = { width: renderWidth, zoom };
      const el = scrollRef.current;
      if (prev.zoom !== zoom) {
        // Zoom: every page height changed in this commit, so the scroll offset is corrected in it too.
        const focal = zoomAnchorRef.current;
        zoomAnchorRef.current = null;
        if (!el || pendingReloadAnchorRef.current) return;
        if (focal) {
          const top = focal.anchor ? anchorScrollTop(focal.anchor, slotBoxAt(focal.anchor.index)) : null;
          el.scrollLeft = zoom <= MIN_ZOOM ? 0 : Math.max(0, focal.cx * focal.k - focal.vx);
          el.scrollTop = Math.max(0, (top ?? focal.cy * focal.k) - focal.vy);
        } else if (readingAnchorRef.current) {
          // No focal point (the 100% button): stay on the page that was at the top.
          const top = anchorScrollTop(readingAnchorRef.current, slotBoxAt(readingAnchorRef.current.index));
          if (top != null) el.scrollTop = top;
        }
        updateWindow();
        return;
      }
      if (prev.width === renderWidth) return;
      const anchor = readingAnchorRef.current;
      if (!anchor || !el || pendingReloadAnchorRef.current) return;
      const restore = () => {
        const top = anchorScrollTop(anchor, slotBoxAt(anchor.index));
        if (top != null) el.scrollTop = top;
        readingAnchorRef.current = anchor;
        // Mount the pages at the corrected offset in this same commit, not a frame later.
        updateWindow();
      };
      restore();
      // Canvases re-rasterise a frame later; pin the same page once more.
      requestAnimationFrame(restore);
    }, [renderWidth, zoom, slotBoxAt, updateWindow]);
    // A corrected page size above the reader moves everything below it: stay on the same page.
    const lastRatiosRef = useRef({ pageRatios, defaultRatio });
    useLayoutEffect(() => {
      const prev = lastRatiosRef.current;
      lastRatiosRef.current = { pageRatios, defaultRatio };
      if (prev.pageRatios === pageRatios && prev.defaultRatio === defaultRatio) return;
      const anchor = readingAnchorRef.current;
      const el = scrollRef.current;
      if (!anchor || !el || pendingReloadAnchorRef.current) return;
      const top = anchorScrollTop(anchor, slotBoxAt(anchor.index));
      if (top != null && Math.abs(el.scrollTop - top) > 1) { el.scrollTop = top; updateWindow(); }
    }, [pageRatios, defaultRatio, slotBoxAt, updateWindow]);


    // ── Zoom memory guard (crash-shield) ────────────────────────────────────
    // react-pdf rasterises each canvas at `width * devicePixelRatio`, so bytes
    // grow with the SQUARE of both. At 4x zoom on a 3x-DPR phone a single A4
    // page is ~4300x6100px ≈ 105 MB of bitmap — several of those alive at once
    // is the classic low-RAM Android OOM. Clamp the effective DPR as zoom
    // rises (visual sharpness is already carried by the zoom itself) and let
    // off-screen pages release their canvas once we are past 1.5x.
    // Keep full device sharpness while the visible pages fit the memory
    // budget, instead of blurring the page exactly when the user zooms in.
    const pixelRatio = useMemo(() => {
      if (typeof window === "undefined") return 1;
      const dpr = window.devicePixelRatio || 1;
      const deviceMemoryGb = (navigator as unknown as { deviceMemory?: number }).deviceMemory;
      return clampCanvasDpr(zoom, dpr, {
        cssWidth: window.innerWidth,
        visiblePages: 2,
        deviceMemoryGb,
      });
    }, [zoom]);
    const releaseDistantPages = shouldReleaseDistantPages(
      isArchiveSource(src),
      zoom,
      (navigator as unknown as { deviceMemory?: number }).deviceMemory,
      numPages,
    );




    // Track container width so pages scale fluidly on resize / rotation.
    //
    // BUG (landscape page rendered narrow with big empty bands on both sides):
    // this effect used to run once with `[]` deps. While the PDF is still
    // loading the component returns an early loading branch, so `scrollRef`
    // was null at that moment, the effect bailed out and NO observer was ever
    // attached — `pageWidth` stayed frozen at the portrait width measured on
    // mount. Re-running it when the surface node appears (`surfaceEl`) fixes
    // both the initial measurement and every later rotation.
    useEffect(() => {
      const el = surfaceEl;
      const update = () => {
        measureFitWidth();
      };
      // The rotation animation resizes the surface over several frames; the
      // last event can still carry a mid-transition width, so re-measure once
      // it has settled.
      const timers: number[] = [];
      const updateSettled = () => {
        update();
        timers.push(window.setTimeout(update, 250));
        timers.push(window.setTimeout(update, 600));
      };

      update();
      const ro = el ? new ResizeObserver(update) : null;
      if (el && ro) ro.observe(el);
      window.visualViewport?.addEventListener("resize", update);
      window.addEventListener("resize", update);
      window.addEventListener("orientationchange", updateSettled);
      window.addEventListener("app:resumed", updateSettled);
      return () => {
        timers.forEach((t) => window.clearTimeout(t));
        ro?.disconnect();
        window.visualViewport?.removeEventListener("resize", update);
        window.removeEventListener("resize", update);
        window.removeEventListener("orientationchange", updateSettled);
        window.removeEventListener("app:resumed", updateSettled);
      };
    }, [measureFitWidth, surfaceEl]);



    // IMPORTANT: clone the Uint8Array before handing it to pdf.js. The worker
    // transfers (detaches) the underlying ArrayBuffer, so re-passing the same
    // reference on a later render produces a blank/glitched canvas OR a
    // DataCloneError when postMessage tries to send a detached buffer.
    // Defense-in-depth: (1) skip if the source buffer was already detached
    // (byteLength 0), (2) allocate a brand-new ArrayBuffer per file identity
    // and copy bytes into it — pdf.js can safely transfer this fresh copy.
    // Only the app's own PDF relay takes the sign-in token. A saved library file or a public link
    // must not depend on it: the token arrives a moment after the reader opens and is refreshed on
    // every return to the app, and each change rebuilt the whole document (page 1, blank, jump).
    const proxyToken = src && /\/functions\/v1\/pdf-proxy(?:\?|$)/i.test(src) ? accessToken : null;
    const file = useMemo(() => {
      const source = fallbackData ?? data;
      if (source) {
        if (source.byteLength === 0) {
          // Detached / empty — do not postMessage; let onLoadError path retry.
          return null;
        }
        const copy = new Uint8Array(source.byteLength);
        copy.set(source);
        return { data: copy };
      }
      if (sourceBlob) {
        // A fresh transport per mount: the previous one is aborted with its document.
        return { range: createBlobRangeTransport(pdfjs.PDFDataRangeTransport as never, sourceBlob) as never };
      }
      if (src) {
        return proxyToken
          ? { url: src, httpHeaders: { Authorization: `Bearer ${proxyToken}` } }
          : { url: src };
      }
      return null;
      // resumeEpoch/retryNonce are in the deps on purpose: <Document> is
      // re-keyed on those, and a remount hands the file to a BRAND NEW pdf.js
      // worker. Without them the memo returned the *same* `copy` whose
      // ArrayBuffer the previous worker already transferred (detached), so
      // postMessage threw `DataCloneError: ArrayBuffer ... is already
      // detached`. Recomputing allocates a fresh copy per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- resumeEpoch/retryNonce are intentional memo busters: a retry or resume must rebuild the source even though the URL is unchanged.
    }, [src, data, sourceBlob, fallbackData, resumeEpoch, retryNonce, proxyToken]);

    useEffect(() => {
      traceReader(route, "loading", "fast-reader-source", {
        src: src?.slice(0, 160),
        hasData: !!data,
        resolving,
      });
    }, [data, resolving, route, src]);

    useEffect(() => {
      setNumPages(0);
      setError(null);
      setProgress(null);
      setFallbackData(null);
      setFallbackLoading(false);
      didJump.current = false;
      sawFirstByte.current = false;
      triedByteFallback.current = false;
      readyFiredRef.current = false;
      lastProgressAtRef.current = Date.now();
      archiveStallRetriesRef.current = 0;
      fallbackAbortRef.current?.abort();
      fallbackAbortRef.current = null;
      const sameDocument = lastResetUrlRef.current === url;
      lastResetUrlRef.current = url;
      if (sameDocument && reloadAnchorRef.current) {
        // Same document coming back (retry / fresh local copy): return to where the reader was.
        pendingReloadAnchorRef.current = reloadAnchorRef.current;
      } else {
        reloadAnchorRef.current = null;
        // First open: the saved position is restored by the same before-paint path a reload uses.
        pendingReloadAnchorRef.current = initialRestore();
        setFirstPaint(false);
        if (scrollRef.current) scrollRef.current.scrollTop = 0;
      }
      transportRetriesRef.current = 0;
      archiveStallRetriesRef.current = 0;
      if (transportRetryTimerRef.current) {
        window.clearTimeout(transportRetryTimerRef.current);
        transportRetryTimerRef.current = null;
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps -- the reset belongs to the source, not to its helpers
    }, [src, data, sourceBlob]);

    useEffect(() => () => {
      fallbackAbortRef.current?.abort();
    }, []);

    // <Document> is rebuilt on resume, retry and the switch to downloaded bytes.
    useEffect(() => {
      if (reloadAnchorRef.current) pendingReloadAnchorRef.current = reloadAnchorRef.current;
    }, [resumeEpoch, retryNonce, fallbackData, proxyToken]);
    // A saved position that arrives after mount but before the document is parsed still opens directly.
    useEffect(() => {
      if (didJump.current || numPagesRef.current || pendingReloadAnchorRef.current) return;
      pendingReloadAnchorRef.current = initialRestore();
    }, [initialPage, initialPosition, initialRestore]);
    useLayoutEffect(() => {
      const pending = pendingReloadAnchorRef.current;
      const el = scrollRef.current;
      if (!pending) { setRestorePending(false); return; }
      if (!loadEpoch || !el || !numPages) return;
      const anchor: PendingRestore = pending.index >= numPages ? { index: numPages - 1, fraction: 0, center: pending.center } : pending;
      let tries = 0;
      let timer = 0;
      const settle = (restored: boolean) => {
        // Either way the reader now tracks the real position again.
        didJump.current = true;
        pendingReloadAnchorRef.current = null;
        if (restored) {
          const now = findReadingAnchor(slotCountRef.current(), slotBoxAt, el.scrollTop) ?? anchor;
          readingAnchorRef.current = now;
          reloadAnchorRef.current = now;
        } else {
          // Nothing to restore after all: mount the pages for wherever the scroller is.
          updateWindow();
        }
        setRestorePending(false);
      };
      const restore = () => {
        const box = slotBoxAt(anchor.index);
        const wanted = anchor.center
          ? scrollTopForPosition({ page: anchor.index + 1, offset: anchor.fraction }, box, el.clientHeight)
          : anchorScrollTop(anchor, box);
        const max = Math.max(0, el.scrollHeight - el.clientHeight);
        // A computed layout already has its full height; a position past the end lands on the end.
        const top = wanted != null && layoutRef.current.count ? Math.min(wanted, max) : wanted;
        if (top != null && max >= top - 1) {
          el.scrollTop = top;
          // Mount the pages around the restored position in this same commit, not page 1's.
          updateWindow();
          settle(true);
          return;
        }
        if (++tries < 20) timer = window.setTimeout(restore, 50);
        else settle(false);
      };
      restore();
      return () => window.clearTimeout(timer);
    }, [loadEpoch, numPages, slotBoxAt, updateWindow]);

    const friendlyPdfError = useCallback(
      (err: unknown): string => friendlyPdfErrorMessage(err, src),
      [src]
    );

    // ── Total-size probe ────────────────────────────────────────────────
    // A tiny prefix Range request returns `Content-Range: bytes 0-4/N`
    // (or our proxy's `X-Pdf-Total-Bytes`). Knowing N lets onLoadProgress emit
    // a real percent for every source — including chunked/streamed proxies
    // where pdf.js reports `total === 0`. Cheap (1 byte), cached per URL.
    useEffect(() => {
      if (!src || !/^https?:/i.test(src)) return;
      const cached = pdfTotalBytesCache.get(src);
      if (cached) { probedTotalRef.current = cached; return; }
      let cancelled = false;
      const controller = new AbortController();
      (async () => {
        try {
          const { data: { session } } = await supabase.auth.getSession();
          // Archive's proxy validates the `%PDF-` signature before relaying a
          // byte-zero response. Request all five signature bytes there; the
          // previous one-byte probe contained only `%` and was correctly but
          // misleadingly classified as `415 not_pdf`, leaving Archive readers
          // on the simulated 40% state with no measured total. Other PDF
          // sources retain the original one-byte probe.
          const headers: Record<string, string> = { Range: pdfSizeProbeRange(src) };
          if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`;
          const res = await fetch(src, { headers, credentials: "omit", signal: controller.signal });
          if (cancelled) return;
          const explicit = Number(res.headers.get("x-pdf-total-bytes") || 0);
          const fromRange = Number(res.headers.get("content-range")?.match(/\/(\d+)\s*$/)?.[1] || 0);
          const total = explicit || fromRange;
          await res.body?.cancel().catch(() => {});
          if (total > 0) {
            probedTotalRef.current = total;
            pdfTotalBytesCache.set(src, total);
          }
        } catch {
          /* probe is best-effort — progress falls back to indeterminate */
        }
      })();
      return () => { cancelled = true; controller.abort(); };
    }, [src]);



    const fetchPdfBlobWithRetry = useCallback(async (source: string, signal: AbortSignal): Promise<Blob> => {
      const maxAttempts = 3;
      let lastErr: Error | null = null;
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        try {
          const sep = source.includes("?") ? "&" : "?";
          // Byte-fallback ONLY runs after the streaming path already failed.
          // Common root cause: truncated cached response (CDN/proxy sent fewer
          // bytes than Content-Length promised → "Content-Length header of
          // network response exceeds response Body"). Reusing the browser
          // cache on attempt 1 would return the same poisoned bytes and the
          // fallback would fail identically. Always cache-bust from attempt 1.
          const attemptUrl = `${source}${sep}_nbretry=${Date.now()}_${attempt}`;
          const { data: { session } } = await supabase.auth.getSession();
          const authHeaders = session?.access_token
            ? { Authorization: `Bearer ${session.access_token}` }
            : undefined;
          const nativeBlob = await requestPdfViaNativeHttp(attemptUrl, { signal, headers: authHeaders });
          if (nativeBlob) return nativeBlob;
          const res = await fetch(attemptUrl, {
            credentials: "omit",
            cache: "reload",
            headers: authHeaders,
            signal,
          });
          if (!res.ok) {
            // Keep the server's own wording so the UI can show the exact
            // reason (CDN links report e.g. "Forbidden" / "Not Found").
            const err = new Error(`HTTP ${res.status}`) as Error & { status?: number; statusText?: string };
            err.status = res.status;
            err.statusText = (res.statusText || "").trim() || undefined;
            throw err;
          }

          const ct = res.headers.get("content-type") || "";
          if (/text\/html/i.test(ct)) throw new Error("Source is an HTML page, not a PDF");
          // Typed proxy verdicts (e.g. drive_download_disabled) come back as
          // 200 + JSON so they are not logged as edge-function runtime errors.
          const typedCode = res.headers.get("x-pdf-error-code");
          if (typedCode || /application\/json/i.test(ct)) {
            const body = (await res.json().catch(() => null)) as { error?: string; type?: string } | null;
            const err = new Error(body?.error || typedCode || "PDF source returned JSON, not a PDF") as Error & { code?: string };
            err.code = body?.type || typedCode || undefined;
            throw err;
          }
          // Stream the body so the byte-fallback reports REAL progress instead
          // of only an indeterminate heartbeat (the bar used to look frozen for
          // the whole download). Falls back to res.blob() when the runtime has
          // no readable stream (older Android WebViews).
          const totalHeader = Number(res.headers.get("content-length") || 0);
          if (!res.body || !totalHeader || typeof res.body.getReader !== "function") return res.blob();
          const reader = res.body.getReader();
          const chunks: Uint8Array[] = [];
          let received = 0;
          let lastEmit = 0;
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value) {
              chunks.push(value);
              received += value.byteLength;
              const now = Date.now();
              if (now - lastEmit > 150) {
                lastEmit = now;
                try {
                  emitPdfLifecycle("pdf-progress", readerId, {
                    percent: Math.min(88, Math.round((received / totalHeader) * 88)),
                    phase: "downloading",
                    measured: true,
                    fallback: true,
                  });
                } catch { /* ignore */ }
              }
            }
          }
          return new Blob(chunks as BlobPart[], { type: "application/pdf" });
        } catch (err) {
          const msg = (err as Error)?.message || "";
          if (isAbortLike(err)) throw err;
          lastErr = err instanceof Error ? err : new Error(String(err));
          const status = getPdfHttpStatus(lastErr);
          // Transport-level socket deaths ("Software caused connection abort",
          // "Failed to fetch") are transient on mobile networks — retry with
          // backoff instead of surfacing a scary document error.
          const retryable = isRetryablePdfHttpStatus(status) || isTransportDeath(err);
          if (!retryable || attempt === maxAttempts) break;
          traceReader(route, "retrying", "byte-fallback-retry", { attempt, status, message: msg.slice(0, 120) });
          await new Promise((resolve) => window.setTimeout(resolve, 500 * attempt));
        }
      }
      throw lastErr ?? new Error("Failed to fetch PDF bytes");
    }, [readerId, route]);

    /**
     * A Drive file that is shared but has downloads disabled fails with a bare
     * 403, which reads as "file is private". Ask the proxy for the typed reason
     * and swap in the correct copy + an "Open in Drive" action.
     */
    const refineDriveError = useCallback(async () => {
      const info = await probeDriveBlock(src);
      if (!info) return;
      setError(info.message);
      setErrorAction({ label: "Open in Drive", url: info.viewUrl, exclusive: true });
      setDrivePreviewUrl(drivePreviewFromViewUrl(info.viewUrl));
    }, [src]);


    const fetchWholeFileFallback = useCallback(async () => {
      if (!src || !/^https?:/i.test(src) || triedByteFallback.current || data || fallbackData) return false;
      const MAX_WHOLE_FILE_BYTES = 32 * 1024 * 1024;
      if (probedTotalRef.current <= 0 || probedTotalRef.current > MAX_WHOLE_FILE_BYTES) {
        // Unknown/large PDFs stay on streaming. Native arraybuffer fallback can
        // multiply memory usage and OOM the Android WebView.
        if (document.visibilityState === "hidden" || wentHiddenRef.current) {
          addBreadcrumb("pdf", "stream-stall:suspended-background", { progress: progressRef.current });
          setSuspended(true);
          setError(null);
          return false;
        }
        const retryScheduled = scheduleTransportRetry("whole-file fallback skipped for memory safety");
        if (!retryScheduled) {
          // A stream that stops after partial progress can leave react-pdf's
          // loading placeholder up forever when the source is too large (or
          // has no reliable size) for a safe whole-file fallback. After the
          // bounded remount retries, replace that blank screen with a retry
          // message instead of silently polling forever.
          const message = "This document stopped loading. Check your connection and tap Retry.";
          setError(message);
          emitPdfLifecycle("pdf-error", readerId, { message });
          traceReader(route, "error", "stream-stall-retries-exhausted", {
            progress: progressRef.current,
            totalBytes: probedTotalRef.current || null,
          });
        }
        return false;
      }
      triedByteFallback.current = true;
      suppressCrashShield(15_000);
      setFallbackLoading(true);
      fallbackAbortRef.current?.abort();
      const controller = new AbortController();
      fallbackAbortRef.current = controller;
      // Heartbeat: byte-fallback is a single fetch()+arrayBuffer() await so it
      // emits no measured `pdf-progress` events. Without a heartbeat
      // the DocumentReader's 25s ERROR_TIMEOUT_MS fires mid-download on large
      // PDFs / slow networks and shows a false "Couldn't load the document."
      // We dispatch `pdf-first-byte` immediately and then send an explicit
      // indeterminate heartbeat every 3s so the parent's error timer keeps
      // resetting until either the fetch resolves (`pdf-ready` via
      // onLoadSuccess) or rejects (`pdf-error`).
      emitPdfLifecycle("pdf-first-byte", readerId, { fallback: true });
      const heartbeat = window.setInterval(() => {
        if (controller.signal.aborted) return;
        try {
          emitPdfLifecycle("pdf-progress", readerId, { percent: -1, phase: "downloading", fallback: true, measured: false });
        } catch {}
      }, 3000);
      try {
        traceReader(route, "retrying", "byte-fallback-start", { src: src.slice(0, 160) });
        const blob = isResolvableStorageViewerUrl(src)
          ? await resolveStorageBytes(src, controller.signal)
          : await fetchPdfBlobWithRetry(src, controller.signal);
        const bytes = new Uint8Array(await blob.arrayBuffer());
        setError(null);
        setFallbackData(bytes);
        traceReader(route, "fallback", "byte-fallback-success", { bytes: bytes.byteLength });
        addBreadcrumb("pdf", "byte-fallback:ok", { size: bytes.byteLength });
        return true;
      } catch (fallbackErr) {
        const msg = (fallbackErr as Error)?.message || "";
        if (isAbortLike(fallbackErr)) {
          addBreadcrumb("pdf", "byte-fallback:aborted", { url: url.slice(0, 80) });
          traceReader(route, "unmounted", "byte-fallback-aborted", { message: msg });
          return false;
        }
        // Background kill → park as suspended; foreground network hiccup →
        // silent bounded retry. Either way: no error card, no `pdf-error`.
        if (isTransportDeath(fallbackErr)) {
          if (document.visibilityState === "hidden" || wentHiddenRef.current) {
            addBreadcrumb("pdf", "byte-fallback:suspended-background", { message: msg.slice(0, 120) });
            traceReader(route, "loading", "byte-fallback-suspended", { message: msg });
            setSuspended(true);
            setError(null);
            return false;
          }
          if (scheduleTransportRetry(msg)) return false;
        }
        const friendly = friendlyPdfError(fallbackErr);
        setError(friendly);
        emitPdfLifecycle("pdf-error", readerId, { message: friendly });
        traceReader(route, "error", "byte-fallback-error", { message: friendly });
        void refineDriveError();
        const status = (fallbackErr as { status?: number })?.status ?? Number(msg.match(/HTTP\s+(\d{3})/i)?.[1] || 0);
        if (status !== 403 && status !== 404 && !/HTML page, not a PDF|HTTP 415/i.test(msg)) {
          captureException(fallbackErr, { where: "FastPdfReader:byteFallback", url: url.slice(0, 120) });
        }
        return false;
      } finally {
        window.clearInterval(heartbeat);
        if (fallbackAbortRef.current === controller) fallbackAbortRef.current = null;
        setFallbackLoading(false);
      }
    }, [data, fallbackData, fetchPdfBlobWithRetry, friendlyPdfError, readerId, refineDriveError, route, scheduleTransportRetry, src, url]);

    const onLoadError = useCallback(
      async (err: Error) => {
        // pdf.js / fetch raise AbortError whenever the user navigates away
        // (component unmount aborts the loadingTask). It isn't an error —
        // surfacing it as a load failure made the reader flash "Failed to
        // load" and spammed Sentry. Drop silently.
        const msg = err?.message || "";
        if (isAbortLike(err)) {
          addBreadcrumb("pdf", "load-aborted", { url: url.slice(0, 80) });
          traceReader(route, "unmounted", "load-aborted", { message: msg });
          return;
        }
        // Transport-level socket death. Background → the student switched apps,
        // park as "suspended" and continue on `app:resumed`. Foreground → flaky
        // network, retry silently (bounded) before ever showing an error.
        if (isTransportDeath(err)) {
          if (document.visibilityState === "hidden" || wentHiddenRef.current) {
            addBreadcrumb("pdf", "load-suspended-background", { message: msg.slice(0, 120) });
            traceReader(route, "loading", "load-suspended-background", { message: msg });
            setSuspended(true);
            setError(null);
            return;
          }
          if (scheduleTransportRetry(msg)) return;
        }

        const responseStatus = getPdfHttpStatus(err);
        if (isRetryablePdfHttpStatus(responseStatus) && scheduleTransportRetry(`HTTP ${responseStatus}`)) return;


        const kind = classifyPdfError(err);
        addBreadcrumb("pdf", "load-error", { kind, message: msg });
        traceReader(route, "error", "load-error", { kind, message: msg });

        // "Owner disabled downloading" is a permanent, fully-diagnosed state,
        // not a crash: settle the UI first (message + Open in Drive) and never
        // report it to Sentry, byte-fallback it, or leave a blank frame while
        // the async probe runs.
        const driveBlock = await probeDriveBlock(src);
        if (driveBlock) {
          emitPdfLifecycle("pdf-error", readerId, { message: driveBlock.message, handled: true });
          setError(driveBlock.message);
          setErrorAction({ label: "Open in Drive", url: driveBlock.viewUrl, exclusive: true });
          setDrivePreviewUrl(drivePreviewFromViewUrl(driveBlock.viewUrl));
          return;
        }

        // Expected client-side rejections (private/missing/blocked files) are
        // shown to the student, not reported as runtime exceptions.
        // 415 = the upstream item simply has no PDF (archive.org item without a
        // PDF derivative, or a viewer HTML page): a content problem the student
        // sees as a message — retrying can never change it, so it is breadcrumb
        // material, not a Sentry exception.
        const status = (err as { status?: number })?.status ?? Number(msg.match(/HTTP\s+(\d{3})/i)?.[1] || 0);
        const expectedContentStatus = status === 403 || status === 404 || status === 410 || status === 415;
        const notPdfVerdict = /not_pdf|no pdf file found|Unexpected server response \(415\)/i.test(msg);
        if (!expectedContentStatus && !notPdfVerdict) {
          captureException(err, { where: "FastPdfReader", kind, url: url.slice(0, 120) });
        } else {
          addBreadcrumb("pdf", "load-content-unavailable", { status, kind, message: msg.slice(0, 160) });
        }



        // Archive scans can be hundreds of MB or larger. Materialising one as
        // a Uint8Array after a transient Range failure can OOM the WebView and
        // cannot improve time-to-first-page. Keep Archive on its range-streamed
        // path; Retry below remounts pdf.js with a fresh request instead.
        if (isArchiveSource(src)) {
          const friendly = friendlyPdfError(err);
          emitPdfLifecycle("pdf-error", readerId, { message: friendly });
          setError(friendly);
          return;
        }

        if (await fetchWholeFileFallback()) return;
        // The fallback may have parked the load (background suspend) or queued a
        // silent transport retry — in both cases it already owns the UI state.
        if (transportRetryTimerRef.current || suspendedRef.current) return;

        const friendly = friendlyPdfError(err);
        emitPdfLifecycle("pdf-error", readerId, { message: friendly });
        setError(friendly);
        void refineDriveError();
      },
      [fetchWholeFileFallback, friendlyPdfError, readerId, refineDriveError, route, scheduleTransportRetry, src, url]
    );


    const sizeRunRef = useRef(0);
    const measurePageSizes = useCallback(async (doc: SizedPdfDoc, n: number) => {
      const run = ++sizeRunRef.current;
      const ratioOf = async (page: number) => {
        const p = await doc.getPage(page);
        const vp = p.getViewport({ scale: 1 });
        return vp.width > 0 && vp.height > 0 ? vp.height / vp.width : null;
      };
      try {
        const first = await ratioOf(1);
        if (run !== sizeRunRef.current) return;
        if (first) {
          setDefaultRatio(first);
          try { localStorage.setItem(ratioKeyRef.current, String(first)); } catch { /* storage full or blocked */ }
        }
        const ratios: number[] = first ? [first] : [];
        let mixed = false;
        // Large documents: size just the first page; mounted pages publish their
        // own ratios on demand. Walking 2450 page trees can fetch the entire
        // remote file and delay the image the reader actually needs.
        const measureCount = n > 100 ? 1 : n;
        for (let page = 2; page <= measureCount; page++) {
          const r = await ratioOf(page);
          if (run !== sizeRunRef.current) return;
          if (r) { ratios[page - 1] = r; if (first && Math.abs(r - first) > 0.01) mixed = true; }
          // Yield so scrolling and rendering stay smooth on very large files.
          if (page % 50 === 0) {
            await new Promise((resolve) => window.setTimeout(resolve, 0));
            if (mixed && page % 500 === 0) setPageRatios(ratios.slice());
          }
        }
        if (run === sizeRunRef.current && mixed) setPageRatios(ratios);
      } catch {
        /* Estimates stay at the page-1 / A4 default. */
      }
    }, []);

    const onLoadSuccess = useCallback(
      (doc: { numPages: number }) => {
        const n = doc.numPages;
        // Keep the document proxy so in-reader search can read page text.
        pdfDocRef.current = doc as unknown as typeof pdfDocRef.current;
        numPagesRef.current = n;
        if (!sawFirstByte.current) {
          sawFirstByte.current = true;
          onFirstByte?.();
          emitPdfLifecycle("pdf-first-byte", readerId);
        }
        setError(null);
        setProgress(null);
        setNumPages(n);
        // The first pages to exist are the ones around the position being restored, never page 1's.
        const pending = pendingReloadAnchorRef.current;
        if (pending) {
          const at = Math.min(n - 1, Math.max(0, pending.index));
          setPageWindow({ start: Math.max(0, at - 2), end: Math.min(n - 1, at + 2) });
          setRestorePending(true);
        } else {
          setPageWindow({ start: 0, end: Math.min(n - 1, 3) });
        }
        // A reload of the same document keeps its measured page sizes, so heights do not jump.
        const docIdentity = `${url}|${n}`;
        if (loadedDocRef.current !== docIdentity) {
          loadedDocRef.current = docIdentity;
          knownRatiosRef.current = [];
          setPageRatios([]);
        }
        setLoadEpoch((value) => value + 1);
        void measurePageSizes(doc as unknown as SizedPdfDoc, n);

        archiveStallRetriesRef.current = 0;
        transportRetriesRef.current = 0;
        addBreadcrumb("pdf", "load-success", { pages: n });
        traceReader(route, "loading", "document-parsed", { pages: n });
        // Parsing the xref is not visual readiness. Hold the overlay until a
        // Page canvas reports onRenderSuccess, but advance to a finishing stage.
        emitPdfLifecycle("pdf-progress", readerId, { percent: 92, phase: "rendering", measured: false });
      },
      [onFirstByte, readerId, route, url, measurePageSizes]
    );

    const sampleTone = useCallback((page: number) => {
      if (toneSamplesRef.current >= 3) return;
      const canvas = scrollRef.current?.querySelector<HTMLCanvasElement>(`[data-page="${page}"] canvas`);
      const ctx = canvas?.getContext("2d", { willReadFrequently: false });
      if (!canvas || !ctx || !canvas.width || !canvas.height) return;
      try {
        const pts: Array<readonly [number, number]> = [[0.02, 0.02], [0.98, 0.02], [0.5, 0.5], [0.02, 0.98], [0.98, 0.98]];
        const samples = pts.map(([x, y]) => {
          const d = ctx.getImageData(Math.floor(x * (canvas.width - 1)), Math.floor(y * (canvas.height - 1)), 1, 1).data;
          return [d[0] ?? 255, d[1] ?? 255, d[2] ?? 255] as const;
        });
        const tone = toneFromLuminance(averageLuminance(samples));
        if (!tone) return;
        toneSamplesRef.current += 1;
        setSlotTone(tone);
        try { localStorage.setItem(toneKey, tone); } catch {}
      } catch { /* tainted or unavailable canvas: keep current tone */ }
    }, [toneKey]);

    const handleRendered = useCallback((page: number) => {
      sampleTone(page);
      if (readyFiredRef.current) return;
      const root = scrollRef.current;
      const node = root?.querySelector<HTMLElement>(`[data-page="${page}"]`);
      if (root && node) {
        const a = node.getBoundingClientRect(), b = root.getBoundingClientRect();
        if (a.bottom <= b.top || a.top >= b.bottom || a.right <= b.left || a.left >= b.right) return;
      }
      readyFiredRef.current = true;
      traceReader(route, "ready", "first-page-rendered", { page, pages: numPages });
      try {
        emitPdfLifecycle("pdf-progress", readerId, { percent: 100, phase: "ready", measured: true });
        emitPdfLifecycle("pdf-ready", readerId, { page, pages: numPages, url: url.slice(0, 120) });
      } catch {}
      setFirstPaint(true);
      onReady?.();
    }, [numPages, onReady, readerId, route, url, sampleTone]);
    // A first page that cannot be drawn must not hold the loading state forever: the numbered
    // placeholders take over and the document stays scrollable.
    useEffect(() => {
      if (!numPages || firstPaint) return;
      const timer = window.setTimeout(() => setFirstPaint(true), 6000);
      return () => window.clearTimeout(timer);
    }, [numPages, firstPaint]);
    // Colour family of the document, for the loading state: a light document opens on a light screen.
    const docTone = useMemo<SlotTone | null>(() => {
      const rgb = parseRgbCss(docColor);
      return (rgb ? toneFromLuminance(averageLuminance([rgb])) : null) ?? slotTone;
    }, [docColor, slotTone]);

    // Throttle progress dispatch: pdf.js fires `onLoadProgress` per chunk
    // (60+/s on slow nets), which spammed setState + custom events. We
    // coalesce into a single rAF tick (~16ms) and only emit when the
    // rounded percent actually changes.
    const lastEmittedPct = useRef<number>(-2);
    const pendingPct = useRef<number | null>(null);
    const rafScheduled = useRef<boolean>(false);
    const flushProgress = useCallback(() => {
      rafScheduled.current = false;
      const pct = pendingPct.current;
      if (pct === null) return;
      pendingPct.current = null;
      if (pct === lastEmittedPct.current) return;
      lastEmittedPct.current = pct;
      if (pct >= 0) setProgress(pct);
      emitPdfLifecycle("pdf-progress", readerId, {
        percent: pct,
        phase: isArchiveSource(src) && pct === 28 ? "indexing" : "downloading",
        measured: !isArchiveSource(src),
      });
    }, [readerId, src]);

    // pdf.js can go quiet after the final byte while parsing a large xref/object
    // stream. A low-frequency lifecycle heartbeat keeps the parent from turning
    // that healthy parse into a false timeout. It stops at first canvas paint.
    useEffect(() => {
      if (!file || readyFiredRef.current || error) return;
      const id = window.setInterval(() => {
        if (readyFiredRef.current) return;
        emitPdfLifecycle("pdf-progress", readerId, {
          percent: numPages > 0 ? 92 : -1,
          phase: numPages > 0 ? "rendering" : "downloading",
          measured: false,
        });
      }, 5_000);
      return () => window.clearInterval(id);
    }, [error, file, numPages, readerId]);

    const onLoadProgress = useCallback(({ loaded, total }: { loaded: number; total: number }) => {
      lastProgressAtRef.current = Date.now();
      if (loaded > 0 && !sawFirstByte.current) {
        sawFirstByte.current = true;
        traceReader(route, "first-byte", "load-progress-first-byte", { loaded, total });
        onFirstByte?.();
        emitPdfLifecycle("pdf-first-byte", readerId);
      }
      // Network bytes occupy 0–88%. Parsing + first canvas paint own the final
      // 12%, so a Range request can never claim visual completion prematurely.
      // When pdf.js can't see a Content-Length (chunked proxy) we fall back to
      // the size discovered by the 1-byte Range probe; only if BOTH are unknown
      // do we emit -1 (indeterminate).
      const archive = isArchiveSource(src);
      const effectiveTotal = total > 0 ? total : probedTotalRef.current;
      // Archive.org is consumed through sparse Range reads: pdf.js fetches the
      // header, xref and visible pages rather than downloading the 1.4 GB file
      // from byte zero. Dividing those sparse bytes by the whole-file size
      // produces a permanently misleading 0–1%. Report the real first-byte /
      // parsing milestones instead; onLoadSuccess and handleRendered own 92%
      // and 100% respectively.
      pendingPct.current = archive
        // Sparse range bytes are not a whole-file percentage. Emit one honest
        // index milestone; parse and first paint advance to 92% and 100%.
        ? loaded > 0 ? 28 : null
        : effectiveTotal > 0
          ? Math.min(88, Math.round((loaded / effectiveTotal) * 88))
          : loaded > 0 ? -1 : null;
      if (!rafScheduled.current) {
        rafScheduled.current = true;
        requestAnimationFrame(flushProgress);
      }
    }, [onFirstByte, flushProgress, readerId, route, src]);

    // AUDIT 2026-08-03: the reader used to run three overlapping stall timers
    // (archive range-stall interval, stream-stall interval, hard 15s mount
    // timeout). Each depended on `progress`, so every percent tick tore them
    // down and rebuilt them during a *healthy* download, and the two
    // byte-fallback triggers could fire concurrently. One watchdog now owns
    // every stall decision; it reads live state from refs so it never churns.
    const progressRef = useRef<number | null>(null);
    useEffect(() => { progressRef.current = progress; }, [progress]);
    const fallbackBusyRef = useRef(false);
    fallbackBusyRef.current = fallbackLoading || !!fallbackData || !!data;

    useEffect(() => {
      if (!src || numPages > 0) return;
      const archive = isArchiveSource(src);
      if (archive && error) return;
      const mountedAt = Date.now();
      const WATCHDOG_TICK_MS = 2000;
      // Same thresholds as the three timers this replaces.
      const ARCHIVE_SILENCE_MS = 30_000;
      const STREAM_SILENCE_MS = 6000;
      const MOUNT_TIMEOUT_MS = 15_000;

      const id = window.setInterval(() => {
        if (numPages > 0) return;
        const silentFor = Date.now() - lastProgressAtRef.current;
        const pct = progressRef.current;

        // Archive scans must never fall back to a whole-file Uint8Array (the
        // known Botany scan is ~1.4 GB). If the Range stream goes silent
        // before the xref is parsed, remount pdf.js with a freshly resolved
        // URL/token. Retries stay bounded so an unavailable upstream becomes
        // an actionable error instead of an infinite loading loop.
        if (archive) {
          if (silentFor < ARCHIVE_SILENCE_MS) return;
          if (archiveStallRetriesRef.current >= 2) {
            const message = "Archive.org is not responding. Tap Retry to reconnect.";
            setError(message);
            emitPdfLifecycle("pdf-error", readerId, { message });
            traceReader(route, "error", "archive-range-stalled", { retries: archiveStallRetriesRef.current });
            return;
          }
          archiveStallRetriesRef.current += 1;
          lastProgressAtRef.current = Date.now();
          setProgress(null);
          addBreadcrumb("pdf", "archive-range:retry", { attempt: archiveStallRetriesRef.current });
          traceReader(route, "retrying", "archive-range-stalled", { attempt: archiveStallRetriesRef.current });
          setRetryNonce((n) => n + 1);
          return;
        }

        // Non-archive sources degrade forward: streaming → whole-file bytes.
        if (!/^https?:/i.test(src)) return;
        if (triedByteFallback.current || fallbackBusyRef.current) return;
        if (silentFor < STREAM_SILENCE_MS) return;

        const mountTimedOut = Date.now() - mountedAt >= MOUNT_TIMEOUT_MS;
        if (mountTimedOut && (/_capacitor_file_/i.test(src) || isKnownNonPdfWebUrl(src))) return;

        addBreadcrumb("pdf", mountTimedOut ? "mount-timeout:byte-fallback" : "stream-stalled:fallback", {
          progress: pct,
          url: src.slice(0, 80),
        });
        traceReader(route, "timeout", mountTimedOut ? "mount-timeout" : "stream-stalled", {
          progress: pct,
          src: src.slice(0, 160),
        });
        // A `false` result means "already falling back" or "lifecycle abort";
        // the fallback owns real error reporting. Never synthesize a failure
        // here or a healthy byte fallback turns into a false "Couldn't load".
        void fetchWholeFileFallback();
      }, WATCHDOG_TICK_MS);

      return () => window.clearInterval(id);
    }, [error, fetchWholeFileFallback, numPages, readerId, route, src]);



    // Saved pages, including legacy page-only saves, use the layout effect above.
    // A delayed 150ms scroll here exposed page 1 before jumping, so there is no second jump path.

    // The reading position is saved by the scroll tracker (exact page + offset). A page
    // merely entering the render margin is not where the reader is, so it is not reported.
    const handleVisible = useCallback((_page: number) => {}, []);

    if (resolving || (fallbackLoading && !file)) {
      return (
        <div className="nb-pdf-surface nb-safe-band absolute inset-0">
          {showLoadingOverlay && <ReaderProgress visible title={title} docKey={url} readerId={readerId} variant="pdf" />}
        </div>
      );
    }


    if (resolveError) {
      pdfLogError("resolve-error", resolveError, { url });
      return (
        <div className="nb-pdf-surface absolute inset-0 flex flex-col items-center justify-center gap-3 bg-neutral-100 p-8 text-center text-sm dark:bg-neutral-900">
          <p className="text-destructive">{friendlyPdfErrorMessage(new Error(resolveError), url)}</p>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => { pdfLog("download", { url }); void downloadFile(url); }}
              className="inline-flex items-center gap-1 text-primary underline"
            >
              <ExternalLink className="h-3.5 w-3.5" /> Download PDF
            </button>
            <button
              type="button"
              onClick={() => { pdfLog("retry", { url }); setRetryNonce((n) => n + 1); }}
              className="inline-flex items-center gap-1 text-primary underline"
            >
              Retry
            </button>
          </div>
        </div>
      );
    }

    if (src && isKnownNonPdfWebUrl(src)) {
      return (
        <div className="nb-pdf-surface absolute inset-0 flex flex-col items-center justify-center gap-3 bg-neutral-100 p-8 text-center text-sm dark:bg-neutral-900">
          <p className="text-foreground">This attachment is a web page, not a PDF.</p>
          <button
            type="button"
            onClick={() => void openResource({ url: src, kind: "link", preferSystemBrowser: true })}
            className="inline-flex items-center gap-1 text-primary underline"
          >
            <ExternalLink className="h-3.5 w-3.5" /> Open in browser
          </button>
        </div>
      );
    }

    if (error && drivePreviewUrl) {
      // Read-only Drive file: embed Drive's own viewer so the student can still
      // read it in the app, with an escape hatch to the Drive app.
      return (
        <div className="absolute inset-0 flex flex-col bg-neutral-900">
          <iframe
            src={drivePreviewUrl}
            title="Drive preview"
            className="h-full w-full flex-1 border-0"
            allow="autoplay"
          />
          <div className="flex items-center justify-between gap-3 bg-neutral-900 px-3 py-2 text-xs text-neutral-300">
            <span className="truncate">Owner ne download band kiya hai — read-only preview.</span>
            {errorAction ? (
              <button
                type="button"
                onClick={() => void openResource({ url: errorAction.url, kind: "link", preferSystemBrowser: true })}
                className="inline-flex shrink-0 items-center gap-1 text-primary underline"
              >
                <ExternalLink className="h-3.5 w-3.5" /> {errorAction.label}
              </button>
            ) : null}
          </div>
        </div>
      );
    }

    if (error) {
      return (
        <div className="nb-pdf-surface absolute inset-0 flex flex-col items-center justify-center gap-3 bg-neutral-100 p-8 text-center text-sm dark:bg-neutral-900">
          <p className="max-w-sm text-destructive">{error}</p>
          <div className="flex flex-wrap items-center justify-center gap-4">
            {errorAction ? (
              <button
                type="button"
                onClick={() => void openResource({ url: errorAction.url, kind: "link", preferSystemBrowser: true })}
                className="inline-flex items-center gap-1 text-primary underline"
              >
                <ExternalLink className="h-3.5 w-3.5" /> {errorAction.label}
              </button>
            ) : null}
            {/* A download-disabled Drive file can never be downloaded or
                retried — offering those CTAs only produces another failure. */}
            {errorAction?.exclusive ? null : (
            <>
            <button
              type="button"
              onClick={() => { pdfLog("download", { url }); void downloadFile(url); }}
              className="inline-flex items-center gap-1 text-primary underline"
            >
              <ExternalLink className="h-3.5 w-3.5" /> Download PDF
            </button>
            <button
              type="button"
              onClick={() => {
                pdfLog("retry", { url });
                setError(null);
                setErrorAction(null);
                triedByteFallback.current = false;
                transportRetriesRef.current = 0;
                archiveStallRetriesRef.current = 0;
                lastProgressAtRef.current = Date.now();
                setProgress(null);
                if (isArchiveSource(src)) setRetryNonce((n) => n + 1);
                else void fetchWholeFileFallback();
              }}
              className="inline-flex items-center gap-1 text-primary underline"
            >
              Retry
            </button>
            </>
            )}
          </div>
        </div>
      );
    }

    // Safety net: resolver finished but produced no source AND no error.
    // Without this guard the viewer would render a fully blank container,
    // which is exactly what users were seeing on APK for missing offline files.
    if (!file) {
      return (
        <div className="nb-pdf-surface absolute inset-0 flex flex-col items-center justify-center gap-3 bg-neutral-100 p-8 text-center text-sm dark:bg-neutral-900">
          <p className="text-destructive">Offline copy missing for this file.</p>
          <p className="text-muted-foreground">
            Connect to the internet and re-download it to view again.
          </p>
        </div>
      );
    }

    return (
      <div
        className="nb-pdf-surface nb-pdf-page-background nb-safe-band absolute inset-0 overflow-hidden"
        data-slot-tone={slotTone ?? undefined}
        style={docColor ? ({ "--nb-doc-bg": docColor } as React.CSSProperties) : undefined}
      >
        <div
          ref={setScrollEl}
          {...(desktop ? { [READER_ZOOM_ATTR]: zoom } : {})}
          data-pdf-page-count={numPages || undefined}
          data-slot-tone={slotTone ?? undefined}
          data-archive-virtualized={isArchiveSource(src) ? "true" : undefined}
          data-bottom-controls-padding={bottomControlsPadding > 0 ? bottomControlsPadding : undefined}
          className={cn(
            "nb-pdf-surface nb-pdf-page-background nb-safe-band absolute inset-0 overflow-y-auto overscroll-contain [&_.react-pdf__Document]:w-full [&_.react-pdf__Page]:!mx-auto [&_.react-pdf__Page]:!w-full [&_.react-pdf__Page]:!max-w-full [&_.react-pdf__Page__canvas]:!h-auto [&_.react-pdf__Page__canvas]:!w-full [&_.react-pdf__Page__canvas]:!max-w-full [&_.react-pdf__Page__canvas]:!block [&_.annotationLayer_section]:!pointer-events-auto",
            zoom > 1 ? "overflow-x-auto" : "overflow-x-hidden"
          )}
          onClick={onSurfaceTap}
          style={{ WebkitOverflowScrolling: "touch", touchAction: "pan-x pan-y pinch-zoom", overflowAnchor: "none", ...(topControlsPadding > 0 ? { paddingTop: `calc(${topControlsPadding}px + var(--nb-reader-top-inset, 0px))` } : {}), ...(bottomControlsPadding > 0 ? { paddingBottom: `calc(${bottomControlsPadding}px + env(safe-area-inset-bottom, 0px))` } : {}), ...(docColor ? ({ "--nb-doc-bg": docColor } as React.CSSProperties) : null) }}
        >
        {/* No in-surface load strip: the blocking `ReaderProgress` overlay
            already shows spinner + percent + bar, and this sticky 1px bar
            stayed painted at 100% over the first page after load (the blue
            line users reported). Progress events are untouched. */}
        {fallbackLoading && (
          <div className="sticky top-1 z-20 mx-auto mt-2 flex w-fit items-center gap-2 rounded-full border border-border bg-background/95 px-3 py-1 text-xs text-muted-foreground shadow-sm backdrop-blur">
            <span className="relative flex h-1.5 w-1.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary/60" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-primary" />
            </span>
            Stabilizing PDF stream…
          </div>
        )}
        {file && (
          <Document
            key={`pdf-${resumeEpoch}-${retryNonce}`}
            file={file}
            externalLinkTarget="_blank"
            externalLinkRel="noopener noreferrer"
            onLoadSuccess={onLoadSuccess}
            onLoadError={onLoadError}
            onLoadProgress={onLoadProgress}
            options={
              sourceBlob && !fallbackData && !data
                ? PDF_OPTIONS_BLOB
                : fallbackData ||
              data ||
              /^(blob:|data:)/i.test(src || "") ||
              // Drive pdf-proxy streams `Accept-Ranges: none` — using the
              // range-enabled PDF_OPTIONS makes pdf.js issue Range requests
              // that the proxy ignores (returns full body each time). The
              // size mismatch aborts the load right before completion (the
              // classic "loads to 90% then fails" symptom on Drive PDFs).
              // Force whole-buffer options so pdf.js consumes the one clean
              // stream the proxy is designed to serve.
              /\/pdf-proxy\?kind=drive|[?&]kind=drive/i.test(src || "")
                ? PDF_OPTIONS_LOCAL
                : isArchiveSource(src)
                  ? PDF_OPTIONS_ARCHIVE
                  : PDF_OPTIONS
            }
            loading={
              <div className="absolute inset-0 h-full w-full" aria-hidden="true" />
            }

            error={
              <div className="flex flex-col items-center gap-2 p-8 text-center text-sm text-destructive">
                <p>Could not load PDF.</p>
                <div className="flex items-center gap-4">
                  <button
                    type="button"
                    onClick={() => { pdfLog("download", { url }); void downloadFile(url); }}
                    className="inline-flex items-center gap-1 text-primary underline"
                  >
                    <ExternalLink className="h-3 w-3" /> Download
                  </button>
                  <button
                    type="button"
                    onClick={() => { pdfLog("retry", { url }); setError(null); }}
                    className="inline-flex items-center gap-1 text-primary underline"
                  >
                    Retry
                  </button>
                </div>
              </div>
            }
            className=""
          >
            <div
              ref={pagesWrapperRef}
              style={{
                transformOrigin: "top left",
                width: renderWidth,
                marginLeft: "auto",
                marginRight: "auto",
                visibility: restorePending ? "hidden" : undefined,
              }}
            >
              <ReaderSlotsContext.Provider value={readerSlots}>
                <RepaintEpochContext.Provider value={repaintEpoch}>
                  {!error && (listItems
                    ? listItems.map((item) =>
                        item.kind === "gap" ? (
                          <div key={item.key} aria-hidden="true" style={{ height: item.height }} />
                        ) : (
                          <LazyPage
                            key={item.index + 1}
                            pageNumber={item.index + 1}
                            width={renderWidth}
                            rootRef={scrollRef}
                            onVisible={handleVisible}
                            onRendered={handleRendered}
                            pixelRatio={pixelRatio}
                            estimatedRatio={slotRatio(pageRatios, item.index, defaultRatio)}
                            onRatio={handleRatio}
                            fixedHeight
                          />
                        ))
                    : Array.from({ length: numPages }, (_, i) => (
                        <LazyPage
                          key={i + 1}
                          pageNumber={i + 1}
                          width={renderWidth}
                          rootRef={scrollRef}
                          onVisible={handleVisible}
                          onRendered={handleRendered}
                          smartFit={isSheetsSource(url)}
                          releaseWhenDistant={releaseDistantPages}
                          retainInRevision={zoom <= 1.5}
                          pixelRatio={pixelRatio}
                          estimatedRatio={slotRatio(pageRatios, i, defaultRatio)}
                          onRatio={handleRatio}
                        />
                      )))}
                </RepaintEpochContext.Provider>
              </ReaderSlotsContext.Provider>
            </div>
          </Document>
        )}
        </div>
        {showLoadingOverlay && <ReaderProgress visible={!firstPaint} title={title} docKey={url} readerId={readerId} variant="pdf" />}
      </div>
    );
  }
);

FastPdfReader.displayName = "FastPdfReader";
export default FastPdfReader;
