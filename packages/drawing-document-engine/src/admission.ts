import {DrawingDocumentBusyError} from "./memory.js";

/** One native process across all five operations. Waiters contain metadata only. */
export class DrawingDocumentAdmission {
  private active = false;
  private readonly pending: Array<{resolve: () => void; reject: (error: unknown) => void; signal?: AbortSignal; abort: () => void}> = [];
  private async acquire(signal?: AbortSignal): Promise<void> {
    signal?.throwIfAborted();
    if (!this.active) {this.active = true; return;}
    if (this.pending.length >= 8) throw new DrawingDocumentBusyError("The document renderer queue is full; retry after a page completes.");
    return new Promise((resolve, reject) => {
      const entry = {resolve, reject, signal, abort: () => {
        const index = this.pending.indexOf(entry);
        if (index >= 0) this.pending.splice(index, 1);
        signal?.removeEventListener("abort", entry.abort);
        reject(signal?.reason ?? new Error("Document processing was canceled."));
      }};
      this.pending.push(entry);
      signal?.addEventListener("abort", entry.abort, {once: true});
      if (signal?.aborted) entry.abort();
    });
  }
  private release() {
    while (this.pending.length) {
      const next = this.pending.shift()!;
      next.signal?.removeEventListener("abort", next.abort);
      if (next.signal?.aborted) {next.reject(next.signal.reason); continue;}
      next.resolve(); return;
    }
    this.active = false;
  }
  async run<T>(operation: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    await this.acquire(signal);
    try {signal?.throwIfAborted(); return await operation();}
    finally {this.release();}
  }
}
