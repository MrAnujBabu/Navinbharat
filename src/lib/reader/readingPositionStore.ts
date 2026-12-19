import { normalizePosition, type ReadingPosition } from "./readingPosition";

/** Synchronous mirror of each library item's reading position, read before the viewer mounts. */
export const READING_POSITION_KEY = "nb:library:readingPosition";
const MAX_ENTRIES = 300;

export interface PositionStorage {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

type Entry = { page: number; offset: number; savedAt: number };
type Store = Record<string, Entry>;

function defaultStorage(): PositionStorage | null {
  try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; }
}

function readStore(storage: PositionStorage): Store {
  try {
    const parsed: unknown = JSON.parse(storage.getItem(READING_POSITION_KEY) ?? "{}");
    return parsed && typeof parsed === "object" ? (parsed as Store) : {};
  } catch {
    return {};
  }
}

export function readStoredPosition(itemId: string, storage: PositionStorage | null = defaultStorage()): ReadingPosition | null {
  if (!storage || !itemId) return null;
  return normalizePosition(readStore(storage)[itemId]);
}

export function writeStoredPosition(
  itemId: string,
  position: ReadingPosition,
  storage: PositionStorage | null = defaultStorage(),
  now: number = Date.now(),
): void {
  const clean = normalizePosition(position);
  if (!storage || !itemId || !clean) return;
  try {
    let store = readStore(storage);
    store[itemId] = { ...clean, savedAt: now };
    const entries = Object.entries(store);
    if (entries.length > MAX_ENTRIES) {
      entries.sort((a, b) => b[1].savedAt - a[1].savedAt);
      store = Object.fromEntries(entries.slice(0, MAX_ENTRIES));
    }
    storage.setItem(READING_POSITION_KEY, JSON.stringify(store));
  } catch {
    /* quota or private mode */
  }
}
