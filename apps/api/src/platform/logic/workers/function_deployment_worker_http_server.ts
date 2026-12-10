import { createHash, timingSafeEqual } from "node:crypto";
import { once } from "node:events";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { createServer as createSecureServer } from "node:https";
import type { CodeBuildArtifact } from "#shared/code";
import type {
  LogicFunctionDefinition,
  LogicFunctionDeploymentRecord
} from "#shared/logic";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";
import { logPlatformHttpError } from "../../../http/platform_http_observability.js";
import { FunctionDeploymentWorkerFleet } from "./function_deployment_worker_fleet.js";
import type { LogicDeployedArtifactExecutionRequest } from "../execution/platform_logic_isolated_execution.js";

const PROTOCOL_VERSION = "1";
const MAX_REQUEST_BYTES = 5 * 1024 * 1024;
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;

export interface FunctionDeploymentWorkerHttpServerOptions {
  fleet: FunctionDeploymentWorkerFleet;
  bearerToken: string;
  host?: string;
  port?: number;
  reconcileIntervalMs?: number;
  tls?: {
    certificate: Buffer;
    privateKey: Buffer;
  };
}

export interface FunctionDeploymentWorkerHttpServer {
  server: Server;
  listen(): Promise<{ host: string; port: number }>;
  close(): Promise<void>;
}

export function createFunctionDeploymentWorkerHttpServer(
  options: FunctionDeploymentWorkerHttpServerOptions
): FunctionDeploymentWorkerHttpServer {
  const tokenDigest = tokenHash(requiredToken(options.bearerToken));
  const host = options.host?.trim() || "127.0.0.1";
  const port = boundedPort(options.port ?? 8091);
  const reconcileIntervalMs = boundedReconcile(options.reconcileIntervalMs ?? 15_000);
  let timer: NodeJS.Timeout | undefined;
  const handler = async (request: IncomingMessage, response: ServerResponse) => {
    try {
      await routeWorkerRequest(options.fleet, tokenDigest, request, response);
    } catch (error) {
      // WorkerRequestError messages are protocol-level and safe to expose;
      // anything else is an internal failure and must not leak its message.
      const known = error instanceof WorkerRequestError;
      if (!known) logPlatformHttpError(error, { event: "functions_worker_request_failed" });
      sendJson(response, known ? error.status : 500, {
        ok: false,
        error: known ? error.message : "Function worker request failed"
      });
    }
  };
  const server: Server = options.tls
    ? createSecureServer({
        cert: options.tls.certificate,
        key: options.tls.privateKey,
        minVersion: "TLSv1.2"
      }, handler)
    : createServer(handler);
  return {
    server,
    listen: () => new Promise((resolve, reject) => {
      const onError = (error: Error) => reject(error);
      server.once("error", onError);
      server.listen(port, host, () => {
        server.off("error", onError);
        timer = setInterval(() => {
          void options.fleet.reconcile().catch((error) => {
            console.error("Functions deployment worker reconciliation failed", error);
          });
        }, reconcileIntervalMs);
        timer.unref();
        const address = server.address();
        if (!address || typeof address === "string") {
          reject(new Error("Function deployment worker did not expose a TCP address"));
          return;
        }
        resolve({ host, port: address.port });
      });
    }),
    close: async () => {
      if (timer) clearInterval(timer);
      await new Promise<void>((resolve, reject) => {
        if (!server.listening) return resolve();
        server.close((error) => error ? reject(error) : resolve());
      });
      await options.fleet.shutdown();
    }
  };
}

