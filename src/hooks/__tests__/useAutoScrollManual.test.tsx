import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/perf/marks", () => ({ recordReaderEvent: vi.fn() }));
vi.mock("@/lib/native/haptics", () => ({ tapHaptic: vi.fn() }));
import { useAutoScroll } from "../useAutoScroll";
let callbacks = new Map<number, FrameRequestCallback>();
let sequence = 0;
beforeEach(() => {
  localStorage.clear(); callbacks = new Map(); sequence = 0;
  vi.useFakeTimers();
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => { const id = ++sequence; callbacks.set(id, cb); return id; });
  vi.stubGlobal("cancelAnimationFrame", (id: number) => { callbacks.delete(id); });
});
afterEach(() => { cleanup(); document.body.innerHTML = ""; vi.useRealTimers(); vi.unstubAllGlobals(); });
function reader() {
  const root = document.createElement("div");
  root.style.overflowY = "auto";
  Object.defineProperty(root, "clientHeight", { value: 200 });
  Object.defineProperty(root, "scrollHeight", { value: 3000 });
  root.dataset.pdfPageCount = "3";
  document.body.append(root);
  return root;
}
function frame(time: number) { const pending = [...callbacks.values()]; callbacks.clear(); act(() => pending.forEach((cb) => cb(time))); }
describe("manual scroll while autoscroll runs", () => {
  it("pauses on wheel input and resumes only after 1.5 seconds without more scrolling", () => {
    const root = reader();
    const { result } = renderHook(() => useAutoScroll({ targetRef: { current: root } }));
    act(() => result.current.toggle()); frame(100); frame(200);
    expect(root.scrollTop).toBeGreaterThan(0);
    act(() => root.dispatchEvent(new WheelEvent("wheel", { deltaY: 100 })));
    const pausedAt = root.scrollTop;
    frame(300); frame(400);
    expect(root.scrollTop).toBe(pausedAt);
    expect(result.current.active).toBe(true);
    act(() => vi.advanceTimersByTime(1000));
    act(() => root.dispatchEvent(new Event("scroll")));
    act(() => vi.advanceTimersByTime(1499)); frame(500);
    expect(root.scrollTop).toBe(pausedAt);
    act(() => vi.advanceTimersByTime(1)); frame(600); frame(700);
    expect(root.scrollTop).toBeGreaterThan(pausedAt);
  });
  it("stops at the last page rather than leaving an active engine at the end", () => {
    const root = reader(); root.scrollTop = 2799;
    const { result } = renderHook(() => useAutoScroll({ targetRef: { current: root } }));
    act(() => result.current.toggle()); frame(100); frame(200);
    expect(root.scrollTop).toBe(2800);
    expect(result.current.active).toBe(false);
  });
});
