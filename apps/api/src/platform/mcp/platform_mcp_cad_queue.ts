const maxPending = 32;
const waitTimeoutMs = 30_000;

type Waiter = {admit: () => void};

export class McpCadQueueBusyError extends Error {}

function createRequestQueue(maxActive: number) {
  const waiting: Waiter[] = [];
  let active = 0;

  async function acquire(signal?: AbortSignal) {
    signal?.throwIfAborted();
    if (active < maxActive) {
      active++;
      return;
    }
    if (waiting.length >= maxPending) throw new McpCadQueueBusyError("The CAD MCP queue is full. Try again shortly.");
    await new Promise<void>((resolve, reject) => {
      const detach = () => {
        clearTimeout(timer);
        signal?.removeEventListener("abort", abort);
      };
      const remove = (error: unknown) => {
        const index = waiting.indexOf(entry);
        if (index < 0) return;
        waiting.splice(index, 1);
        detach();
        reject(error);
      };
      const abort = () => remove(signal?.reason);
      const entry = {admit: () => { detach(); resolve(); }};
      const timer = setTimeout(() => remove(new McpCadQueueBusyError("The CAD MCP queue wait expired. Try again shortly.")), waitTimeoutMs);
      waiting.push(entry);
      signal?.addEventListener("abort", abort, {once: true});
    });
  }

  return async function runQueued<T>(run: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    await acquire(signal);
    try {
      signal?.throwIfAborted();
      return await run();
    } finally {
      const next = waiting.shift();
      if (next) next.admit();
      else active--;
    }
  };
}

export const withMcpCadQueue = createRequestQueue(3);
export const withMcpCadStatusQueue = createRequestQueue(2);
export const withMcpCadDrawingPreviewQueue = createRequestQueue(1);
export const withMcpStepViewportQueue = createRequestQueue(2);
export const withMcpStepPreviewImageQueue = createRequestQueue(1);
