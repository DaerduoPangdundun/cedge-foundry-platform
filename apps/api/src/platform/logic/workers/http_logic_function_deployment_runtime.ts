import { readFileSync, statSync } from "node:fs";
import { isAbsolute } from "node:path";
import type { CodeBuildExecutionResponse } from "#shared/code";
import type {
  LogicFunctionDefinition,
  LogicFunctionDeploymentRecord
} from "#shared/logic";
import type {
  LogicFunctionDeploymentRuntime,
  LogicFunctionDeploymentRuntimeContext
} from "../functions/platform_logic_function_deployments.js";
import type { LogicDeployedArtifactExecutionRequest } from "../execution/platform_logic_isolated_execution.js";

const PROTOCOL_VERSION = "1";
const MAX_RESPONSE_BYTES = 1_048_576;
const MAX_STREAM_RESPONSE_BYTES = 5 * 1024 * 1024;

export interface HttpLogicFunctionDeploymentRuntimeOptions {
  endpoint: string;
  bearerToken: string;
  controlTimeoutMs?: number;
  allowInsecureLoopback?: boolean;
}

export function createHttpLogicFunctionDeploymentRuntime(
  options: HttpLogicFunctionDeploymentRuntimeOptions
): LogicFunctionDeploymentRuntime {
  const endpoint = normalizedWorkerEndpoint(options);
  const bearerToken = requiredBearerToken(options.bearerToken);
  const controlTimeoutMs = boundedTimeout(options.controlTimeoutMs ?? 120_000);
  const request = async (
    path: string,
    body: unknown,
    timeoutMs: number,
    signal?: AbortSignal
  ): Promise<Record<string, unknown>> => {
    const timeoutSignal = AbortSignal.timeout(boundedTimeout(timeoutMs));
    const response = await fetch(new URL(path, endpoint), {
      method: "POST",
      headers: {
        accept: "application/json",
        authorization: `Bearer ${bearerToken}`,
        "content-type": "application/json",
        "x-foundry-functions-protocol": PROTOCOL_VERSION
      },
      body: JSON.stringify(body),
      redirect: "error",
      signal: signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal
    });
    const payload = await boundedJsonResponse(response);
    if (!response.ok) {
      const detail = typeof payload.error === "string"
        ? payload.error
        : `HTTP ${response.status}`;
      throw new Error(`Function deployment worker rejected request: ${detail}`);
    }
    return payload;
  };
  const streamRequest = async (
    path: string,
    body: unknown,
    timeoutMs: number,
    signal: AbortSignal | undefined,
    onChunk: ((value: unknown, index: number) => void | Promise<void>) | undefined
  ): Promise<Record<string, unknown>> => {
    const timeoutSignal = AbortSignal.timeout(boundedTimeout(timeoutMs));
    const response = await fetch(new URL(path, endpoint), {
      method: "POST",
      headers: {
        accept: "application/x-ndjson",
        authorization: `Bearer ${bearerToken}`,
        "content-type": "application/json",
        "x-foundry-functions-protocol": PROTOCOL_VERSION
      },
      body: JSON.stringify(body),
      redirect: "error",
      signal: signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal
    });
    if (!response.ok) {
      const payload = await boundedJsonResponse(response);
      const detail = typeof payload.error === "string" ? payload.error : `HTTP ${response.status}`;
      throw new Error(`Function deployment worker rejected request: ${detail}`);
    }
    if (!response.headers.get("content-type")?.includes("application/x-ndjson")) {
      throw new Error("Function deployment worker did not return a streaming response");
    }
    if (!response.body) throw new Error("Function deployment worker returned an empty stream");
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let size = 0;
    let result: Record<string, unknown> | undefined;
    while (true) {
      const item = await reader.read();
      if (item.done) break;
      size += item.value.byteLength;
      if (size > MAX_STREAM_RESPONSE_BYTES) {
        await reader.cancel();
        throw new Error("Function deployment worker stream exceeds the size limit");
      }
      buffer += decoder.decode(item.value, { stream: true });
      let newline = buffer.indexOf("\n");
      while (newline >= 0) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        if (line.trim()) {
          const event = JSON.parse(line) as {
            type?: unknown;
            index?: unknown;
            value?: unknown;
            response?: unknown;
            error?: unknown;
          };
          if (event.type === "chunk" && Number.isInteger(event.index)) {
            await onChunk?.(event.value, event.index as number);
          } else if (event.type === "result" && isRecord(event.response)) {
            result = event.response;
          } else if (event.type === "error" && typeof event.error === "string") {
            throw new Error(`Function deployment worker streaming execution failed: ${event.error}`);
          } else {
            throw new Error("Function deployment worker returned an invalid stream event");
          }
        }
        newline = buffer.indexOf("\n");
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) throw new Error("Function deployment worker returned a truncated stream event");
    if (!result) throw new Error("Function deployment worker returned no stream completion event");
    return result;
  };
  return {
    async inspect(deployment, context) {
      const payload = await request(
        "v1/deployments/status",
        {
          deployment,
          tenantScope: context.tenantScope
        },
        controlTimeoutMs
      );
      if (
        typeof payload.running !== "boolean"
        || !Number.isInteger(payload.replicas)
        || (payload.running && typeof payload.runtimeId !== "string")
      ) {
        throw new Error("Function deployment worker returned invalid status evidence");
      }
      return {
        running: payload.running,
        replicas: payload.replicas as number,
        ...(payload.running ? { runtimeId: String(payload.runtimeId) } : {})
      };
    },
    async start(deployment, definition, context) {
      const payload = await request(
        "v1/deployments/start",
        workerControlBody(deployment, definition, context),
        controlTimeoutMs
      );
      const runtimeId = typeof payload.runtimeId === "string"
        ? payload.runtimeId.trim()
        : "";
      const replicas = payload.replicas;
      if (!runtimeId || !Number.isInteger(replicas)) {
        throw new Error("Function deployment worker returned invalid start evidence");
      }
      return { runtimeId, replicas: replicas as number };
    },
    async stop(deployment, context) {
      const payload = await request(
        "v1/deployments/stop",
        {
          deployment,
          tenantScope: context.tenantScope
        },
        controlTimeoutMs
      );
      if (payload.ok !== true) {
        throw new Error("Function deployment worker did not confirm stop");
      }
    },
    async execute(deployment, definition, execution, context) {
      const body = {
        ...workerControlBody(deployment, definition, context),
        execution: {
          buildId: execution.buildId,
          artifactSha256: execution.artifactSha256,
          entrypoint: execution.entrypoint,
          ...(execution.functionName ? { functionName: execution.functionName } : {}),
          input: execution.input,
          timeoutMs: execution.timeoutMs,
          ...(execution.arguments ? { arguments: execution.arguments } : {}),
          ...(execution.platformClient ? { platformClient: execution.platformClient } : {}),
          ...(execution.brokerClient ? { brokerClient: execution.brokerClient } : {}),
          ...(execution.streaming ? { streaming: true } : {}),
          ...(execution.actor ? { actor: execution.actor } : {})
        }
      };
      const payload = execution.streaming
        ? await streamRequest(
            "v1/deployments/execute",
            body,
            execution.timeoutMs + 10_000,
            execution.signal,
            execution.onStreamChunk
          )
        : await request(
            "v1/deployments/execute",
            body,
            execution.timeoutMs + 10_000,
            execution.signal
          );
      return validatedExecutionResponse(payload);
    }
  };
}

