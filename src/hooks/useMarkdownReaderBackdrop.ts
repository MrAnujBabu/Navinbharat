import { useEffect } from "react";
import { setStatusBarBackground } from "../lib/nativeChrome";

/** Android reports modern CSS color-mix backgrounds as `color(srgb ...)`. */
export function cssColorToHex(color: string): string | null {
  const srgb = color.match(/^color\(\s*srgb\s+([-\d.]+)\s+([-\d.]+)\s+([-\d.]+)/i);
  const rgb = color.match(/^rgba?\(([^)]+)\)$/i);
  let channels: string[] | null = null;
  let normalizedSrgb = false;

  if (srgb?.[1] && srgb[2] && srgb[3]) {
    channels = [srgb[1], srgb[2], srgb[3]];
    normalizedSrgb = true;
  } else if (rgb?.[1]) {
    channels = rgb[1].match(/[-+]?(?:\d*\.\d+|\d+\.?\d*)%?/g)?.slice(0, 3) ?? null;
  }

  if (!channels || channels.length !== 3) return null;
  const hex: string[] = [];
  for (const channel of channels) {
    const parsed = Number.parseFloat(channel);
    if (!Number.isFinite(parsed)) return null;
    const value = channel.endsWith("%")
      ? parsed * 2.55
      : normalizedSrgb
        ? parsed * 255
        : parsed;
    hex.push(Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0"));
  }
  return `#${hex.join("")}`;
}

let statusBarColorQueue: Promise<void> = Promise.resolve();

function syncNativeStatusBarToMarkdownBackdrop(useReaderSurface = true): void {
  const surface = useReaderSurface
    ? document.querySelector<HTMLElement>(".nb-markdown-reader-surface")
    : null;
  const color = cssColorToHex(getComputedStyle(surface ?? document.body).backgroundColor);
  if (!color) return;
  // Keep the final native color in sync when a mode switch and close happen
  // while Capacitor is still loading its status-bar plugin.
  statusBarColorQueue = statusBarColorQueue
    .catch(() => {})
    .then(() => setStatusBarBackground(color))
    .catch(() => {});
}

/** Keeps the native/WebView floor behind a Markdown reader in the same paper tone. */
export function useMarkdownReaderBackdrop(sepia = false): void {
  useEffect(() => {
    const body = document.body;
    body.classList.add("nb-markdown-reader-open");
    return () => {
      body.classList.remove("nb-markdown-reader-open", "nb-markdown-reader-sepia");
      syncNativeStatusBarToMarkdownBackdrop(false);
    };
  }, []);

  useEffect(() => {
    document.body.classList.toggle("nb-markdown-reader-sepia", sepia);
    syncNativeStatusBarToMarkdownBackdrop();
  }, [sepia]);
}