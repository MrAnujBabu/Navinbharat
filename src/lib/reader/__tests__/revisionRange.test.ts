import { describe, expect, it } from "vitest";
import { parseRevisionRange, revisionScrollBounds, revisionDwell } from "../revisionRange";
import { DEFAULT_DWELL } from "../dwellEngine";
const pages = Array.from({ length: 2000 }, (_, index) => ({ page: index + 1, top: index * 1000, height: 1000 }));
describe("chapter revision range", () => {
  it("does not impose an artificial 2000-page document ceiling", () => {
    expect(parseRevisionRange("4500", "4580", 5000)).toEqual({ from: 4500, to: 4580 });
    expect(parseRevisionRange("200000", "200080", 300000)).toEqual({ from: 200000, to: 200080 });
  });
  it("accepts respiration pages 1500–1580 in a 2000-page document", () => {
    expect(parseRevisionRange("1500", "1580", 2000)).toEqual({ from: 1500, to: 1580 });
  });
  it("jumps to page 1500 directly and bounds the last viewport inside page 1580", () => {
    expect(revisionScrollBounds({ from: 1500, to: 1580 }, pages, 200, 1999800)).toEqual({ min: 1499000, max: 1579800 });
  });
  it("rejects backwards and out-of-document ranges", () => {
    expect(() => parseRevisionRange("1580", "1500", 2000)).toThrow();
    expect(() => parseRevisionRange("1500", "2001", 2000)).toThrow();
  });
  it("retains existing dwell settings while restricting ordered route waypoints", () => {
    const original = { ...DEFAULT_DWELL, enabled: true, parity: "route" as const, seconds: 60, a4: true, route: [2, 1510, 1505, 1900], pages: [1500, 1600] };
    const filtered = revisionDwell(original, { from: 1500, to: 1580 });
    expect(filtered.route).toEqual([1510, 1505]);
    expect(filtered.seconds).toBe(60); expect(filtered.a4).toBe(true);
    expect(original.route).toEqual([2, 1510, 1505, 1900]);
    expect(revisionDwell(original, null)).toBe(original);
  });
});
