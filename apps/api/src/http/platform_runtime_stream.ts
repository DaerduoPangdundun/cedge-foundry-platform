import type { ServerResponse } from "node:http";
import { routeErrorBody, routeErrorStatus } from "./route_helpers.js";

export interface PlatformRuntimeStreamHooks<TProgress> {
  signal: AbortSignal;
  progress(event: TProgress): Promise<void>;
}

export async function streamPlatformRuntime<TProgress, TResult>(
  response: ServerResponse,
  execute: (hooks: PlatformRuntimeStreamHooks<TProgress>) => Promise<TResult>,
  options: {
    progressEventId?: (event: TProgress, index: number) => string;
    resultEventId?: (result: TResult) => string;
    serializeError?: (error: unknown) => unknown;
  } = {}
): Promise<void> {
  let closed = false;
  let progressIndex = 0;
  const abortController = new AbortController();
  const close = () => {
    closed = true;
    abortController.abort();
  };
  response.on("close", close);
  response.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    "Connection": "keep-alive",
    "X-Accel-Buffering": "no"
  });

  const writeEvent = (event: string, data: unknown, id?: string): void => {
    if (closed || response.destroyed) return;
    if (id) response.write(`id: ${id}\n`);
    response.write(`event: ${event}\n`);
    response.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  try {
    const result = await execute({
      signal: abortController.signal,
      progress: async (event) => {
        progressIndex += 1;
        writeEvent("progress", event, options.progressEventId?.(event, progressIndex) ?? `progress-${progressIndex}`);
      }
    });
    writeEvent("result", result, options.resultEventId?.(result) ?? "result-completed");
  } catch (error) {
    writeEvent("error", options.serializeError?.(error) ?? {
      status: routeErrorStatus(error),
      ...routeErrorBody(error)
    });
  } finally {
    response.off("close", close);
    if (!response.destroyed) response.end();
  }
}
