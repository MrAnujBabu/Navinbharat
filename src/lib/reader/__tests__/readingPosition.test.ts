import { describe, expect, it } from "vitest";
import { normalizePosition, positionAtCenter, scrollTopForPosition } from "../readingPosition";
import { readStoredPosition, writeStoredPosition } from "../readingPositionStore";

const boxes = [
  { top: 0, height: 100 },
  { top: 112, height: 200 },
  { top: 324, height: 150 },
];

describe("center-anchored reading positions", () => {
  it("reports the page at the viewport midpoint and its fraction", () => {
    expect(positionAtCenter(boxes.length, (index) => boxes[index] ?? null, 112, 200)).toEqual({ page: 2, offset: 0.5 });
  });

  it("chooses the nearest page when the midpoint falls in a gap", () => {
    expect(positionAtCenter(boxes.length, (index) => boxes[index] ?? null, 101, 22)).toEqual({ page: 2, offset: 0 });
    expect(positionAtCenter(boxes.length, (index) => boxes[index] ?? null, 92, 22)).toEqual({ page: 1, offset: 0.99999 });
  });

  it("restores the same fractional point under the viewport center", () => {
    const saved = { page: 3, offset: 0.4 };
    const top = scrollTopForPosition(saved, boxes[2] ?? null, 100);
    expect(top).toBe(334);
    expect(positionAtCenter(boxes.length, (index) => boxes[index] ?? null, top ?? 0, 100)).toEqual(saved);
  });

  it("normalizes invalid values and clamps a saved page to the current document", () => {
    expect(normalizePosition({ page: 331, offset: 2 }, 24)).toEqual({ page: 24, offset: 0 });
    expect(normalizePosition({ page: 3, offset: -1 })).toEqual({ page: 3, offset: 0 });
    expect(normalizePosition({ page: 0, offset: 0.5 })).toBeNull();
  });

  it("saves the last page at the end even when it is shorter than half a viewport", () => {
    const shortLast = [{ top: 0, height: 1000 }, { top: 1012, height: 20 }];
    expect(positionAtCenter(2, (i) => shortLast[i] ?? null, 632, 400, 632)).toEqual({ page: 2, offset: 0 });
  });

  it("mirrors saved positions synchronously for the next open", () => {
    const values = new Map<string, string>();
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value); },
    };
    writeStoredPosition("local-pdf", { page: 331, offset: 0.42 }, storage, 123);
    expect(readStoredPosition("local-pdf", storage)).toEqual({ page: 331, offset: 0.42 });
  });
});