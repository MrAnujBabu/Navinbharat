export const MARKDOWN_HIGHLIGHT_COLORS = [
  { key: "yellow", label: "Yellow", swatch: "#fde68a", fill: "rgb(253 230 138 / 82%)" },
  { key: "green", label: "Green", swatch: "#a7f3d0", fill: "rgb(167 243 208 / 76%)" },
  { key: "blue", label: "Blue", swatch: "#bfdbfe", fill: "rgb(191 219 254 / 82%)" },
  { key: "pink", label: "Pink", swatch: "#fbcfe8", fill: "rgb(251 207 232 / 78%)" },
] as const;

export type MarkdownHighlightColor = (typeof MARKDOWN_HIGHLIGHT_COLORS)[number]["key"];

export interface MarkdownTextHighlight {
  id: string;
  start: number;
  end: number;
  text: string;
  prefix: string;
  suffix: string;
  color: MarkdownHighlightColor;
}

export interface MarkdownSelectionOffsets {
  start: number;
  end: number;
  text: string;
  prefix: string;
  suffix: string;
}

const DB_NAME = "nb_markdown_highlights";
const DB_VERSION = 1;
const STORE_NAME = "by_document";
const CONTEXT_LENGTH = 32;

interface StoredDocumentHighlights {
  documentKey: string;
  highlights: MarkdownTextHighlight[];
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDatabase(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME, { keyPath: "documentKey" });
      }
    };
    request.onsuccess = () => {
      const database = request.result;
      database.onversionchange = () => {
        database.close();
        dbPromise = null;
      };
      resolve(database);
    };
    request.onerror = () => {
      dbPromise = null;
      reject(request.error || new Error("Could not open Markdown highlights."));
    };
    request.onblocked = () => {
      dbPromise = null;
      reject(new Error("Markdown highlights are busy in another tab."));
    };
  });
  return dbPromise;
}

function runTransaction<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDatabase().then((database) => new Promise<T>((resolve, reject) => {
    let transaction: IDBTransaction;
    try {
      transaction = database.transaction(STORE_NAME, mode);
    } catch (error) {
      dbPromise = null;
      reject(error);
      return;
    }
    const request = run(transaction.objectStore(STORE_NAME));
    let result: T;
    request.onsuccess = () => { result = request.result; };
    request.onerror = () => reject(request.error || new Error("Markdown highlight operation failed."));
    transaction.oncomplete = () => resolve(result!);
    transaction.onerror = () => reject(transaction.error || request.error || new Error("Markdown highlight transaction failed."));
    transaction.onabort = () => reject(transaction.error || new Error("Markdown highlight transaction was cancelled."));
  }));
}

function isColor(value: unknown): value is MarkdownHighlightColor {
  return MARKDOWN_HIGHLIGHT_COLORS.some((color) => color.key === value);
}

function validHighlight(value: unknown): value is MarkdownTextHighlight {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<MarkdownTextHighlight>;
  return typeof record.id === "string"
    && Number.isInteger(record.start)
    && Number.isInteger(record.end)
    && (record.start ?? -1) >= 0
    && (record.end ?? 0) > (record.start ?? 0)
    && typeof record.text === "string"
    && typeof record.prefix === "string"
    && typeof record.suffix === "string"
    && isColor(record.color);
}

export async function readMarkdownHighlights(documentKey: string): Promise<MarkdownTextHighlight[]> {
  const record = await runTransaction<StoredDocumentHighlights | undefined>(
    "readonly",
    (store) => store.get(documentKey),
  );
  return Array.isArray(record?.highlights) ? record.highlights.filter(validHighlight) : [];
}

export async function writeMarkdownHighlights(
  documentKey: string,
  highlights: MarkdownTextHighlight[],
): Promise<void> {
  await runTransaction<IDBValidKey>("readwrite", (store) => store.put({ documentKey, highlights }));
}

