import { act, renderHook, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ capturedSignal: null as AbortSignal | null }));
const notices = vi.hoisted(() => ({ loading: vi.fn(), success: vi.fn(), info: vi.fn(), error: vi.fn(), dismiss: vi.fn() }));
vi.mock("sonner", () => ({ toast: notices }));
vi.mock("@/services/personalLibrary", () => ({ addFilesToFolder: vi.fn(async (_id, _files, _source, _progress, signal: AbortSignal) => {
  state.capturedSignal = signal;
  await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));
  return { added: [], skipped: [], failed: [], cancelled: ["book.pdf"] };
}) }));
import { useSelectedLibraryImport } from "../useSelectedLibraryImport";
afterEach(() => { cleanup(); vi.clearAllMocks(); });
describe("single import notification", () => {
  it("Cancel aborts the actual writer and final state reuses the same notification", async () => {
    const { result } = renderHook(useSelectedLibraryImport);
    let pending: ReturnType<typeof result.current.runImport> | undefined;
    act(() => { pending = result.current.runImport("folder", [new File(["pdf"], "book.pdf")]); });
    const notice = notices.loading.mock.calls[0]?.[1];
    if (!notice?.cancel?.onClick) throw new Error("Missing Cancel action");
    const event = { preventDefault: vi.fn() };
    await act(async () => { notice.cancel.onClick(event); await pending; });
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(state.capturedSignal?.aborted).toBe(true);
    expect(result.current.importing).toBe(false);
    expect(notices.info.mock.calls[0]?.[1]?.id).toBe(notice.id);
    const ids = notices.loading.mock.calls.map((call) => call[1]?.id);
    expect(new Set(ids)).toEqual(new Set([notice.id]));
    expect(notices.success).not.toHaveBeenCalled();
  });
});
