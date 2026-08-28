import type { DataConnectionStreamStatus } from "#shared/data-connection";
import type {
  DataConnectionRedisStreamConsumeResult,
  DataConnectionRedisStreamConsumer
} from "./redis_stream_consumer.js";
import { DataConnectionStreamNotConsumableError } from "./redis_stream_consumer.js";
import type { DataConnectionStreamKernel } from "./stream_kernel.js";

export type DataConnectionStreamWorkerStatus =
  | "stopped"
  | "running"
  | "pausing"
  | "paused"
  | "stopping"
  | "blocked";

export interface DataConnectionStreamWorkerMetrics {
  status: DataConnectionStreamWorkerStatus;
  startedAt?: string;
  stoppedAt?: string;
  lastBatchAt?: string;
  lastSuccessAt?: string;
  lastFailureAt?: string;
  lastError?: string;
  batches: number;
  messagesClaimed: number;
  messagesRead: number;
  messagesCommitted: number;
  messagesAcknowledged: number;
  consecutiveFailures: number;
  totalFailures: number;
}

export interface DataConnectionStreamWorkerOptions {
  consumer: DataConnectionRedisStreamConsumer;
  kernel: DataConnectionStreamKernel;
  organizationId: string;
  spaceId: string;
  projectId: string;
  streamId: string;
  actor: string;
  maximumConsecutiveFailures?: number;
  retryInitialMs?: number;
  retryMaximumMs?: number;
  clock?: () => Date;
  wait?: (milliseconds: number, signal: AbortSignal) => Promise<void>;
}

export interface DataConnectionStreamWorker {
  start(): Promise<void>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  stop(): Promise<void>;
  close(): Promise<void>;
  metrics(): DataConnectionStreamWorkerMetrics;
}

