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
import {assertPureCodeBuildArtifact,markNativePureCodeExecution} from "./code_build_capabilities.js";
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
import { NODE_WORKER_PROGRAM, PYTHON_WORKER_PROGRAM } from "./code_build_worker_programs.js";

export { NODE_WORKER_PROGRAM } from "./code_build_worker_programs.js";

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
  /** Server-owned initiating model credential ceiling; never serialized into a worker or public JSON. */
  modelAccess?: import("../../aip_control/aip_control.js").AipModelAccessContext;
  /** Trusted native caller only; never accepted in public execution JSON. */
  capabilityMode?: "pure";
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
  if (options.capabilityMode === "pure") {
    if (!build.artifact) throw new FoundryCodeError("Pure execution requires a published artifact", 409);
    assertPureCodeBuildArtifact(build.artifact, request.entrypoint);
    // A whitelist also prevents newly added native brokers from becoming an implicit pure capability.
    options = {capabilityMode: "pure", expectedArtifactSha256: options.expectedArtifactSha256,
      functionRuntime: options.functionRuntime, signal: options.signal, onStreamChunk: options.onStreamChunk};
  }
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
  if(options.capabilityMode==="pure")markNativePureCodeExecution(response);
  return response;
}
