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
function reader() {
  const root = document.createElement("div");
  Object.defineProperty(root, "clientHeight", { value: 200 });
  Object.defineProperty(root, "scrollHeight", { value: 2000000 });
  root.getBoundingClientRect = () => ({ top: 0, bottom: 200, left: 0, right: 432, width: 432, height: 200, x: 0, y: 0, toJSON: () => ({}) });
  for (let page = 1; page <= 2000; page++) {
    const slot = document.createElement("div"); slot.dataset.page = String(page);
    slot.getBoundingClientRect = () => ({ top: (page - 1) * 1000 - root.scrollTop, bottom: page * 1000 - root.scrollTop, left: 0, right: 432, width: 432, height: 1000, x: 0, y: 0, toJSON: () => ({}) });
    root.append(slot);
  }
  document.body.append(root);
  return root;
}
function frame(time: number) { const pending = [...callbacks.values()]; callbacks.clear(); act(() => { pending.forEach((cb) => cb(time)); }); }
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
});