export function createDataConnectionStreamWorker(
  options: DataConnectionStreamWorkerOptions
): DataConnectionStreamWorker {
  const clock = options.clock ?? (() => new Date());
  const wait = options.wait ?? abortableWait;
  const maximumConsecutiveFailures = boundedInteger(
    options.maximumConsecutiveFailures ?? 5,
    1,
    100,
    "maximumConsecutiveFailures"
  );
  const retryInitialMs = boundedInteger(options.retryInitialMs ?? 250, 0, 60_000, "retryInitialMs");
  const retryMaximumMs = boundedInteger(
    options.retryMaximumMs ?? 30_000,
    retryInitialMs,
    300_000,
    "retryMaximumMs"
  );
  for (const [field, value] of [
    ["organizationId", options.organizationId],
    ["spaceId", options.spaceId],
    ["projectId", options.projectId],
    ["streamId", options.streamId],
    ["actor", options.actor]
  ] as const) {
    if (!value.trim()) throw new Error(`${field} is required`);
  }

  let state: DataConnectionStreamWorkerMetrics = {
    status: "stopped",
    batches: 0,
    messagesClaimed: 0,
    messagesRead: 0,
    messagesCommitted: 0,
    messagesAcknowledged: 0,
    consecutiveFailures: 0,
    totalFailures: 0
  };
  let loopController: AbortController | undefined;
  let loopPromise: Promise<void> | undefined;
  let controlQueue = Promise.resolve();

  const setPersistentStatus = (status: DataConnectionStreamStatus) => options.kernel.setStatus({
    organizationId: options.organizationId,
    spaceId: options.spaceId,
    projectId: options.projectId,
    streamId: options.streamId,
    status,
    actor: options.actor
  });

  const runLoop = async (controller: AbortController): Promise<void> => {
    while (!controller.signal.aborted && state.status === "running") {
      try {
        const result = await options.consumer.runOnce(controller.signal);
        recordSuccess(result, clock, state);
      } catch (error) {
        if (controller.signal.aborted || isAbortError(error)) break;
        if (error instanceof DataConnectionStreamNotConsumableError) {
          state = {
            ...state,
            status: error.streamStatus === "configured" ? "stopped" : error.streamStatus,
            stoppedAt: clock().toISOString()
          };
          break;
        }
        const message = error instanceof Error ? error.message : String(error);
        const failureAt = clock().toISOString();
        state = {
          ...state,
          lastFailureAt: failureAt,
          lastError: message,
          consecutiveFailures: state.consecutiveFailures + 1,
          totalFailures: state.totalFailures + 1
        };
        if (state.consecutiveFailures >= maximumConsecutiveFailures) {
          try {
            await setPersistentStatus("blocked");
          } finally {
            state = { ...state, status: "blocked", stoppedAt: clock().toISOString() };
          }
          break;
        }
        const retryMs = Math.min(
          retryMaximumMs,
          retryInitialMs * (2 ** Math.max(0, state.consecutiveFailures - 1))
        );
        try {
          await wait(retryMs, controller.signal);
        } catch (waitError) {
          if (!controller.signal.aborted && !isAbortError(waitError)) throw waitError;
          break;
        }
      }
    }
  };

  const enqueue = <T>(action: () => Promise<T>): Promise<T> => {
    const result = controlQueue.then(action, action);
    controlQueue = result.then(() => undefined, () => undefined);
    return result;
  };

  const start = () => enqueue(async () => {
    if (state.status === "running") return;
    if (state.status === "pausing" || state.status === "stopping") {
      throw new Error(`cannot start Stream worker while ${state.status}`);
    }
    if (state.status === "blocked") {
      throw new Error("blocked Stream worker must be paused or stopped before restart");
    }
    await setPersistentStatus("running");
    loopController = new AbortController();
    state = {
      ...state,
      status: "running",
      startedAt: clock().toISOString(),
      stoppedAt: undefined,
      lastError: undefined,
      consecutiveFailures: 0
    };
    loopPromise = runLoop(loopController);
    void loopPromise.catch(() => {
      // All consumer errors are handled inside the loop. This guard prevents a
      // future control-plane regression from becoming an unhandled rejection.
    });
  });

  const pause = () => enqueue(async () => {
    if (state.status === "paused") return;
    if (state.status !== "running") {
      throw new Error(`cannot pause Stream worker while ${state.status}`);
    }
    state = { ...state, status: "pausing" };
    loopController?.abort(Object.assign(new Error("Stream worker paused"), { name: "AbortError" }));
    await loopPromise;
    await setPersistentStatus("paused");
    state = { ...state, status: "paused", stoppedAt: clock().toISOString() };
  });

  const stop = () => enqueue(async () => {
    if (state.status === "stopped") return;
    const previousStatus = state.status;
    state = { ...state, status: "stopping" };
    loopController?.abort(Object.assign(new Error("Stream worker stopped"), { name: "AbortError" }));
    await loopPromise;
    if (previousStatus === "running" || previousStatus === "paused" || previousStatus === "blocked") {
      await setPersistentStatus("stopped");
    }
    state = { ...state, status: "stopped", stoppedAt: clock().toISOString() };
  });

  return {
    start,
    pause,
    resume: start,
    stop,
    close: async () => {
      await stop();
      await options.consumer.close();
    },
    metrics: () => structuredClone(state)
  };
}

function recordSuccess(
  result: DataConnectionRedisStreamConsumeResult,
  clock: () => Date,
  state: DataConnectionStreamWorkerMetrics
): void {
  const now = clock().toISOString();
  state.batches += 1;
  state.messagesClaimed += result.claimed;
  state.messagesRead += result.read;
  state.messagesCommitted += result.committed;
  state.messagesAcknowledged += result.acknowledged;
  state.consecutiveFailures = 0;
  state.lastBatchAt = now;
  state.lastSuccessAt = now;
  delete state.lastError;
}

function abortableWait(milliseconds: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.reject(abortError(signal));
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, milliseconds);
    const onAbort = () => {
      clearTimeout(timer);
      reject(abortError(signal));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

function abortError(signal: AbortSignal): Error {
  return signal.reason instanceof Error
    ? signal.reason
    : Object.assign(new Error("Stream worker operation was aborted"), { name: "AbortError" });
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === "AbortError";
}

function boundedInteger(value: number, minimum: number, maximum: number, field: string): number {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new Error(`${field} must be an integer between ${minimum} and ${maximum}`);
  }
  return value;
}