export function createHttpLogicFunctionDeploymentRuntimeFromEnvironment(
  environment: NodeJS.ProcessEnv = process.env
): LogicFunctionDeploymentRuntime | undefined {
  const endpoint = environment.FOUNDRY_FUNCTIONS_DEPLOYMENT_RUNTIME_URL?.trim();
  const directToken = environment.FOUNDRY_FUNCTIONS_DEPLOYMENT_RUNTIME_TOKEN?.trim();
  const tokenFile = environment.FOUNDRY_FUNCTIONS_DEPLOYMENT_RUNTIME_TOKEN_FILE?.trim();
  if (directToken && tokenFile) {
    throw new Error(
      "configure only one of FOUNDRY_FUNCTIONS_DEPLOYMENT_RUNTIME_TOKEN or FOUNDRY_FUNCTIONS_DEPLOYMENT_RUNTIME_TOKEN_FILE"
    );
  }
  const bearerToken = directToken ?? (tokenFile ? readTokenFile(tokenFile) : undefined);
  if (!endpoint && !bearerToken && !tokenFile) return undefined;
  if (!endpoint || !bearerToken) {
    throw new Error(
      "FOUNDRY_FUNCTIONS_DEPLOYMENT_RUNTIME_URL and FOUNDRY_FUNCTIONS_DEPLOYMENT_RUNTIME_TOKEN must be configured together"
    );
  }
  return createHttpLogicFunctionDeploymentRuntime({
    endpoint,
    bearerToken,
    controlTimeoutMs: optionalPositiveInteger(
      environment.FOUNDRY_FUNCTIONS_DEPLOYMENT_CONTROL_TIMEOUT_MS
    ),
    allowInsecureLoopback:
      environment.FOUNDRY_FUNCTIONS_DEPLOYMENT_ALLOW_INSECURE_LOOPBACK === "true"
  });
}

