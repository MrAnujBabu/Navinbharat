import { useCallback, useEffect, useId, useMemo, useRef, useState, type RefObject } from "react";
import {
  MARKDOWN_HIGHLIGHT_COLORS,
  addMarkdownHighlight,
  eraseMarkdownHighlightRange,
  markdownHighlightAtPoint,
  markdownRangeFromOffsets,
  snapMarkdownOffsetsToWords,
  type HighlightAnchorRect,
  readMarkdownHighlights,
  reanchorMarkdownHighlights,
  selectionToMarkdownOffsets,
  writeMarkdownHighlights,
  type MarkdownHighlightColor,
  type MarkdownTextHighlight,
} from "../lib/reader/markdownTextHighlights";

export interface MarkdownTextSelection {
  start: number;
  end: number;
  text: string;
  prefix: string;
  suffix: string;
  /** "selection": text the reader just selected. "highlight": a saved highlight they tapped. */
  source: "selection" | "highlight";
  highlightId?: string;
  /** Screen box the colour bar is placed against. */
  anchor: HighlightAnchorRect;
}

/** A selection must rest this long before the colour bar appears, so it never chases a moving finger. */
export const MARKDOWN_SELECTION_SETTLE_MS = 160;
const POPOVER_SELECTOR = "[data-markdown-highlight-popover]";

function anchorFromRange(range: Range | null): HighlightAnchorRect {
  const rect = range && typeof range.getBoundingClientRect === "function" ? range.getBoundingClientRect() : null;
  return rect ? { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom } : { left: 0, top: 0, right: 0, bottom: 0 };
}

interface HighlightRegistryLike {
  set(name: string, value: unknown): unknown;
  delete(name: string): boolean;
}

interface CSSWithHighlights {
  highlights?: HighlightRegistryLike;
}

interface WindowWithHighlight extends Window {
  Highlight?: new (...ranges: Range[]) => unknown;
}

function highlightEnvironment() {
  const registry = (window.CSS as unknown as CSSWithHighlights).highlights;
  const HighlightConstructor = (window as WindowWithHighlight).Highlight;
  return registry && HighlightConstructor ? { registry, HighlightConstructor } : null;
}

function makeHighlightId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

