import { spawn } from "node:child_process";
import type {
  CodeBuildExecuteRequest,
  CodeBuildExecutionResponse,
  CodeBuildRecord
} from "#shared/code";
import { createPlatformBlobStore } from "../../core/persistence/platform_blob_store.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import { readVerifiedCodeBuildBundle } from "./code_build_artifact.js";
import {
  CODE_AREA,
  FoundryCodeError,
  codePersistenceNamespace,
  normalizeRepoPath
} from "../core/foundry_code_model.js";
import { requireCodePersistence } from "../repositories/foundry_code_storage.js";
import {
  executeCodeBuildBundleInContainer,
  type CodeBuildFunctionRuntimeOptions
} from "../runtime/code_build_container_runtime.js";

const DEFAULT_TIMEOUT_MS = 5_000;
const MIN_TIMEOUT_MS = 100;
const MAX_TIMEOUT_MS = 30_000;
const MAX_FUNCTION_TIMEOUT_MS = 86_400_000;
const MAX_WORKER_STARTUP_RESERVE_MS = 250;
const MAX_INPUT_BYTES = 1024 * 1024;
const MAX_OUTPUT_BYTES = 4 * 1024 * 1024;
const PYTHON_COMMAND = process.env.FOUNDRY_PYTHON_COMMAND?.trim() || "python";

interface WorkerResult {
  output?: unknown;
  stagedEdits?: unknown[];
  binaryUploads?: unknown[];
  error?: string;
  logs: string[];
  streamed?: boolean;
  streamChunkCount?: number;
}

export function classifyFunctionExecutionFailure(
  error: string
): NonNullable<CodeBuildExecutionResponse["failureType"]> {
  const normalized = error.toLowerCase();
  if (
    normalized.includes("script execution timed out")
    || normalized.includes("cpu timeout")
    || normalized.includes("cpu time limit")
  ) return "cpu_timeout";
  if (
    normalized.includes("execution exceeded")
    || normalized.includes("wall timeout")
    || normalized.includes("configured timeout")
  ) return "wall_timeout";
  if (
    normalized.includes("heap out of memory")
    || normalized.includes("out of memory")
    || normalized.includes("cannot allocate memory")
    || normalized.includes("enomem")
  ) return "out_of_memory";
  return "runtime";
}

function workerReportedCpuTimeout(
  stdout: string,
  stderr: string,
  ...results: Array<WorkerResult | undefined>
): string | undefined {
  const candidates = [
    ...results.map((result) => result?.error),
    stderr.trim() || undefined
  ];
  if (stdout.trim()) {
    try {
      const parsed = JSON.parse(stdout) as { error?: unknown };
      if (typeof parsed.error === "string") candidates.push(parsed.error);
    } catch {
      // Streaming and brokered workers are represented by the parsed results above.
    }
  }
  return candidates.find((candidate): candidate is string => (
    typeof candidate === "string"
    && classifyFunctionExecutionFailure(candidate) === "cpu_timeout"
  ));
}

function renderWorkerConsoleLogs(
  logs: Array<{ level?: string; message?: string; timestamp?: string }> | undefined
): string[] {
  if (!Array.isArray(logs)) return [];
  return logs.flatMap((log) => {
    if (typeof log.message !== "string") return [];
    const timestamp = typeof log.timestamp === "string" ? log.timestamp : new Date().toISOString();
    const level = typeof log.level === "string" ? log.level.toUpperCase() : "LOG";
    return [`${timestamp} ${level} ${log.message}`];
  });
}

export interface CodeBuildExecutionOptions {
  expectedArtifactSha256?: string;
  functionRuntime?: CodeBuildFunctionRuntimeOptions;
  signal?: AbortSignal;
  onStreamChunk?: (value: unknown, index: number) => void | Promise<void>;
  webhookCaller?: (webhookId: string, input: Record<string, unknown>) => Promise<unknown>;
  sourceHttpCaller?: (
    sourceId: string,
    request: {
      url: string;
      method?: string;
      headers?: Record<string, string>;
      body?: unknown;
    }
  ) => Promise<{
    status: number;
    statusText?: string;
    headers?: Record<string, string>;
    body?: unknown;
    text?: string;
  }>;
  modelCaller?: (
    modelId: string,
    operation: "chat.completions.create" | "embeddings.create",
    request: Record<string, unknown>
  ) => Promise<unknown>;
  objectAggregateCaller?: (
    objectTypeId: string,
    aggregation: Record<string, unknown>
  ) => Promise<unknown>;
  queryCaller?: (
    rid: string,
    version: string,
    input: Record<string, unknown>
  ) => Promise<unknown>;
  binaryResources?: Array<{
    id: string;
    kind: "attachment" | "media";
    fileName: string;
    contentType: string;
    dataBase64: string;
    metadata?: Record<string, unknown>;
  }>;
}

function boundedTimeout(value: number | undefined, maximum = MAX_TIMEOUT_MS): number {
  if (value === undefined) return DEFAULT_TIMEOUT_MS;
  if (!Number.isInteger(value) || value < MIN_TIMEOUT_MS || value > maximum) {
    throw new FoundryCodeError(`timeoutMs must be between ${MIN_TIMEOUT_MS} and ${maximum}`, 400);
  }
  return value;
}

export function codeBuildCpuTimeoutForWallTimeout(timeoutMs: number): number {
  const startupReserveMs = Math.min(
    MAX_WORKER_STARTUP_RESERVE_MS,
    Math.floor(timeoutMs / 2)
  );
  return Math.max(50, timeoutMs - startupReserveMs);
}

function restrictedEnvironment(): NodeJS.ProcessEnv {
  const keys = ["PATH", "Path", "SystemRoot", "WINDIR", "TEMP", "TMP"];
  return Object.fromEntries(keys.flatMap((key) => process.env[key] ? [[key, process.env[key]]] : []));
}