async function routeWorkerRequest(
  fleet: FunctionDeploymentWorkerFleet,
  tokenDigest: Buffer,
  request: IncomingMessage,
  response: ServerResponse
): Promise<void> {
  const url = new URL(request.url ?? "/", "http://functions-worker.local");
  if (request.method === "GET" && url.pathname === "/health") {
    sendJson(response, 200, { ok: true });
    return;
  }
  if (!authorized(request, tokenDigest)) {
    sendJson(response, 401, { ok: false, error: "unauthorized" });
    return;
  }
  if (request.headers["x-foundry-functions-protocol"] !== PROTOCOL_VERSION) {
    sendJson(response, 409, { ok: false, error: "unsupported Functions worker protocol" });
    return;
  }
  if (request.method !== "POST") {
    sendJson(response, 405, { ok: false, error: "method not allowed" });
    return;
  }
  const body = await readJsonBody(request);
  const deployment = deploymentRecord(body.deployment);
  const tenantScope = tenant(body.tenantScope);
  if (url.pathname === "/v1/deployments/start") {
    const definition = functionDefinition(body.function);
    const artifact = artifactDescriptor(body.artifact);
    const started = await fleet.start({ deployment, definition, artifact, tenantScope });
    sendJson(response, 200, { ok: true, ...started });
    return;
  }
  if (url.pathname === "/v1/deployments/status") {
    sendJson(response, 200, { ok: true, ...fleet.inspect(deployment, tenantScope) });
    return;
  }
  if (url.pathname === "/v1/deployments/execute") {
    const definition = functionDefinition(body.function);
    const execution = executionRequest(body.execution);
    if (!fleet.isRunning(deployment, tenantScope)) {
      const artifact = artifactDescriptor(body.artifact);
      await fleet.start({ deployment, definition, artifact, tenantScope });
    }
    if (execution.streaming) {
      response.writeHead(200, {
        "content-type": "application/x-ndjson",
        "cache-control": "no-store"
      });
      let bytes = 0;
      const write = async (event: unknown) => {
        const line = `${JSON.stringify(event)}\n`;
        bytes += Buffer.byteLength(line);
        if (bytes > MAX_RESPONSE_BYTES) {
          throw new WorkerRequestError("streaming response body is too large", 502);
        }
        if (!response.write(line)) await once(response, "drain");
      };
      try {
        const result = await fleet.execute({
          deployment,
          definition,
          execution: {
            ...execution,
            onStreamChunk: async (value, index) => {
              await write({ type: "chunk", index, value });
            }
          },
          tenantScope
        });
        await write({ type: "result", response: result });
      } catch (error) {
        await write({
          type: "error",
          error: error instanceof Error ? error.message : "Function worker streaming execution failed"
        }).catch(() => undefined);
      } finally {
        response.end();
      }
      return;
    }
    const result = await fleet.execute({ deployment, definition, execution, tenantScope });
    sendJson(response, 200, result);
    return;
  }
  if (url.pathname === "/v1/deployments/stop") {
    await fleet.stop({ deployment, tenantScope });
    sendJson(response, 200, { ok: true });
    return;
  }
  sendJson(response, 404, { ok: false, error: "not found" });
}

function authorized(request: IncomingMessage, expected: Buffer): boolean {
  const authorization = request.headers.authorization;
  if (!authorization?.startsWith("Bearer ")) return false;
  return timingSafeEqual(tokenHash(authorization.slice(7)), expected);
}

function tokenHash(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

async function readJsonBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  const contentType = request.headers["content-type"]?.split(";", 1)[0]?.trim().toLowerCase();
  if (contentType !== "application/json") throw new WorkerRequestError("content-type must be application/json", 415);
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > MAX_REQUEST_BYTES) throw new WorkerRequestError("request body is too large", 413);
    chunks.push(buffer);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!record(value)) throw new Error();
    return value;
  } catch {
    throw new WorkerRequestError("request body must be a JSON object", 400);
  }
}

function sendJson(response: ServerResponse, status: number, payload: unknown): void {
  if (response.headersSent || response.writableEnded) return;
  const body = Buffer.from(JSON.stringify(payload));
  if (body.length > MAX_RESPONSE_BYTES) {
    const fallback = Buffer.from(JSON.stringify({ ok: false, error: "response body is too large" }));
    response.writeHead(502, {
      "content-type": "application/json",
      "content-length": String(fallback.length),
      "cache-control": "no-store"
    });
    response.end(fallback);
    return;
  }
  response.writeHead(status, {
    "content-type": "application/json",
    "content-length": String(body.length),
    "cache-control": "no-store"
  });
  response.end(body);
}

