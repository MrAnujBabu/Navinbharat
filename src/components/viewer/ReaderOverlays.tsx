import { Suspense } from "react";
import AutoScrollFab from "./AutoScrollFab";
import PageIndicatorPill from "./PageIndicatorPill";
import { lazyWithRetry } from "../../lib/lazyWithRetry";
import { readerDebugEnabled } from "../../lib/reader/readerDebugFlag";

/* Diagnostics surface: dev builds, or an explicitly opted-in session. Lazily
   imported so normal sessions never download it. */
const ReaderDebugPanel = lazyWithRetry(
  () => import("./ReaderDebugPanel"),
) as typeof import("./ReaderDebugPanel").default;

interface Props {
  /** Same-origin scroller (canvas reader). */
  targetRef?: React.RefObject<HTMLElement | null>;
  /** pdf.js iframe surface. */
  iframeRef?: React.RefObject<HTMLIFrameElement | null>;
  /** Vertical offset above the bottom edge for the FAB (px). */
  bottomOffset?: number;
  onActiveChange?: (active: boolean) => void;
  visible?: boolean;
  /** Keep the page chip on screen while the reader chrome is visible. */
  pinned?: boolean;
  docKey?: string;
  /**
   * Bumped when the viewer resolves a new scroll surface. Only the page pill
   * remounts on it; autoscroll keeps its state and rebinds in place.
   */
  surfaceKey?: number | string;
  /** Soft-keyboard height, so the debug panel never hides behind it. */
  keyboardInset?: number;
  /** Page navigation is available in portrait and landscape. */
  showPageChip?: boolean;
  /** Position for the page number chip. */
  pageChipPlacement?: "bottom" | "track";
  /** Dock the autoscroll control into the reader header instead of floating it. */
  autoScrollAnchorEl?: HTMLElement | null;
  /** Lets the owning reader keep its chrome visible while settings are open. */
  onSettingsOpenChange?: (open: boolean) => void;
}

/**
 * Single mount point for the reader overlays (autoscroll FAB + Drive-style
 * page pill). Every reader surface must render this instead of wiring the two
 * components up by hand — that duplication is why the pill went missing on the
 * main reader once before.
 */
export default function ReaderOverlays({
  targetRef,
  iframeRef,
  bottomOffset,
  onActiveChange,
  visible,
  pinned,
  docKey,
  surfaceKey,
  keyboardInset = 0,
  showPageChip = true,
  pageChipPlacement = "track",
  autoScrollAnchorEl,
  onSettingsOpenChange,
}: Props): JSX.Element {
  return (
    <>
      <AutoScrollFab
        targetRef={targetRef}
        iframeRef={iframeRef}
        bottomOffset={bottomOffset}
        onActiveChange={onActiveChange}
        visible={visible}
        docKey={docKey}
        anchorEl={autoScrollAnchorEl}
        surfaceKey={surfaceKey}
        onSettingsOpenChange={onSettingsOpenChange}
      />
      {showPageChip && (
        <PageIndicatorPill key={`pill-${surfaceKey ?? 0}`} targetRef={targetRef} iframeRef={iframeRef} pinned={pinned} placement={pageChipPlacement} />
      )}
      {readerDebugEnabled() && (
        <Suspense fallback={null}>
          <ReaderDebugPanel keyboardInset={keyboardInset} />
        </Suspense>
      )}
    </>
  );
}