/** Hash a URL or lesson identifier before storing it in this device-local database. */
export function markdownDocumentKey(identifier: string): string {
  let stableIdentifier = identifier;
  try {
    const url = new URL(identifier);
    if (url.protocol === "http:" || url.protocol === "https:") {
      stableIdentifier = `${url.origin}${url.pathname}`;
    } else if (url.protocol === "nb-personal-library:" || url.protocol === "web-indexeddb:") {
      stableIdentifier = `${url.protocol}${url.pathname}`;
    }
  } catch {
    // Lesson and note identifiers are not URLs.
  }

  const mask = (1n << 64n) - 1n;
  let hash = 0xcbf29ce484222325n;
  for (let index = 0; index < stableIdentifier.length; index += 1) {
    hash = ((hash ^ BigInt(stableIdentifier.charCodeAt(index))) * 0x100000001b3n) & mask;
  }
  return `markdown-${hash.toString(36)}`;
}

/** Convert a browser selection into offsets within the rendered Markdown text. */
export function selectionToMarkdownOffsets(
  root: HTMLElement,
  range: Range,
): MarkdownSelectionOffsets | null {
  if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) return null;
  const text = range.toString();
  if (!text.trim()) return null;

  const beforeStart = root.ownerDocument.createRange();
  beforeStart.selectNodeContents(root);
  beforeStart.setEnd(range.startContainer, range.startOffset);
  const beforeEnd = root.ownerDocument.createRange();
  beforeEnd.selectNodeContents(root);
  beforeEnd.setEnd(range.endContainer, range.endOffset);
  const start = beforeStart.toString().length;
  const end = beforeEnd.toString().length;
  if (end <= start) return null;

  const fullText = root.textContent ?? "";
  return {
    start,
    end,
    text,
    prefix: fullText.slice(Math.max(0, start - CONTEXT_LENGTH), start),
    suffix: fullText.slice(end, end + CONTEXT_LENGTH),
  };
}

/** Recreate a DOM range from offsets, without changing React-owned DOM nodes. */
export function markdownRangeFromOffsets(root: HTMLElement, start: number, end: number): Range | null {
  if (start < 0 || end <= start) return null;
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let cursor = 0;
  let startNode: Text | null = null;
  let endNode: Text | null = null;
  let startOffset = 0;
  let endOffset = 0;
  let node = walker.nextNode() as Text | null;

  while (node) {
    const length = node.textContent?.length ?? 0;
    const next = cursor + length;
    if (!startNode && start <= next) {
      startNode = node;
      startOffset = Math.max(0, start - cursor);
    }
    if (end <= next) {
      endNode = node;
      endOffset = Math.max(0, end - cursor);
      break;
    }
    cursor = next;
    node = walker.nextNode() as Text | null;
  }

  if (!startNode || !endNode) return null;
  const range = root.ownerDocument.createRange();
  range.setStart(startNode, Math.min(startOffset, startNode.length));
  range.setEnd(endNode, Math.min(endOffset, endNode.length));
  return range;
}

function sharedPrefixLength(left: string, right: string): number {
  let length = 0;
  while (length < left.length && length < right.length && left[length] === right[length]) length += 1;
  return length;
}

function sharedSuffixLength(left: string, right: string): number {
  let length = 0;
  while (length < left.length && length < right.length && left[left.length - 1 - length] === right[right.length - 1 - length]) length += 1;
  return length;
}

