import { useCallback, useMemo } from "react";
import { normalizePosition, type ReadingPosition } from "../lib/reader/readingPosition";

/**
 * Persist & restore the last-viewed PDF page per lesson/url.
 * Storage: localStorage["nb:pdf:lastPage"] = { [key]: { page, savedAt } }
 * - Read before paint; write synchronously, including the fractional offset.
 *   Closing within the old 800 ms debounce window must never lose the latest page.
 * - LRU-capped at 200 entries by savedAt.
 * - Silently no-ops on storage failure (quota / private mode).
 */
const STORAGE_KEY = "nb:pdf:lastPage";
const MAX_ENTRIES = 200;

type Entry = { page: number; offset?: number; savedAt: number };
type Store = Record<string, Entry>;

function readStore(): Store {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Store) : {};
  } catch {
    return {};
  }
}

function writeStore(store: Store) {
  try {
    // LRU prune
    const entries = Object.entries(store);
    if (entries.length > MAX_ENTRIES) {
      entries.sort((a, b) => b[1].savedAt - a[1].savedAt);
      store = Object.fromEntries(entries.slice(0, MAX_ENTRIES));
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    /* quota or private mode — no-op */
  }
}

function hashKey(input: string): string {
  // Simple non-crypto hash, sufficient for url-based keying.
  let h = 0;
  for (let i = 0; i < input.length; i++) {
    h = (h << 5) - h + input.charCodeAt(i);
    h |= 0;
  }
  return `u:${h.toString(36)}`;
}

export function usePdfResumePosition(opts: { lessonId?: string | null; url?: string | null }) {
  const key = useMemo(() => {
    if (opts.lessonId) return `l:${opts.lessonId}`;
    if (opts.url) return hashKey(opts.url);
    return null;
  }, [opts.lessonId, opts.url]);

  // Reading this in an effect mounted the reader at page 1, then supplied the
  // saved page on the next paint. Keep this snapshot fixed for each document.
  const entry = useMemo(() => key ? readStore()[key] : undefined, [key]);
  const initialPage = entry?.page && entry.page > 1 ? entry.page : undefined;
  const initialPosition = useMemo(() => entry && typeof entry.offset === "number" ? normalizePosition(entry) : null, [entry]);

  const savePosition = useCallback((position: ReadingPosition) => {
    const normalized = normalizePosition(position);
    if (!key || !normalized) return;
    const store = readStore();
    const prev = store[key];
    if (prev?.page === normalized.page && prev.offset === normalized.offset) return;
    store[key] = { ...normalized, savedAt: Date.now() };
    writeStore(store);
  }, [key]);

  // Backward compatibility for readers that still report only a page.
  const savePage = useCallback((page: number) => {
    if (!key || !Number.isFinite(page) || page < 1) return;
    const store = readStore();
    if (store[key]?.page === page) return;
    store[key] = { page: Math.floor(page), savedAt: Date.now() };
    writeStore(store);
  }, [key]);

  return { initialPage, initialPosition, savePage, savePosition };
}
