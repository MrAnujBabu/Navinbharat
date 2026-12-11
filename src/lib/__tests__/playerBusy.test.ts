import { afterEach, describe, expect, it, vi } from "vitest";
import { pushPlayerBusy, waitForPlayerIdle } from "../playerBusy";
afterEach(() => vi.useRealTimers());
describe("import playback priority", () => {
  it("does not wait 30 seconds for a mounted PDF document", async () => {
    vi.useFakeTimers(); const release = pushPlayerBusy("document");
    try { const finished = vi.fn(); await waitForPlayerIdle().then(finished); expect(finished).toHaveBeenCalledOnce(); expect(vi.getTimerCount()).toBe(0); }
    finally { release(); }
  });
  it("still waits for media and cancels that wait immediately", async () => {
    vi.useFakeTimers(); const release = pushPlayerBusy(); const controller = new AbortController();
    try { const pending = waitForPlayerIdle(30000, controller.signal); const check = expect(pending).rejects.toMatchObject({ name: "AbortError" }); controller.abort(); await check; expect(vi.getTimerCount()).toBe(0); }
    finally { release(); }
  });
});