/** Keep a saved highlight attached to its quote if text before it changes. */
export function reanchorMarkdownHighlights(
  fullText: string,
  highlights: MarkdownTextHighlight[],
): MarkdownTextHighlight[] {
  return highlights.flatMap((highlight) => {
    if (fullText.slice(highlight.start, highlight.end) === highlight.text) return [highlight];

    let bestStart = -1;
    let bestScore = -1;
    let searchFrom = 0;
    while (searchFrom < fullText.length) {
      const candidate = fullText.indexOf(highlight.text, searchFrom);
      if (candidate < 0) break;
      const prefix = fullText.slice(Math.max(0, candidate - highlight.prefix.length), candidate);
      const suffix = fullText.slice(candidate + highlight.text.length, candidate + highlight.text.length + highlight.suffix.length);
      const score = sharedSuffixLength(prefix, highlight.prefix) + sharedPrefixLength(suffix, highlight.suffix);
      if (score > bestScore) {
        bestStart = candidate;
        bestScore = score;
      }
      searchFrom = candidate + 1;
    }

    return bestStart < 0
      ? []
      : [{ ...highlight, start: bestStart, end: bestStart + highlight.text.length }];
  });
}
/* ---- Kindle-style editing rules (pure; covered by markdownTextHighlights.test.ts) ---- */

