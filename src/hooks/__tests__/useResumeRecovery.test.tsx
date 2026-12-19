import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const requestReload = vi.fn(() => "granted");
vi.mock("@/lib/reloadArbiter", () => ({ requestReload: (...a: unknown[]) => requestReload(...(a as [])) }));
vi.mock("@/lib/native/app", () => ({ loadCapacitorApp: () => Promise.reject(new Error("not native")) }));
vi.mock("@/lib/crashShield", () => ({
  readerOpen: () => !!document.querySelector(".nb-reader-surface, .nb-library-reader-stage, [data-pdf-page-count]"),
}));

import { useResumeRecovery } from "../useResumeRecovery";

function setVisibility(state: "hidden" | "visible") {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => state });
  document.dispatchEvent(new Event("visibilitychange"));
}

describe("useResumeRecovery after a long background", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    requestReload.mockClear();
    sessionStorage.clear();
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = "";
    setVisibility("visible");
  });

  it("reloads after more than 10 minutes hidden when no PDF is open", () => {
    const { unmount } = renderHook(() => useResumeRecovery());
    setVisibility("hidden");
    vi.advanceTimersByTime(10 * 60 * 1000 + 1000);
    setVisibility("visible");
    expect(requestReload).toHaveBeenCalledWith(expect.objectContaining({ reason: "stale-background" }));
    unmount();
  });

  it("never reloads an open PDF after more than 10 minutes hidden", () => {
    const stage = document.createElement("div");
    stage.className = "nb-library-reader-stage";
    document.body.appendChild(stage);
    const { unmount } = renderHook(() => useResumeRecovery());
    vi.advanceTimersByTime(5000);
    setVisibility("hidden");
    vi.advanceTimersByTime(10 * 60 * 1000 + 1000);
    setVisibility("visible");
    expect(requestReload).not.toHaveBeenCalledWith(expect.objectContaining({ reason: "stale-background" }));
    unmount();
  });
});