function runChild(
  command: string,
  args: string[],
  payload: string,
  timeoutMs: number,
  signal?: AbortSignal,
  streaming = false,
  onStreamChunk?: (value: unknown, index: number) => void | Promise<void>,
  webhookCaller?: (webhookId: string, input: Record<string, unknown>) => Promise<unknown>,
  sourceHttpCaller?: CodeBuildExecutionOptions["sourceHttpCaller"],
  modelCaller?: CodeBuildExecutionOptions["modelCaller"],
  objectAggregateCaller?: CodeBuildExecutionOptions["objectAggregateCaller"],
  queryCaller?: CodeBuildExecutionOptions["queryCaller"]
): Promise<WorkerResult> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      env: restrictedEnvironment(),
      shell: false,
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"]
    });
    let stdout = "";
    let stdoutBytes = 0;
    let streamBuffer = "";
    const streamChunks: unknown[] = [];
    let streamResult: WorkerResult | undefined;
    let brokerResult: WorkerResult | undefined;
    let streamConsumption = Promise.resolve();
    let stderr = "";
    let settled = false;
    let wallTimedOut = false;
    let terminationFallback: ReturnType<typeof setTimeout> | undefined;
    const wallTimeoutResult = (): WorkerResult => ({
      error: `Execution exceeded ${timeoutMs} ms.`,
      logs: ["Worker terminated at the configured timeout."]
    });
    const finish = (result: WorkerResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (terminationFallback) clearTimeout(terminationFallback);
      signal?.removeEventListener("abort", abort);
      resolve(result);
    };
    const abort = () => {
      child.kill();
      finish({ error: "Execution was cancelled.", logs: ["Worker terminated after cancellation."] });
    };
    const timer = setTimeout(() => {
      wallTimedOut = true;
      child.kill();
      terminationFallback = setTimeout(() => finish(wallTimeoutResult()), 1_000);
    }, timeoutMs);
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) {
      abort();
      return;
    }
    child.stdout.on("data", (chunk) => {
      const text = String(chunk);
      stdoutBytes += Buffer.byteLength(text);
      if (stdoutBytes > MAX_OUTPUT_BYTES) {
        child.kill();
        finish({ error: "Execution output exceeded the permitted size.", logs: ["Worker terminated at the output limit."] });
        return;
      }
      if (!streaming) {
        if (webhookCaller || sourceHttpCaller || modelCaller || objectAggregateCaller || queryCaller) {
          streamBuffer += text;
          streamConsumption = streamConsumption.then(async () => {
            let newline = streamBuffer.indexOf("\n");
            while (newline >= 0) {
              const line = streamBuffer.slice(0, newline);
              streamBuffer = streamBuffer.slice(newline + 1);
              if (line.trim()) {
                const event = JSON.parse(line) as {
                  type?: string;
                  id?: number;
                  webhookId?: string;
                  sourceId?: string;
                  modelId?: string;
                  operation?: "chat.completions.create" | "embeddings.create";
                  modelRequest?: Record<string, unknown>;
                  objectTypeId?: string;
                  aggregation?: Record<string, unknown>;
                  queryRid?: string;
                  queryVersion?: string;
                  request?: {
                    url: string;
                    method?: string;
                    headers?: Record<string, string>;
                    body?: unknown;
                  };
                  input?: Record<string, unknown>;
                  ok?: boolean;
                  output?: unknown;
                  stagedEdits?: unknown[];
                  binaryUploads?: unknown[];
                  logs?: Array<{ level?: string; message?: string; timestamp?: string }>;
                  error?: string;
                };
                if (
                  event.type === "webhook"
                  && Number.isInteger(event.id)
                  && typeof event.webhookId === "string"
                  && event.input
                ) {
                  try {
                    const result = await webhookCaller!(event.webhookId, event.input);
                    child.stdin.write(JSON.stringify({ type: "webhookResult", id: event.id, result }) + "\n");
                  } catch (error) {
                    child.stdin.write(JSON.stringify({
                      type: "webhookResult",
                      id: event.id,
                      result: {
                        type: "err",
                        error: {
                          name: "WebhookExecutionFailedToStart",
                          message: error instanceof Error ? error.message : String(error)
                        }
                      }
                    }) + "\n");
                  }
                } else if (
                  event.type === "sourceHttp"
                  && Number.isInteger(event.id)
                  && typeof event.sourceId === "string"
                  && event.request
                  && typeof event.request.url === "string"
                  && sourceHttpCaller
                ) {
                  try {
                    const result = await sourceHttpCaller(event.sourceId, event.request);
                    child.stdin.write(JSON.stringify({ type: "sourceHttpResult", id: event.id, result }) + "\n");
                  } catch (error) {
                    child.stdin.write(JSON.stringify({
                      type: "sourceHttpResult",
                      id: event.id,
                      error: error instanceof Error ? error.message : String(error)
                    }) + "\n");
                  }
                } else if (
                  event.type === "objectAggregate"
                  && Number.isInteger(event.id)
                  && typeof event.objectTypeId === "string"
                  && event.aggregation
                  && objectAggregateCaller
                ) {
                  try {
                    const result = await objectAggregateCaller(event.objectTypeId, event.aggregation);
                    child.stdin.write(JSON.stringify({ type: "objectAggregateResult", id: event.id, result }) + "\n");
                  } catch (error) {
                    child.stdin.write(JSON.stringify({
                      type: "objectAggregateResult",
                      id: event.id,
                      error: error instanceof Error ? error.message : String(error)
                    }) + "\n");
                  }
                } else if (
                  event.type === "query"
                  && Number.isInteger(event.id)
                  && typeof event.queryRid === "string"
                  && typeof event.queryVersion === "string"
                  && event.input
                  && queryCaller
                ) {
                  try {
                    const result = await queryCaller(event.queryRid, event.queryVersion, event.input);
                    child.stdin.write(JSON.stringify({ type: "queryResult", id: event.id, result }) + "\n");
                  } catch (error) {
                    child.stdin.write(JSON.stringify({
                      type: "queryResult",
                      id: event.id,
                      error: error instanceof Error ? error.message : String(error)
                    }) + "\n");
                  }
                } else if (
                  event.type === "model"
                  && Number.isInteger(event.id)
                  && typeof event.modelId === "string"
                  && (event.operation === "chat.completions.create" || event.operation === "embeddings.create")
                  && event.modelRequest
                  && modelCaller
                ) {
                  try {
                    const result = await modelCaller(event.modelId, event.operation, event.modelRequest);
                    child.stdin.write(JSON.stringify({ type: "modelResult", id: event.id, result }) + "\n");
                  } catch (error) {
                    child.stdin.write(JSON.stringify({
                      type: "modelResult",
                      id: event.id,
                      error: error instanceof Error ? error.message : String(error)
                    }) + "\n");
                  }
                } else if (typeof event.ok === "boolean") {
                  brokerResult = event.ok
                    ? {
                        output: event.output,
                        ...(Array.isArray(event.stagedEdits) ? { stagedEdits: event.stagedEdits } : {}),
                        ...(Array.isArray(event.binaryUploads) ? { binaryUploads: event.binaryUploads } : {}),
                        logs: [
                          ...renderWorkerConsoleLogs(event.logs),
                          "Worker completed in an isolated child process."
                        ]
                    }
                    : { error: event.error || "Worker execution failed.", logs: [] };
                  child.stdin.end();
                } else {
                  throw new Error("Worker returned an invalid webhook broker event.");
                }
              }
              newline = streamBuffer.indexOf("\n");
            }
          }).catch((error) => {
            child.kill();
            finish({ error: error instanceof Error ? error.message : String(error), logs: [] });
          });
          return;
        }
        stdout += text;
        return;
      }
      child.stdout.pause();
      streamBuffer += text;
      streamConsumption = streamConsumption
        .then(async () => {
          let newline = streamBuffer.indexOf("\n");
          while (newline >= 0) {
            const line = streamBuffer.slice(0, newline);
            streamBuffer = streamBuffer.slice(newline + 1);
            if (line.trim()) {
              const event = JSON.parse(line) as {
                type?: unknown;
                index?: unknown;
                value?: unknown;
                ok?: unknown;
                error?: unknown;
              };
              if (event.type === "chunk" && Number.isInteger(event.index)) {
                const index = event.index as number;
                if (index !== streamChunks.length) throw new Error("Worker returned an invalid stream sequence.");
                streamChunks.push(event.value);
                await onStreamChunk?.(event.value, index);
              } else if (event.type === "result" && typeof event.ok === "boolean") {
                streamResult = event.ok
                  ? {
                      output: streamChunks,
                      logs: ["Worker completed in an isolated child process."],
                      streamed: true,
                      streamChunkCount: streamChunks.length
                    }
                  : {
                      error: typeof event.error === "string" ? event.error : "Worker execution failed.",
                      logs: [],
                      streamed: true,
                      streamChunkCount: streamChunks.length
                    };
              } else {
                throw new Error("Worker returned an invalid stream event.");
              }
            }
            newline = streamBuffer.indexOf("\n");
          }
        })
        .catch((error) => {
          child.kill();
          finish({ error: error instanceof Error ? error.message : String(error), logs: [] });
        })
        .finally(() => child.stdout.resume());
    });
    child.stderr.on("data", (chunk) => {
      if (Buffer.byteLength(stderr) <= MAX_OUTPUT_BYTES) stderr += String(chunk);
    });
    child.on("error", (error) => finish({ error: `Worker could not start: ${error.message}`, logs: [] }));
    child.on("close", async (code) => {
      if (settled) return;
      if (wallTimedOut) {
        const cpuTimeout = workerReportedCpuTimeout(stdout, stderr, streamResult, brokerResult);
        finish(cpuTimeout ? { error: cpuTimeout, logs: [] } : wallTimeoutResult());
        return;
      }
      await streamConsumption;
      if (settled) return;
      if (code !== 0) {
        finish({ error: stderr.trim() || `Worker exited with code ${code}.`, logs: [] });
        return;
      }
      if (streaming) {
        if (streamBuffer.trim()) {
          finish({ error: "Worker returned a truncated stream response.", logs: [] });
          return;
        }
        finish(streamResult ?? { error: "Worker returned no stream completion event.", logs: [] });
        return;
      }
      if (webhookCaller || sourceHttpCaller || modelCaller || objectAggregateCaller || queryCaller) {
        if (streamBuffer.trim()) {
          finish({ error: "Worker returned a truncated webhook broker response.", logs: [] });
          return;
        }
        finish(brokerResult ?? { error: "Worker returned no completion event.", logs: [] });
        return;
      }
      try {
        const parsed = JSON.parse(stdout) as {
          ok: boolean;
          output?: unknown;
          stagedEdits?: unknown[];
          binaryUploads?: unknown[];
          logs?: Array<{ level?: string; message?: string; timestamp?: string }>;
          error?: string;
        };
        finish(parsed.ok
          ? {
              output: parsed.output,
              ...(Array.isArray(parsed.stagedEdits) ? { stagedEdits: parsed.stagedEdits } : {}),
              ...(Array.isArray(parsed.binaryUploads) ? { binaryUploads: parsed.binaryUploads } : {}),
              logs: [
                ...renderWorkerConsoleLogs(parsed.logs),
                "Worker completed in an isolated child process."
              ]
            }
          : { error: parsed.error || "Worker execution failed.", logs: [] });
      } catch {
        finish({ error: "Worker returned an invalid response.", logs: [] });
      }
    });
    if (webhookCaller || sourceHttpCaller || modelCaller || objectAggregateCaller || queryCaller) {
      child.stdin.write(payload + "\n");
    }
    else child.stdin.end(payload);
  });
}

