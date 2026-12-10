import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes, randomUUID } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { FastifyBaseLogger } from "fastify";
import { PROJECT_FILE_STORAGE_QUOTA_EXCEEDED } from "#shared/projects";
import { withProjectFileQuotaObserver } from "../core/persistence/platform_project_file_quota_observability.js";

export interface PlatformHttpRequestContext {
  logger: FastifyBaseLogger;
  method: string;
  pathname: string;
  requestId: string;
  traceId: string;
}

const requestContext = new AsyncLocalStorage<PlatformHttpRequestContext>();
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/u;
const TRACEPARENT_PATTERN = /^[\da-f]{2}-([\da-f]{32})-([\da-f]{16})-([\da-f]{2})$/iu;

export function platformHttpRequestId(request: IncomingMessage): string {
  const candidate = firstHeader(request.headers["x-request-id"]);
  return candidate && REQUEST_ID_PATTERN.test(candidate) ? candidate : randomUUID();
}

export function platformHttpTraceId(request: IncomingMessage): string {
  const traceparent = firstHeader(request.headers.traceparent);
  const match = traceparent?.match(TRACEPARENT_PATTERN);
  if (match?.[1] && !/^0{32}$/u.test(match[1])) return match[1].toLowerCase();
  return randomBytes(16).toString("hex");
}

export function platformHttpSpanId(): string {
  return randomBytes(8).toString("hex");
}

export function platformHttpTraceparent(traceId: string, spanId: string): string {
  return `00-${traceId}-${spanId}-01`;
}

export async function exportPlatformHttpTrace(span: {
  durationMs: number;
  method: string;
  pathname: string;
  requestId: string;
  spanId: string;
  startedAtUnixNano: string;
  statusCode: number;
  traceId: string;
}): Promise<void> {
  const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT?.trim();
  if (!endpoint) return;
  const target = otlpTraceEndpoint(endpoint);
  const completedAtUnixNano = (
    BigInt(span.startedAtUnixNano) + BigInt(Math.max(0, Math.round(span.durationMs * 1_000_000)))
  ).toString();
  const response = await fetch(target, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      ...otlpHeaders(process.env.OTEL_EXPORTER_OTLP_HEADERS)
    },
    body: JSON.stringify({
      resourceSpans: [{
        resource: { attributes: [
          otlpAttribute("service.name", process.env.OTEL_SERVICE_NAME?.trim() || "foundry-api"),
          otlpAttribute("service.namespace", "foundry-platform")
        ] },
        scopeSpans: [{
          scope: { name: "foundry.http", version: "1" },
          spans: [{
            traceId: span.traceId,
            spanId: span.spanId,
            name: `${span.method} ${span.pathname}`,
            kind: 2,
            startTimeUnixNano: span.startedAtUnixNano,
            endTimeUnixNano: completedAtUnixNano,
            attributes: [
              otlpAttribute("http.request.method", span.method),
              otlpAttribute("http.route", span.pathname),
              otlpAttribute("http.response.status_code", span.statusCode),
              otlpAttribute("http.request_id", span.requestId)
            ],
            status: { code: span.statusCode >= 500 ? 2 : 1 }
          }]
        }]
      }]
    }),
    signal: AbortSignal.timeout(3_000)
  });
  if (!response.ok) throw new Error(`OTLP v1/traces export returned HTTP ${response.status}`);
}

export function runWithPlatformHttpRequestContext<T>(context: PlatformHttpRequestContext, task: () => T): T {
  return requestContext.run(context, () => withProjectFileQuotaObserver(({ logFields, ...decision }) => {
    context.logger.info({
      ...logFields,
      event: "project_file_storage_quota_decision",
      outcome: "denied",
      method: context.method,
      pathname: context.pathname,
      requestId: context.requestId,
      traceId: context.traceId,
      ...decision
    }, "Project file storage quota calculation denied a write");
  }, task));
}

export function currentPlatformHttpRequestContext(): PlatformHttpRequestContext | undefined {
  return requestContext.getStore();
}

export function logProjectFileStorageQuotaDenied(limitBytes: number): void {
  const context = currentPlatformHttpRequestContext();
  context?.logger.info({
    event: "project_file_storage_quota_denied",
    code: PROJECT_FILE_STORAGE_QUOTA_EXCEEDED,
    statusCode: 413,
    limitBytes,
    method: context.method,
    pathname: context.pathname,
    requestId: context.requestId,
    traceId: context.traceId
  }, "Project file storage quota denied");
}

export function logPlatformHttpError(error: unknown, fields: Record<string, unknown> = {}): void {
  const context = currentPlatformHttpRequestContext();
  const details = {
    event: "http_request_error",
    ...fields,
    ...(context ? {
      method: context.method,
      pathname: context.pathname,
      requestId: context.requestId,
      traceId: context.traceId
    } : {})
  };
  if (context) {
    context.logger.error({ ...details, err: normalizedError(error) }, "HTTP request failed");
    return;
  }
  if (process.env.NODE_TEST_CONTEXT) return;
  process.stderr.write(`${JSON.stringify({
    level: "error",
    time: new Date().toISOString(),
    ...details,
    error: normalizedError(error)
  })}\n`);
}

function firstHeader(value: string | string[] | undefined): string | undefined {
  const candidate = Array.isArray(value) ? value[0] : value;
  return candidate?.trim() || undefined;
}

function normalizedError(error: unknown): Record<string, unknown> {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      ...(error.stack ? { stack: error.stack } : {}),
      ...(error.cause !== undefined ? { cause: String(error.cause) } : {})
    };
  }
  return { message: String(error) };
}

function otlpTraceEndpoint(value: string): URL {
  const endpoint = new URL(value);
  const local = ["127.0.0.1", "localhost", "::1"].includes(endpoint.hostname);
  const allowLocalHttp = process.env.FOUNDRY_HTTP_OTLP_ALLOW_INSECURE_LOCALHOST?.trim().toLowerCase() === "true";
  if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new Error("OTLP endpoint must not contain credentials, query, or fragment");
  }
  if (endpoint.protocol !== "https:" && !(allowLocalHttp && local && endpoint.protocol === "http:")) {
    throw new Error("OTLP endpoint must use HTTPS");
  }
  return new URL("v1/traces", `${endpoint.toString().replace(/\/+$/u, "")}/`);
}

function otlpHeaders(value: string | undefined): Record<string, string> {
  if (!value?.trim()) return {};
  return Object.fromEntries(value.split(",").flatMap((entry) => {
    const separator = entry.indexOf("=");
    if (separator <= 0) return [];
    const key = entry.slice(0, separator).trim();
    const headerValue = entry.slice(separator + 1).trim();
    return key && headerValue ? [[key, headerValue]] : [];
  }));
}

function otlpAttribute(key: string, value: string | number) {
  return {
    key,
    value: typeof value === "number" ? { intValue: String(value) } : { stringValue: value }
  };
}
