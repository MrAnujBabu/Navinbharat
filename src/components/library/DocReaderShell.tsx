import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BookMarked, Loader2, NotebookPen, X } from "lucide-react";

import RotatePhoneIcon from "../icons/RotatePhoneIcon";
import { Button } from "../ui/button";
import PdfViewer, { type PdfViewerHandle } from "../video/PdfViewer";
import ReaderOverlays from "../viewer/ReaderOverlays";
import ReaderZoomControls from "./reader/ReaderZoomControls";
import VisualAdjustmentsPanel from "./reader/VisualAdjustmentsPanel";
import { ReaderBackIcon, ReaderDownloadIcon, ReaderFullscreenIcon, ReaderSearchIcon, ReaderTextsIcon } from "./reader/ToolbarIcons";
import { DEFAULT_VISUAL_ADJUSTMENTS, normalizeVisualAdjustments, visualFilter, VISUAL_ADJUSTMENTS_KEY, type VisualAdjustments } from "@/lib/reader/visualAdjustments";
import { READER_CHROME_HIDE_MS } from "@/lib/reader/chromeVisibility";
import { isDesktopReader, useIsDesktopReader } from "@/lib/reader/desktopReader";

/* Search is only parsed once the magnifier is tapped — it must never sit in
   the chunk that has to load before the first page paints. */
const ReaderSearchBar = lazyWithRetry(() => import("./reader/ReaderSearchBar")) as typeof import("./reader/ReaderSearchBar").default;

/* The note composer (toolbar, markdown preview, Obsidian export) is only
   needed once the reader's note icon is tapped, so it stays out of the chunk
   that has to parse before the first PDF page paints. */
const NotesPanel = lazyWithRetry(() => import("./reader/NotesPanel")) as typeof import("./reader/NotesPanel").default;
import { Sheet, SheetContent, SheetTitle } from "../ui/sheet";
import { useIsMobile } from "../../hooks/use-mobile";
import { downloadFile } from "../../utils/fileUtils";
import { SpokeSpinner } from "../ui/spoke-spinner";
import { useLibraryReadingPosition } from "../../hooks/useLibraryReadingPosition";
import { addBreadcrumb } from "../../lib/sentry";
import { toast } from "sonner";
import { addUrlToDefaultLibrary } from "../../services/personalLibrary";
import { lockOrientation, unlockOrientation, shouldCssRotate, isViewportLandscape } from "../../lib/screenOrientation";
import { tapHaptic, selectionHaptic } from "../../lib/native/haptics";
import { hideStatusBar, showStatusBar, setStatusBarOverlay, setStatusBarBackground, applyStatusBarForTheme } from "../../lib/nativeChrome";
import { acquireReaderImmersive, enterImmersive, publishNativeBarVars } from "../../lib/androidImmersive";
import { useReaderFullscreen } from "../../hooks/useReaderFullscreen";
import { ROTATION_FRAME_ATTR, rotationFrameStyle, notifyPortalHostChanged } from "../../lib/rotationFrame";
import usePortalHost from "../../hooks/usePortalHost";
import useKeyboardInset from "../../hooks/useKeyboardInset";
import useOverlayBackClose from "../../hooks/useOverlayBackClose";

import { lazyWithRetry } from "../../lib/lazyWithRetry";
import { notesSheetMetrics } from "../../lib/reader/notesSheetMetrics";

import { isReaderTextEditing, shouldReassertReaderChrome } from "../../lib/reader/keyboardViewport";

import { Toaster as ReaderToaster } from "../ui/sonner";


interface Props {
  url: string;
  title: string;
  filename?: string;
  onBack: () => void;
  hideDownload?: boolean;
  onDownloaded?: () => void;
  /** Stable id used to persist reading position + notes. Enables the Notes panel. */
  itemId?: string;
  /** Where this PDF came from (telemetry). */
  source?: "library" | "downloads" | "attachment" | "other";
  /** Resolve a [[wikilink]] note name to a new doc to open. */
  onOpenLink?: (name: string) => void;
  /** Compact, non-immersive shell used only for locally-backed My Library PDFs. */
  libraryLocalMode?: boolean;
}

