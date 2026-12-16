import { createContext, useContext, useEffect, useRef, type RefObject } from "react";
import { pdfjs, usePageContext } from "react-pdf";
import { pdfRenderQueue } from "../../../lib/reader/pdfRenderQueue";
import { dominantEdgeColor, rgbCss, type Rgb } from "../../../lib/reader/pageSlots";

/**
 * The page image a slot is currently showing. It lives on the slot, not on the
 * renderer, because react-pdf remounts its renderer on every width change and
 * the image on screen has to outlive that.
 */
export interface PageBitmapStore {
  canvas: HTMLCanvasElement | null;
  /** Background colour sampled from the last painted image. */
  color: string | null;
  /** Size, rotation and repaint epoch the image was drawn for; null for a quick preview. */
  key: string | null;
}

export const emptyBitmapStore = (): PageBitmapStore => ({ canvas: null, color: null, key: null });

export interface PageSlotValue {
  store: PageBitmapStore;
  slotRef: RefObject<HTMLElement | null>;
  /** Element that holds the page image; owned by the slot so it survives react-pdf remounts. */
  hostRef: RefObject<HTMLElement | null>;
  rootRef: RefObject<HTMLElement | null>;
  pageNumber: number;
  onColor?: (page: number, rgb: Rgb) => void;
}

export const PageSlotContext = createContext<PageSlotValue | null>(null);
/** Bumped by the reader to repaint every mounted page in place (app resume). */
export const RepaintEpochContext = createContext(0);

/** Zeroing the size makes browsers free the bitmap now instead of at the next GC. */
export function releaseCanvas(canvas: HTMLCanvasElement | null): void {
  if (!canvas) return;
  canvas.remove();
  canvas.width = 0;
  canvas.height = 0;
}

export function releaseBitmap(store: PageBitmapStore): void {
  releaseCanvas(store.canvas);
  store.canvas = null;
  store.key = null;
}

export const bitmapPixels = (store: PageBitmapStore): number =>
  store.canvas ? store.canvas.width * store.canvas.height : 0;

/** Larger bitmaps silently fail to allocate on phones and show as blank pages. */
const MAX_CANVAS_PIXELS = 16_777_216;
/** A repaint of a page that already shows a sharp image waits for sizes to settle. */
const REPAINT_SETTLE_MS = 140;
/** The quick first image is drawn this many device pixels wide at most. */
const PREVIEW_MAX_WIDTH = 300;
/** Sharp paints queue behind every quick preview of the mounted pages. */
const SHARP_QUEUE_PENALTY = 100_000;

let probe: HTMLCanvasElement | null = null;
function sampleEdgeColor(source: HTMLCanvasElement): Rgb | null {
  try {
    if (!probe) {
      probe = document.createElement("canvas");
      probe.width = 8;
      probe.height = 8;
    }
    const ctx = probe.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(source, 0, 0, 8, 8);
    return dominantEdgeColor(ctx.getImageData(0, 0, 8, 8).data, 8);
  } catch {
    return null;
  }
}

const isCancelled = (error: unknown): boolean => {
  const name = (error as { name?: string } | null)?.name;
  return name === "RenderingCancelledException" || name === "AbortException";
};

/**
 * Page renderer for react-pdf (`renderMode="custom"`).
 *
 * Every paint goes to an off-screen canvas and is swapped into the slot only
 * when it is complete, so the page on screen is never blank, white or half
 * drawn: an unpainted page shows its slot's colour and page number, a new page
 * gets a quick low-resolution image first and the sharp one right after, and a
 * page being repainted (zoom, rotation, a width change, returning to the app)
 * keeps its previous image until the new one is ready.
 */
