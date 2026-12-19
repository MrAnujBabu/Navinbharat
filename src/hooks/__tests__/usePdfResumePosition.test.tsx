import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { usePdfResumePosition } from "../usePdfResumePosition";

beforeEach(() => localStorage.clear());
afterEach(cleanup);
describe("course PDF resume", () => {
  it("reads a legacy saved page in the first render, not an effect", () => {
    localStorage.setItem("nb:pdf:lastPage", JSON.stringify({ "l:physics": { page: 18, savedAt: 123 } }));
    const frames: Array<number | undefined> = [];
    renderHook(() => { const value = usePdfResumePosition({ lessonId: "physics" }); frames.push(value.initialPage); return value; });
    expect(frames[0]).toBe(18);
    expect(frames.every((p) => p === 18)).toBe(true);
  });
  it("saves page plus offset synchronously so closing immediately does not lose it", () => {
    const first = renderHook(() => usePdfResumePosition({ lessonId: "physics" }));
    act(() => first.result.current.savePosition({ page: 21, offset: 0.42 }));
    first.unmount();
    const reopened = renderHook(() => usePdfResumePosition({ lessonId: "physics" }));
    expect(reopened.result.current.initialPosition).toEqual({ page: 21, offset: 0.42 });
  });
  it("changes saved position when the document changes, without leaking the old page", () => {
    localStorage.setItem("nb:pdf:lastPage", JSON.stringify({ "l:physics": { page: 18, offset: 0.3, savedAt: 123 } }));
    const hook = renderHook(({ lessonId }) => usePdfResumePosition({ lessonId }), { initialProps: { lessonId: "physics" } });
    hook.rerender({ lessonId: "chemistry" });
    expect(hook.result.current.initialPage).toBeUndefined();
    expect(hook.result.current.initialPosition).toBeNull();
  });
});