export default function DocReaderShell({
  url, title, filename, onBack, hideDownload, onDownloaded, itemId, source = "other", onOpenLink,
  libraryLocalMode = false,
}: Props) {
  const [headerVisible, setHeaderVisible] = useState(!libraryLocalMode);
  const [readerReady, setReaderReady] = useState(false);
  const [visual, setVisual] = useState<VisualAdjustments>({ ...DEFAULT_VISUAL_ADJUSTMENTS });
  useEffect(() => { try { setVisual(normalizeVisualAdjustments(JSON.parse(localStorage.getItem(VISUAL_ADJUSTMENTS_KEY) || "null"))); } catch { /* defaults */ } }, []);
  const changeVisual = useCallback((value: VisualAdjustments) => {
    setVisual(value);
    try { localStorage.setItem(VISUAL_ADJUSTMENTS_KEY, JSON.stringify(value)); } catch { /* storage blocked */ }
  }, []);
  useEffect(() => { setReaderReady(false); }, [url]);
  const [saving, setSaving] = useState(false);
  const [downloadPercent, setDownloadPercent] = useState<number>(0);
  const [savingLibrary, setSavingLibrary] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const notesOpenRef = useRef(false);
  useEffect(() => { notesOpenRef.current = notesOpen; }, [notesOpen]);
  const [autoSettingsOpen, setAutoSettingsOpen] = useState(false);
  const autoSettingsOpenRef = useRef(false);
  useEffect(() => { autoSettingsOpenRef.current = autoSettingsOpen; }, [autoSettingsOpen]);
  const [visualPanelOpen, setVisualPanelOpen] = useState(false);
  const visualPanelOpenRef = useRef(false);
  useEffect(() => { visualPanelOpenRef.current = visualPanelOpen; }, [visualPanelOpen]);
  const [readingMode, setReadingMode] = useState(false);
  const [landscape, setLandscape] = useState(false);
  /** True when the OS/browser refused the orientation lock and we rotate in CSS. */
  const [pseudoLandscape, setPseudoLandscape] = useState(false);
  const [localFullPage, setLocalFullPage] = useState(true);
  const [autoActive, setAutoActive] = useState(false);
  const autoActiveRef = useRef(false);
  autoActiveRef.current = autoActive;
  /** Rotate + Save FABs: shown on tap, hidden after 3s idle or while autoscroll runs. */
  const [fabsVisible, setFabsVisible] = useState(true);
  /** Host node for the header-docked autoscroll control (full-page library reader). */
  const [headerSlot, setHeaderSlot] = useState<HTMLDivElement | null>(null);
  /** In-reader text search (canvas reader only). */
  const [searchOpen, setSearchOpen] = useState(false);
  /** Committed zoom factor reported by the canvas reader (1 = fit width). */
  const [zoom, setZoom] = useState(1);
  const isMobile = useIsMobile();
  /** Rotation frame / fullscreen element, so the Notes sheet rotates with the page. */
  const portalHost = usePortalHost();
  /** Lift the notes sheet above the soft keyboard so the textarea stays visible. */
  const keyboardInset = useKeyboardInset();
  /** Layout viewport height — re-measured on rotate so landscape gets its own sizing. */
  const [viewportHeight, setViewportHeight] = useState(() =>
    typeof window === "undefined" ? 800 : window.innerHeight,
  );
  useEffect(() => {
    const sync = () => setViewportHeight(window.innerHeight);
    window.addEventListener("resize", sync);
    window.addEventListener("orientationchange", sync);
    const mq = window.matchMedia?.("(orientation: landscape)");
    mq?.addEventListener?.("change", sync);
    return () => {
      window.removeEventListener("resize", sync);
      window.removeEventListener("orientationchange", sync);
      mq?.removeEventListener?.("change", sync);
    };
  }, []);
  const sheetMetrics = notesSheetMetrics(viewportHeight, keyboardInset);

  /** True whenever the reader is actually wider than tall (real device rotation
      or our CSS pseudo-rotation). Landscape hides the floating page chip and
      needs black bands on the left/right notch gutters instead of the top. */
  const [viewportLandscape, setViewportLandscape] = useState(() =>
    typeof window === "undefined" ? false : window.innerWidth > window.innerHeight,
  );
  useEffect(() => {
    // matchMedia is updated by Android before the resize/orientationchange
    // events settle, so the page chip disappears on the first landscape frame
    // instead of one debounce later.
    const sync = () =>
      setViewportLandscape(
        window.matchMedia?.("(orientation: landscape)")?.matches ?? window.innerWidth > window.innerHeight,
      );
    sync();
    window.addEventListener("resize", sync);
    window.addEventListener("orientationchange", sync);
    const mq = window.matchMedia?.("(orientation: landscape)");
    mq?.addEventListener?.("change", sync);
    return () => {
      window.removeEventListener("resize", sync);
      window.removeEventListener("orientationchange", sync);
      mq?.removeEventListener?.("change", sync);
    };
  }, []);
  const landscapeActive = pseudoLandscape || viewportLandscape || landscape;



  // Synchronously read local position before the viewer mounts, then mirror each
  // scroll-frame update to device storage and IndexedDB for lifecycle recovery.
  // The browser tab is named after the open document; the previous title returns on close.
  useEffect(() => {
    const name = (title || filename || "").trim();
    if (!name) return;
    const previous = document.title;
    document.title = name;
    return () => { document.title = previous; };
  }, [title, filename]);
  const savedReadingPosition = useLibraryReadingPosition(itemId);
  const resumeKnown = savedReadingPosition.known;
  const initialPage = savedReadingPosition.legacyPage ?? undefined;
  const idleTimer = useRef<number | null>(null);
  const scrollEndTimer = useRef<number | null>(null);
  /** Timestamp of the last accepted surface tap — de-dupes the double path. */
  const lastTapRef = useRef(0);

  const viewerRef = useRef<PdfViewerHandle>(null);
  const shellRef = useRef<HTMLDivElement | null>(null);
  // Real header height (safe-area padding + content). The surface used to be
  // offset by a hardcoded 48px, which is shorter than the actual header on
  // notched devices — the difference showed as a pale strip across the top.
  const [headerEl, setHeaderEl] = useState<HTMLElement | null>(null);
  const [headerHeight, setHeaderHeight] = useState(48);
  useEffect(() => {
    if (!headerEl) return;
    const measure = () => setHeaderHeight(Math.round(headerEl.getBoundingClientRect().height) || 48);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(headerEl);
    window.addEventListener("orientationchange", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("orientationchange", measure);
    };
  }, [headerEl]);

  const readerIdRef = useRef(`library-reader:${itemId || url}:${Date.now()}:${Math.random().toString(36).slice(2)}`);
  const readerId = readerIdRef.current;
  const { isFullscreen, toggleFullscreen } = useReaderFullscreen(shellRef);
  const scrollElRef = useRef<HTMLElement | null>(null);
  const iframeElRef = useRef<HTMLIFrameElement | null>(null);
  const downloadAbortRef = useRef<AbortController | null>(null);


  // Android hardware-back sentinel: push a history entry on open so the
  // global useAndroidBackButton hook pops us via popstate instead of
  // navigating the enclosing route (Library/Downloads/etc.).
  useEffect(() => {
    try { window.history.pushState({ pdfFullscreen: true }, ""); } catch {}
    const onPop = (e: PopStateEvent) => {
      // Back in reading mode only turns reading mode off. This listener is
      // registered before every parent overlay listener (child effects run
      // first), so stopping here keeps the document open; the popped history
      // entry is restored so the next Back closes the reader as usual.
      if (readingModeRef.current) {
        e.stopImmediatePropagation();
        try { window.history.pushState(readingTopStateRef.current, ""); } catch {}
        readingModeRef.current = false;
        setReadingMode(false);
        setHeaderVisible(true);
        return;
      }
      try { onBack(); } catch {}
    };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      try {
        if (window.history.state?.pdfFullscreen) {
          window.history.replaceState({ ...(window.history.state || {}), pdfFullscreen: false }, "");
        }
      } catch {}
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Hide the global bottom tab bar while the PDF viewer is open.
  // GlobalBottomNav watches this body attribute via MutationObserver.
  useEffect(() => {
    document.body.setAttribute("data-reader-open", "true");
    return () => {
      document.body.removeAttribute("data-reader-open");
    };
  }, []);

  // Kill the white status-bar strip on Android while the reader is open.
  // Matches the video-player behaviour (see useVideoStatusBarHide). Web is
  // a no-op; always restore on unmount so navigating away can never leave
  // the app in hidden-chrome state.
  useEffect(() => {
    if (libraryLocalMode) return;
    // Overlay mode: if Android reveals a transient bar (edge swipe) it floats
    // over the page instead of shrinking the WebView and re-adding a strip.
    void setStatusBarOverlay(true);
    void setStatusBarBackground("#000000");
    void hideStatusBar();
    const releaseImmersive = acquireReaderImmersive();

    // Android restores the system bars on rotation / resume / focus, which
    // brought the white strip back at the top in landscape. Re-apply the hide
    // on every orientation, viewport, focus or visibility change (debounced —
    // resize fires per frame during the rotation animation).
    let t: number | null = null;
    const reapply = () => {
      if (isReaderTextEditing()) return;
      if (t) window.clearTimeout(t);
      // Re-assert synchronously first — the debounced pass alone left the
      // system bar (and its light band) visible for the whole rotation
      // animation. MainActivity.onConfigurationChanged covers the native
      // side; this keeps the CSS bands sized correctly in the same frame.
      enterImmersive();
      publishNativeBarVars();
      t = window.setTimeout(() => {
        if (isReaderTextEditing()) return;
        void hideStatusBar();
        enterImmersive();
        publishNativeBarVars();
      }, 120);
    };
    const onVisible = () => { if (document.visibilityState === "visible") reapply(); };
    let lastWidth = window.innerWidth;
    const onViewportResize = () => {
      const width = window.innerWidth;
      const widthChanged = shouldReassertReaderChrome(lastWidth, width);
      lastWidth = width;
      // Keyboard opening is a height-only resize. Re-entering immersive mode
      // for it flashes the system bars and needlessly re-rasterises the PDF.
      if (!widthChanged || isReaderTextEditing()) return;
      reapply();
    };
    window.addEventListener("orientationchange", reapply);
    window.addEventListener("resize", onViewportResize);
    window.addEventListener("focus", reapply);
    window.visualViewport?.addEventListener("resize", onViewportResize);
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      if (t) window.clearTimeout(t);
      window.removeEventListener("orientationchange", reapply);
      window.removeEventListener("resize", onViewportResize);
      window.removeEventListener("focus", reapply);
      window.visualViewport?.removeEventListener("resize", onViewportResize);
      document.removeEventListener("visibilitychange", onVisible);
      void showStatusBar();
      void setStatusBarOverlay(false);
      void applyStatusBarForTheme(
        document.documentElement.classList.contains("dark") ? "dark" : "light",
      );
      releaseImmersive();
    };
  }, [libraryLocalMode]);

  // While the reader is rotated in CSS, toasts must render inside the rotated
  // frame (see below) — hide the global <body>-level toaster so they don't
  // appear twice, once sideways.
  useEffect(() => {
    if (!pseudoLandscape) return;
    document.body.setAttribute("data-reader-rotated", "true");
    return () => { document.body.removeAttribute("data-reader-rotated"); };
  }, [pseudoLandscape]);

  /** Search must never auto-hide under the user's thumb mid-query. */
  const searchOpenRef = useRef(false);
  useEffect(() => { searchOpenRef.current = searchOpen; }, [searchOpen]);
  const readingModeRef = useRef(false);
  /** History entry on top when reading mode started — restored after Back. */
  const readingTopStateRef = useRef<unknown>(null);
  useEffect(() => { readingModeRef.current = readingMode; }, [readingMode]);
  const scheduleHide = useCallback(() => {
    if (idleTimer.current) window.clearTimeout(idleTimer.current);
    idleTimer.current = window.setTimeout(() => {
      if (searchOpenRef.current || notesOpenRef.current || autoSettingsOpenRef.current || visualPanelOpenRef.current) return;
      setFabsVisible(false);
      setHeaderVisible(false);
    }, READER_CHROME_HIDE_MS);
  }, []);

  // Keep the toolbar pinned for as long as the search bar is open.
  useEffect(() => {
    if (!searchOpen) return;
    setHeaderVisible(true);
    if (idleTimer.current) window.clearTimeout(idleTimer.current);
  }, [searchOpen]);

  // Telemetry for this reader session.
  useEffect(() => {
    addBreadcrumb("pdf", "open", { source, offline: /^(capacitor:|file:|blob:)/i.test(url), itemId });
  }, [url, itemId, source]);

  useEffect(() => {
    scheduleHide();
    return () => {
      if (idleTimer.current) window.clearTimeout(idleTimer.current);
      if (scrollEndTimer.current) window.clearTimeout(scrollEndTimer.current);
    };
      }, [url]);

  useEffect(() => {
    if (notesOpen || searchOpen || autoSettingsOpen || visualPanelOpen) {
      if (idleTimer.current) window.clearTimeout(idleTimer.current);
      setHeaderVisible(true);
      setFabsVisible(true);
      return;
    }
    if (readerReady) scheduleHide();
  }, [autoSettingsOpen, notesOpen, readerReady, scheduleHide, searchOpen, visualPanelOpen]);

  // Release orientation lock on unmount only if we actually locked it.
  const landscapeRef = useRef(false);
  useEffect(() => { landscapeRef.current = landscape; }, [landscape]);
  useEffect(() => () => { if (landscapeRef.current) unlockOrientation().catch(() => {}); }, []);


  /** Local My Library PDFs always open edge-to-edge. The floating toolbar
      keeps every command reachable without bringing back the title strip or
      reserving a status-bar gutter; no platform detection can reintroduce it. */
  const fullPage = libraryLocalMode ? localFullPage : isFullscreen;
  const notesAsSheet = isMobile || fullPage || landscapeActive;

  const wasBrowserFullscreenRef = useRef(isFullscreen);
  useEffect(() => {
    const wasFullscreen = wasBrowserFullscreenRef.current;
    wasBrowserFullscreenRef.current = isFullscreen;
    if (libraryLocalMode && wasFullscreen && !isFullscreen) setLocalFullPage(false);
  }, [isFullscreen, libraryLocalMode]);

  const toggleReaderFullscreen = useCallback(async () => {
    if (!libraryLocalMode) {
      await toggleFullscreen();
      return;
    }
    const next = !localFullPage;
    setLocalFullPage(next);
    if (next !== isFullscreen) await toggleFullscreen();
    setHeaderVisible(true);
    setFabsVisible(true);
    scheduleHide();
  }, [isFullscreen, libraryLocalMode, localFullPage, scheduleHide, toggleFullscreen]);


  useEffect(() => {
    setHeaderVisible(libraryLocalMode ? true : !fullPage);
  }, [fullPage, libraryLocalMode]);

  // My Library full-page has one system-bar owner: the Android immersive
  // bridge. Do not also call the StatusBar plugin here — two asynchronous
  // owners can finish out of order after rotation and reserve the top inset
  // again. The bridge is a safe no-op in a browser/PWA.
  useLayoutEffect(() => {
    if (!libraryLocalMode || !fullPage) return;
    const releaseImmersive = acquireReaderImmersive();
    document.body.classList.add("nb-library-reader-fullpage");
    // While immersive owns the screen there is no status/nav bar, so no
    // synthetic bar gutter may exist anywhere: a stale --nb-sysbar-top floor
    // (published before immersive settled) painted the persistent pale strip
    // above the PDF in landscape. Pin both vars to 0 for the whole full-page
    // session and restore them on exit.
    const rootEl = document.documentElement;
    const prevBarTop = rootEl.style.getPropertyValue("--nb-sysbar-top");
    const prevBarBottom = rootEl.style.getPropertyValue("--nb-sysbar-bottom");
    const zeroBarVars = () => {
      rootEl.style.setProperty("--nb-sysbar-top", "0px");
      rootEl.style.setProperty("--nb-sysbar-bottom", "0px");
    };
    zeroBarVars();
    const applyFullPageChrome = () => {
      if (isReaderTextEditing()) return;
      enterImmersive();
      // enterImmersive() re-publishes the real bar heights — zero them again
      // synchronously so no frame can paint with a stale inset.
      zeroBarVars();
    };
    applyFullPageChrome();
    let t: number | null = null;
    const reapply = () => {
      if (isReaderTextEditing()) return;
      if (t) window.clearTimeout(t);
      applyFullPageChrome();
      t = window.setTimeout(applyFullPageChrome, 120);
    };
    const onVisible = () => { if (document.visibilityState === "visible") reapply(); };
    let lastWidth = window.innerWidth;
    const onViewportResize = () => {
      const width = window.innerWidth;
      const widthChanged = shouldReassertReaderChrome(lastWidth, width);
      lastWidth = width;
      if (!widthChanged || isReaderTextEditing()) return;
      reapply();
    };
    window.addEventListener("orientationchange", reapply);
    window.addEventListener("resize", onViewportResize);
    window.addEventListener("focus", reapply);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      if (t) window.clearTimeout(t);
      window.removeEventListener("orientationchange", reapply);
      window.removeEventListener("resize", onViewportResize);
      window.removeEventListener("focus", reapply);
      document.removeEventListener("visibilitychange", onVisible);
      document.body.classList.remove("nb-library-reader-fullpage");
      if (prevBarTop) rootEl.style.setProperty("--nb-sysbar-top", prevBarTop);
      else rootEl.style.removeProperty("--nb-sysbar-top");
      if (prevBarBottom) rootEl.style.setProperty("--nb-sysbar-bottom", prevBarBottom);
      else rootEl.style.removeProperty("--nb-sysbar-bottom");
      releaseImmersive();
      void applyStatusBarForTheme(
        document.documentElement.classList.contains("dark") ? "dark" : "light",
      );
    };
  }, [libraryLocalMode, fullPage]);


  // ── Rotate FAB ──────────────────────────────────────────────────────────
  // `lockOrientation` resolves false on desktop/most mobile browsers (no
  // Screen Orientation lock outside fullscreen). Fall back to a CSS rotation
  // of the reader surface so the button always does something visible.
  const toggleLandscape = useCallback(async () => {
    const next = !landscapeRef.current;
    setLandscape(next);
    landscapeRef.current = next;
    if (!next) {
      setPseudoLandscape(false);
      await unlockOrientation().catch(() => {});
      return;
    }
    const locked = await lockOrientation("landscape").catch(() => false);
    // Only rotate in CSS when the viewport is STILL portrait. If the device
    // really rotated, an extra CSS rotation sizes the surface to the short
    // screen edge → narrow page with white space on both sides.
    const w = window.visualViewport?.width ?? window.innerWidth;
    const h = window.visualViewport?.height ?? window.innerHeight;
    setPseudoLandscape(shouldCssRotate(locked, w, h));
  }, []);

  // The real rotation can land a few hundred ms after the lock call resolves
  // (and the user can also rotate the phone by hand). Drop the CSS rotation
  // as soon as the viewport itself is landscape.
  useEffect(() => {
    if (!pseudoLandscape) return;
    const check = () => { if (isViewportLandscape()) setPseudoLandscape(false); };
    check();
    window.addEventListener("orientationchange", check);
    window.addEventListener("resize", check);
    window.visualViewport?.addEventListener("resize", check);
    return () => {
      window.removeEventListener("orientationchange", check);
      window.removeEventListener("resize", check);
      window.visualViewport?.removeEventListener("resize", check);
    };
  }, [pseudoLandscape]);

  // The rotation frame appears/disappears → floating overlays (autoscroll FAB,
  // page chip) must re-portal into it, and the PDF surface must re-measure
  // against the swapped axes. Both happen after paint so the frame exists in
  // the DOM when the portal re-resolves. Single timer, always cleared.
  useEffect(() => {
    notifyPortalHostChanged();
    const t = window.setTimeout(() => {
      notifyPortalHostChanged();
      try { window.dispatchEvent(new Event("resize")); } catch { /* ignore */ }
    }, 220);
    return () => window.clearTimeout(t);
  }, [pseudoLandscape]);

  // Reset persisted zoom as soon as full-page/rotation changes. The PDF
  // surface owns subsequent geometry through ResizeObserver, so there are no
  // guessed Android transition timers that can commit a stale inset width.
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      notifyPortalHostChanged();
      if (libraryLocalMode) viewerRef.current?.fitWidth();
    });
    return () => cancelAnimationFrame(frame);
  }, [fullPage, landscapeActive, libraryLocalMode, url]);

  // Showing/hiding the floating header changes the surface box by the header
  // height (`top` animates over 300ms). Re-measure after the transition so the
  // rendered page refills the reclaimed strip instead of leaving a blank band
  // where the header used to be. Scheduled onto an idle frame (like
  // useReaderFullscreen does) so repeated taps can't queue a chain of PDF
  // canvas re-rasterises on low-RAM Android devices.
  useEffect(() => {
    let idleId: number | null = null;
    const t = window.setTimeout(() => {
      const fire = () => {
        notifyPortalHostChanged();
        try { window.dispatchEvent(new Event("resize")); } catch { /* ignore */ }
      };
      const ric = (window as unknown as {
        requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number;
      }).requestIdleCallback;
      if (typeof ric === "function") idleId = ric(fire, { timeout: 300 });
      else idleId = requestAnimationFrame(fire);
    }, 320);
    return () => {
      window.clearTimeout(t);
      if (idleId !== null) {
        const cic = (window as unknown as { cancelIdleCallback?: (id: number) => void }).cancelIdleCallback;
        if (typeof cic === "function") cic(idleId);
        else cancelAnimationFrame(idleId);
      }
    };
  }, [headerVisible, landscape]);





  // Android hardware back must close the reader overlay itself, not navigate
  // the page underneath. Callers like Downloads / FolderView already register
  // their own sentinel, but StudyMaterialsList and LessonAttachmentsSheet do
  // not — owning one here gives every caller the overlay back contract.
  // Hardware back closes the search bar first, then the reader itself.
  const handleBack = useCallback(() => {
    if (searchOpen) {
      setSearchOpen(false);
      return;
    }
    onBack();
  }, [onBack, searchOpen]);
  useOverlayBackClose(true, handleBack, "doc-reader");

  // While the reader is mounted, kill the body's safe-area gutters and force a
  // black page background. Otherwise the light theme's white body shows through
  // in the status-bar / notch band as a white strip above the PDF.
  useEffect(() => {
    if (libraryLocalMode) return;
    document.body.classList.add("nb-doc-reader-open");
    return () => document.body.classList.remove("nb-doc-reader-open");
  }, [libraryLocalMode]);

  useLayoutEffect(() => {
    document.body.classList.toggle("nb-doc-reader-loading", !readerReady);
    return () => document.body.classList.remove("nb-doc-reader-loading");
  }, [readerReady]);

  // Abort any in-flight download on unmount / back so the fetch stops
  // burning bandwidth after the reader closes.
  useEffect(() => () => {
    try { downloadAbortRef.current?.abort(); } catch { /* ignore */ }
  }, []);


  // Refresh refs as soon as the viewer reports readiness. Replaces the
  // earlier 150ms-interval poll: onReady is fired by PdfViewer after the
  // FastPdfReader scrollEl mounts OR after the fallback iframe `load` event,
  // so AutoScroll attaches to the right element on the first try.
  // Bumped whenever the resolved surface changes so ref-consuming children
  // (PageIndicatorPill attaches its scroll listener in an effect) re-run.
  const [surfaceTick, setSurfaceTick] = useState(0);
  const refreshRefs = useCallback(() => {
    const s = viewerRef.current?.getScrollEl() ?? null;
    const i = viewerRef.current?.getIframeEl() ?? null;
    const changed = s !== scrollElRef.current || i !== iframeElRef.current;
    scrollElRef.current = s;
    iframeElRef.current = i;
    if (changed) setSurfaceTick((n) => n + 1);
  }, []);
  useEffect(() => {
    refreshRefs();
  }, [url, refreshRefs]);

  const handleSurfaceTap = () => {
    // A page tap reveals chrome; it never exits Reading mode or hides controls.
    //
    // The same physical tap can reach us twice: once via `onSurfaceTap` on the
    // PDF surface (needed for local blob:/capacitor: files, whose canvas taps
    // don't bubble reliably in the Android WebView) and once via the rotation
    // frame's onClick when the click DOES bubble (online PDFs / web preview).
    // Without this guard a single gesture can request two reveal timers.
    if (libraryLocalMode && !readingModeRef.current) {
      // Desktop: a click while autoscroll runs brings every control back, same as when stopped.
      if (!autoActiveRef.current || isDesktopReader()) {
        setHeaderVisible(true);
        setFabsVisible(true);
        scheduleHide();
      }
      return;
    }
    const now = Date.now();
    if (now - lastTapRef.current < 350) return;
    lastTapRef.current = now;
    // Full-page surfaces have no ordinary header; their floating controls
    // return on a tap and then follow the same idle timer.
    if (fullPage && !libraryLocalMode) {
      setFabsVisible(true);
      scheduleHide();
      return;
    }
    setHeaderVisible(true);
    setFabsVisible(true);
    scheduleHide();
  };



  const toggleReadingMode = (e: React.MouseEvent) => {
    e.stopPropagation();
    setReadingMode((v) => {
      const next = !v;
      if (next) {
        readingTopStateRef.current = window.history.state;
        setHeaderVisible(false);
        setFabsVisible(false);
        if (idleTimer.current) window.clearTimeout(idleTimer.current);
      } else {
        setHeaderVisible(true);
        setFabsVisible(true);
        scheduleHide();
      }
      return next;
    });
  };

  const handleSave = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (saving) return;
    const controller = new AbortController();
    downloadAbortRef.current = controller;
    setSaving(true);
    setDownloadPercent(0);
    const t = toast.loading("Saving to device…");
    const baseName = filename || title || "document";
    const safeName = /\.[a-z0-9]{2,5}$/i.test(baseName) ? baseName : `${baseName}.pdf`;
    try {
      await downloadFile(
        url,
        safeName,
        ({ percent }) => setDownloadPercent(percent),
        controller.signal,
      );
      if (controller.signal.aborted) { toast.dismiss(t); return; }
      toast.success("Saved", { id: t });
      onDownloaded?.();
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") { toast.dismiss(t); }
      else {
        // Never leave the tap with nothing happening — hand the file off to the
        // system browser / download manager as a last resort.
        try {
          const { openResource } = await import("../../lib/openResource");
          await openResource({ url, kind: "link" });
          toast.success("Opening file…", { id: t });
        } catch {
          toast.error((err as Error)?.message || "Save failed — check your connection.", { id: t });
        }
      }
    } finally {
      setSaving(false);
      setDownloadPercent(0);
      if (downloadAbortRef.current === controller) downloadAbortRef.current = null;
    }
  };


  const handleAddToLibrary = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (savingLibrary) return;
    setSavingLibrary(true);
    const t = toast.loading("Adding to My Library…");
    try {
      await addUrlToDefaultLibrary(url, filename || title);
      toast.success("Added to My Library · folder \"Saved PDFs\"", { id: t });
      try { window.dispatchEvent(new Event("personalLibrary:refresh")); } catch { /* ignore */ }
      onDownloaded?.();
    } catch (err) {
      toast.error((err as Error)?.message || "Could not add to My Library", { id: t });
    } finally {
      setSavingLibrary(false);
    }
  };

  // Show "Add to My Library" anywhere except when the doc is already a Library item.
  const showAddToLibrary = source !== "library";

  const handleAutoActiveChange = useCallback((active: boolean) => {
    setAutoActive(active);
    if (active) {
      scheduleHide();
    } else if (!readingModeRef.current) {
      setHeaderVisible(true);
      setFabsVisible(true);
      scheduleHide();
    }
  }, [scheduleHide]);

  const handleReaderScroll = useCallback(() => {
    // Engine-driven scroll frames are not user activity: let the existing
    // three-second timer finish while autoscroll is active.
    if (autoActiveRef.current) return;
    // Desktop: scrolling is ordinary activity under the three-second rule; controls do not blink away.
    if (isDesktopReader()) return;
    if (scrollEndTimer.current) window.clearTimeout(scrollEndTimer.current);
    const panelOpen = searchOpenRef.current || notesOpenRef.current || autoSettingsOpenRef.current || visualPanelOpenRef.current;
    if (!panelOpen && !readingModeRef.current) {
      // The overlays fade away during movement without changing the PDF layout.
      setHeaderVisible(false);
      setFabsVisible(false);
    }
    scrollEndTimer.current = window.setTimeout(() => {
      scrollEndTimer.current = null;
      if (autoActiveRef.current || readingModeRef.current || searchOpenRef.current || notesOpenRef.current || autoSettingsOpenRef.current || visualPanelOpenRef.current) return;
      setHeaderVisible(true);
      setFabsVisible(true);
      scheduleHide();
    }, 180);
  }, [scheduleHide]);

  const revealReaderChrome = useCallback(() => {
    if (readingModeRef.current) return;
    setHeaderVisible(true);
    setFabsVisible(true);
    scheduleHide();
  }, [scheduleHide]);

  // Desktop only (>= 1024px): mouse movement, any click (the floating controls
  // included), wheel and keys show the controls and restart the full three seconds.
  const desktop = useIsDesktopReader();
  useEffect(() => {
    if (!desktop) return;
    const events = ["mousemove", "pointerdown", "click", "wheel", "keydown"] as const;
    events.forEach((name) => window.addEventListener(name, revealReaderChrome, { capture: true, passive: true }));
    return () => events.forEach((name) => window.removeEventListener(name, revealReaderChrome, { capture: true }));
  }, [desktop, revealReaderChrome]);

  return (
    <div
      ref={shellRef}
      className={`${libraryLocalMode ? (fullPage ? "nb-library-reader-stage" : "bg-background") : "nb-reader-surface"} fixed inset-0 !m-0 z-[60] flex`}
      data-testid="doc-reader-shell"
      data-reader-zoom-scope="true"
      data-library-local={libraryLocalMode ? "true" : undefined}
    >
      {/* Opaque bands behind every safe-area gutter. Only the top band existed
          before, so in landscape the notch/pill moved to the LEFT edge and the
          gesture bar to the RIGHT — both showed as white strips beside the PDF
          in the Capacitor WebView. Cover all four gutters; each collapses to
          0px when its inset is 0. Not inside the rotation frame on purpose. */}
      {!libraryLocalMode && (
        <>
          <div
            aria-hidden="true"
            data-testid="reader-notch-band"
             className="pointer-events-none fixed inset-x-0 top-0 z-[75] nb-safe-band"
            style={{ height: "max(env(safe-area-inset-top, 0px), var(--nb-sysbar-top, 0px))" }}
          />
          <div
            aria-hidden="true"
            data-testid="reader-notch-band-bottom"
             className="pointer-events-none fixed inset-x-0 bottom-0 z-[75] nb-safe-band"
            style={{ height: "max(env(safe-area-inset-bottom, 0px), var(--nb-sysbar-bottom, 0px))" }}
          />
          <div
            aria-hidden="true"
            data-testid="reader-notch-band-left"
             className="pointer-events-none fixed inset-y-0 left-0 z-[75] nb-safe-band"
            style={{ width: "env(safe-area-inset-left, 0px)" }}
          />
          <div
            aria-hidden="true"
            data-testid="reader-notch-band-right"
             className="pointer-events-none fixed inset-y-0 right-0 z-[75] nb-safe-band"
            style={{ width: "env(safe-area-inset-right, 0px)" }}
          />
        </>
      )}
      {/* Center column — this is also the pseudo-landscape rotation frame, so
          header, PDF surface, FABs and the page chip all rotate together. */}
      <div
        className="relative flex min-w-0 flex-1 flex-col"
        style={rotationFrameStyle(pseudoLandscape)}
        {...(pseudoLandscape ? { [ROTATION_FRAME_ATTR]: "true" } : {})}
        onPointerDownCapture={revealReaderChrome}
        onPointerMoveCapture={revealReaderChrome}
        onWheelCapture={revealReaderChrome}
        onScrollCapture={handleReaderScroll}
        onClick={handleSurfaceTap}
      >

      {(!libraryLocalMode || !fullPage) && <header
          ref={setHeaderEl}
          // z-50 keeps the toolbar above the save-progress overlay (z-40) and
          // every viewer overlay, so its controls never go dead mid-download.
          // When hidden we ALSO fade + `invisible` it: on Android WebViews the
          // translate alone left a pale sliver of the bar's safe-area padding
          // across the top of locally-opened (offline) PDFs.
          className={`${libraryLocalMode ? "relative shrink-0" : "absolute left-0 right-0 top-0"} dark z-50 flex min-h-[48px] items-center gap-2 border-b border-border bg-card/95 px-3 max-[389px]:gap-0.5 max-[389px]:px-1 max-[359px]:gap-0 max-[359px]:px-0 text-foreground shadow-sm backdrop-blur transition-[transform,opacity] duration-300 ${
            headerVisible
              ? "translate-y-0 opacity-100 pointer-events-auto"
              : libraryLocalMode
                ? "absolute inset-x-0 top-0 -translate-y-full opacity-0 invisible pointer-events-none"
                : "-translate-y-full opacity-0 invisible pointer-events-none"
          }`}
          aria-hidden={!headerVisible}
          style={libraryLocalMode && !headerVisible ? { display: "none" } : undefined}

          onClick={(e) => e.stopPropagation()}
        >

          <Button
            variant="ghost"
            size="icon"
            onClick={() => { void selectionHaptic(); onBack(); }}
            aria-label="Back"
            className="h-11 w-11 active:scale-[0.94] transition-transform duration-150 ease-out"
          >
            <ReaderBackIcon className="h-5 w-5" />
          </Button>
          <h1 className="min-w-0 flex-1 truncate text-sm font-semibold">{title}</h1>
          {showAddToLibrary && (
            <Button
              variant="ghost"
              size="icon"
              onClick={(e) => { void tapHaptic("light"); handleAddToLibrary(e); }}
              disabled={savingLibrary}
              aria-label="Add to My Library"
              title="Add to My Library"
              className="h-11 w-11 active:scale-[0.94] transition-transform duration-150 ease-out"
            >
              {savingLibrary ? <Loader2 className="h-5 w-5 animate-spin" /> : <BookMarked className="h-5 w-5" />}
            </Button>
          )}
          {itemId && (
            <Button
              variant={notesOpen ? "secondary" : "ghost"}
              size="icon"
              onClick={() => { void selectionHaptic(); setNotesOpen((v) => !v); }}
              aria-label="Toggle notes"
              className="h-11 w-11 active:scale-[0.94] transition-transform duration-150 ease-out"
            >
              <NotebookPen className="h-5 w-5" />
            </Button>
          )}
          <Button
            variant={searchOpen ? "secondary" : "ghost"}
            size="icon"
            onClick={() => {
              void selectionHaptic();
              setSearchOpen((v) => !v);
              setHeaderVisible(true);
            }}
            aria-label="Search in document"
            aria-pressed={searchOpen}
            title="Search in document"
            className="h-11 w-11 active:scale-[0.94] transition-transform duration-150 ease-out"
          >
            <ReaderSearchIcon className="h-8 w-8" />
          </Button>
          <Button
            variant={readingMode ? "secondary" : "ghost"}
            size="icon"
            onClick={(e) => { void selectionHaptic(); toggleReadingMode(e); }}
            aria-label="Reading mode"
            title="Reading mode (sepia, distraction-free)"
            className="h-11 w-11 active:scale-[0.94] transition-transform duration-150 ease-out"
          >
            <ReaderTextsIcon className="h-8 w-8" />
          </Button>
          {readerReady && !readingMode && !(fullPage && !libraryLocalMode) && <VisualAdjustmentsPanel value={visual} onChange={changeVisual} onOpenChange={setVisualPanelOpen} />}
          <Button
            variant={fullPage ? "secondary" : "ghost"}
            size="icon"
            onClick={(e) => {
              e.stopPropagation();
              void selectionHaptic();
              void toggleReaderFullscreen();
            }}
            aria-label={fullPage ? "Exit fullscreen" : "Enter fullscreen"}
            aria-pressed={fullPage}
            title="Fullscreen"
            className="h-11 w-11 active:scale-[0.94] transition-transform duration-150 ease-out"
          >
            <ReaderFullscreenIcon className="h-5 w-5" />
          </Button>

        </header>}

        {/* Full-page keeps commands reachable without restoring the large,
            full-width title/status strip. Individual controls float over the
            document and therefore reserve no PDF viewport height. */}
        {libraryLocalMode && fullPage && (
          <div
            data-testid="reader-fullpage-toolbar"
            className={`dark fixed left-2 right-2 top-2 z-[76] flex items-center justify-between rounded-xl border border-border bg-card/95 px-1.5 py-1 text-foreground shadow-md backdrop-blur transition-opacity duration-200 ${
              // Reading mode hides the toolbar at first, but a tap on the page
              // must bring it back so the pressed Reading-mode button can turn
              // it off again (it used to stay invisible until phone Back).
              headerVisible ? "opacity-100 pointer-events-auto" : "pointer-events-none opacity-0"
            }`}
            aria-hidden={!headerVisible}
            onClick={(event) => event.stopPropagation()}
          >
            <Button variant="ghost" size="icon" onClick={onBack} aria-label="Back" className="h-10 w-10">
              <ReaderBackIcon className="h-5 w-5" />
            </Button>
            {itemId && (
              <Button variant="ghost" size="icon" onClick={() => setNotesOpen((value) => !value)} aria-label="Toggle notes" className="h-10 w-10">
                <NotebookPen className="h-5 w-5" />
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setSearchOpen((value) => !value)}
              aria-label="Search in document"
              className="h-10 w-10"
            >
              <ReaderSearchIcon className="!size-7" />
            </Button>
            <Button
              variant={readingMode ? "secondary" : "ghost"}
              size="icon"
              onClick={toggleReadingMode}
              aria-label="Reading mode"
              aria-pressed={readingMode}
              className="h-10 w-10"
            >
              <ReaderTextsIcon className="!size-9" />
            </Button>

            {/* Every control is one equal cell, spread evenly across the bar. Search and Reading mode
                are drawn with wide empty margins, so they override the button's fixed 18px icon size. */}
            <div className="flex h-10 w-10 items-center justify-center" data-testid="reader-header-visual-adjustments-slot">
              {readerReady && !readingMode && <VisualAdjustmentsPanel value={visual} onChange={changeVisual} onOpenChange={setVisualPanelOpen} />}
            </div>

            {/* Autoscroll docks here when it is not floating; takes no room while empty. */}
            <div ref={setHeaderSlot} data-testid="reader-header-autoscroll-slot" className="flex items-center empty:hidden" />

            <Button
              variant="ghost"
              size="icon"
              onClick={() => { void toggleLandscape(); scheduleHide(); }}
              aria-label={landscape ? "Exit landscape" : "Rotate to landscape"}
              aria-pressed={landscape}
              className="h-10 w-10"
            >
              <RotatePhoneIcon className={`h-5 w-5 transition-transform ${landscape ? "rotate-90" : ""}`} />
            </Button>
            {!hideDownload && (
              <Button
                variant="ghost"
                size="icon"
                onClick={(e) => { void tapHaptic("light"); handleSave(e); }}
                aria-label="Save to device"
                className="h-10 w-10"
              >
                {saving ? <Loader2 className="h-5 w-5 animate-spin" /> : <ReaderDownloadIcon className="h-[18px] w-[18px]" />}
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon"
              onClick={() => void toggleReaderFullscreen()}
              aria-label={fullPage ? "Exit fullscreen" : "Enter fullscreen"}
              aria-pressed={fullPage}
              className="h-10 w-10"
            >
              <ReaderFullscreenIcon className="h-5 w-5" />
            </Button>
          </div>
        )}

        {/* Eye-comfort sepia overlay — sits above the PDF, ignores pointer events. */}
        {readingMode && (
          <div
            className="pointer-events-none absolute inset-0 z-20"
            style={{ backgroundColor: "rgba(244, 208, 144, 0.18)", mixBlendMode: "multiply" }}
            aria-hidden="true"
          />
        )}

        {/* In reading mode the only way back to chrome is to tap the page —
            we removed the distracting "Reading" pill. Tap reveals the header
            which contains the BookOpen toggle. */}

        {searchOpen && libraryLocalMode && (
          <Suspense fallback={null}>
            <ReaderSearchBar
              // Full page: sit just under the floating toolbar, which otherwise covers the bar.
              flow={!fullPage}
              topOffset={fullPage ? 62 : 0}
              onClose={() => setSearchOpen(false)}
              onSearch={async (q) => (await viewerRef.current?.findPages(q)) ?? []}
              onJump={(page) => viewerRef.current?.goToPage(page)}
            />
          </Suspense>
        )}

        {/* PDF surface — always full-bleed. The space for the toolbar lives inside
            the scroller (topControlsPadding), so nothing moves when controls hide. */}
        <div
          className={`${libraryLocalMode ? (fullPage ? "absolute inset-0 min-h-0" : "relative min-h-0 flex-1 nb-safe-band") : "nb-reader-surface absolute inset-0"} nb-reader-page-band`}
        >


          <div
            className="absolute inset-0"
            style={{
              filter: visualFilter(visual),
            }}
          >
          {/* Mounted once the saved page is known (a few ms), so the first paint is already there. */}
          {resumeKnown && <PdfViewer
            ref={viewerRef}
            url={url}
            title={title}
            filename={filename || title}
            chromeVisible={false}
            initialPage={initialPage}
            initialPosition={savedReadingPosition.position}
            onPositionChange={savedReadingPosition.onPosition}
            onReady={() => { setReaderReady(true); refreshRefs(); }}
            onZoomChange={setZoom}
            // Use the full reader height for PDF pages; controls keep their
            // existing floating positions above the page.
            bottomControlsPadding={0}
            topControlsPadding={libraryLocalMode ? (fullPage ? 60 : 0) : headerHeight + (searchOpen ? 56 : 0)}
            // Explicit tap forwarding: locally-opened (blob:/capacitor:) PDFs
            // render inside the canvas surface, whose taps were not reaching
            // the frame's onClick — so the header never toggled offline.
            onSurfaceTap={handleSurfaceTap}
            readerId={readerId}
          />}
          </div>

        </div>

        {/* Reader overlays — autoscroll FAB + Drive-style page pill.
            `surfaceTick` only re-attaches the pill's scroll listener; it is
            never a key here, so rotation cannot reset autoscroll state. */}
        <ReaderOverlays
          surfaceKey={surfaceTick}
          targetRef={scrollElRef}
          iframeRef={iframeElRef}
          docKey={itemId || url}
          bottomOffset={hideDownload ? 96 : 84}
          // Keep the page number on the draggable right-side track in every reader path.
          showPageChip
          pageChipPlacement="track"
          // Full-page is distraction-free, not control-free: autoscroll must
          // remain reachable in both portrait and landscape.
          visible={headerVisible || fabsVisible || autoSettingsOpen}
          // My Library full-page: autoscroll floats over the page so it stays
          // reachable even after the header auto-hides.
          autoScrollAnchorEl={null}
          onActiveChange={handleAutoActiveChange}
          onSettingsOpenChange={setAutoSettingsOpen}
          pinned={headerVisible || fabsVisible || autoSettingsOpen}
        />

        {/* One-handed zoom control (− / + / fit), in every reader and orientation. */}
        {(
          <ReaderZoomControls
            zoom={zoom}
            visible={readerReady && (headerVisible || fabsVisible) && !readingMode && !searchOpen}
            allowZoomIn
            onZoomBy={(factor) => viewerRef.current?.zoomBy(factor)}
            onFitWidth={() => viewerRef.current?.fitWidth()}
          />
        )}

        {readerReady && !readingMode && !libraryLocalMode && fullPage && (
          <VisualAdjustmentsPanel value={visual} onChange={changeVisual} placement="floating" />
        )}

        {searchOpen && !libraryLocalMode && (
          <Suspense fallback={null}>
            <ReaderSearchBar
              topOffset={headerHeight}
              onClose={() => setSearchOpen(false)}
              onSearch={async (q) => (await viewerRef.current?.findPages(q)) ?? []}
              onJump={(page) => viewerRef.current?.goToPage(page)}
            />
          </Suspense>
        )}


        {/* Rotate FAB — lightweight SVG only, no black pill background. */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            void toggleLandscape();
            scheduleHide();
          }}

          aria-label={landscape ? "Exit landscape" : "Rotate to landscape"}
          aria-pressed={landscape}
          title="Rotate to landscape"
          style={{ bottom: hideDownload ? "calc(env(safe-area-inset-bottom, 0px) + 20px)" : "calc(env(safe-area-inset-bottom, 0px) + 84px)" }}
          className={`fixed left-4 z-40 flex h-11 w-11 items-center justify-center rounded-full border border-border bg-background/85 text-foreground shadow-lg backdrop-blur transition-all duration-300 active:scale-95 ${
            // 3s idle rule + hide while autoscroll runs; tap the page to bring it back.
            // My Library: the toolbar already has Rotate, so this one shows only while the toolbar is away.
            (libraryLocalMode ? readerReady && !readingMode && !headerVisible && fabsVisible : (headerVisible || fabsVisible) && (!autoActive || desktop))
              ? "opacity-100"
              : "pointer-events-none opacity-0"
          }`}
        >
          <RotatePhoneIcon className={`h-5 w-5 transition-transform ${landscape ? "rotate-90" : ""}`} />
        </button>


        <div
          className={`transition-opacity duration-300 ${
            // 3s idle rule + hide while autoscroll runs; tap the page to bring it back.
            // My Library: the toolbar already has Save, so this one shows only while the toolbar is away.
            (libraryLocalMode ? readerReady && !readingMode && !headerVisible && fabsVisible : (headerVisible || fabsVisible) && (!autoActive || desktop) && !readingMode)
              ? "opacity-100"
              : "pointer-events-none opacity-0"
          }`}
        >
          {!hideDownload && (
            <button
              type="button"
            onClick={(e) => { void tapHaptic("light"); handleSave(e); }}
              aria-label="Save to device"
              style={{ bottom: "calc(env(safe-area-inset-bottom, 0px) + 20px)" }}
            className="fixed right-5 z-40 flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg ring-1 ring-black/10 transition-transform duration-150 ease-out active:scale-[0.94]"
            >
              {saving ? <Loader2 className="h-5 w-5 animate-spin" /> : <ReaderDownloadIcon className="h-6 w-6" />}
            </button>
          )}
        </div>

        {/* Download progress overlay — mirrors ReaderProgress styling so
            the user always sees a moving percent + bar while saving. */}
        {saving && (
          <div
            aria-busy="true"
            aria-label={`Saving — ${downloadPercent}%`}
            className="absolute inset-0 z-40 flex flex-col items-center justify-center gap-4 bg-background/95 backdrop-blur-sm"
            onClick={(e) => e.stopPropagation()}
          >
            <SpokeSpinner />
            <p className="text-sm text-muted-foreground text-center px-6 max-w-xs tabular-nums">
              Saving “{title.length > 40 ? `${title.slice(0, 40)}…` : title}” — {downloadPercent}%
            </p>
            <div className="h-1 w-40 overflow-hidden rounded-full bg-muted">
              <div
                className="h-full bg-primary transition-[width] duration-300 ease-out"
                style={{ width: `${downloadPercent}%` }}
              />
            </div>
          </div>
        )}

        {/* Reader-scoped toaster: lives inside the rotation frame so toasts are
            upright and on-screen in pseudo-landscape. The global one is hidden
            via body[data-reader-rotated] to avoid a sideways duplicate. */}
        {pseudoLandscape && <ReaderToaster />}
      </div>

      {/* Notes — right panel on desktop, bottom sheet on mobile */}
      {itemId && notesOpen && !notesAsSheet && (
        <aside className="relative z-50 flex w-[320px] shrink-0 flex-col border-l">
          <NotesPanel itemId={itemId} title={title} onOpenLink={onOpenLink} keyboardInset={keyboardInset} />
        </aside>
      )}
      {itemId && notesAsSheet && (
        <Sheet open={notesOpen} onOpenChange={setNotesOpen}>
          <SheetContent
            side="bottom"
            container={portalHost}
            onOpenAutoFocus={(event) => event.preventDefault()}
            // The reader shell is `z-[60]`; when the sheet portals to <body>
            // (the normal, non-fullscreen case) the default `z-50` puts it
            // *behind* the reader — the note surface simply never appeared.
            overlayClassName="z-[78]"
            style={{
              zIndex: 79,
              // Lift the sheet clear of the soft keyboard and clamp its height
              // so a transient over-large inset can never collapse the writing
              // surface. See `notesSheetMetrics` for the guarantees.
              bottom: sheetMetrics.bottom,
              height: landscapeActive ? Math.max(120, viewportHeight - sheetMetrics.bottom - 12) : sheetMetrics.height,
              maxHeight: landscapeActive ? Math.max(120, viewportHeight - sheetMetrics.bottom - 12) : sheetMetrics.height,
              // Notch / rounded corners in landscape, home indicator in
              // portrait — only pad the bottom when the keyboard is not
              // already covering that area.
              paddingLeft: "env(safe-area-inset-left, 0px)",
              paddingRight: "env(safe-area-inset-right, 0px)",
              paddingBottom: keyboardInset > 0 ? 0 : "env(safe-area-inset-bottom, 0px)",
            }}

            className="nb-notes-sheet flex flex-col rounded-t-2xl p-0 data-[state=open]:animate-none data-[state=closed]:animate-none [will-change:auto] [&>button:last-child]:hidden"
          >
            <SheetTitle className="sr-only">Notes</SheetTitle>

            {/* PW-style floating close button, centred just above the sheet */}
            <button
              type="button"
              onClick={() => setNotesOpen(false)}
              aria-label="Close notes"
              className={`nb-tap-exempt absolute z-10 flex h-10 w-10 items-center justify-center rounded-full border bg-background text-foreground shadow-lg active:scale-95 transition-transform ${landscapeActive ? "right-2 top-1" : "-top-[52px] left-1/2 -translate-x-1/2"}`}
            >
              <X className="h-5 w-5" />
            </button>

            {/* Grab handle */}
            <div className={`flex shrink-0 justify-center pb-1 pt-2 ${landscapeActive ? "h-12" : ""}`}>
              <span className="h-1 w-9 rounded-full bg-muted-foreground/30" />
            </div>

            <div className="min-h-0 flex-1">
              <Suspense
                fallback={
                  <div className="space-y-3 p-4" aria-hidden>
                    <div className="h-5 w-1/3 animate-pulse rounded bg-muted" />
                    <div className="h-4 w-full animate-pulse rounded bg-muted" />
                    <div className="h-4 w-5/6 animate-pulse rounded bg-muted" />
                    <div className="h-4 w-2/3 animate-pulse rounded bg-muted" />
                  </div>
                }
              >
              <NotesPanel
                itemId={itemId}
                title={title}
                onOpenLink={onOpenLink}
                keyboardInset={keyboardInset}
                onClose={() => setNotesOpen(false)}
              />
              </Suspense>
            </div>

          </SheetContent>
        </Sheet>
      )}


    </div>
  );
}
