/** One shared process-local lease for PDF/OCR. Callers retain only metadata while waiting. */
const waiting: Array<{resolve: () => void; reject: (error: unknown) => void; signal?: AbortSignal; abort: () => void; timer?: ReturnType<typeof setTimeout>}> = [];
let active = false;
export class DrawingHeavyWorkerBusyError extends Error {
  readonly code = "drawing_worker_busy";
  readonly retryable = true;
  readonly retryAfterMs = 30_000;
}
async function acquire(signal?: AbortSignal, queuedTimeoutMs = 45_000): Promise<void> {
  signal?.throwIfAborted();
  if (!active) { active = true; return; }
  if (waiting.length >= 8) throw new DrawingHeavyWorkerBusyError("The drawing worker queue is full; retry after an active page completes.");
  await new Promise<void>((resolve, reject) => {
    const remove = (error: Error) => {
      const index = waiting.indexOf(entry);
      if (index < 0) return;
      waiting.splice(index, 1);
      clearTimeout(entry.timer);
      signal?.removeEventListener("abort", entry.abort);
      reject(error);
    };
    const entry: typeof waiting[number] = {resolve, reject, signal, abort: () => remove(
      signal?.reason instanceof Error ? signal.reason : new Error("Drawing work was canceled."))};
    waiting.push(entry);
    const deadline = Number.isSafeInteger(queuedTimeoutMs) && queuedTimeoutMs > 0 && queuedTimeoutMs <= 45_000 ? queuedTimeoutMs : 45_000;
    entry.timer = setTimeout(() => remove(new DrawingHeavyWorkerBusyError("Drawing work exceeded its bounded queue wait; retry after a page completes.")), deadline);
    signal?.addEventListener("abort", entry.abort, {once: true});
    if (signal?.aborted) entry.abort();
  });
}
function release(): void {
  while (waiting.length) {
    const entry = waiting.shift()!;
    clearTimeout(entry.timer);
    entry.signal?.removeEventListener("abort", entry.abort);
    if (entry.signal?.aborted) { entry.reject(entry.signal.reason); continue; }
    entry.resolve();
    return;
  }
  active = false;
}
/** OCR uses this immediately before its authorized PNG load. The central PDF dispatch can use the same gate without changing the PDF worker. */
export async function withDrawingHeavyWorker<T>(run: () => Promise<T>, signal?: AbortSignal, options: {queuedTimeoutMs?: number} = {}): Promise<T> {
  await acquire(signal, options.queuedTimeoutMs);
  try { signal?.throwIfAborted(); return await run(); }
  finally { release(); }
}