const WORD_CHAR = /[\p{L}\p{N}\p{M}_'’-]/u;
const MAX_WORD_SNAP = 40;

/** Trim spaces from a selection and grow each end to the whole word, as Kindle does. */
export function snapMarkdownOffsetsToWords(
  fullText: string,
  start: number,
  end: number,
): { start: number; end: number } | null {
  let from = Math.max(0, Math.min(start, fullText.length));
  let to = Math.max(from, Math.min(end, fullText.length));
  while (from < to && /\s/.test(fullText[from])) from += 1;
  while (to > from && /\s/.test(fullText[to - 1])) to -= 1;
  if (to <= from) return null;

  let grown = 0;
  while (from > 0 && grown < MAX_WORD_SNAP && WORD_CHAR.test(fullText[from]) && WORD_CHAR.test(fullText[from - 1])) {
    from -= 1;
    grown += 1;
  }
  grown = 0;
  while (to < fullText.length && grown < MAX_WORD_SNAP && WORD_CHAR.test(fullText[to - 1]) && WORD_CHAR.test(fullText[to])) {
    to += 1;
    grown += 1;
  }
  return { start: from, end: to };
}

function buildHighlight(
  fullText: string,
  id: string,
  start: number,
  end: number,
  color: MarkdownHighlightColor,
): MarkdownTextHighlight {
  return {
    id,
    start,
    end,
    text: fullText.slice(start, end),
    prefix: fullText.slice(Math.max(0, start - CONTEXT_LENGTH), start),
    suffix: fullText.slice(end, end + CONTEXT_LENGTH),
    color,
  };
}

/** Cut [start, end) out of every highlight, keeping the parts on either side. */
export function eraseMarkdownHighlightRange(
  fullText: string,
  highlights: MarkdownTextHighlight[],
  start: number,
  end: number,
  makeId: () => string,
): MarkdownTextHighlight[] {
  return highlights.flatMap((item) => {
    if (item.end <= start || item.start >= end) return [item];
    const pieces: MarkdownTextHighlight[] = [];
    if (item.start < start) pieces.push(buildHighlight(fullText, item.id, item.start, start, item.color));
    if (item.end > end) pieces.push(buildHighlight(fullText, item.start < start ? makeId() : item.id, end, item.end, item.color));
    return pieces;
  });
}

/**
 * Add a highlight the way Kindle does: it joins same-colour highlights it touches,
 * and paints over only the overlapping part of highlights in another colour.
 */
export function addMarkdownHighlight(
  fullText: string,
  highlights: MarkdownTextHighlight[],
  next: { start: number; end: number; color: MarkdownHighlightColor },
  makeId: () => string,
): MarkdownTextHighlight[] {
  let { start, end } = next;
  if (end <= start) return highlights;
  let rest = highlights;
  let joined = true;
  while (joined) {
    joined = false;
    const remaining: MarkdownTextHighlight[] = [];
    for (const item of rest) {
      // Touching also covers a gap of only spaces: "word" + " next" reads as one highlight.
      const gap = item.end < start ? fullText.slice(item.end, start) : item.start > end ? fullText.slice(end, item.start) : "";
      if (item.color === next.color && gap.trim() === "") {
        start = Math.min(start, item.start);
        end = Math.max(end, item.end);
        joined = true;
      } else {
        remaining.push(item);
      }
    }
    rest = remaining;
  }
  return [
    ...eraseMarkdownHighlightRange(fullText, rest, start, end, makeId),
    buildHighlight(fullText, makeId(), start, end, next.color),
  ].sort((left, right) => left.start - right.start);
}

/** Text offset under a screen point, or null when the point is outside the Markdown. */
export function markdownOffsetAtPoint(root: HTMLElement, x: number, y: number): number | null {
  const doc = root.ownerDocument as Document & {
    caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (x: number, y: number) => Range | null;
  };
  let node: Node | null = null;
  let offset = 0;
  if (typeof doc.caretPositionFromPoint === "function") {
    const position = doc.caretPositionFromPoint(x, y);
    if (position) { node = position.offsetNode; offset = position.offset; }
  } else if (typeof doc.caretRangeFromPoint === "function") {
    const range = doc.caretRangeFromPoint(x, y);
    if (range) { node = range.startContainer; offset = range.startOffset; }
  }
  if (!node || !root.contains(node)) return null;
  const before = doc.createRange();
  before.selectNodeContents(root);
  before.setEnd(node, offset);
  return before.toString().length;
}

export interface MarkdownHighlightHit {
  highlight: MarkdownTextHighlight;
  /** The line of the highlight that was tapped, when the browser can measure it. */
  rect: DOMRect | null;
}

/** The saved highlight under a tap, if the tap really landed on its painted area. */
export function markdownHighlightAtPoint(
  root: HTMLElement,
  highlights: MarkdownTextHighlight[],
  x: number,
  y: number,
): MarkdownHighlightHit | null {
  const offset = markdownOffsetAtPoint(root, x, y);
  if (offset === null) return null;
  for (const highlight of highlights) {
    if (offset < highlight.start || offset > highlight.end) continue;
    const range = markdownRangeFromOffsets(root, highlight.start, highlight.end);
    if (!range) continue;
    const rects = typeof range.getClientRects === "function" ? Array.from(range.getClientRects()) : [];
    if (!rects.length) return { highlight, rect: null };
    const rect = rects.find((box) => x >= box.left - 2 && x <= box.right + 2 && y >= box.top - 2 && y <= box.bottom + 2);
    if (rect) return { highlight, rect };
  }
  return null;
}

export interface HighlightAnchorRect { left: number; top: number; right: number; bottom: number }

/** Where the colour bar sits: clear of the text, the reader bar and the screen edges. */
export function placeHighlightPopover(input: {
  anchor: HighlightAnchorRect;
  viewport: { width: number; height: number };
  size: { width: number; height: number };
  /** Space at the top taken by the reader's own bar. */
  topInset?: number;
  /** Touch selections: the system's own menu sits above, so prefer below the handles. */
  preferBelow?: boolean;
  gapAbove?: number;
  gapBelow?: number;
}): { left: number; top: number } {
  const { anchor, viewport, size, topInset = 8, preferBelow = false, gapAbove = 10, gapBelow = 10 } = input;
  const edge = 8;
  const center = (anchor.left + anchor.right) / 2;
  const left = Math.max(edge, Math.min(center - size.width / 2, viewport.width - size.width - edge));
  const above = anchor.top - gapAbove - size.height;
  const below = anchor.bottom + gapBelow;
  const fitsAbove = above >= topInset;
  const fitsBelow = below + size.height <= viewport.height - edge;
  const clamped = Math.max(topInset, Math.min(below, viewport.height - size.height - edge));
  const top = preferBelow
    ? (fitsBelow ? below : fitsAbove ? above : clamped)
    : (fitsAbove ? above : fitsBelow ? below : clamped);
  return { left, top };
}
