import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useReaderChrome } from "../useReaderChrome";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("reader chrome idle timeout", () => {
  it("hides after exactly three seconds and reveals again on activity", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useReaderChrome(3000));

    expect(result.current.visible).toBe(true);
    act(() => vi.advanceTimersByTime(2999));
    expect(result.current.visible).toBe(true);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.visible).toBe(false);

    act(() => result.current.show());
    expect(result.current.visible).toBe(true);
    act(() => vi.advanceTimersByTime(3000));
    expect(result.current.visible).toBe(false);
  });
});