import { act, renderHook, cleanup } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/perf/marks", () => ({ recordReaderEvent: vi.fn() }));
vi.mock("@/lib/native/haptics", () => ({ tapHaptic: vi.fn() }));
import { useAutoScroll } from "../useAutoScroll";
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
  for (let page = 1; page <= total; page++) {
    const slot = document.createElement("div"); slot.dataset.page = String(page);
    slot.getBoundingClientRect = () => ({ top: (page - 1) * pageHeight - root.scrollTop, bottom: page * pageHeight - root.scrollTop, left: 0, right: 432, width: 432, height: pageHeight, x: 0, y: 0, toJSON: () => ({}) });
    root.append(slot);
  }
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
});