export const NODE_WORKER_PROGRAM = String.raw`
const vm = require("node:vm");
const { once } = require("node:events");
const { randomUUID } = require("node:crypto");
const readline = require("node:readline");
const inputLines = readline.createInterface({ input: process.stdin });
const webhookPending = new Map();
const sourceHttpPending = new Map();
const modelPending = new Map();
const objectAggregatePending = new Map();
const queryPending = new Map();
let started = false;
inputLines.on("line", async raw => {
  if (started) {
    try {
      const event = JSON.parse(raw);
      if (event.type === "webhookResult" && webhookPending.has(event.id)) {
        webhookPending.get(event.id)(event.result);
        webhookPending.delete(event.id);
      } else if (event.type === "sourceHttpResult" && sourceHttpPending.has(event.id)) {
        const pending = sourceHttpPending.get(event.id);
        sourceHttpPending.delete(event.id);
        if (event.error) pending.reject(new Error(event.error));
        else pending.resolve(event.result);
      } else if (event.type === "modelResult" && modelPending.has(event.id)) {
        const pending = modelPending.get(event.id);
        modelPending.delete(event.id);
        if (event.error) pending.reject(new Error(event.error));
        else pending.resolve(event.result);
      } else if (event.type === "objectAggregateResult" && objectAggregatePending.has(event.id)) {
        const pending = objectAggregatePending.get(event.id);
        objectAggregatePending.delete(event.id);
        if (event.error) pending.reject(new Error(event.error));
        else pending.resolve(event.result);
      } else if (event.type === "queryResult" && queryPending.has(event.id)) {
        const pending = queryPending.get(event.id);
        queryPending.delete(event.id);
        if (event.error) pending.reject(new Error(event.error));
        else pending.resolve(event.result);
      }
    } catch {}
    return;
  }
  started = true;
  let streaming = false;
  const consoleLogs = [];
  const captureConsole = (level, values) => consoleLogs.push({
    level,
    message: values.map(value => typeof value === "string" ? value : JSON.stringify(value)).join(" "),
    timestamp: new Date().toISOString()
  });
  try {
    const payload = JSON.parse(raw);
    streaming = payload.streaming === true;
    const module = { exports: {} };
    class UserFacingError extends Error {
      constructor(message) {
        if (typeof message !== "string" || !message.trim()) throw new Error("UserFacingError message cannot be empty");
        super(message.trim());
        this.name = "UserFacingError";
        this.userFacing = true;
      }
    }
    const passthroughDecorator = () => (_target, _propertyKey, descriptor) => descriptor;
    const binaryResources = new Map((payload.binaryResources || []).map(item => [item.id, item]));
    const binaryUploads = [];
    const binaryResource = (id, kind) => {
      const resource = binaryResources.get(id);
      if (!resource || resource.kind !== kind) throw new Error("Binary Function resource is unavailable.");
      return resource;
    };
    class Attachment {
      constructor(reference) { this.reference = reference; }
      toJSON() { return { kind: "attachment", id: this.reference.id }; }
      async readAsync() {
        const resource = binaryResource(this.reference.id, "attachment");
        return new Blob([Buffer.from(resource.dataBase64, "base64")], { type: resource.contentType });
      }
    }
    class Media {
      constructor(reference) { this.reference = reference; }
      toJSON() { return { kind: "media", id: this.reference.id }; }
      async fetchContents() {
        const resource = binaryResource(this.reference.id, "media");
        return new Response(Buffer.from(resource.dataBase64, "base64"), {
          status: 200,
          headers: { "content-type": resource.contentType }
        });
      }
      async fetchMetadata() {
        const resource = binaryResource(this.reference.id, "media");
        return {
          path: resource.fileName,
          sizeBytes: Buffer.byteLength(resource.dataBase64, "base64"),
          mediaType: resource.contentType,
          ...(resource.metadata || {})
        };
      }
      getMediaReference() { return Object.freeze({ id: this.reference.id }); }
    }
    const stageBinary = async (kind, fileName, data) => {
      if (typeof fileName !== "string" || !fileName.trim()) throw new Error("Binary upload file name is required.");
      const blob = data instanceof Blob ? data : new Blob([data]);
      const id = randomUUID();
      const upload = {
        id,
        kind,
        fileName: fileName.trim(),
        contentType: blob.type || "application/octet-stream",
        dataBase64: Buffer.from(await blob.arrayBuffer()).toString("base64")
      };
      binaryUploads.push(upload);
      binaryResources.set(id, upload);
      return kind === "attachment"
        ? new Attachment({ id, kind })
        : new Media({ id, kind });
    };
    const Attachments = Object.freeze({
      uploadFile: (fileName, blob) => stageBinary("attachment", fileName, blob)
    });
    const functionsApi = Object.freeze({
      Edits: passthroughDecorator,
      ChatCompletion: passthroughDecorator,
      ExternalSystems: passthroughDecorator,
      Function: passthroughDecorator,
      OntologyEditFunction: passthroughDecorator,
      Query: passthroughDecorator,
      Attachment,
      Attachments,
      FunctionsResult: Object.freeze({
        ok: value => ({ type: "ok", value }),
        err: (name, value) => ({ type: "err", error: { name, value } })
      }),
      Timestamp: Object.freeze({ now: () => new Date().toISOString() }),
      UserFacingError,
      isOk: result => Boolean(result) && result.type === "ok",
      isErr: result => Boolean(result) && result.type === "err"
    });
    const languageModelContracts = Object.freeze({
      ChatCompletion: passthroughDecorator
    });
    const languageModelApi = Object.freeze({});
    const functionsUtils = Object.freeze({
      Uuid: Object.freeze({ random: () => randomUUID() })
    });
    let webhookSequence = 0;
    const webhookCall = (webhookId, input) => {
      if (!payload.webhookBroker) {
        return Promise.resolve({
          type: "err",
          error: { name: "WebhookExecutionFailedToStart", message: "Governed webhook broker is unavailable." }
        });
      }
      const id = ++webhookSequence;
      process.stdout.write(JSON.stringify({ type: "webhook", id, webhookId, input }) + "\n");
      return new Promise(resolve => webhookPending.set(id, resolve));
    };
    const sourceHttpCall = (sourceId, url, init = {}) => {
      if (!payload.sourceHttpBroker) {
        return Promise.reject(new Error("Governed source HTTP broker is unavailable."));
      }
      const id = ++webhookSequence;
      process.stdout.write(JSON.stringify({
        type: "sourceHttp",
        id,
        sourceId,
        request: {
          url: String(url),
          method: init.method,
          headers: init.headers,
          body: init.body
        }
      }) + "\n");
      return new Promise((resolve, reject) => sourceHttpPending.set(id, { resolve, reject }));
    };
    const responseFrom = result => Object.freeze({
      ok: result.status >= 200 && result.status < 300,
      status: result.status,
      statusText: result.statusText || "",
      headers: Object.freeze({
        get: name => result.headers?.[String(name).toLowerCase()] ?? null,
        entries: () => Object.entries(result.headers || {})[Symbol.iterator]()
      }),
      text: async () => result.text ?? (typeof result.body === "string" ? result.body : JSON.stringify(result.body ?? "")),
      json: async () => result.body
    });
    const boundFetch = source => async (url, init = {}) =>
      responseFrom(await sourceHttpCall(source.sourceId, url, init));
    const externalSystemsSources = Object.freeze(Object.fromEntries(
      (payload.sourceImports?.sources || []).map(source => [
        source.apiName,
        Object.freeze({
          webhooks: Object.freeze(Object.fromEntries((source.webhooks || []).map(webhook => [
            webhook.apiName,
            Object.freeze({ call: input => webhookCall(webhook.id, input) })
          ]))),
          getHttpsConnection: () => Object.freeze({ url: source.endpoint }),
          getSecret: name => {
            if (!(source.secretNames || []).includes(name)) throw new Error("Unknown source secret: " + name);
            throw new Error("Source secret resolution is unavailable in this Function runtime.");
          },
          fetch: boundFetch(source)
        })
      ])
    ));
    const functionsSources = Object.freeze({
      getSource: async key => {
        const alias = (payload.aliases?.sources || []).find(item => item.key === key);
        if (!alias) throw new Error("Unknown source alias: " + key);
        const source = (payload.sourceImports?.sources || []).find(item => item.rid === alias.rid);
        if (!source) throw new Error("Source alias is not imported: " + key);
        return Object.freeze({
          sourceId: source.sourceId,
          rid: source.rid,
          url: source.endpoint,
          secrets: Object.freeze({}),
          sessionCredentials: undefined
        });
      },
      getHttpsConnection: source => Object.freeze({ url: source.url }),
      getFetch: async source => boundFetch(source),
      getHttpAgent: async _source => {
        throw new Error("Third-party HTTP agents are unavailable; use getFetch(source).");
      }
    });
    const modelCall = (modelId, operation, request) => {
      if (!payload.modelBroker) {
        return Promise.reject(new Error("Governed language-model broker is unavailable."));
      }
      const id = ++webhookSequence;
      process.stdout.write(JSON.stringify({
        type: "model",
        id,
        modelId,
        operation,
        modelRequest: request
      }) + "\n");
      return new Promise((resolve, reject) => modelPending.set(id, { resolve, reject }));
    };
    const objectAggregateCall = (objectTypeId, aggregation) => {
      if (!payload.objectAggregateBroker) {
        return Promise.reject(new Error("Governed Object aggregation broker is unavailable."));
      }
      const id = ++webhookSequence;
      process.stdout.write(JSON.stringify({
        type: "objectAggregate",
        id,
        objectTypeId,
        aggregation
      }) + "\n");
      return new Promise((resolve, reject) => objectAggregatePending.set(id, { resolve, reject }));
    };
    const queryCall = (queryRid, queryVersion, input) => {
      if (!payload.queryBroker) {
        return Promise.reject(new Error("Governed query broker is unavailable."));
      }
      const id = ++webhookSequence;
      process.stdout.write(JSON.stringify({
        type: "query",
        id,
        queryRid,
        queryVersion,
        input
      }) + "\n");
      return new Promise((resolve, reject) => queryPending.set(id, { resolve, reject }));
    };
    globalThis.__foundryObjectAggregate = objectAggregateCall;
    globalThis.__foundryQueryCall = queryCall;
    class OpenAI {
      constructor(_options = {}) {
        this.chat = {
          completions: {
            create: request => modelCall(request.model, "chat.completions.create", request)
          }
        };
        this.embeddings = {
          create: request => modelCall(request.model, "embeddings.create", request)
        };
      }
    }
    OpenAI.default = OpenAI;
    OpenAI.OpenAI = OpenAI;
    const osdkLanguageModels = Object.freeze({
      getFoundryToken: async _client => "broker-managed",
      getOpenAiBaseUrl: _client => "foundry://language-model-broker",
      createFetch: _client => async () => {
        throw new Error("Use the generated OpenAI client with the governed language-model broker.");
      }
    });
    const currentModel = modelId => Object.freeze({
      async createChatCompletion(request) {
        try {
          const response = await modelCall(modelId, "chat.completions.create", request);
          return {
            type: "ok",
            value: { completion: response.choices?.[0]?.message?.content }
          };
        } catch (error) {
          return { type: "err", error: { name: "LanguageModelExecutionFailed", message: error.message } };
        }
      },
      async createChatVisionCompletion(request) {
        return this.createChatCompletion(request);
      },
      async createEmbeddings(request) {
        try {
          const response = await modelCall(modelId, "embeddings.create", { model: modelId, input: request.inputs });
          return {
            type: "ok",
            value: { embeddings: (response.data || []).map(item => item.embedding) }
          };
        } catch (error) {
          return { type: "err", error: { name: "LanguageModelExecutionFailed", message: error.message } };
        }
      }
    });
    const legacyModel = modelId => Object.freeze({
      createChatCompletion: request => modelCall(modelId, "chat.completions.create", request),
      createChatVisionCompletion: request => modelCall(modelId, "chat.completions.create", request),
      async createEmbeddings(request) {
        const response = await modelCall(modelId, "embeddings.create", { model: modelId, input: request.inputs });
        return { embeddings: (response.data || []).map(item => item.embedding) };
      }
    });
    const modelAliases = payload.aliases?.models || [];
    const languageModelServiceModels = Object.freeze(Object.fromEntries(
      modelAliases.filter(item => /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(item.key))
        .map(item => [item.key, currentModel(item.rid)])
    ));
    const legacyLanguageModels = Object.freeze(Object.fromEntries(
      modelAliases.filter(item => /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(item.key))
        .map(item => [item.key, legacyModel(item.rid)])
    ));
    const ontologyModule = { exports: {} };
    if (typeof payload.ontologyApiSource === "string" && payload.ontologyApiSource) {
      const ontologyContext = vm.createContext({
        module: ontologyModule,
        exports: ontologyModule.exports,
        Object, Array, String, JSON, Proxy, Error, structuredClone,
        __foundryObjectAggregate: objectAggregateCall,
        __foundryQueryCall: queryCall
      }, { codeGeneration: { strings: false, wasm: false } });
      new vm.Script(payload.ontologyApiSource, { filename: "@foundry/ontology-api" })
        .runInContext(ontologyContext, { timeout: payload.timeoutMs });
    }
    const ontologyApi = Object.freeze(ontologyModule.exports);
    const aliasManifest = payload.aliases || { custom: [], models: [], sources: [] };
    const findAlias = (kind, key) => {
      if (typeof key !== "string" || !key) throw new Error("Alias key is required");
      const value = aliasManifest[kind].find(item => item.key === key);
      if (!value) throw new Error("Unknown " + kind.slice(0, -1) + " alias: " + key);
      return value;
    };
    const osdkFunctions = Object.freeze({
      Aliases: Object.freeze({
        custom: key => findAlias("custom", key).value,
        model: key => Object.freeze({ rid: findAlias("models", key).rid }),
        source: key => Object.freeze({ rid: findAlias("sources", key).rid })
      }),
      Attachment,
      uploadMedia: async (_client, input) => {
        if (!input || typeof input !== "object") throw new Error("Media upload input is required.");
        return stageBinary("media", input.fileName, input.data);
      },
      createEditBatch: _client => {
        const edits = [];
        const identity = (value, label) => {
          if (typeof value === "string" && value.trim()) return value.trim();
          if (value && typeof value === "object") {
            for (const key of ["$apiName", "apiName", "objectTypeId", "$objectType"]) {
              if (typeof value[key] === "string" && value[key].trim()) return value[key].trim();
            }
          }
          throw new Error(label + " identity is required");
        };
        const objectReference = value => {
          if (!value || typeof value !== "object") throw new Error("Ontology object reference is required");
          const objectTypeId = identity(value, "Object type");
          const objectId = [value.$primaryKey, value.objectId, value.id].find(candidate =>
            typeof candidate === "string" && candidate.trim()
          );
          if (!objectId) throw new Error("Ontology object primary key is required");
          return { objectTypeId, objectId: objectId.trim() };
        };
        const append = edit => edits.push({ id: "edit-" + (edits.length + 1), ...edit });
        return Object.freeze({
          create(type, properties) {
            const objectTypeId = identity(type, "Object type");
            const objectId = properties && [properties.$primaryKey, properties.objectId, properties.id].find(value =>
              typeof value === "string" && value.trim()
            );
            if (!objectId) throw new Error("Created Ontology object requires a primary key property");
            append({ kind:"create_object", objectTypeId, objectId:objectId.trim(), properties:{...properties} });
          },
          update(object, properties) {
            append({ kind:"update_object", ...objectReference(object), properties:{...properties} });
          },
          delete(object) {
            append({ kind:"delete_object", ...objectReference(object) });
          },
          createLink(linkType, source, target) {
            append({ kind:"create_link", linkTypeId:identity(linkType, "Link type"), source:objectReference(source), target:objectReference(target) });
          },
          deleteLink(linkType, source, target) {
            append({ kind:"delete_link", linkTypeId:identity(linkType, "Link type"), source:objectReference(source), target:objectReference(target) });
          },
          getEdits() { return edits.map(edit => structuredClone(edit)); }
        });
      }
    });
    const createStagedClient = () => {
      const edits = [];
      const state = new Map();
      const definitions = new Map((payload.ontologyImports?.objectTypes || []).map(item => [item.apiName, item]));
      const typeName = value => {
        if (typeof value === "string" && value) return value;
        if (value && typeof value === "object") {
          for (const key of ["$apiName", "apiName", "objectTypeId", "$objectType"]) {
            if (typeof value[key] === "string" && value[key]) return value[key];
          }
        }
        throw new Error("Staged write object type is required");
      };
      const reference = value => {
        if (!value || typeof value !== "object") throw new Error("Staged write object reference is required");
        const objectTypeId = typeName(value);
        const objectId = [value.$primaryKey, value.objectId, value.id].find(candidate =>
          typeof candidate === "string" || typeof candidate === "number"
        );
        if (objectId === undefined) throw new Error("Staged write primary key is required");
        return { objectTypeId, objectId: String(objectId) };
      };
      const key = ref => ref.objectTypeId + "\0" + ref.objectId;
      const append = (kind, values) => {
        const edit = { id: "edit-" + (edits.length + 1), kind, ...values };
        edits.push(edit);
        return edit;
      };
      const client = type => {
        const objectTypeId = typeName(type);
        return Object.freeze({
          async get(primaryKey) {
            const value = state.get(key({ objectTypeId, objectId: String(primaryKey) }));
            return value === undefined ? undefined : structuredClone(value);
          },
          async all() {
            return [...state.values()].filter(value => value.$apiName === objectTypeId).map(value => structuredClone(value));
          }
        });
      };
      Object.assign(client, {
        async create(type, properties) {
          const objectTypeId = typeName(type);
          const definition = definitions.get(objectTypeId);
          const primaryKey = definition?.primaryKey;
          const objectId = primaryKey ? properties?.[primaryKey] : properties?.$primaryKey ?? properties?.objectId ?? properties?.id;
          if (objectId === undefined) throw new Error("Staged create requires the imported primary key");
          const ref = { objectTypeId, objectId: String(objectId) };
          const value = { $apiName: objectTypeId, $primaryKey: String(objectId), ...properties };
          state.set(key(ref), value);
          append("create_object", { ...ref, properties: { ...properties } });
          return structuredClone(value);
        },
        async update(object, properties) {
          const ref = reference(object);
          const current = state.get(key(ref)) || { $apiName: ref.objectTypeId, $primaryKey: ref.objectId, ...object };
          state.set(key(ref), { ...current, ...properties });
          append("update_object", { ...ref, properties: { ...properties } });
          return structuredClone(state.get(key(ref)));
        },
        async delete(object) {
          const ref = reference(object);
          state.delete(key(ref));
          append("delete_object", ref);
        },
        async link(source, linkTypeId, target) {
          append("create_link", { linkTypeId, source: reference(source), target: reference(target) });
        },
        async unlink(source, linkTypeId, target) {
          append("delete_link", { linkTypeId, source: reference(source), target: reference(target) });
        },
        getEdits() { return edits.map(value => structuredClone(value)); }
      });
      return client;
    };
    const restrictedPackageRequire = specifier => {
      if (specifier === "@foundry/functions-api") return functionsApi;
      if (specifier === "@foundry/functions-utils") return functionsUtils;
      if (specifier === "@palantir/languagemodelservice/contracts") return languageModelContracts;
      if (specifier === "@palantir/languagemodelservice/api") return languageModelApi;
      if (specifier === "@foundry/external-systems/sources") return externalSystemsSources;
      if (specifier === "@palantir/functions-sources") return functionsSources;
      if (specifier === "openai") return OpenAI;
      if (specifier === "@osdk/language-models") return osdkLanguageModels;
      if (specifier === "@foundry/languagemodelservice/models") return languageModelServiceModels;
      if (specifier === "@foundry/models-api/language-models") return legacyLanguageModels;
      if (specifier === "@foundry/ontology-api") return ontologyApi;
      if (specifier === "@osdk/functions") return osdkFunctions;
      if (specifier === "@osdk/functions/experimental") return Object.freeze({ WriteableClient: class WriteableClient {} });
      throw new Error("Module is not available in the isolated child runtime.");
    };
    const moduleSources = payload.moduleSources || { [payload.entrypoint]: payload.source };
    const moduleCache = new Map();
    const normalizeModulePath = value => {
      const output = [];
      for (const part of String(value).replaceAll("\\\\", "/").split("/")) {
        if (!part || part === ".") continue;
        if (part === "..") output.pop();
        else output.push(part);
      }
      return output.join("/");
    };
    const resolveRelativeModule = (parent, specifier) => {
      const base = parent.includes("/") ? parent.slice(0, parent.lastIndexOf("/") + 1) : "";
      const candidate = normalizeModulePath(base + specifier);
      return [candidate, candidate + ".js", candidate + "/index.js"].find(path => typeof moduleSources[path] === "string");
    };
    let context;
    const loadModule = filename => {
      const normalized = normalizeModulePath(filename);
      if (moduleCache.has(normalized)) return moduleCache.get(normalized);
      const source = moduleSources[normalized];
      if (typeof source !== "string") throw new Error("Relative module is not present in the verified Function artifact.");
      const loaded = { exports: {} };
      moduleCache.set(normalized, loaded);
      const localRequire = specifier => {
        if (String(specifier).startsWith(".")) {
          const resolved = resolveRelativeModule(normalized, String(specifier));
          if (!resolved) throw new Error("Relative module is not present in the verified Function artifact.");
          return loadModule(resolved).exports;
        }
        return restrictedPackageRequire(specifier);
      };
      const wrapper = new vm.Script(
        "(function(module,exports,require){" + source + "\n})",
        { filename: normalized }
      ).runInContext(context, { timeout: payload.timeoutMs });
      wrapper(loaded, loaded.exports, localRequire);
      return loaded;
    };
    context = vm.createContext({
      console: Object.freeze({
        log: (...values) => captureConsole("log", values),
        error: (...values) => captureConsole("error", values),
        warn: (...values) => captureConsole("warn", values)
      }),
      JSON, Object, Array, String, Number, Boolean, Math, Date, Promise, Blob, structuredClone
    }, { codeGeneration: { strings: false, wasm: false } });
    const exported = loadModule(payload.entrypoint).exports;
    let fn;
    if (payload.functionName && payload.functionName !== "default" && payload.functionName.includes(".")) {
      const [className, methodName] = payload.functionName.split(".", 2);
      const Type = exported[className];
      if (typeof Type !== "function") throw new Error("Configured Function class export was not found.");
      const instance = new Type();
      fn = instance[methodName];
      if (typeof fn === "function") fn = fn.bind(instance);
    } else if (payload.functionName && payload.functionName !== "default") {
      fn = exported[payload.functionName];
      if (typeof fn !== "function" && exported.default && exported.default.name === payload.functionName) fn = exported.default;
    } else {
      fn = typeof exported === "function" ? exported : exported.main || exported.default;
    }
    if (typeof fn !== "function") throw new Error("Configured Function export was not found.");
    const hydrateBinary = value => {
      if (Array.isArray(value)) return value.map(hydrateBinary);
      if (!value || typeof value !== "object") return value;
      if (value.kind === "attachment" && typeof value.id === "string") return new Attachment(value);
      if (value.kind === "media" && typeof value.id === "string") return new Media(value);
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, hydrateBinary(item)]));
    };
    const hydratedInput = hydrateBinary(payload.input);
    const functionInput = typeof ontologyApi.$wrapInput === "function"
      ? ontologyApi.$wrapInput(hydratedInput)
      : hydratedInput;
    const hydratedArguments = Array.isArray(payload.arguments)
      ? payload.arguments.map(value => {
          const hydrated = hydrateBinary(value);
          return typeof ontologyApi.$wrapInput === "function"
            ? ontologyApi.$wrapInput(hydrated)
            : hydrated;
        })
      : undefined;
    const stagedClient = payload.stagedWrite ? createStagedClient() : undefined;
    const invocationArguments = Array.isArray(hydratedArguments)
      ? (stagedClient ? [stagedClient, ...hydratedArguments] : hydratedArguments)
      : stagedClient
        ? [stagedClient, functionInput]
        : [functionInput];
    context.__foundryInvoke = fn;
    context.__foundryInvocationArguments = invocationArguments;
    let output;
    try {
      output = new vm.Script(
        "__foundryInvoke(...__foundryInvocationArguments)",
        { filename: payload.entrypoint + "#invoke" }
      ).runInContext(context, { timeout: payload.cpuTimeoutMs || payload.timeoutMs });
    } finally {
      delete context.__foundryInvoke;
      delete context.__foundryInvocationArguments;
    }
    if (payload.streaming) {
      if (!output || typeof output[Symbol.asyncIterator] !== "function") {
        throw new Error("Streaming TypeScript v2 Function must return an AsyncIterable.");
      }
      let index = 0;
      for await (const value of output) {
        if (!process.stdout.write(JSON.stringify({ type: "chunk", index, value }) + "\n")) {
          await once(process.stdout, "drain");
        }
        index += 1;
      }
      process.stdout.write(JSON.stringify({ type: "result", ok: true }) + "\n");
    } else {
      output = await output;
      if (payload.ontologyEdit) {
        if (output !== undefined) throw new Error("TypeScript v1 Ontology edit Functions must return void.");
        output = {
          version: "1",
          edits: typeof ontologyApi.$getEdits === "function" ? ontologyApi.$getEdits() : []
        };
      }
      process.stdout.write(JSON.stringify({
        ok: true,
        output,
        logs: consoleLogs,
        ...(stagedClient ? { stagedEdits: stagedClient.getEdits() } : {}),
        ...(binaryUploads.length ? { binaryUploads } : {})
      }) + (
        payload.webhookBroker
        || payload.sourceHttpBroker
        || payload.modelBroker
        || payload.objectAggregateBroker
        || payload.queryBroker
        ? "\n"
        : ""
      ));
    }
  } catch (error) {
    const failure = { ok: false, error: error instanceof Error ? error.message : String(error), logs: consoleLogs };
    process.stdout.write(streaming
      ? JSON.stringify({ type: "result", ...failure }) + "\n"
      : JSON.stringify(failure) + (started ? "\n" : ""));
  }
});`;