function deploymentRecord(value: unknown): LogicFunctionDeploymentRecord {
  if (
    !record(value)
    || typeof value.deploymentId !== "string"
    || typeof value.repositoryId !== "string"
    || typeof value.buildId !== "string"
    || typeof value.artifactSha256 !== "string"
    || !record(value.configuration)
  ) {
    throw new WorkerRequestError("deployment record is invalid", 400);
  }
  return value as unknown as LogicFunctionDeploymentRecord;
}

function functionDefinition(value: unknown): LogicFunctionDefinition {
  if (
    !record(value)
    || typeof value.id !== "string"
    || typeof value.version !== "string"
    || !record(value.runtime)
    || !record(value.source)
  ) {
    throw new WorkerRequestError("Function definition is invalid", 400);
  }
  return value as unknown as LogicFunctionDefinition;
}

function artifactDescriptor(value: unknown): CodeBuildArtifact {
  if (
    !record(value)
    || value.formatVersion !== 1
    || typeof value.artifactRef !== "string"
    || typeof value.sha256 !== "string"
    || !Array.isArray(value.entrypoints)
  ) {
    throw new WorkerRequestError("artifact descriptor is invalid", 400);
  }
  return value as unknown as CodeBuildArtifact;
}

function executionRequest(value: unknown): LogicDeployedArtifactExecutionRequest {
  if (
    !record(value)
    || typeof value.buildId !== "string"
    || typeof value.artifactSha256 !== "string"
    || typeof value.entrypoint !== "string"
    || (value.functionName !== undefined && typeof value.functionName !== "string")
    || (value.streaming !== undefined && typeof value.streaming !== "boolean")
    || (value.arguments !== undefined && !Array.isArray(value.arguments))
    || (value.platformClient !== undefined && (
      !record(value.platformClient)
      || typeof value.platformClient.baseUrl !== "string"
      || typeof value.platformClient.accessToken !== "string"
      || !Array.isArray(value.platformClient.scopes)
      || !value.platformClient.scopes.every((scope) => typeof scope === "string")
    ))
    || (value.brokerClient !== undefined && (
      !record(value.brokerClient)
      || typeof value.brokerClient.baseUrl !== "string"
      || typeof value.brokerClient.accessToken !== "string"
      || typeof value.brokerClient.functionId !== "string"
      || typeof value.brokerClient.buildId !== "string"
      || typeof value.brokerClient.artifactSha256 !== "string"
    ))
    || !Number.isInteger(value.timeoutMs)
  ) {
    throw new WorkerRequestError("Function execution request is invalid", 400);
  }
  return value as unknown as LogicDeployedArtifactExecutionRequest;
}

function tenant(value: unknown): PlatformTenantScope {
  if (
    !record(value)
    || typeof value.organizationId !== "string"
    || !value.organizationId.trim()
    || typeof value.spaceId !== "string"
    || !value.spaceId.trim()
  ) {
    throw new WorkerRequestError("organizationId and spaceId are required", 400);
  }
  return {
    organizationId: value.organizationId.trim(),
    spaceId: value.spaceId.trim()
  };
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requiredToken(value: string): string {
  const token = value.trim();
  if (token.length < 32 || token.length > 16_384) {
    throw new Error("Function deployment worker bearer token must contain 32 to 16384 characters");
  }
  return token;
}

function boundedPort(value: number): number {
  if (!Number.isInteger(value) || value < 0 || value > 65_535) {
    throw new Error("Function deployment worker port is invalid");
  }
  return value;
}

function boundedReconcile(value: number): number {
  if (!Number.isInteger(value) || value < 1_000 || value > 300_000) {
    throw new Error("Function deployment worker reconcile interval is invalid");
  }
  return value;
}

class WorkerRequestError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}
