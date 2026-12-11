/** Mounted documents are busy surfaces, but must not stall local imports. */
let count = 0;
let mediaCount = 0;
const listeners = new Set<(busy: boolean) => void>();
function emit() { listeners.forEach((listener) => listener(count > 0)); }
export function pushPlayerBusy(kind: "media" | "document" = "media"): () => void {
  count++;
  if (kind === "media") mediaCount++;
  emit();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    count = Math.max(0, count - 1);
    if (kind === "media") mediaCount = Math.max(0, mediaCount - 1);
    emit();
  };
}
export function isPlayerBusy(): boolean { return count > 0; }
export function onPlayerBusyChange(cb: (busy: boolean) => void): () => void {
  listeners.add(cb);
  return () => { listeners.delete(cb); };
}
/** Only media blocks writes. Abort tears down the waiting timer immediately. */
export function waitForPlayerIdle(timeoutMs = 30_000, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(signal.reason); return; }
    if (!mediaCount) { resolve(); return; }
    const start = Date.now();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const cleanup = () => { if (timer !== undefined) clearTimeout(timer); signal?.removeEventListener("abort", abort); };
    const abort = () => { cleanup(); reject(signal?.reason); };
    signal?.addEventListener("abort", abort, { once: true });
    const tick = () => {
      if (!mediaCount || Date.now() - start >= timeoutMs) { cleanup(); resolve(); return; }
      timer = setTimeout(tick, 200);
    };
    tick();
  });
}
