import { describe, expect, it } from "vitest";
import { createWeightedCache, offscreenPixelBudget } from "../bitmapCache";

describe("off-screen page image cache", () => {
  it("frees the oldest images once the limit is passed and keeps the recent ones", () => {
    const freed: string[] = [];
    const cache = createWeightedCache<string>(30, (v) => freed.push(v));
    cache.put(1, "p1", 10);
    cache.put(2, "p2", 10);
    cache.put(3, "p3", 10);
    cache.put(4, "p4", 10);
    expect(freed).toEqual(["p1"]);
    expect(cache.size()).toBe(3);
    expect(cache.weight()).toBe(30);
  });

  it("hands an image back to a returning page without freeing it", () => {
    const freed: string[] = [];
    const cache = createWeightedCache<string>(30, (v) => freed.push(v));
    cache.put(7, "p7", 10);
    expect(cache.take(7)).toBe("p7");
    expect(cache.take(7)).toBeUndefined();
    expect(freed).toEqual([]);
    expect(cache.weight()).toBe(0);
  });

  it("never keeps a single image larger than the whole limit", () => {
    const freed: string[] = [];
    const cache = createWeightedCache<string>(30, (v) => freed.push(v));
    cache.put(1, "huge", 31);
    expect(freed).toEqual(["huge"]);
    expect(cache.size()).toBe(0);
  });

  it("clear frees everything", () => {
    const freed: string[] = [];
    const cache = createWeightedCache<string>(30, (v) => freed.push(v));
    cache.put(1, "a", 5);
    cache.put(2, "b", 5);
    cache.clear();
    expect(freed.sort()).toEqual(["a", "b"]);
    expect(cache.size()).toBe(0);
  });

  it("scales the limit with device memory inside fixed bounds", () => {
    expect(offscreenPixelBudget(2)).toBe(8_000_000);
    expect(offscreenPixelBudget(4)).toBe(16_000_000);
    expect(offscreenPixelBudget(16)).toBe(32_000_000);
    expect(offscreenPixelBudget(undefined)).toBe(16_000_000);
  });
});
