import type { ChildProcess } from "node:child_process";
import { AsyncLocalStorage } from "node:async_hooks";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { CadBridgeRequest } from "./bridge_contract.js";
export const cadExecutionContext = new AsyncLocalStorage<CadBridgeRequest>();

export async function withCadHttpExecution<T>(request: IncomingMessage, response: ServerResponse, timeoutMs: number, invoke: () => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const close = () => { if (!response.writableFinished) abort(); };
  request.once("aborted", abort); response.once("close", close);
  if (request.aborted || response.destroyed) abort();
  try {
    const execution = cadExecutionRequest({ operation: "probe", sourceRoot: "", artifactRoot: "", signal: controller.signal }, timeoutMs);
    return await cadExecutionContext.run(execution, invoke);
  }
  finally { request.removeListener("aborted", abort); response.removeListener("close", close); }
}

export function waitForCadExecution<T>(work: Promise<T>, request: CadBridgeRequest): Promise<T> {
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let settled = false;
    const cleanup = () => { clearTimeout(timer); request.signal?.removeEventListener("abort", abort); };
    const fail = (error: unknown) => {
      if (settled) return;
      settled = true; cleanup(); reject(error);
    };
    const abort = () => fail(new Error("CAD execution cancelled."));
    const armDeadline = () => {
      try {
        const remaining = cadExecutionRemainingMs(request);
        if (Number.isFinite(remaining)) timer = setTimeout(armDeadline, Math.min(remaining, 2_147_483_647));
      } catch (error) { fail(error); }
    };
    // Always observe the producer, including pre-cancelled callers and late failures.
    work.then((value) => {
      if (settled) return;
      try { cadExecutionRemainingMs(request); } catch (error) { fail(error); return; }
      settled = true; cleanup(); resolve(value);
    }, fail);
    request.signal?.addEventListener("abort", abort, { once: true });
    armDeadline();
  });
}

export function cadExecutionRequest(request: CadBridgeRequest, timeoutMs: number): CadBridgeRequest {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) throw new Error("Invalid CAD execution timeout.");
  if (request.deadlineAt !== undefined && !Number.isFinite(request.deadlineAt)) throw new Error("Invalid CAD execution deadline.");
  const inherited = cadExecutionContext.getStore();
  const signal = request.signal && inherited?.signal && request.signal !== inherited.signal
    ? AbortSignal.any([request.signal, inherited.signal]) : request.signal ?? inherited?.signal;
  const next = { ...request, signal,
    deadlineAt: Math.min(request.deadlineAt ?? Infinity, inherited?.deadlineAt ?? Infinity, Date.now() + timeoutMs) };
  cadExecutionRemainingMs(next);
  return next;
}

export function cadExecutionRemainingMs(request: CadBridgeRequest): number {
  if (request.signal?.aborted) throw new Error("CAD execution cancelled.");
  if (request.deadlineAt !== undefined && !Number.isFinite(request.deadlineAt)) throw new Error("Invalid CAD execution deadline.");
  const remaining = (request.deadlineAt ?? Infinity) - Date.now();
  if (remaining <= 0) throw new Error("CAD execution deadline exceeded.");
  return Math.max(1, Math.ceil(remaining));
}

export function cadProtocolRequest(request: CadBridgeRequest): Omit<CadBridgeRequest, "signal" | "deadlineAt" | "dwgCanonicalCacheRoot"> {
  const { signal: _signal, deadlineAt: _deadline, dwgCanonicalCacheRoot: _cacheRoot, ...protocol } = request;
  return protocol;
}

/** Snapshot negotiation before queueing so caller mutations cannot change native work. */
export function normalizeCadSourceDisplayRequest(request: CadBridgeRequest): CadBridgeRequest {
  const capabilities = request.sourceDisplayCapabilities;
  if (capabilities === undefined) return request;
  if (!Array.isArray(capabilities)) throw new Error("Source display capabilities must be an array.");
  if (capabilities.length > 1) throw new Error("Duplicate or unsupported source display capabilities.");
  const snapshot = [...capabilities];
  if (snapshot.some((name) => name !== "cad-source-explicit-opacity.v1")) {
    throw new Error("Duplicate or unsupported source display capabilities.");
  }
  if (snapshot.length && request.sceneVersion !== "cad-scene.v2") {
    throw new Error("Source display opacity requires explicit cad-scene.v2.");
  }
  return { ...request, sourceDisplayCapabilities: Object.freeze(snapshot) };
}

/** Keep the execution slot occupied until the terminated child actually closes. */
export function watchCadChild(
  child: ChildProcess, request: CadBridgeRequest, timeoutMs: number,
  fail: (error: Error) => void
): { stop: (error: Error) => void; dispose: () => void; stopped: () => boolean } {
  let failure: Error | undefined;
  let escalation: ReturnType<typeof setTimeout> | undefined;
  const stop = (error: Error) => {
    if (failure) return;
    failure = error;
    child.kill();
    escalation = setTimeout(() => child.kill("SIGKILL"), 2_000);
    escalation.unref();
  };
  const abort = () => stop(new Error("CAD execution cancelled."));
  const timer = setTimeout(() => stop(new Error(`CAD bridge timed out after ${timeoutMs} ms.`)),
    Math.min(timeoutMs, Math.max(1, (request.deadlineAt ?? Date.now() + timeoutMs) - Date.now())));
  const close = () => { if (failure) fail(failure); };
  child.once("close", close);
  request.signal?.addEventListener("abort", abort, { once: true });
  if (request.signal?.aborted) abort();
  return {
    stop,
    stopped: () => Boolean(failure),
    dispose: () => {
      clearTimeout(timer);
      if (escalation) clearTimeout(escalation);
      request.signal?.removeEventListener("abort", abort);
      child.removeListener("close", close);
    }
  };
}
