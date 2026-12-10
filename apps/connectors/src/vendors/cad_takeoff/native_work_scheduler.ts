import {AsyncLocalStorage} from "node:async_hooks";

export function createNativeWorkScheduler(options: {
  activeLimit: number;
  queueLimit: number;
  capacityError: () => Error;
  queueWaitMs?: number;
}) {
  const queue: Array<{start():void}> = [];
  let active = 0;
  const pump = () => {
    while (active < options.activeLimit && queue.length) queue.shift()!.start();
  };

  function run<T>(work: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal, queueWaitMs=options.queueWaitMs): Promise<T> {
    if (signal?.aborted) return Promise.reject(signal.reason);
    if (active >= options.activeLimit && queue.length >= options.queueLimit)
      return Promise.reject(options.capacityError());

    const inRequest = AsyncLocalStorage.snapshot();
    return new Promise<T>((resolve, reject) => {
      const controller = new AbortController();
      let state: "queued" | "active" | "done" = "queued";
      let wait: ReturnType<typeof setTimeout> | undefined;
      const cleanup = () => {
        clearTimeout(wait);
        signal?.removeEventListener("abort", abort);
      };
      const remove = (reason: unknown) => {
        if (state !== "queued") return;
        const index = queue.indexOf(job);
        if (index >= 0) queue.splice(index, 1);
        state = "done";
        cleanup();
        reject(reason);
      };
      const abort = () => {
        if (state === "active") controller.abort(signal!.reason);
        else remove(signal!.reason);
      };
      const job = {
        start() {
          if (state !== "queued") return;
          state = "active";
          clearTimeout(wait);
          active++;
          void(async () => {
            try {
              controller.signal.throwIfAborted();
              const value = await inRequest(work, controller.signal);
              controller.signal.throwIfAborted();
              resolve(value);
            } catch (error) {
              reject(error);
            } finally {
              state = "done";
              cleanup();
              active--;
              pump();
            }
          })();
        }
      };
      signal?.addEventListener("abort", abort, {once:true});
      if (active < options.activeLimit) job.start();
      else {
        queue.push(job);
        if (queueWaitMs !== undefined) {
          wait = setTimeout(() => remove(options.capacityError()), queueWaitMs);
          wait.unref();
        }
      }
    });
  }

  return {run,stats:()=>({active,queued:queue.length})};
}

export class CadNativeComputeBusyError extends Error {
  constructor() { super("Native CAD compute is busy. Retry shortly."); }
}

// The small CAD sidecar can fit one complex native workload. Its existing
// per-route ceilings still apply on hosts with a higher container limit.
const memoryLimit = process.constrainedMemory();
export const cadNativeMemoryConstrained = memoryLimit > 0 && memoryLimit <= 384 * 1024 * 1024;
const cadCompute = cadNativeMemoryConstrained ? createNativeWorkScheduler({
  activeLimit:1,queueLimit:8,queueWaitMs:30_000,capacityError:()=>new CadNativeComputeBusyError()
}) : undefined;

export async function withCadNativeCompute<T>(run: () => Promise<T>, signal?: AbortSignal, queueWaitMs?: number): Promise<T> {
  signal?.throwIfAborted();
  return cadCompute ? cadCompute.run(run, signal, queueWaitMs) : run();
}
