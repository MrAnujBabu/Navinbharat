/**
 * Paints PDF pages nearest the reader's viewport first, a few at a time.
 *
 * pdf.js draws on the main thread, so starting every mounted page at once
 * made the page under the reader's eyes wait behind pages it had already
 * scrolled past. Jobs queue here and the closest one starts next.
 */
export interface RenderJob {
  /** Paint one page; resolves when finished or cancelled. */
  run: () => Promise<void>;
  /** Distance from the viewport centre right now (smaller paints sooner). */
  distance: () => number;
}

export interface RenderQueue {
  /** Queue a job; the returned function removes it if it has not started. */
  enqueue: (job: RenderJob) => () => void;
  waiting: () => number;
  active: () => number;
}

export function createRenderQueue(maxActive = 2, stallMs = 20_000): RenderQueue {
  const waiting: RenderJob[] = [];
  let active = 0;
  let scheduled = false;

  const distanceOf = (job: RenderJob): number => {
    try {
      const d = job.distance();
      return Number.isFinite(d) ? d : Number.MAX_VALUE;
    } catch {
      return Number.MAX_VALUE;
    }
  };

  const pump = () => {
    scheduled = false;
    while (active < maxActive && waiting.length) {
      let best = 0;
      let bestDistance = Infinity;
      for (let i = 0; i < waiting.length; i += 1) {
        const d = distanceOf(waiting[i] as RenderJob);
        if (d < bestDistance) { bestDistance = d; best = i; }
      }
      const job = waiting.splice(best, 1)[0] as RenderJob;
      active += 1;
      let freed = false;
      const free = () => {
        if (freed) return;
        freed = true;
        active -= 1;
        schedule();
      };
      // A page that never settles must not hold a place forever.
      const timer = setTimeout(free, stallMs);
      Promise.resolve()
        .then(() => job.run())
        .catch(() => { /* the job reports its own failure */ })
        .finally(() => { clearTimeout(timer); free(); });
    }
  };

  // Deferred so every page queued in the same tick is compared before one starts.
  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(pump);
  };

  return {
    enqueue(job) {
      waiting.push(job);
      schedule();
      return () => {
        const i = waiting.indexOf(job);
        if (i >= 0) waiting.splice(i, 1);
      };
    },
    waiting: () => waiting.length,
    active: () => active,
  };
}

/** One queue for the whole app: only one reader paints at a time in practice. */
export const pdfRenderQueue = createRenderQueue();
