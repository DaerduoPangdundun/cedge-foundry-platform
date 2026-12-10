import { createHash } from "node:crypto";
import type { LogicFunctionRunRecord } from "#shared/logic";
import type { PlatformTenantScope } from "../../tenancy/platform_tenant_scope.js";

export interface LogicFunctionTelemetryExporter {
  exportRun(run: LogicFunctionRunRecord, tenant: PlatformTenantScope): Promise<void>;
}

export interface OtlpHttpLogicTelemetryExporterOptions {
  endpoint: string;
  headers?: Record<string, string>;
  serviceName?: string;
  timeoutMs?: number;
  fetchImpl?: typeof fetch;
  allowInsecureLocalhost?: boolean;
}

export function createOtlpHttpLogicTelemetryExporter(
  options: OtlpHttpLogicTelemetryExporterOptions
): LogicFunctionTelemetryExporter {
  const endpoint = normalizedEndpoint(options.endpoint, options.allowInsecureLocalhost === true);
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = boundedTimeout(options.timeoutMs ?? 5_000);
  const resource = {
    attributes: [
      keyValue("service.name", options.serviceName?.trim() || "foundry-functions"),
      keyValue("service.namespace", "foundry-platform")
    ]
  };
  const headers = {
    accept: "application/json",
    "content-type": "application/json",
    ...(options.headers ?? {})
  };

  return {
    async exportRun(run, tenant) {
      if (!run.telemetry) return;
      if (!tenant.organizationId?.trim() || !tenant.spaceId?.trim()) {
        throw new Error("OTLP Functions export requires organizationId and spaceId");
      }
      const tenantAttributes = [
        keyValue("foundry.organization.id", tenant.organizationId),
        keyValue("foundry.space.id", tenant.spaceId)
      ];
      await Promise.all([
        postOtlp(fetchImpl, endpoint, "v1/logs", headers, timeoutMs, {
          resourceLogs: [{
            resource,
            scopeLogs: [{
              scope: { name: "foundry.functions", version: "1" },
              logRecords: run.telemetry.logs.map((log) => ({
                timeUnixNano: unixNano(log.timestamp),
                severityText: log.severity.toUpperCase(),
                body: { stringValue: log.body },
                attributes: [...attributes(log.attributes), ...tenantAttributes]
              }))
            }]
          }]
        }),
        postOtlp(fetchImpl, endpoint, "v1/traces", headers, timeoutMs, {
          resourceSpans: [{
            resource,
            scopeSpans: [{
              scope: { name: "foundry.functions", version: "1" },
              spans: run.telemetry.spans.map((span) => ({
                traceId: stableHex(run.runId, 32),
                spanId: stableHex(span.spanId, 16),
                ...(span.parentSpanId ? { parentSpanId: stableHex(span.parentSpanId, 16) } : {}),
                name: span.name,
                kind: 1,
                startTimeUnixNano: unixNano(span.startedAt),
                endTimeUnixNano: unixNano(span.completedAt ?? span.startedAt),
                attributes: [...attributes(span.attributes), ...tenantAttributes],
                status: { code: span.status === "error" ? 2 : 1 }
              }))
            }]
          }]
        }),
        postOtlp(fetchImpl, endpoint, "v1/metrics", headers, timeoutMs, {
          resourceMetrics: [{
            resource,
            scopeMetrics: [{
              scope: { name: "foundry.functions", version: "1" },
              metrics: [{
                name: "foundry.function.execution.duration",
                unit: "ms",
                gauge: {
                  dataPoints: [{
                    timeUnixNano: unixNano(run.completedAt ?? run.startedAt),
                    asDouble: run.telemetry.metrics.executionDurationMs ?? 0,
                    attributes: [
                      keyValue("foundry.function.id", run.functionId),
                      keyValue("foundry.function.version", run.functionVersion ?? "unknown"),
                      ...tenantAttributes
                    ]
                  }]
                }
              }]
            }]
          }]
        })
      ]);
    }
  };
}

export function createOtlpHttpLogicTelemetryExporterFromEnvironment(
  environment: NodeJS.ProcessEnv = process.env
): LogicFunctionTelemetryExporter | undefined {
  const endpoint = environment.OTEL_EXPORTER_OTLP_ENDPOINT?.trim();
  if (!endpoint) return undefined;
  return createOtlpHttpLogicTelemetryExporter({
    endpoint,
    headers: otlpHeaders(environment.OTEL_EXPORTER_OTLP_HEADERS),
    serviceName: environment.OTEL_SERVICE_NAME?.trim() || "foundry-functions",
    timeoutMs: environment.OTEL_EXPORTER_OTLP_TIMEOUT
      ? Number(environment.OTEL_EXPORTER_OTLP_TIMEOUT)
      : undefined,
    allowInsecureLocalhost: environment.FOUNDRY_FUNCTIONS_OTLP_ALLOW_INSECURE_LOCALHOST?.trim().toLowerCase() === "true"
  });
}

async function postOtlp(
  fetchImpl: typeof fetch,
  endpoint: URL,
  path: string,
  headers: Record<string, string>,
  timeoutMs: number,
  body: unknown
): Promise<void> {
  const target = new URL(path, `${endpoint.toString().replace(/\/+$/, "")}/`);
  const response = await fetchImpl(target, {
    method: "POST",
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs)
  });
  if (!response.ok) throw new Error(`OTLP ${path} export returned HTTP ${response.status}`);
}

function normalizedEndpoint(value: string, allowInsecureLocalhost: boolean): URL {
  const endpoint = new URL(value);
  const local = ["127.0.0.1", "localhost", "::1"].includes(endpoint.hostname);
  if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new Error("OTLP endpoint must not contain credentials, query, or fragment");
  }
  if (endpoint.protocol !== "https:" && !(allowInsecureLocalhost && local && endpoint.protocol === "http:")) {
    throw new Error("OTLP endpoint must use HTTPS");
  }
  return endpoint;
}

function attributes(values: Record<string, string | number | boolean>): ReturnType<typeof keyValue>[] {
  return Object.entries(values).map(([key, value]) => keyValue(key, value));
}

function keyValue(key: string, value: string | number | boolean) {
  return {
    key,
    value: typeof value === "string"
      ? { stringValue: value }
      : typeof value === "boolean"
        ? { boolValue: value }
        : { doubleValue: value }
  };
}

function unixNano(value: string): string {
  return String(BigInt(Date.parse(value)) * 1_000_000n);
}

function stableHex(value: string, length: number): string {
  return createHash("sha256").update(value).digest("hex").slice(0, length);
}

function boundedTimeout(value: number): number {
  if (!Number.isInteger(value) || value < 100 || value > 60_000) {
    throw new Error("OTLP timeout must be an integer between 100 and 60000 milliseconds");
  }
  return value;
}

function otlpHeaders(value: string | undefined): Record<string, string> {
  if (!value?.trim()) return {};
  return Object.fromEntries(value.split(",").map((entry) => {
    const separator = entry.indexOf("=");
    if (separator <= 0) throw new Error("OTEL_EXPORTER_OTLP_HEADERS must contain comma-separated key=value entries");
    return [
      decodeURIComponent(entry.slice(0, separator).trim()),
      decodeURIComponent(entry.slice(separator + 1).trim())
    ];
  }));
}
