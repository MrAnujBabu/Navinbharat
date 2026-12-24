import { useCallback, useEffect, useId, useMemo, useRef, useState, type RefObject } from "react";
import {
  MARKDOWN_HIGHLIGHT_COLORS,
  markdownRangeFromOffsets,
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
  left: number;
  top: number;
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
    const handleSelectionChange = () => {
      const root = rootRef.current;
      const nativeSelection = window.getSelection();
      if (!root || !nativeSelection || nativeSelection.isCollapsed || nativeSelection.rangeCount === 0) {
        updateSelection(null);
        return;
      }

      const range = nativeSelection.getRangeAt(0);
      const offsets = selectionToMarkdownOffsets(root, range);
      if (!offsets) {
        updateSelection(null);
        return;
      }

      const rect = typeof range.getBoundingClientRect === "function"
        ? range.getBoundingClientRect()
        : ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 } as DOMRect);
      const popoverWidth = 248;
      const center = rect.left + rect.width / 2;
      const left = Math.max(8, Math.min(center - popoverWidth / 2, window.innerWidth - popoverWidth - 8));
      const top = rect.top >= 64 ? rect.top - 56 : Math.min(window.innerHeight - 60, rect.bottom + 8);
      updateSelection({ ...offsets, left, top: Math.max(8, top) });
    };

    document.addEventListener("selectionchange", handleSelectionChange);
    return () => document.removeEventListener("selectionchange", handleSelectionChange);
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

  const applySelectionHighlight = useCallback(async (color: MarkdownHighlightColor) => {
    const currentSelection = selectionRef.current;
    if (!currentSelection || !highlightEnvironment()) return false;
    const next = highlightsRef.current.filter((item) =>
      item.end <= currentSelection.start || item.start >= currentSelection.end,
    );
    next.push({
      id: makeHighlightId(),
      start: currentSelection.start,
      end: currentSelection.end,
      text: currentSelection.text,
      prefix: currentSelection.prefix,
      suffix: currentSelection.suffix,
      color,
    });
    const saved = await save(next);
    clearNativeSelection();
    return saved;
  }, [clearNativeSelection, save]);

  const removeSelectionHighlight = useCallback(async () => {
    const currentSelection = selectionRef.current;
    if (!currentSelection) return false;
    const next = highlightsRef.current.filter((item) =>
      item.end <= currentSelection.start || item.start >= currentSelection.end,
    );
    const saved = await save(next);
    clearNativeSelection();
    return saved;
  }, [clearNativeSelection, save]);

  const selectionHasHighlight = !!selection && highlights.some((item) =>
    item.start < selection.end && item.end > selection.start,
  );

  return {
    highlights,
    selection,
    selectionHasHighlight,
    applySelectionHighlight,
    removeSelectionHighlight,
    clearNativeSelection,
  };
}
