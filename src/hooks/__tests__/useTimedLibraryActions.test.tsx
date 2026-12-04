import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useTimedLibraryActions } from "../useTimedLibraryActions";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it("hides library actions at exactly 3 seconds, not earlier", () => {
  const { result } = renderHook(() => useTimedLibraryActions());
  act(() => vi.advanceTimersByTime(2999));
  expect(result.current.expanded).toBe(true);
  act(() => vi.advanceTimersByTime(1));
  expect(result.current.expanded).toBe(false);
});

it("reveal and interaction restart the three-second window", () => {
  const { result } = renderHook(() => useTimedLibraryActions());
  act(() => vi.advanceTimersByTime(3000));
  act(() => result.current.reveal());
  expect(result.current.expanded).toBe(true);
  act(() => vi.advanceTimersByTime(2000));
  act(() => result.current.reveal());
  act(() => vi.advanceTimersByTime(2999));
  expect(result.current.expanded).toBe(true);
  act(() => vi.advanceTimersByTime(1));
  expect(result.current.expanded).toBe(false);
});