export function useMarkdownHighlights(
  rootRef: RefObject<HTMLElement | null>,
  documentKey: string | undefined,
  enabled = true,
) {
  const reactId = useId().replace(/[^a-zA-Z0-9_-]/g, "") || "reader";
  const scopeId = `nbMarkdown${reactId}`;
  const names = useMemo(() => Object.fromEntries(
    MARKDOWN_HIGHLIGHT_COLORS.map((color) => [color.key, `${scopeId}${color.key}`]),
  ) as Record<MarkdownHighlightColor, string>, [scopeId]);

  const [highlights, setHighlights] = useState<MarkdownTextHighlight[]>([]);
  const highlightsRef = useRef<MarkdownTextHighlight[]>([]);
  const [selection, setSelection] = useState<MarkdownTextSelection | null>(null);
  const selectionRef = useRef<MarkdownTextSelection | null>(null);
  const writeQueue = useRef<Promise<void>>(Promise.resolve());

  const updateSelection = useCallback((next: MarkdownTextSelection | null) => {
    selectionRef.current = next;
    setSelection(next);
  }, []);

  useEffect(() => {
    const style = document.createElement("style");
    style.dataset.markdownHighlightScope = scopeId;
    style.textContent = MARKDOWN_HIGHLIGHT_COLORS.map((color) =>
      `::highlight(${names[color.key]}) { background-color: ${color.fill}; color: inherit; }`,
    ).join("\n");
    document.head.appendChild(style);

    return () => {
      const environment = highlightEnvironment();
      if (environment) {
        MARKDOWN_HIGHLIGHT_COLORS.forEach((color) => environment.registry.delete(names[color.key]));
      }
      style.remove();
    };
  }, [names, scopeId]);

  useEffect(() => {
    let active = true;
    highlightsRef.current = [];
    setHighlights([]);
    updateSelection(null);
    if (!documentKey) return () => { active = false; };

    void readMarkdownHighlights(documentKey).then((stored) => {
      if (!active) return;
      highlightsRef.current = stored;
      setHighlights(stored);
    }).catch(() => {
      if (!active) return;
      highlightsRef.current = [];
      setHighlights([]);
    });

    return () => { active = false; };
  }, [documentKey, updateSelection]);

  useEffect(() => {
    if (!enabled) {
      updateSelection(null);
      return;
    }
    let settleTimer: number | undefined;
    let pointerDown = false;
    let popoverPressUntil = 0;
    let frame = 0;

    const readSelection = () => {
      const root = rootRef.current;
      const nativeSelection = window.getSelection();
      if (!root || !nativeSelection || nativeSelection.isCollapsed || nativeSelection.rangeCount === 0) return;
      const range = nativeSelection.getRangeAt(0);
      const offsets = selectionToMarkdownOffsets(root, range);
      if (!offsets) {
        updateSelection(null);
        return;
      }
      updateSelection({ ...offsets, source: "selection", anchor: anchorFromRange(range) });
    };

    const settle = () => {
      window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => { if (!pointerDown) readSelection(); }, MARKDOWN_SELECTION_SETTLE_MS);
    };

    const handleSelectionChange = () => {
      const nativeSelection = window.getSelection();
      if (!nativeSelection || nativeSelection.isCollapsed || nativeSelection.rangeCount === 0) {
        window.clearTimeout(settleTimer);
        // Pressing a colour can collapse the selection on touch screens; keep the bar for that press.
        if (Date.now() < popoverPressUntil) return;
        if (selectionRef.current?.source === "selection") updateSelection(null);
        return;
      }
      const shown = selectionRef.current;
      if (shown?.source === "selection") {
        // A repeat notice for the selection already on screen must not make the bar blink.
        const root = rootRef.current;
        const offsets = root ? selectionToMarkdownOffsets(root, nativeSelection.getRangeAt(0)) : null;
        if (offsets && offsets.start === shown.start && offsets.end === shown.end) return;
      }
      // Hide while the handles are moving; the bar returns once the selection rests.
      if (shown) updateSelection(null);
      settle();
    };

    const handlePointerDown = (event: Event) => {
      const target = event.target as Element | null;
      if (target?.closest?.(POPOVER_SELECTOR)) {
        popoverPressUntil = Date.now() + 500;
        return;
      }
      pointerDown = true;
      if (selectionRef.current?.source === "highlight") updateSelection(null);
    };
    const handlePointerEnd = () => {
      pointerDown = false;
      const nativeSelection = window.getSelection();
      if (nativeSelection && !nativeSelection.isCollapsed && !selectionRef.current) settle();
    };

    // A tap on a saved highlight reopens the colour bar for it (change colour or delete).
    const handleClick = (event: MouseEvent) => {
      const root = rootRef.current;
      const nativeSelection = window.getSelection();
      if (!root || (nativeSelection && !nativeSelection.isCollapsed)) return;
      if ((event.target as Element | null)?.closest?.("a, button, summary, input, textarea")) return;
      const hit = markdownHighlightAtPoint(root, highlightsRef.current, event.clientX, event.clientY);
      if (!hit) return;
      event.stopPropagation();
      const { highlight, rect } = hit;
      updateSelection({
        start: highlight.start,
        end: highlight.end,
        text: highlight.text,
        prefix: highlight.prefix,
        suffix: highlight.suffix,
        source: "highlight",
        highlightId: highlight.id,
        anchor: rect
          ? { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom }
          : { left: event.clientX, top: event.clientY, right: event.clientX, bottom: event.clientY },
      });
    };

    const handleScroll = () => {
      const current = selectionRef.current;
      if (!current || frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const latest = selectionRef.current;
        if (!latest) return;
        if (latest.source === "highlight") {
          updateSelection(null);
          return;
        }
        const nativeSelection = window.getSelection();
        if (!nativeSelection || nativeSelection.rangeCount === 0) return;
        updateSelection({ ...latest, anchor: anchorFromRange(nativeSelection.getRangeAt(0)) });
      });
    };

    const root = rootRef.current;
    document.addEventListener("selectionchange", handleSelectionChange);
    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("pointerup", handlePointerEnd, true);
    document.addEventListener("pointercancel", handlePointerEnd, true);
    document.addEventListener("scroll", handleScroll, true);
    root?.addEventListener("click", handleClick, true);
    return () => {
      window.clearTimeout(settleTimer);
      if (frame) window.cancelAnimationFrame(frame);
      document.removeEventListener("selectionchange", handleSelectionChange);
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("pointerup", handlePointerEnd, true);
      document.removeEventListener("pointercancel", handlePointerEnd, true);
      document.removeEventListener("scroll", handleScroll, true);
      root?.removeEventListener("click", handleClick, true);
    };
  }, [enabled, rootRef, updateSelection]);

  useEffect(() => {
    const root = rootRef.current;
    if (!enabled || !root) return;

    const apply = () => {
      const currentRoot = rootRef.current;
      const environment = highlightEnvironment();
      if (!currentRoot || !environment) return;

      const fullText = currentRoot.textContent ?? "";
      const anchored = reanchorMarkdownHighlights(fullText, highlightsRef.current);
      if (anchored.some((highlight, index) => highlight.start !== highlightsRef.current[index]?.start)
        || anchored.length !== highlightsRef.current.length) {
        highlightsRef.current = anchored;
        setHighlights(anchored);
        if (documentKey) {
          writeQueue.current = writeQueue.current
            .catch(() => {})
            .then(() => writeMarkdownHighlights(documentKey, anchored));
        }
      }

      MARKDOWN_HIGHLIGHT_COLORS.forEach((color) => {
        const ranges = anchored
          .filter((highlight) => highlight.color === color.key)
          .map((highlight) => markdownRangeFromOffsets(currentRoot, highlight.start, highlight.end))
          .filter((range): range is Range => range !== null);
        if (ranges.length) {
          environment.registry.set(names[color.key], new environment.HighlightConstructor(...ranges));
        } else {
          environment.registry.delete(names[color.key]);
        }
      });
    };

    apply();
    const observer = new MutationObserver(apply);
    observer.observe(root, { childList: true, characterData: true, subtree: true });
    return () => observer.disconnect();
  }, [documentKey, enabled, highlights, names, rootRef]);

  const save = useCallback((next: MarkdownTextHighlight[]) => {
    highlightsRef.current = next;
    setHighlights(next);
    if (!documentKey) return Promise.resolve(true);
    const write = writeQueue.current
      .catch(() => {})
      .then(() => writeMarkdownHighlights(documentKey, next));
    writeQueue.current = write;
    return write.then(() => true, () => false);
  }, [documentKey]);

  const clearNativeSelection = useCallback(() => {
    updateSelection(null);
    window.getSelection()?.removeAllRanges();
  }, [updateSelection]);

  /** The range a colour applies to: a tapped highlight as saved, a fresh selection grown to whole words. */
  const targetRange = useCallback((current: MarkdownTextSelection, fullText: string) => (
    current.source === "highlight"
      ? { start: current.start, end: current.end }
      : snapMarkdownOffsetsToWords(fullText, current.start, current.end)
  ), []);

  const applySelectionHighlight = useCallback(async (color: MarkdownHighlightColor) => {
    const currentSelection = selectionRef.current;
    if (!currentSelection || !highlightEnvironment()) return false;
    const fullText = rootRef.current?.textContent ?? "";
    const range = targetRange(currentSelection, fullText);
    if (!range) return false;
    const base = currentSelection.source === "highlight"
      ? highlightsRef.current.filter((item) => item.id !== currentSelection.highlightId)
      : highlightsRef.current;
    // Paint and dismiss at once; the device write finishes behind it and must not clear a newer selection.
    const pending = save(addMarkdownHighlight(fullText, base, { ...range, color }, makeHighlightId));
    clearNativeSelection();
    return pending;
  }, [clearNativeSelection, rootRef, save, targetRange]);

  const removeSelectionHighlight = useCallback(async () => {
    const currentSelection = selectionRef.current;
    if (!currentSelection) return false;
    const fullText = rootRef.current?.textContent ?? "";
    const range = targetRange(currentSelection, fullText);
    if (!range) return false;
    const next = currentSelection.source === "highlight"
      ? highlightsRef.current.filter((item) => item.id !== currentSelection.highlightId)
      : eraseMarkdownHighlightRange(fullText, highlightsRef.current, range.start, range.end, makeHighlightId);
    const pending = save(next);
    clearNativeSelection();
    return pending;
  }, [clearNativeSelection, rootRef, save, targetRange]);

  const selectionHasHighlight = !!selection && highlights.some((item) =>
    item.start < selection.end && item.end > selection.start,
  );

  /** Colour to mark as current in the bar: the tapped highlight's, or the one the selection sits inside. */
  const selectionColor = selection
    ? highlights.find((item) => item.start <= selection.start && item.end >= selection.end)?.color ?? null
    : null;

  return {
    highlights,
    selection,
    selectionHasHighlight,
    selectionColor,
    applySelectionHighlight,
    removeSelectionHighlight,
    clearNativeSelection,
  };
}