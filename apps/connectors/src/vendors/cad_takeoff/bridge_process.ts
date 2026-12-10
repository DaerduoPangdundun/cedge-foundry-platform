import { spawn } from "node:child_process";
import type { CadBridgeDispatch, CadBridgeRequest, CadBridgeResponse } from "./bridge_contract.js";
import { cadExecutionContext, cadExecutionRemainingMs, cadExecutionRequest, cadProtocolRequest, normalizeCadSourceDisplayRequest, watchCadChild } from "./bridge_execution.js";

export interface CadNativeRuntimeProcessOptions {
  executablePath: string;
  args?: string[];
  timeoutMs: number;
  maxOutputBytes?: number;
  maxConcurrentProcesses?: number;
  maxQueuedRequests?: number;
}

/** Generic JSON-over-stdin subprocess contract. It has no interpreter policy. */
export interface CadJsonProcessDispatchOptions {
  command: string;
  args: string[];
  timeoutMs: number;
  maxOutputBytes?: number;
  maxConcurrentProcesses?: number;
  maxQueuedRequests?: number;
  environment?: NodeJS.ProcessEnv;
}

// Accommodate a 10 MB encoded CAD scene plus its JSON envelope.
const DEFAULT_MAX_OUTPUT_BYTES = 12 * 1024 * 1024;
// Internal bundles combine several bounded table previews before the service
// projects a single HTTP response. Keep their aggregate budget separate.
const DEFAULT_MAX_BUNDLE_OUTPUT_BYTES = 32 * 1024 * 1024;
const DEFAULT_MAX_CONCURRENT_PROCESSES = 3;
const TRANSIENT_SPAWN_ERROR_CODES = new Set(["EAGAIN", "EMFILE", "ENFILE", "EPIPE"]);
const BRIDGE_RETRY_DELAY_MS = 250;

export function createCadNativeRuntimeProcessDispatch(
  options: CadNativeRuntimeProcessOptions
): CadBridgeDispatch {
  return createCadJsonProcessDispatch({
    command: options.executablePath,
    args: [...(options.args ?? []), "--json-rpc"],
    timeoutMs: options.timeoutMs,
    maxOutputBytes: options.maxOutputBytes,
    maxConcurrentProcesses: options.maxConcurrentProcesses,
    maxQueuedRequests: options.maxQueuedRequests,
    environment: process.env
  });
}

export function createCadJsonProcessDispatch(options: CadJsonProcessDispatchOptions): CadBridgeDispatch {
  const timeoutMs = Math.max(1_000, Math.floor(options.timeoutMs));
  const limit = Math.max(1, Math.floor(options.maxConcurrentProcesses ?? DEFAULT_MAX_CONCURRENT_PROCESSES));
  const invoke = async (request: CadBridgeRequest): Promise<CadBridgeResponse> => {
    const maxOutputBytes = Math.max(1024, Math.floor(options.maxOutputBytes
      ?? (request.operation === "preview_bundle" ? DEFAULT_MAX_BUNDLE_OUTPUT_BYTES : DEFAULT_MAX_OUTPUT_BYTES)));
    try {
      return await invokeJsonProcess(options, request, timeoutMs, maxOutputBytes);
    } catch (error) {
      if (!TRANSIENT_SPAWN_ERROR_CODES.has((error as NodeJS.ErrnoException)?.code ?? "")) throw error;
      cadExecutionRemainingMs(request);
      await new Promise((resolveRetry) => setTimeout(resolveRetry, Math.min(BRIDGE_RETRY_DELAY_MS, cadExecutionRemainingMs(request))));
      cadExecutionRemainingMs(request);
      return await invokeJsonProcess(options, request, timeoutMs, maxOutputBytes);
    }
  };
  const dispatch = createLimitedDispatch(limit, invoke, { timeoutMs, maxQueuedRequests: options.maxQueuedRequests });
  return async (request) => dispatch(normalizeCadSourceDisplayRequest(request));
}

interface PendingInvocation {
  request: CadBridgeRequest;
  resolve: (response: CadBridgeResponse) => void;
  reject: (error: Error) => void;
  cleanup: () => void;
}

