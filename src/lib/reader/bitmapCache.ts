/**
 * Small most-recently-used store for page images that have left the screen.
 *
 * Scrolling back shows the remembered image at once instead of a placeholder,
 * while the weight limit frees the oldest images so long documents cannot
 * exhaust memory.
 */
export interface WeightedCache<T> {
  put: (key: number, value: T, weight: number) => void;
  /** Removes and returns the entry; the caller now owns it. */
  take: (key: number) => T | undefined;
  clear: () => void;
  size: () => number;
  weight: () => number;
}

export function createWeightedCache<T>(maxWeight: number, onEvict: (value: T) => void): WeightedCache<T> {
  // Map iteration order is insertion order: the first key is the oldest.
  const entries = new Map<number, { value: T; weight: number }>();
  let total = 0;
  const drop = (key: number) => {
    const entry = entries.get(key);
    if (!entry) return;
    entries.delete(key);
    total -= entry.weight;
    onEvict(entry.value);
  };
  return {
    put(key, value, weight) {
      const existing = entries.get(key);
      if (existing) {
        entries.delete(key);
        total -= existing.weight;
        if (existing.value !== value) onEvict(existing.value);
      }
      const w = Number.isFinite(weight) && weight > 0 ? weight : 0;
      if (w > maxWeight) { onEvict(value); return; }
      entries.set(key, { value, weight: w });
      total += w;
      for (const oldest of entries.keys()) {
        if (total <= maxWeight) break;
        if (oldest !== key) drop(oldest);
      }
    },
    take(key) {
      const entry = entries.get(key);
      if (!entry) return undefined;
      entries.delete(key);
      total -= entry.weight;
      return entry.value;
    },
    clear() {
      for (const key of Array.from(entries.keys())) drop(key);
    },
    size: () => entries.size,
    weight: () => total,
  };
}

/** Pixels of off-screen page images to remember: about 32 MB on a 2 GB phone, 128 MB at 8 GB. */
export function offscreenPixelBudget(deviceMemoryGb?: number): number {
  const gb = Number.isFinite(deviceMemoryGb) && (deviceMemoryGb as number) > 0 ? (deviceMemoryGb as number) : 4;
  return Math.max(8, Math.min(32, gb * 4)) * 1_000_000;
}