const PYTHON_WORKER_PROGRAM = [
  "import asyncio,inspect,json,sys",
  "payload=json.load(sys.stdin)",
  "scope={'__builtins__':{'len':len,'range':range,'str':str,'int':int,'float':float,'bool':bool,'dict':dict,'list':list,'min':min,'max':max,'sum':sum}}",
  "try:",
  "  exec(compile(payload['source'],payload['entrypoint'],'exec'),scope,scope)",
  "  fn=scope.get(payload.get('functionName') or 'main')",
  "  if not callable(fn): raise RuntimeError('Configured Function export was not found.')",
  "  output=fn(*payload['arguments']) if isinstance(payload.get('arguments'),list) else fn(payload.get('input'))",
  "  if payload.get('streaming'):",
  "    if inspect.isasyncgen(output):",
  "      async def consume():",
  "        index=0",
  "        async for value in output:",
  "          print(json.dumps({'type':'chunk','index':index,'value':value},separators=(',',':')),flush=True)",
  "          index+=1",
  "      asyncio.run(consume())",
  "    elif inspect.isgenerator(output):",
  "      for index,value in enumerate(output):",
  "        print(json.dumps({'type':'chunk','index':index,'value':value},separators=(',',':')),flush=True)",
  "    else: raise RuntimeError('Streaming Python Function must yield an Iterable.')",
  "    print(json.dumps({'type':'result','ok':True},separators=(',',':')),flush=True)",
  "  else: json.dump({'ok':True,'output':output},sys.stdout)",
  "except Exception as exc:",
  "  failure={'ok':False,'error':str(exc)}",
  "  print(json.dumps(dict({'type':'result'},**failure),separators=(',',':')),flush=True) if payload.get('streaming') else json.dump(failure,sys.stdout)"
].join("\n");