export function createLimitedDispatch(
  limit: number,
  invoke: (request: CadBridgeRequest) => Promise<CadBridgeResponse>,
  options: { timeoutMs?: number; maxQueuedRequests?: number } = {}
): CadBridgeDispatch {
  if (!Number.isInteger(limit) || limit < 1) throw new Error("Invalid CAD concurrency limit.");
  const maxQueued = options.maxQueuedRequests ?? 32;
  if (!Number.isInteger(maxQueued) || maxQueued < 0) throw new Error("Invalid CAD queue limit.");
  const queue: PendingInvocation[] = [];
  let active = 0;
  const pump = () => {
    while (active < limit && queue.length > 0) {
      const pending = queue.shift();
      if (!pending) break;
      pending.cleanup();
      try { cadExecutionRemainingMs(pending.request); } catch (error) { pending.reject(error as Error); continue; }
      active += 1;
      Promise.resolve().then(() => cadExecutionContext.run(pending.request, () => invoke(pending.request))).finally(() => {
        active -= 1;
        pump();
      }).then(pending.resolve, pending.reject);
    }
  };
  return (request) => new Promise((resolve, reject) => {
    try { request = cadExecutionRequest(request, options.timeoutMs ?? 120_000); } catch (error) { reject(error); return; }
    if (active >= limit && queue.length >= maxQueued) { reject(new Error("CAD execution queue is full; retry later.")); return; }
    let timer: ReturnType<typeof setTimeout>;
    const cancel = () => {
      const index = queue.indexOf(pending);
      if (index < 0) return;
      queue.splice(index, 1); pending.cleanup();
      reject(new Error(request.signal?.aborted ? "CAD execution cancelled while queued." : "CAD execution deadline exceeded while queued."));
    };
    const pending: PendingInvocation = { request, resolve, reject, cleanup: () => {
      clearTimeout(timer); request.signal?.removeEventListener("abort", cancel);
    } };
    timer = setTimeout(cancel, cadExecutionRemainingMs(request));
    request.signal?.addEventListener("abort", cancel, { once: true });
    queue.push(pending);
    pump();
  });
}

function invokeJsonProcess(
  options: CadJsonProcessDispatchOptions,
  request: CadBridgeRequest,
  timeoutMs: number,
  maxOutputBytes: number
): Promise<CadBridgeResponse> {
  return new Promise((resolve, reject) => {
    cadExecutionRemainingMs(request);
    const child = spawn(options.command, options.args, {
      stdio: ["pipe", "pipe", "pipe"], windowsHide: true, env: options.environment
    });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let bytes = 0;
    let settled = false;
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      execution.dispose();
      callback();
    };
    const collect = (target: Buffer[], chunk: Buffer | string) => {
      if (settled || execution.stopped()) return;
      const buffer = Buffer.from(chunk);
      bytes += buffer.length;
      if (bytes > maxOutputBytes) {
        execution.stop(new Error(`CAD bridge output exceeded ${maxOutputBytes} bytes.`));
        return;
      }
      target.push(buffer);
    };
    const execution = watchCadChild(child, request, timeoutMs, (error) => finish(() => reject(error)));
    child.stdout.on("data", (chunk) => collect(stdout, chunk));
    child.stderr.on("data", (chunk) => collect(stderr, chunk));
    child.stdin.once("error", () => undefined);
    child.once("error", (error) => finish(() => reject(error)));
    child.once("close", (code) => finish(() => {
      const output = Buffer.concat(stdout).toString("utf8").trim();
      const errorOutput = Buffer.concat(stderr).toString("utf8").trim();
      if (code !== 0) {
        reject(new Error(errorOutput || `CAD bridge exited with code ${code}.`));
        return;
      }
      try {
        const response = JSON.parse(output) as CadBridgeResponse;
        if (!response || typeof response !== "object" || typeof response.ok !== "boolean") {
          reject(new Error("CAD bridge returned an invalid response."));
          return;
        }
        resolve(response);
      } catch (error) {
        reject(new Error(errorOutput || `CAD bridge did not return valid JSON: ${String(error)}`));
      }
    }));
    child.stdin.end(JSON.stringify(cadProtocolRequest(request)));
  });
}
