import { useEffect, useLayoutEffect } from "react";
import { acquireReaderImmersive, enterImmersive, isImmersiveOwned } from "../lib/androidImmersive";
import {
  applyStatusBarForTheme,
  hideStatusBar,
  setStatusBarBackground,
  setStatusBarOverlay,
  showStatusBar,
} from "../lib/nativeChrome";
import { markdownPaperHex } from "../lib/reader/markdownPaper";
import { isReaderTextEditing, shouldReassertReaderChrome } from "../lib/reader/keyboardViewport";

const PAPER_VAR = "--nb-markdown-paper";

/**
 * Keeps the native/WebView floor behind a Markdown reader in the same paper tone.
 *
 * `ownSystemBars` is for the standalone Markdown reader only: it goes
 * edge-to-edge and colours the status bar, then restores the app's bars on
 * close. The viewer embedded in another reader leaves it off, because that
 * reader already owns the system bars.
 */
export function useMarkdownReaderBackdrop(sepia = false, { ownSystemBars = false } = {}): void {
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

  useLayoutEffect(() => {
    if (!ownSystemBars) return;
    document.documentElement.classList.add("nb-markdown-reader-surface");
    return () => document.documentElement.classList.remove("nb-markdown-reader-surface");
  }, [ownSystemBars]);

  useEffect(() => {
    if (!ownSystemBars) return;
    // Same rule as the PDF reader: the Android app's immersive bridge is the
    // only owner of the system bars. Also calling the StatusBar plugin lets the
    // two finish out of order after rotation and bring the strip back. The
    // plugin is only the fallback where there is no bridge.
    const hasBridge = "AndroidImmersive" in window;
    const release = acquireReaderImmersive();
    const hide = () => {
      // Never while typing: system-bar calls make the keyboard insets flash.
      if (isReaderTextEditing()) return;
      if (hasBridge) enterImmersive();
      else void hideStatusBar();
    };
    if (!hasBridge) {
      void setStatusBarOverlay(true);
      void hideStatusBar();
    }

    // Android brings the bar back on rotation / resume, and again at the end of
    // the rotation animation, so assert twice.
    let settle: number | null = null;
    const reassert = () => {
      if (settle) window.clearTimeout(settle);
      hide();
      settle = window.setTimeout(hide, 120);
    };
    let lastWidth = window.innerWidth;
    const onResize = () => {
      const width = window.innerWidth;
      const changed = shouldReassertReaderChrome(lastWidth, width);
      lastWidth = width;
      if (changed) reassert();
    };
    const onVisible = () => { if (document.visibilityState === "visible") reassert(); };
    window.addEventListener("orientationchange", reassert);
    window.addEventListener("resize", onResize);
    window.addEventListener("focus", reassert);
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      if (settle) window.clearTimeout(settle);
      window.removeEventListener("orientationchange", reassert);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("focus", reassert);
      document.removeEventListener("visibilitychange", onVisible);
      release();
      // Another reader or player underneath still owns the bars.
      if (isImmersiveOwned()) return;
      if (!hasBridge) void showStatusBar();
      void applyStatusBarForTheme(document.documentElement.classList.contains("dark") ? "dark" : "light");
    };
  }, [ownSystemBars]);

  useEffect(() => {
    if (!ownSystemBars) return;
    const root = document.documentElement;
    const token = getComputedStyle(root).getPropertyValue("--background").trim();
    if (!token) return;
    const paper = markdownPaperHex(token, sepia);
    root.style.setProperty(PAPER_VAR, paper);
    void setStatusBarBackground(paper);
    return () => { root.style.removeProperty(PAPER_VAR); };
  }, [sepia, ownSystemBars]);
}