export function BufferedPageCanvas() {
  const pageContext = usePageContext();
  const slot = useContext(PageSlotContext);
  const repaintEpoch = useContext(RepaintEpochContext);

  const page = pageContext?.page;
  const scale = pageContext?.scale ?? 1;
  const rotate = pageContext?.rotate ?? 0;
  const dpr = pageContext?.devicePixelRatio ?? (typeof window === "undefined" ? 1 : window.devicePixelRatio || 1);
  const callbacks = useRef(pageContext);
  callbacks.current = pageContext;

  useEffect(() => {
    if (!page || !slot) return;
    let cancelled = false;
    let task: { promise: Promise<unknown>; cancel: () => void } | null = null;
    let leave: () => void = () => {};
    let retryTimer = 0;

    const base = page.getViewport({ scale: 1, rotation: rotate });
    let sharpScale = scale * dpr;
    const pixels = base.width * base.height * sharpScale * sharpScale;
    if (pixels > MAX_CANVAS_PIXELS) sharpScale *= Math.sqrt(MAX_CANVAS_PIXELS / pixels);
    const sharpWidth = Math.max(1, Math.floor(base.width * sharpScale));
    const sharpKey = `${sharpWidth}@${rotate}#${repaintEpoch}`;
    // The image already on the slot is the one we want (page came back from the cache).
    if (slot.store.canvas && slot.store.key === sharpKey) {
      slot.slotRef.current?.setAttribute("data-painted", "true");
      callbacks.current?.onRenderSuccess?.(page as never);
      return;
    }
    const previewScale = Math.min(sharpScale, PREVIEW_MAX_WIDTH / Math.max(1, base.width));
    const wantsPreview = !slot.store.canvas && previewScale < sharpScale * 0.75;

    const distance = () => {
      const el = slot.slotRef.current;
      const root = slot.rootRef.current;
      if (!el || !root) return Number.MAX_VALUE;
      const a = el.getBoundingClientRect();
      const b = root.getBoundingClientRect();
      return Math.hypot(a.left + a.width / 2 - (b.left + b.width / 2), a.top + a.height / 2 - (b.top + b.height / 2));
    };

    const paint = async (renderScale: number, key: string | null, attempt: number): Promise<void> => {
      if (cancelled) return;
      const viewport = page.getViewport({ scale: renderScale, rotation: rotate });
      const target = document.createElement("canvas");
      target.width = Math.max(1, Math.floor(viewport.width));
      target.height = Math.max(1, Math.floor(viewport.height));
      const context = target.getContext("2d", { alpha: false });
      try {
        if (!context) throw new Error("Canvas is unavailable");
        task = page.render({
          annotationMode: pdfjs.AnnotationMode.ENABLE,
          canvas: target,
          canvasContext: context,
          viewport,
        });
        await task.promise;
      } catch (error) {
        releaseCanvas(target);
        if (cancelled || isCancelled(error)) return;
        // One quiet retry: a read that died with the app in the background succeeds the second time.
        if (attempt < 1) {
          retryTimer = window.setTimeout(() => queue(renderScale, key, attempt + 1), 400);
          return;
        }
        callbacks.current?.onRenderError?.(error as Error);
        return;
      }
      const host = slot.hostRef.current;
      if (cancelled || !host) { releaseCanvas(target); return; }

      // Swap in one step: the new image goes in before the old one leaves.
      target.className = "nb-page-canvas";
      target.dir = "ltr";
      const previous = slot.store.canvas;
      host.appendChild(target);
      slot.store.canvas = target;
      slot.store.key = key;
      if (previous && previous !== target) releaseCanvas(previous);

      const slotEl = slot.slotRef.current;
      const rgb = sampleEdgeColor(target);
      if (rgb) {
        slot.store.color = rgbCss(rgb);
        slotEl?.style.setProperty("--nb-slot-bg", slot.store.color);
        slot.onColor?.(slot.pageNumber, rgb);
      }
      slotEl?.setAttribute("data-painted", key ? "true" : "preview");
      callbacks.current?.onRenderSuccess?.(page as never);
      if (!key) queue(sharpScale, sharpKey, 0);
    };

    function queue(renderScale: number, key: string | null, attempt: number) {
      if (cancelled) return;
      leave = pdfRenderQueue.enqueue({
        run: () => paint(renderScale, key, attempt),
        distance: () => distance() + (key ? SHARP_QUEUE_PENALTY : 0),
      });
    }

    const start = () => (wantsPreview ? queue(previewScale, null, 0) : queue(sharpScale, sharpKey, 0));

    // A first paint starts at once; a repaint of a sharp image waits out rotation /
    // resize bursts while the previous image stays on screen, scaled by CSS.
    const timer = slot.store.canvas && slot.store.key ? window.setTimeout(start, REPAINT_SETTLE_MS) : 0;
    if (!timer) start();

    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
      if (retryTimer) window.clearTimeout(retryTimer);
      leave();
      task?.cancel();
    };
  }, [page, scale, rotate, dpr, repaintEpoch, slot]);

  // Leaving the screen for good: let pdf.js drop this page's decoded images and drawing lists.
  useEffect(() => {
    if (!page) return;
    return () => {
      window.setTimeout(() => {
        try { (page as unknown as { cleanup?: () => void }).cleanup?.(); } catch { /* still rendering elsewhere */ }
      }, 0);
    };
  }, [page]);

  return null;
}

export default BufferedPageCanvas;
