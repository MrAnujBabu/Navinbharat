import { act, renderHook, cleanup } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/perf/marks", () => ({ recordReaderEvent: vi.fn() }));
vi.mock("@/lib/native/haptics", () => ({ tapHaptic: vi.fn() }));
import { useAutoScroll } from "../useAutoScroll";
import { DEFAULT_DWELL } from "../../lib/reader/dwellEngine";
import { resolveDocumentPageCount } from "../../lib/reader/documentPageCount";
import { parseRevisionRange } from "../../lib/reader/revisionRange";
let callbacks = new Map<number, FrameRequestCallback>();
let sequence = 0;
beforeEach(() => {
  localStorage.clear(); callbacks = new Map(); sequence = 0;
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => { const id = ++sequence; callbacks.set(id, cb); return id; });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => { callbacks.delete(id); });
});
afterEach(() => { cleanup(); document.body.innerHTML = ""; vi.unstubAllGlobals(); });
function reader(total = 2000, pageHeight = 1000, viewportHeight = 200) {
  const root = document.createElement("div");
  Object.defineProperty(root, "clientHeight", { value: viewportHeight });
  Object.defineProperty(root, "scrollHeight", { value: total * pageHeight });
  root.getBoundingClientRect = () => ({ top: 0, bottom: 200, left: 0, right: 432, width: 432, height: 200, x: 0, y: 0, toJSON: () => ({}) });
  const slots = document.createDocumentFragment();
  for (let page = 1; page <= total; page++) {
    const slot = document.createElement("div"); slot.dataset.page = String(page);
    slot.getBoundingClientRect = () => ({ top: (page - 1) * pageHeight - root.scrollTop, bottom: page * pageHeight - root.scrollTop, left: 0, right: 432, width: 432, height: pageHeight, x: 0, y: 0, toJSON: () => ({}) });
    slots.append(slot);
  }
  root.append(slots);
  document.body.append(root);
  return root;
}
function frame(time: number) { const pending = [...callbacks.values()]; callbacks.clear(); act(() => { pending.forEach((cb) => cb(time)); }); }
function until(check: () => boolean, time = 0) {
  for (let i = 0; i < 300 && !check(); i++) { time += 100; frame(time); }
  expect(check()).toBe(true);
  return time;
}
describe("real autoscroll range engine", () => {
  it("uses the PDF page-pause setting at each Markdown screen-page boundary", () => {
    const root = reader(5, 50, 50);
    root.dataset.autoscrollScreenPages = "true";
    expect(resolveDocumentPageCount(root)).toBe(5);
    const { result } = renderHook(() => useAutoScroll({ targetRef: { current: root } }));
    act(() => { result.current.setSpeed(20); result.current.setDwell({ enabled: true, parity: "all", seconds: 1 }); result.current.toggle(); });

    let time = 0;
    for (let i = 0; i < 20 && root.scrollTop !== 50; i += 1) {
      time += 100;
      frame(time);
    }
    expect(root.scrollTop).toBe(50);
    frame(time + 500);
    expect(root.scrollTop).toBe(50);
    frame(time + 1200);
    expect(root.scrollTop).toBeGreaterThan(50);
    expect(result.current.active).toBe(true);
  });

  it("resets speed to 1x and reverse to false while stopping the running engine", () => {
    const root = reader(30, 100, 40);
    const { result } = renderHook(() => useAutoScroll({ targetRef: { current: root }, docKey: "reset" }));
    act(() => { result.current.setSpeed(20); result.current.setReverse(true); });
    act(() => result.current.startRevision({ from: 15, to: 28 }));
    act(() => result.current.resetAllSettings());
    const position = root.scrollTop;
    frame(100); frame(200);
    expect(result.current.speed).toBe(1);
    expect(result.current.reverse).toBe(false);
    expect(result.current.active).toBe(false);
    expect(root.scrollTop).toBe(position);
    expect(callbacks.size).toBe(0);
  });
  it("clears revision range and disables loop rounds on reset", () => {
    const root = reader(30, 100, 40);
    const { result } = renderHook(() => useAutoScroll({ targetRef: { current: root } }));
    act(() => result.current.setLoop({ enabled: true, rounds: 2 }));
    act(() => result.current.startRevision({ from: 15, to: 28 }));
    act(() => result.current.resetAllSettings());
    expect(result.current.revisionRange).toBeNull();
    expect(result.current.loop).toEqual({ enabled: false, rounds: 0 });
    expect(result.current.loopRound).toBe(0);
    expect(result.current.loopDir).toBe(1);
  });
  it("resets page pauses, custom pages, route and shuffle range to existing defaults", () => {
    const { result } = renderHook(() => useAutoScroll({}));
    act(() => result.current.setDwell({ enabled: true, parity: "route", seconds: 3600, pages: [15, 28], route: [28, 15], a4: true, shuffleFrom: 15, shuffleTo: 28, loopRoute: true }));
    act(() => result.current.resetAllSettings());
    expect(result.current.dwell).toEqual(DEFAULT_DWELL);
    expect(result.current.dwell.enabled).toBe(false);
    expect(result.current.dwell.pages).toEqual([]);
    expect(result.current.dwell.route).toEqual([]);
  });
  it("clears current-document storage without removing another document's settings and stays reset on reopen", () => {
    const root = reader(30, 100, 40);
    const options = { targetRef: { current: root }, docKey: "reset" };
    const { result, unmount } = renderHook(() => useAutoScroll(options));
    localStorage.setItem("nb_autoscroll_speed:other", "7");
    act(() => { result.current.setSpeed(5); result.current.setReverse(true); result.current.setLoop({ enabled: true, rounds: 2 }); result.current.setDwell({ enabled: true }); });
    act(() => result.current.startRevision({ from: 15, to: 28 }));
    act(() => result.current.resetAllSettings());
    for (const name of ["speed", "reverse", "dwell", "loop", "active"]) expect(localStorage.getItem(`nb_autoscroll_${name}:reset`)).toBeNull();
    expect(localStorage.getItem("nb_revision_range:reset")).toBeNull();
    expect(localStorage.getItem("nb_autoscroll_speed:other")).toBe("7");
    unmount();
    const reopened = renderHook(() => useAutoScroll(options));
    expect(reopened.result.current.speed).toBe(1);
    expect(reopened.result.current.reverse).toBe(false);
    expect(reopened.result.current.revisionRange).toBeNull();
  });
  it("validates 1500–1580 against actual 10000-page metadata instead of eight rendered canvases", () => {
    const root = document.createElement("div"); root.dataset.pdfPageCount = "10000";
    root.innerHTML = '<div class="react-pdf__Page"></div>'.repeat(8);
    expect(resolveDocumentPageCount(root)).toBe(10000);
    expect(parseRevisionRange("1500", "1580", resolveDocumentPageCount(root))).toEqual({ from: 1500, to: 1580 });
    expect(() => parseRevisionRange("9999", "10001", resolveDocumentPageCount(root))).toThrow();
    root.dataset.pdfPageCount = "300000";
    expect(parseRevisionRange("200000", "200080", resolveDocumentPageCount(root))).toEqual({ from: 200000, to: 200080 });
  });
  it("uses iframe full page totals over a small mounted page window", () => {
    const root = document.createElement("div"); root.innerHTML = '<div data-page="8"></div>';
    expect(resolveDocumentPageCount(root, 10000)).toBe(10000);
  });
  it("jumps and reverses in a 10000-page PDF without waiting for earlier canvases", () => {
    const root = reader(10000, 100, 40);
    const { result } = renderHook(() => useAutoScroll({ targetRef: { current: root } }));
    act(() => result.current.setReverse(true));
    act(() => result.current.startRevision({ from: 9500, to: 9580 }));
    expect(root.scrollTop).toBe(957960);
    frame(100); frame(200);
    expect(root.scrollTop).toBeLessThan(957960);
    expect(root.scrollTop).toBeGreaterThanOrEqual(949900);
  }, 15000);
  it("immediately starts at 1500 without changing speed or pause settings", () => {
    const root = reader(); const { result } = renderHook(() => useAutoScroll({ targetRef: { current: root }, docKey: "respiration" }));
    act(() => { result.current.setSpeed(5); result.current.setDwell({ seconds: 60, a4: true }); });
    act(() => result.current.startRevision({ from: 1500, to: 1580 }));
    expect(root.scrollTop).toBe(1499000);
    expect(result.current.active).toBe(true);
    expect(result.current.speed).toBe(5); expect(result.current.dwell.seconds).toBe(60); expect(result.current.dwell.a4).toBe(true);
    frame(100); frame(200);
    expect(root.scrollTop).toBeGreaterThan(1499000);
  });
  it("supports reverse within the same selected chapter", () => {
    const root = reader(); const { result } = renderHook(() => useAutoScroll({ targetRef: { current: root } }));
    act(() => result.current.setReverse(true));
    act(() => result.current.startRevision({ from: 1500, to: 1580 }));
    expect(root.scrollTop).toBe(1579800);
    frame(100); frame(200);
    expect(root.scrollTop).toBeLessThan(1579800);
    expect(root.scrollTop).toBeGreaterThanOrEqual(1499000);
  });
  it("turns around at 1580 for revision loops instead of reaching page 2000", () => {
    const root = reader(); const { result } = renderHook(() => useAutoScroll({ targetRef: { current: root } }));
    act(() => result.current.setLoop({ enabled: true, rounds: 2 }));
    act(() => result.current.startRevision({ from: 1500, to: 1580 }));
    root.scrollTop = 1579800;
    for (let time = 100; time <= 2600; time += 100) frame(time);
    expect(result.current.loopDir).toBe(-1);
    expect(root.scrollTop).toBeLessThanOrEqual(1579800);
    expect(root.scrollTop).toBeGreaterThanOrEqual(1499000);
    act(() => result.current.clearRevisionRange());
    expect(result.current.revisionRange).toBeNull();
    expect(result.current.loop.enabled).toBe(true);
  });
  it("counts 15 down to 28 and back up to 15 as exactly one round", () => {
    const root = reader(30, 100, 40);
    const { result } = renderHook(() => useAutoScroll({ targetRef: { current: root } }));
    act(() => { result.current.setSpeed(20); result.current.setLoop({ enabled: true, rounds: 1 }); });
    act(() => result.current.startRevision({ from: 15, to: 28 }));
    const time = until(() => result.current.loopDir === -1);
    expect(root.scrollTop).toBe(2760);
    expect(result.current.active).toBe(true);
    expect(result.current.loopRound).toBe(1);
    until(() => !result.current.active, time);
    expect(root.scrollTop).toBe(1400);
    expect(result.current.loopRound).toBe(0);
    expect(result.current.loop).toEqual({ enabled: true, rounds: 1 });
  });
  it("keeps running after the first complete round when two rounds are requested", () => {
    const root = reader(30, 100, 40);
    const { result } = renderHook(() => useAutoScroll({ targetRef: { current: root } }));
    act(() => { result.current.setSpeed(20); result.current.setLoop({ enabled: true, rounds: 2 }); });
    act(() => result.current.startRevision({ from: 15, to: 28 }));
    let time = until(() => result.current.loopRound === 2);
    expect(result.current.active).toBe(true);
    expect(result.current.loopDir).toBe(1);
    time = until(() => result.current.loopDir === -1, time);
    expect(result.current.loopRound).toBe(2);
    until(() => !result.current.active, time);
    expect(root.scrollTop).toBe(1400);
  });
  it("continues upward from a manual jump to 20 just before reaching 15 without counting a round", () => {
    const root = reader(30, 100, 40);
    const { result } = renderHook(() => useAutoScroll({ targetRef: { current: root } }));
    act(() => { result.current.setSpeed(20); result.current.setLoop({ enabled: true, rounds: 1 }); });
    act(() => result.current.startRevision({ from: 15, to: 28 }));
    let time = until(() => result.current.loopDir === -1);
    time = until(() => root.scrollTop < 1500, time);
    expect(result.current.active).toBe(true);
    root.scrollTop = 1900;
    root.dispatchEvent(new Event("scroll"));
    frame(time + 100);
    expect(root.scrollTop).toBeLessThan(1900);
    expect(root.scrollTop).toBeGreaterThan(1500);
    expect(result.current.loopDir).toBe(-1);
    expect(result.current.loopRound).toBe(1);
    expect(result.current.active).toBe(true);
    expect(result.current.reverse).toBe(false);
  });
  it("resumes a held reverse scroll from manually selected page 20 with speed and dwell intact", () => {
    const root = reader(30, 100, 40);
    const { result } = renderHook(() => useAutoScroll({ targetRef: { current: root } }));
    act(() => { result.current.setReverse(true); result.current.setSpeed(20); result.current.setDwell({ seconds: 3600, a4: true }); });
    act(() => result.current.startRevision({ from: 15, to: 28 }));
    const time = until(() => root.scrollTop < 1500);
    act(() => result.current.pause());
    root.scrollTop = 1900;
    frame(time + 100);
    expect(root.scrollTop).toBe(1900);
    expect(result.current.active).toBe(true);
    act(() => result.current.resume());
    frame(time + 200); frame(time + 300);
    expect(root.scrollTop).toBeLessThan(1900);
    expect(root.scrollTop).toBeGreaterThan(1500);
    expect(result.current.reverse).toBe(true);
    expect(result.current.speed).toBe(20);
    expect(result.current.dwell.seconds).toBe(3600);
    expect(result.current.dwell.a4).toBe(true);
    expect(result.current.active).toBe(true);
  });

  it("keeps revision ranges per document across surface replacement, rotation and reopen", () => {
    const root = reader(30, 100, 40);
    const render = (docKey: string, surfaceKey: number) => useAutoScroll({ targetRef: { current: root }, docKey, surfaceKey });
    const { result, rerender, unmount } = renderHook(({ docKey, surfaceKey }) => render(docKey, surfaceKey), {
      initialProps: { docKey: "doc-a", surfaceKey: 0 },
    });

    act(() => result.current.startRevision({ from: 2, to: 5 }));
    expect(result.current.revisionRange).toEqual({ from: 2, to: 5 });
    act(() => result.current.toggle());

    rerender({ docKey: "doc-b", surfaceKey: 1 });
    expect(result.current.revisionRange).toBeNull();
    act(() => result.current.startRevision({ from: 8, to: 10 }));
    expect(result.current.revisionRange).toEqual({ from: 8, to: 10 });
    act(() => result.current.toggle());

    rerender({ docKey: "doc-a", surfaceKey: 2 });
    expect(result.current.revisionRange).toEqual({ from: 2, to: 5 });
    unmount();

    const reopened = renderHook(() => render("doc-a", 0));
    expect(reopened.result.current.revisionRange).toEqual({ from: 2, to: 5 });
  });
});
