import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi, afterEach } from "vitest";
import { useCourseDrillHistory } from "../hooks/useCourseDrillHistory";
import { myCourseReturnUrl } from "../lib/courseReaderNavigation";

afterEach(() => vi.restoreAllMocks());

describe("course PDF Back", () => {
  it("returns to Physics rather than the Amar Batch root", () => {
    expect(myCourseReturnUrl("34", "physics", "", "other")).toBe("/my-courses/34?chapter=physics");
  });
  it("uses the lesson chapter when a deep link omitted its chapter", () => {
    expect(myCourseReturnUrl("34", null, null, "physics")).toBe("/my-courses/34?chapter=physics");
  });
  it("retains the drill-down ancestors", () => {
    expect(myCourseReturnUrl("34", "motion", "physics,mechanics")).toBe("/my-courses/34?chapter=motion&path=physics%2Cmechanics");
  });
  it("does not call Back when leaving the chapter for its PDF", () => {
    history.replaceState({ routerIndex: 3 }, "", "/my-courses/34?chapter=physics");
    const back = vi.spyOn(history, "back");
    const { unmount } = renderHook(() => useCourseDrillHistory(true, () => true));
    expect(history.state).toEqual({ routerIndex: 3, overlay: "course-drill" });
    history.pushState({ routerIndex: 4 }, "", "/classes/34/lessons?lessonId=test");
    unmount();
    expect(back).not.toHaveBeenCalled();
    expect(location.pathname).toBe("/classes/34/lessons");
    expect(history.state.routerIndex).toBe(4);
  });
  it("closes one drill level on a real Back, but not when a nested overlay closes", () => {
    history.replaceState({}, "", "/my-courses/34");
    const close = vi.fn(() => true);
    const { unmount } = renderHook(() => useCourseDrillHistory(true, close));
    act(() => window.dispatchEvent(new PopStateEvent("popstate")));
    expect(close).not.toHaveBeenCalled();
    history.replaceState({}, "", "/my-courses/34");
    act(() => window.dispatchEvent(new PopStateEvent("popstate")));
    expect(close).toHaveBeenCalledOnce();
    unmount();
  });
  it("removes only its own marker on unmount without changing URL", () => {
    history.replaceState({ routerIndex: 3 }, "", "/my-courses/34?chapter=physics");
    const back = vi.spyOn(history, "back");
    const { unmount } = renderHook(() => useCourseDrillHistory(true, () => true));
    unmount();
    expect(back).not.toHaveBeenCalled();
    expect(location.search).toBe("?chapter=physics");
    expect(history.state).toEqual({ routerIndex: 3 });
  });
});
