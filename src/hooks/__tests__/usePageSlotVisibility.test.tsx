import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePageSlotVisibility } from "../usePageSlotVisibility";
import { publishRevisionRetention } from "../../lib/reader/revisionRange";

type Callback = (entries: Array<{ isIntersecting: boolean }>) => void;
let callbacks: Callback[] = [];
const pages = Array.from({ length: 60 }, (_, index) => ({ page: index + 1, top: index * 220, height: 220 }));

beforeEach(() => {
  callbacks = [];
  vi.stubGlobal("IntersectionObserver", class {
    constructor(cb: Callback) { callbacks.push(cb); }
    observe() {}
    disconnect() {}
  });
});
afterEach(() => vi.unstubAllGlobals());

function mountSlot(pageNumber: number, root: HTMLElement) {
  const element = document.createElement("div");
  return renderHook(() =>
    usePageSlotVisibility({ pageNumber, elementRef: { current: element }, rootRef: { current: root }, releaseWhenDistant: true, onVisible: () => {} }),
  );
}
const report = (isIntersecting: boolean) => act(() => callbacks.at(-1)?.([{ isIntersecting }]));

describe("page slot canvas release", () => {
  it("releases a distant page of a long document when no revision range is active", () => {
    const slot = mountSlot(20, document.createElement("div"));
    report(true);
    expect(slot.result.current).toBe(true);
    report(false);
    expect(slot.result.current).toBe(false);
  });

  it("keeps a page inside the active revision range, then releases it when revision stops", () => {
    const root = document.createElement("div");
    publishRevisionRetention(root, { from: 15, to: 28 }, pages, () => true);
    const slot = mountSlot(20, root);
    report(true);
    report(false);
    expect(slot.result.current).toBe(true);
    act(() => publishRevisionRetention(root, null, [], () => false));
    expect(slot.result.current).toBe(false);
  });

  it("still releases pages outside the range while revision runs", () => {
    const root = document.createElement("div");
    publishRevisionRetention(root, { from: 15, to: 28 }, pages, () => true);
    const slot = mountSlot(40, root);
    report(true);
    report(false);
    expect(slot.result.current).toBe(false);
  });
});