function readTokenFile(path: string): string {
  if (!isAbsolute(path)) {
    throw new Error("FOUNDRY_FUNCTIONS_DEPLOYMENT_RUNTIME_TOKEN_FILE must be an absolute path");
  }
  const size = statSync(path).size;
  if (size <= 0 || size > 16_384) {
    throw new Error("Function deployment worker token file has an invalid size");
  }
  return readFileSync(path, "utf8").trim();
}

function workerControlBody(
  deployment: LogicFunctionDeploymentRecord,
  definition: LogicFunctionDefinition,
  context: LogicFunctionDeploymentRuntimeContext
): Record<string, unknown> {
  return {
    deployment,
    ...(context.artifact ? { artifact: context.artifact } : {}),
    function: {
      id: definition.id,
      version: definition.version,
      runtime: definition.runtime,
      source: definition.source
    },
    tenantScope: context.tenantScope
  };
}

function normalizedWorkerEndpoint(
  options: HttpLogicFunctionDeploymentRuntimeOptions
): URL {
  let endpoint: URL;
  try {
    endpoint = new URL(options.endpoint);
  } catch {
    throw new Error("Function deployment worker endpoint must be an absolute URL");
  }
  if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new Error("Function deployment worker endpoint cannot contain credentials, query, or fragment");
  }
  const loopback = endpoint.hostname === "127.0.0.1"
    || endpoint.hostname === "::1"
    || endpoint.hostname === "localhost";
  if (
    endpoint.protocol !== "https:"
    && !(endpoint.protocol === "http:" && loopback && options.allowInsecureLoopback)
  ) {
    throw new Error("Function deployment worker endpoint must use HTTPS");
  }
  endpoint.pathname = `${endpoint.pathname.replace(/\/+$/, "")}/`;
  return endpoint;
}

function requiredBearerToken(value: string): string {
  const token = value.trim();
  if (!token || /[\r\n]/.test(token)) {
    throw new Error("Function deployment worker bearer token is invalid");
  }
  return token;
}

function boundedTimeout(value: number): number {
  if (!Number.isInteger(value) || value < 1_000 || value > 86_410_000) {
    throw new Error("Function deployment worker timeout must be between 1000 and 86410000 ms");
  }
  return value;
}

function optionalPositiveInteger(value: string | undefined): number | undefined {
  if (!value?.trim()) return undefined;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error("FOUNDRY_FUNCTIONS_DEPLOYMENT_CONTROL_TIMEOUT_MS must be a positive integer");
  }
  return parsed;
}

async function boundedJsonResponse(response: Response): Promise<Record<string, unknown>> {
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_RESPONSE_BYTES) {
    throw new Error("Function deployment worker response exceeds the size limit");
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error("Function deployment worker returned an empty response");
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.byteLength;
    if (size > MAX_RESPONSE_BYTES) {
      await reader.cancel();
      throw new Error("Function deployment worker response exceeds the size limit");
    }
    chunks.push(chunk.value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error("Function deployment worker returned invalid JSON");
  }
  if (!isRecord(value)) {
    throw new Error("Function deployment worker returned an invalid response");
  }
  return value;
}

function validatedExecutionResponse(
  value: Record<string, unknown>
): CodeBuildExecutionResponse {
  if (
    value.ok !== true
    || typeof value.buildId !== "string"
    || typeof value.artifactSha256 !== "string"
    || typeof value.entrypoint !== "string"
    || (value.runtime !== "node" && value.runtime !== "python")
    || (value.status !== "succeeded" && value.status !== "failed")
    || typeof value.startedAt !== "string"
    || typeof value.completedAt !== "string"
    || !Number.isFinite(value.durationMs)
    || !Array.isArray(value.logs)
    || !value.logs.every((line) => typeof line === "string")
  ) {
    throw new Error("Function deployment worker returned invalid execution evidence");
  }
  return value as unknown as CodeBuildExecutionResponse;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}