export async function executeCodeBuildArtifact(
  appRoot: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService,
  tenant: PlatformTenantScope,
  build: CodeBuildRecord,
  request: CodeBuildExecuteRequest,
  actor: string | undefined,
  options: CodeBuildExecutionOptions = {}
): Promise<CodeBuildExecutionResponse> {
  if (!options.functionRuntime && !process.env.NODE_TEST_CONTEXT) {
    throw new FoundryCodeError(
      "Code artifact execution requires the hardened container runtime; child-process execution is test-only",
      503
    );
  }
  if (build.status !== "succeeded" || !build.artifact) {
    throw new FoundryCodeError("only a successful build with a published artifact can be executed", 409);
  }
  if (
    options.expectedArtifactSha256
    && build.artifact.sha256 !== options.expectedArtifactSha256
  ) {
    throw new FoundryCodeError("code build artifact does not match the Function version digest", 409);
  }
  const inputJson = JSON.stringify({
    input: request.input ?? {},
    arguments: request.arguments
  });
  if (Buffer.byteLength(inputJson) > MAX_INPUT_BYTES) throw new FoundryCodeError("execution input is too large", 413);
  const bundle = await readVerifiedCodeBuildBundle(build.artifact, createPlatformBlobStore(appRoot, storage));
  const entrypoint = normalizeRepoPath(request.entrypoint || bundle.entrypoints[0] || "");
  const file = bundle.files.find((candidate) => candidate.path === entrypoint);
  if (!file || file.language === "json" || !bundle.entrypoints.includes(entrypoint)) {
    throw new FoundryCodeError("entrypoint is not present in the verified build artifact", 400);
  }
  const timeoutMs = boundedTimeout(
    request.timeoutMs,
    options.functionRuntime ? MAX_FUNCTION_TIMEOUT_MS : MAX_TIMEOUT_MS
  );
  const started = Date.now();
  const startedAt = new Date(started).toISOString();
  const functionExport = bundle.functions?.find((item) =>
    item.entrypoint === entrypoint
    && item.functionName === request.functionName
  );
  const ontologyApiSource = bundle.files.find((candidate) =>
    candidate.path === "node_modules/@foundry/ontology-api/index.js"
  )?.content;
  const payload = JSON.stringify({
    source: file.content,
    moduleSources: Object.fromEntries(bundle.files
      .filter((candidate) => candidate.language === "javascript" && !candidate.path.startsWith("node_modules/"))
      .map((candidate) => [candidate.path, candidate.content])),
    entrypoint,
    functionName: request.functionName,
    input: request.input ?? {},
    arguments: request.arguments,
    timeoutMs,
    cpuTimeoutMs: codeBuildCpuTimeoutForWallTimeout(timeoutMs),
    streaming: request.streaming === true,
    ontologyImports: bundle.ontologyImports,
    aliases: bundle.aliases,
    sourceImports: bundle.sourceImports,
    webhookBroker: Boolean(options.webhookCaller) && request.streaming !== true,
    sourceHttpBroker: Boolean(options.sourceHttpCaller) && request.streaming !== true,
    modelBroker: Boolean(options.modelCaller) && request.streaming !== true,
    objectAggregateBroker: Boolean(options.objectAggregateCaller) && request.streaming !== true,
    queryBroker: Boolean(options.queryCaller) && request.streaming !== true,
    binaryResources: options.binaryResources ?? [],
    ontologyApiSource,
    ontologyEdit: functionExport?.kind === "ontology_edit",
    stagedWrite: bundle.stagedWrites?.some((item) =>
      item.entrypoint === entrypoint
      && (item.functionName === request.functionName || request.functionName === "default")
    ) === true
  });
  const runtime = file.language === "python" ? "python" as const : "node" as const;
  const result = options.functionRuntime
    ? await executeCodeBuildBundleInContainer(
      bundle,
      entrypoint,
      request.functionName,
      request.input ?? {},
      request.arguments,
      timeoutMs,
      runtime,
      options.functionRuntime,
      options.signal,
      request.streaming === true,
      options.onStreamChunk,
      {
        ...(options.webhookCaller ? { webhookCaller: options.webhookCaller } : {}),
        ...(options.sourceHttpCaller ? { sourceHttpCaller: options.sourceHttpCaller } : {}),
        ...(options.modelCaller ? { modelCaller: options.modelCaller } : {}),
        ...(options.objectAggregateCaller ? { objectAggregateCaller: options.objectAggregateCaller } : {}),
        ...(options.queryCaller ? { queryCaller: options.queryCaller } : {})
      }
    )
    : runtime === "python"
      ? await runChild(
        PYTHON_COMMAND,
        ["-I", "-S", "-c", PYTHON_WORKER_PROGRAM],
        payload,
        timeoutMs,
        options.signal,
        request.streaming === true,
        options.onStreamChunk
      )
      : await runChild(
        process.execPath,
        ["--max-old-space-size=128", "--disable-proto=delete", "-e", NODE_WORKER_PROGRAM],
        payload,
        timeoutMs,
        options.signal,
        request.streaming === true,
        options.onStreamChunk,
        request.streaming === true ? undefined : options.webhookCaller,
        request.streaming === true ? undefined : options.sourceHttpCaller,
        request.streaming === true ? undefined : options.modelCaller,
        request.streaming === true ? undefined : options.objectAggregateCaller,
        request.streaming === true ? undefined : options.queryCaller
      );
  const completedAt = new Date().toISOString();
  const response: CodeBuildExecutionResponse = {
    ok: true,
    buildId: build.buildId,
    artifactSha256: build.artifact.sha256,
    entrypoint,
    ...(request.functionName ? { functionName: request.functionName } : {}),
    runtime,
    status: result.error ? "failed" : "succeeded",
    startedAt,
    completedAt,
    durationMs: Date.now() - started,
    ...(result.error ? {
      error: result.error,
      failureType: classifyFunctionExecutionFailure(result.error)
    } : { output: result.output }),
    ...(result.stagedEdits ? { stagedEdits: result.stagedEdits } : {}),
    ...(result.binaryUploads ? { binaryUploads: result.binaryUploads as CodeBuildExecutionResponse["binaryUploads"] } : {}),
    ...(result.streamed ? {
      streamed: true,
      streamChunkCount: result.streamChunkCount ?? 0
    } : {}),
    logs: result.logs
  };
  await requireCodePersistence(persistence).writeBatch([{
    kind: "event.append",
    event: {
      namespace: codePersistenceNamespace(storage),
      area: CODE_AREA,
      eventType: "code.build.executed",
      recordId: build.buildId,
      payload: {
        at: completedAt,
        event: "build.executed",
        buildId: build.buildId,
        repoId: build.repoId,
        artifactSha256: build.artifact.sha256,
        entrypoint,
        runtime,
        isolation: options.functionRuntime?.isolation ?? "test_only_child_process",
        ...(options.functionRuntime ? {
          runtimeKind: options.functionRuntime.runtimeKind,
          deployment: options.functionRuntime.deployment,
          memoryMb: options.functionRuntime.memoryMb,
          snapshotMode: options.functionRuntime.snapshotMode ?? "default"
        } : {}),
        status: response.status,
        durationMs: response.durationMs,
        ...(actor ? { actor } : {})
      },
      ...tenant
    }
  }]);
  return response;
}
