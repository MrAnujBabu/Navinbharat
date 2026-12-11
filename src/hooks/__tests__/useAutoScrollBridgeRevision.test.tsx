import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/lib/perf/marks", () => ({ recordReaderEvent: vi.fn() }));
vi.mock("@/lib/native/haptics", () => ({ tapHaptic: vi.fn() }));
import { useAutoScroll } from "../useAutoScroll";
import { FromBridge } from "../../lib/reader/bridgeProtocol";

let now = 1000;
beforeEach(() => {
  localStorage.clear(); now = 1000;
  vi.spyOn(Date, "now").mockImplementation(() => now);
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", vi.fn());
});
afterEach(() => { cleanup(); document.body.innerHTML = ""; vi.restoreAllMocks(); vi.unstubAllGlobals(); });

function setup() {
  const iframe = document.createElement("iframe");
  document.body.append(iframe);
  const { result } = renderHook(() => useAutoScroll({ iframeRef: { current: iframe } }));
  const send = (data: object) => {
    const source = iframe.contentWindow;
    if (!source) throw new Error("Reader iframe was not mounted");
    act(() => window.dispatchEvent(new MessageEvent("message", { source, origin: window.location.origin, data })));
  };
  act(() => result.current.setLoop({ enabled: true, rounds: 1 }));
  act(() => result.current.startRevision({ from: 15, to: 28 }));
  send({ type: FromBridge.pong });
  return { result, send };
}

describe("iframe revision manual repositioning", () => {
  it("reset stops iframe revision and ignores stale boundary messages", () => {
    const { result, send } = setup();
    act(() => result.current.resetAllSettings());
    now += 2000;
    send({ type: FromBridge.state, atEnd: true, atStart: false });
    expect(result.current.active).toBe(false);
    expect(result.current.revisionRange).toBeNull();
    expect(result.current.loop).toEqual({ enabled: false, rounds: 0 });
    expect(result.current.speed).toBe(1);
  });
  it("requires both the lower and upper range boundary to finish one round", () => {
    const { result, send } = setup();
    send({ type: FromBridge.state, atEnd: true, atStart: false });
    now += 1300;
    send({ type: FromBridge.state, atEnd: true, atStart: false });
    expect(result.current.loopDir).toBe(-1);
    expect(result.current.active).toBe(true);
    expect(result.current.loopRound).toBe(1);
    send({ type: FromBridge.state, atEnd: false, atStart: true });
    now += 1300;
    send({ type: FromBridge.state, atEnd: false, atStart: true });
    expect(result.current.active).toBe(false);
    expect(result.current.loopRound).toBe(0);
  });
  it("clears a pending upper-edge turn when manually moved to page 20", () => {
    const { result, send } = setup();
    send({ type: FromBridge.state, atEnd: true, atStart: false });
    now += 1300;
    send({ type: FromBridge.state, atEnd: true, atStart: false });
    send({ type: FromBridge.state, atEnd: false, atStart: true });
    now += 1000;
    send({ type: FromBridge.state, atEnd: false, atStart: false, scrollTop: 1900 });
    now += 1000;
    send({ type: FromBridge.state, atEnd: false, atStart: false, scrollTop: 1800 });
    expect(result.current.active).toBe(true);
    expect(result.current.loopDir).toBe(-1);
    expect(result.current.loopRound).toBe(1);
  });
});