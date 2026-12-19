import { Suspense, useEffect, useRef, useState } from "react";
import { nextSpeedStep } from "../../lib/reader/speedSteps";
import { createPortal } from "react-dom";
import { usePortalHost } from "../../hooks/usePortalHost";
import { ChevronsDown, ChevronsUp } from "lucide-react";
import { tapHaptic, selectionHaptic } from "../../lib/native/haptics";
import { lazyWithRetry } from "../../lib/lazyWithRetry";
import { MAX_SPEED } from "./autoScrollLimits";
import { parseRevisionRange, validRevisionRange } from "../../lib/reader/revisionRange";
import { resolveDocumentPageCount } from "../../lib/reader/documentPageCount";
import { roundLabel } from "../../lib/reader/loopRounds";

const fmtStep = (n: number) => String(Math.round(n * 100) / 100);

/* The settings sheet (FSRS deck options, sliders, forecast) is a second-tap
   surface — loading it lazily keeps the reader's scroll FAB cheap. */
const AutoScrollSheet = lazyWithRetry(() => import("./AutoScrollSheet")) as typeof import("./AutoScrollSheet").default;

import { toast } from "sonner";
import { useAutoScroll } from "../../hooks/useAutoScroll";
import { MAX_LIST_LENGTH } from "../../lib/reader/dwellEngine";
import { FromBridge, isTrustedBridgeMessage } from "../../lib/reader/bridgeProtocol";
import { buildShuffleRoute, deckStats, forecastDue } from "../../lib/reader/fsrsScheduler";
import { DEFAULT_SHUFFLE_PREFS, loadShufflePrefs, saveShufflePrefs, type ShufflePrefs } from "../../lib/reader/shufflePrefs";
import { loadDeck, resetDeck } from "../../lib/reader/shuffleDeck";
import { READER_CHROME_HIDE_MS, shouldShowAutoScrollFab } from "../../lib/reader/chromeVisibility";
import { useReaderChrome } from "../../hooks/useReaderChrome";
import { DESKTOP_SPEED_STEPS, stepDesktopSpeed, useIsDesktopReader } from "../../lib/reader/desktopReader";


interface Props {
  targetRef?: React.RefObject<HTMLElement | null>;
  /** Bumped when the reader swaps its scroll surface; never used as a React key. */
  surfaceKey?: number | string;
  iframeRef?: React.RefObject<HTMLIFrameElement | null>;
  /** Vertical offset above the bottom edge (px). Default 84 (above Save FAB). */
  bottomOffset?: number;
  /** Notified whenever autoscroll active state changes (so chrome can stay pinned). */
  onActiveChange?: (active: boolean) => void;
  /** Notifies the owning reader when the settings sheet opens or closes. */
  onSettingsOpenChange?: (open: boolean) => void;
  /** Allows parent chrome to hide the FAB without clipping it inside page containers. */
  visible?: boolean;
  /** Stable per-document id — enables per-doc speed + auto-resume via localStorage. */
  docKey?: string;
  /**
   * Optional host element to dock the control into (e.g. the reader header).
   * When set the control renders as a compact header button instead of a
   * floating action button, so it never covers page text.
   */
  anchorEl?: HTMLElement | null;
}

/** Re-exported so existing importers keep one entry point for the clamp ceiling. */
export { MAX_SPEED };

/**
 * Floating autoscroll button.
 * - Tap → toggle on/off
 * - Long-press (≥280ms) → open speed picker (presets + fine slider, 0.01 step,
 *   floor 0.02x for ultra-slow reading)
 */
export default function AutoScrollFab({ targetRef, iframeRef, bottomOffset = 84, onActiveChange, onSettingsOpenChange, visible = true, docKey, anchorEl, surfaceKey }: Props): JSX.Element | null {
  const host = usePortalHost();
  const {
    active,
    speed,
    setSpeed,
    toggle,
    pause,
    resume,
    reverse,
    setReverse,
    dwell,
    setDwell,
    scrollToTop,
    loop,
    setLoop,
    loopRound,
    loopDir,
    revisionRange, startRevision, clearRevisionRange,
    resetAllSettings: resetEngineSettings,
  } = useAutoScroll({ targetRef, iframeRef, docKey, surfaceKey });
  const looping = active && !!loop?.enabled && loopRound > 0;
  // While looping the arrow follows the live leg (down, then back up).
  const showUp = looping ? loopDir < 0 : reverse;
  const [open, setOpen] = useState(false);
  const { visible: idleVisible, show: revealFab } = useReaderChrome(READER_CHROME_HIDE_MS);
  useEffect(() => {
    const surface = targetRef?.current;
    if (!surface) return;
    surface.addEventListener("pointerdown", revealFab, { passive: true });
    surface.addEventListener("wheel", revealFab, { passive: true });
    surface.addEventListener("keydown", revealFab);
    return () => {
      surface.removeEventListener("pointerdown", revealFab);
      surface.removeEventListener("wheel", revealFab);
      surface.removeEventListener("keydown", revealFab);
    };
  }, [targetRef, targetRef?.current, revealFab]);
  useEffect(() => {
    if (visible) revealFab();
  }, [visible, revealFab]);
  // ── Desktop only (>= 1024px) ───────────────────────────────────────────
  // Mouse movement, clicks, wheel and keys anywhere in the reader restart the
  // same three-second timer, so this button never hides ahead of the toolbar.
  const desktop = useIsDesktopReader();
  useEffect(() => {
    if (!desktop) return;
    const events = ["mousemove", "pointerdown", "click", "wheel", "keydown"] as const;
    events.forEach((name) => window.addEventListener(name, revealFab, { capture: true, passive: true }));
    return () => events.forEach((name) => window.removeEventListener(name, revealFab, { capture: true }));
  }, [desktop, revealFab]);
  useEffect(() => { onSettingsOpenChange?.(open); }, [onSettingsOpenChange, open]);
  const [revisionFromText, setRevisionFromText] = useState(() => String(revisionRange?.from ?? ""));
  const [revisionToText, setRevisionToText] = useState(() => String(revisionRange?.to ?? ""));
  const [revisionError, setRevisionError] = useState("");
  const applyRevision = () => {
    try {
      const range = parseRevisionRange(revisionFromText, revisionToText, resolvePageCount());
      startRevision(range);
      setRevisionError("");
      setOpen(false);
    } catch (err) { setRevisionError((err as Error).message); }
  };

  // ── Settings sheet a11y ────────────────────────────────────────────
  // The sheet is a hand-rolled modal (it must live in the fullscreen
  // portal host, so Radix Dialog isn't used). Give it dialog semantics,
  // Escape-to-close, initial focus and focus restore to the FAB.
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const fabButtonRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!open) return;
    const opener = fabButtonRef.current;
    sheetRef.current?.focus();
    return () => opener?.focus?.();
  }, [open]);

  // Raw text the student typed for the "Custom" pause list. Kept local so
  // half-typed input ("1, 5, ") never gets destroyed by re-parsing.
  const [customText, setCustomText] = useState(() => (dwell?.pages ?? []).join(", "));
  const customSynced = useRef(false);
  useEffect(() => {
    // Sync once from persisted settings (per-doc load), then leave it to the user.
    if (customSynced.current) return;
    customSynced.current = true;
    if (dwell?.pages?.length) setCustomText(dwell.pages.join(", "));
  }, [dwell?.pages]);

  // Ordered route text ("6, 3, 8, 2") — order and repeats are meaningful here.
  const [routeText, setRouteText] = useState(() => (dwell?.route ?? []).join(", "));
  const routeSynced = useRef(false);
  useEffect(() => {
    if (routeSynced.current) return;
    routeSynced.current = true;
    if (dwell?.route?.length) setRouteText(dwell.route.join(", "));
  }, [dwell?.route]);


  // ── Shuffle (FSRS revision order) ──────────────────────────────────
  // The scheduler needs a page count. Same-origin readers expose one DOM node
  // per page; the pdf.js iframe reports `total` on every `nb-page-state`.
  const [bridgePages, setBridgePages] = useState(0);
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (!isTrustedBridgeMessage(e, iframeRef?.current)) return;
      const d = e.data as { type?: string; total?: unknown };
      if (d.type !== FromBridge.pageState) return;
      const total = Number(d.total);
      if (Number.isFinite(total) && total > 0) setBridgePages(total);
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [iframeRef]);

  const resolvePageCount = (): number => {
    return resolveDocumentPageCount(targetRef?.current, bridgePages);
  };

  // The page-range boxes always show the range of the document on screen.
  useEffect(() => {
    setRevisionFromText(String(revisionRange?.from ?? ""));
    setRevisionToText(String(revisionRange?.to ?? ""));
    setRevisionError("");
  }, [docKey, revisionRange?.from, revisionRange?.to]);
  // A saved range that ends past this document's last page cannot be scrolled: drop it.
  // Only the document's own page count decides (never the handful of pages currently mounted).
  useEffect(() => {
    if (!revisionRange) return;
    const el = targetRef?.current ?? null;
    const check = () => {
      const metadata = Number(el?.dataset.pdfPageCount);
      const total = Number.isSafeInteger(metadata) && metadata > 0 ? metadata : bridgePages;
      if (total > 0 && !validRevisionRange(revisionRange, total)) clearRevisionRange();
    };
    check();
    if (!el) return;
    const observer = new MutationObserver(check);
    observer.observe(el, { attributes: true, attributeFilter: ["data-pdf-page-count"] });
    return () => observer.disconnect();
  }, [revisionRange, bridgePages, targetRef, surfaceKey, clearRevisionRange]);


  const [shuffleFromText, setShuffleFromText] = useState(() => String(dwell?.shuffleFrom || ""));
  const [shuffleToText, setShuffleToText] = useState(() => String(dwell?.shuffleTo || ""));
  const rangeSynced = useRef(false);
  useEffect(() => {
    if (rangeSynced.current) return;
    rangeSynced.current = true;
    if (dwell?.shuffleFrom) setShuffleFromText(String(dwell.shuffleFrom));
    if (dwell?.shuffleTo) setShuffleToText(String(dwell.shuffleTo));
  }, [dwell?.shuffleFrom, dwell?.shuffleTo]);

  const toBound = (v: string) => {
    const n = parseInt(v, 10);
    return Number.isFinite(n) && n > 0 ? n : 0;
  };

  /** Anki-style deck options (retention, new/review mix, session cap). */
  const [prefs, setPrefsState] = useState<ShufflePrefs>(loadShufflePrefs);
  const setPrefs = (patch: Partial<ShufflePrefs>) => {
    setPrefsState((prev) => {
      const next = { ...prev, ...patch };
      saveShufflePrefs(next);
      return next;
    });
  };

  /** Rebuild the revision order from the saved deck. */
  const applyShuffle = (fromRaw = shuffleFromText, toRaw = shuffleToText, override?: Partial<ShufflePrefs>) => {
    const total = resolvePageCount();
    const from = revisionRange ? Math.max(revisionRange.from, toBound(fromRaw) || revisionRange.from) : toBound(fromRaw);
    const to = revisionRange ? Math.min(revisionRange.to, toBound(toRaw) || revisionRange.to) : toBound(toRaw);
    if (!total) {
      toast.info("Pages abhi load ho rahe hain — ek second baad Shuffle dabao.");
      return;
    }
    const p = { ...prefs, ...override };
    const route = buildShuffleRoute(loadDeck(docKey), total, {
      from,
      to,
      seed: Date.now() & 0xffff,
      limit: MAX_LIST_LENGTH,
      retention: p.retention,
      newMix: p.newMix,
      sessionLimit: p.sessionLimit,
      leechThreshold: p.leechThreshold,
    });
    setDwell({ parity: "shuffle", route, shuffleFrom: from, shuffleTo: to, loopRoute: false });
  };

  const resetShuffle = () => {
    resetDeck(docKey);
    applyShuffle();
    toast.success("Revision memory reset — sab pages fir se naye.");
  };

  const resetAllSettings = () => {
    resetEngineSettings();
    setRevisionFromText(""); setRevisionToText(""); setRevisionError("");
    setCustomText(""); setRouteText("");
    setShuffleFromText(""); setShuffleToText("");
    setPrefsState({ ...DEFAULT_SHUFFLE_PREFS });
    saveShufflePrefs({ ...DEFAULT_SHUFFLE_PREFS });
    toast.success("Autoscroll settings reset to default", { id: "autoscroll-reset" });
  };

  const shufflePageCount = resolvePageCount();
  const shuffleActive = dwell?.parity === "shuffle" && !!shufflePageCount;
  const shuffleRangeOpts = {
    from: toBound(shuffleFromText),
    to: toBound(shuffleToText),
    retention: prefs.retention,
    leechThreshold: prefs.leechThreshold,
  };
  const shuffleStats = shuffleActive
    ? deckStats(loadDeck(docKey), shufflePageCount, shuffleRangeOpts)
    : null;
  const shuffleForecast = shuffleActive
    ? forecastDue(loadDeck(docKey), shufflePageCount, 7, shuffleRangeOpts)
    : null;



  // The FAB and speed step share the reader's three-second idle hide even while scrolling.
  const effectiveVisible = shouldShowAutoScrollFab(
    visible && (anchorEl ? true : idleVisible),
    active,
    open,
  );
  useEffect(() => { onActiveChange?.(active); }, [active, onActiveChange]);
  useEffect(() => { if (!effectiveVisible) setOpen(false); }, [effectiveVisible]);
  // Desktop: while autoscroll runs the Stop button only dims after the idle time; it stays clickable.
  const dimmedStop = desktop && active && !effectiveVisible;
  // Desktop keyboard: Space = start/pause, Up/Down = slower/faster, Esc = stop.
  useEffect(() => {
    if (!desktop) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || open) return;
      const surface = targetRef?.current ?? iframeRef?.current ?? null;
      if (!surface || !surface.isConnected) return;
      const t = e.target as HTMLElement | null;
      const tag = t?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || t?.isContentEditable) return;
      if (e.key === " ") {
        // Inside a dialog or menu Space keeps its own meaning; reader buttons still answer to Enter.
        if (t?.closest('[role="dialog"], [role="menu"], [role="listbox"]')) return;
        e.preventDefault();
        toggle();
      } else if (active && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
        e.preventDefault();
        setSpeed(stepDesktopSpeed(speed, e.key === "ArrowDown" ? 1 : -1));
      } else if (active && e.key === "Escape") {
        e.preventDefault();
        toggle();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [desktop, open, active, speed, toggle, setSpeed, targetRef, iframeRef]);
  const pressTimer = useRef<number | null>(null);
  const longPressed = useRef(false);
  const heldPause = useRef(false);
  const startPos = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => () => { if (pressTimer.current) window.clearTimeout(pressTimer.current); }, []);

  // The page pill's drag-to-scrub writes scrollTop every frame; pause the
  // autoscroll loop for the duration of the drag so they don't fight.
  const scrubPaused = useRef(false);
  useEffect(() => {
    const onStart = () => {
      if (!active || scrubPaused.current) return;
      scrubPaused.current = true;
      pause();
    };
    const onEnd = () => {
      if (!scrubPaused.current) return;
      scrubPaused.current = false;
      resume();
    };
    window.addEventListener("nb-reader-scrub-start", onStart);
    window.addEventListener("nb-reader-scrub-end", onEnd);
    return () => {
      window.removeEventListener("nb-reader-scrub-start", onStart);
      window.removeEventListener("nb-reader-scrub-end", onEnd);
      // Never leave the loop paused if the reader unmounts mid-drag.
      if (scrubPaused.current) {
        scrubPaused.current = false;
        resume();
      }
    };
  }, [active, pause, resume]);


  const onPointerDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    revealFab();
    longPressed.current = false;
    heldPause.current = false;
    startPos.current = { x: e.clientX, y: e.clientY };
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* ignore */ }
    if (active) {
      // Hold-to-pause: after a tiny threshold, pause the scroll without
      // changing `active`. Release will resume at the same speed.
      pressTimer.current = window.setTimeout(() => {
        heldPause.current = true;
        pause();
      }, 140);
    } else {
      // Idle → long-press opens speed picker.
      pressTimer.current = window.setTimeout(() => {
        longPressed.current = true;
        // Same selection haptic the page pill uses when it grabs the finger.
        void selectionHaptic();
        setOpen(true);
      }, 280);

    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    // Cancel long-press only on a deliberate drag (>12px), not tiny jitter.
    if (!startPos.current || longPressed.current) return;
    const dx = e.clientX - startPos.current.x;
    const dy = e.clientY - startPos.current.y;
    if (Math.hypot(dx, dy) > 12 && pressTimer.current) {
      window.clearTimeout(pressTimer.current);
      pressTimer.current = null;
    }
  };
  const onPointerUp = (e: React.PointerEvent) => {
    e.stopPropagation();
    revealFab();
    if (pressTimer.current) window.clearTimeout(pressTimer.current);
    try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    if (heldPause.current) {
      // Was paused while held → resume at same speed, don't toggle off.
      resume();
    } else if (!longPressed.current) {
      void tapHaptic("light");
      toggle();

    }
    heldPause.current = false;
    startPos.current = null;
  };

  const fab = (
    <>
      <button
        data-testid="autoscroll-fab"
        ref={fabButtonRef}
        type="button"

        aria-label={
          active
            ? looping
              ? `Stop autoscroll (round ${roundLabel(loopRound, loop.rounds)})`
              : "Stop autoscroll"
            : reverse
              ? "Start reverse autoscroll"
              : "Start autoscroll"
        }
        aria-pressed={active}
        onPointerDown={onPointerDown}

        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onClick={(e) => e.stopPropagation()}
        onFocus={revealFab}
        data-autoscroll-fab="true"
        className={
          anchorEl
            ? `relative flex h-10 w-10 select-none items-center justify-center rounded-md transition-colors active:scale-95 ${
                active ? "bg-primary text-primary-foreground" : "text-foreground"
              }`
            : `fixed right-4 sm:right-5 z-[68] flex h-12 w-12 select-none items-center justify-center rounded-full shadow-lg ring-1 ring-black/10 transition-all duration-200 active:scale-95 ${
                effectiveVisible ? "pointer-events-auto opacity-100" : dimmedStop ? "pointer-events-auto opacity-50" : "pointer-events-none opacity-0"
              } ${
                active
                  ? "bg-primary text-primary-foreground ring-2 ring-primary"
                  : "bg-card text-foreground"
              }`
        }
        style={anchorEl ? undefined : { bottom: `calc(${bottomOffset}px + env(safe-area-inset-bottom, 0px))` }}
      >
        {showUp ? (
          <ChevronsUp className={anchorEl ? "h-5 w-5" : "h-6 w-6"} aria-hidden="true" />
        ) : (
          <ChevronsDown className={anchorEl ? "h-5 w-5" : "h-6 w-6"} aria-hidden="true" />
        )}
        {looping && (
          <span
            data-testid="autoscroll-round-badge"
            aria-hidden="true"
            className="pointer-events-none absolute -right-1.5 -top-1.5 min-w-[1.5rem] rounded-full bg-card px-1 text-center text-[10px] font-semibold leading-4 tabular-nums text-foreground shadow ring-1 ring-border"
          >
            {roundLabel(loopRound, loop.rounds)}
          </span>
        )}
      </button>

      {/* One-tap speed steps beside the floating button; the full sheet stays on long-press. */}
      {!anchorEl && desktop && (
        <div
          role="group"
          aria-label="Autoscroll speed"
          data-testid="autoscroll-speed-options"
          data-autoscroll-fab="true"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          className={`fixed right-20 z-[68] flex h-12 select-none items-center gap-0.5 rounded-full bg-card px-1 shadow-lg ring-1 ring-black/10 transition-all duration-200 ${
            effectiveVisible ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"
          }`}
          style={{ bottom: `calc(${bottomOffset}px + env(safe-area-inset-bottom, 0px))` }}
        >
          {DESKTOP_SPEED_STEPS.map((step) => {
            const current = Math.abs(speed - step) < 0.005;
            return (
              <button
                key={step}
                type="button"
                aria-label={`Autoscroll speed ${fmtStep(step)}x`}
                aria-pressed={current}
                onClick={() => { revealFab(); setSpeed(step); }}
                onFocus={revealFab}
                className={`flex h-10 min-w-10 items-center justify-center rounded-full px-2 text-sm font-semibold tabular-nums transition-colors active:scale-95 ${
                  current ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-muted"
                }`}
              >
                {fmtStep(step)}x
              </button>
            );
          })}
        </div>
      )}
      {!anchorEl && !desktop && (
        <button
          type="button"
          data-testid="autoscroll-speed-step"
          data-autoscroll-fab="true"
          aria-label={`Autoscroll speed ${fmtStep(speed)}x, tap to change`}
          onClick={(e) => { e.stopPropagation(); revealFab(); setSpeed(nextSpeedStep(speed)); }}
          onPointerDown={(e) => e.stopPropagation()}
          onFocus={revealFab}
          className={`fixed right-[4.75rem] sm:right-20 z-[68] flex h-12 min-w-12 select-none items-center justify-center rounded-full bg-card px-2 text-sm font-semibold tabular-nums text-foreground shadow-lg ring-1 ring-black/10 transition-all duration-200 active:scale-95 ${
            effectiveVisible ? "pointer-events-auto opacity-100" : "pointer-events-none opacity-0"
          }`}
          style={{ bottom: `calc(${bottomOffset}px + env(safe-area-inset-bottom, 0px))` }}
        >
          {fmtStep(speed)}x
        </button>
      )}

      {open && (
        <Suspense fallback={null}>
        <AutoScrollSheet
          resetAllSettings={resetAllSettings}
          revisionRange={revisionRange}
          revisionFromText={revisionFromText} setRevisionFromText={setRevisionFromText}
          revisionToText={revisionToText} setRevisionToText={setRevisionToText}
          revisionError={revisionError} applyRevision={applyRevision}
          clearRevisionRange={clearRevisionRange}
          onClose={() => setOpen(false)}
          speed={speed}
          setSpeed={setSpeed}
          reverse={reverse}
          setReverse={setReverse}
          dwell={dwell}
          setDwell={setDwell}
          scrollToTop={scrollToTop}
          loop={loop}
          setLoop={setLoop}
          loopRound={active ? loopRound : 0}
          customText={customText}
          setCustomText={setCustomText}
          routeText={routeText}
          setRouteText={setRouteText}
          shuffleFromText={shuffleFromText}
          setShuffleFromText={setShuffleFromText}
          shuffleToText={shuffleToText}
          setShuffleToText={setShuffleToText}
          applyShuffle={applyShuffle}
          resetShuffle={resetShuffle}
          shuffleStats={shuffleStats}
          shuffleForecast={shuffleForecast}
          shufflePrefs={prefs}
          setShufflePrefs={setPrefs}
          pageCount={shufflePageCount}
          sheetRef={sheetRef}

        />
        </Suspense>
      )}
    </>
  );

  if (typeof document === "undefined") return fab;
  return createPortal(fab, anchorEl ?? host ?? document.body) as unknown as JSX.Element;
}
