import os from "node:os";
import process from "node:process";
import { createServer, type Server } from "node:http";
import { createHttpSimulationWorkerFleetSamplerCoordinator } from "./http_simulation_worker_fleet_sampler_coordinator.js";
import { createPrometheusSimulationWorkerFleetMetricsSink } from "./simulation_worker_fleet_metrics_sink.js";
import {
  SIMULATION_WORKER_OPENMETRICS_CONTENT_TYPE,
  simulationWorkerFleetSamplerRuntimeOpenMetrics
} from "./simulation_worker_fleet_openmetrics.js";
import type { SimulationWorkerFleetSamplerHealth } from "./simulation_worker_fleet_sampler_health.js";
import { runSimulationWorkerFleetSamplerOnce } from "./simulation_worker_fleet_sampler.js";
import {
  createNodeSimulationWorkerFleetSamplerTimerDriver,
  createSimulationWorkerFleetSamplerRuntime
} from "./simulation_worker_fleet_sampler_runtime.js";
import {
  loadSimulationServiceApiKey,
  simulationServiceApiKeySource,
  type SimulationServiceApiKeySource
} from "./simulation_service_api_key.js";

interface ProcessConfig {
  apiBase: string;
  apiKeySource: SimulationServiceApiKeySource;
  coordinationProjectId: string;
  intervalMs: number;
  leaseMs: number;
  maxBackoffMs: number;
  managementHost: string;
  managementPort: number;
  metricsAllowedOrigins: string[];
  metricsEndpoint?: string;
  ownerId: string;
  projectIds: string[];
}

async function main(): Promise<void> {
  const config = processConfig(process.env);
  const apiKey = await loadSimulationServiceApiKey(config.apiKeySource);
  const coordinator = createHttpSimulationWorkerFleetSamplerCoordinator({
    apiBase: config.apiBase,
    apiKey,
    projectId: config.coordinationProjectId
  });
  const sink = config.metricsEndpoint ? createPrometheusSimulationWorkerFleetMetricsSink({
    endpoint: config.metricsEndpoint,
    allowedOrigins: config.metricsAllowedOrigins,
    ...(process.env.PLATFORM_SIMULATION_FLEET_METRICS_BEARER_TOKEN
      ? { bearerToken: process.env.PLATFORM_SIMULATION_FLEET_METRICS_BEARER_TOKEN }
      : {})
  }) : undefined;
  const runtime = createSimulationWorkerFleetSamplerRuntime({
    coordinator,
    enabled: true,
    intervalMs: config.intervalMs,
    maxBackoffMs: config.maxBackoffMs,
    now: () => new Date().toISOString(),
    run: (now) => runSimulationWorkerFleetSamplerOnce({
      coordinator,
      intervalMs: config.intervalMs,
      leaseMs: config.leaseMs,
      listProjectIds: async () => config.projectIds,
      now,
      ownerId: config.ownerId,
      ...(sink ? { sink } : {}),
      telemetry: {
        record: async (input) => postObservation(config, apiKey, input.idempotencyKey, input.scope?.projectId)
      }
    }),
    timer: createNodeSimulationWorkerFleetSamplerTimerDriver()
  });
  const managementServer = createSamplerManagementServer(runtime);
  await listen(managementServer, config.managementHost, config.managementPort);
  let closing: Promise<void> | undefined;
  const shutdown = (signal: string): Promise<void> => {
    if (closing) return closing;
    closing = (async () => {
      const status = await runtime.stop();
      const health = await runtime.health();
      await close(managementServer);
      write({ kind: "simulation_worker_fleet_sampler_process_stopped", signal, status, health: publicHealth(health) });
    })();
    return closing;
  };
  process.once("SIGINT", () => { void shutdown("SIGINT"); });
  process.once("SIGTERM", () => { void shutdown("SIGTERM"); });
  write({
    kind: "simulation_worker_fleet_sampler_process_started",
    status: runtime.start(),
    projects: config.projectIds.length,
    management: { host: config.managementHost, port: config.managementPort }
  });
}

export function processConfig(env: NodeJS.ProcessEnv): ProcessConfig {
  const projectIds = uniqueList(env.PLATFORM_SIMULATION_FLEET_SAMPLER_PROJECTS);
  if (!projectIds.length) throw new Error("PLATFORM_SIMULATION_FLEET_SAMPLER_PROJECTS is required");
  const apiKeySource = simulationServiceApiKeySource({
    environmentName: "PLATFORM_SIMULATION_FLEET_SAMPLER_API_KEY",
    environmentValue: env.PLATFORM_SIMULATION_FLEET_SAMPLER_API_KEY,
    fileName: "PLATFORM_SIMULATION_FLEET_SAMPLER_API_KEY_FILE",
    fileValue: env.PLATFORM_SIMULATION_FLEET_SAMPLER_API_KEY_FILE
  });
  const coordinationProjectId = required(
    env.PLATFORM_SIMULATION_FLEET_SAMPLER_COORDINATION_PROJECT,
    "PLATFORM_SIMULATION_FLEET_SAMPLER_COORDINATION_PROJECT"
  );
  if (!projectIds.includes(coordinationProjectId)) {
    throw new Error("PLATFORM_SIMULATION_FLEET_SAMPLER_COORDINATION_PROJECT must be included in PLATFORM_SIMULATION_FLEET_SAMPLER_PROJECTS");
  }
  const apiBase = governedApiBase(required(
    env.PLATFORM_SIMULATION_FLEET_SAMPLER_API_BASE,
    "PLATFORM_SIMULATION_FLEET_SAMPLER_API_BASE"
  ));
  const intervalMs = integer(env.PLATFORM_SIMULATION_FLEET_SAMPLER_INTERVAL_MS ?? "60000", 10_000, 900_000, "interval");
  const leaseMs = integer(env.PLATFORM_SIMULATION_FLEET_SAMPLER_LEASE_MS ?? "120000", intervalMs, 900_000, "lease");
  const maxBackoffMs = integer(env.PLATFORM_SIMULATION_FLEET_SAMPLER_MAX_BACKOFF_MS ?? "900000", intervalMs, 3_600_000, "max backoff");
  const managementHost = env.PLATFORM_SIMULATION_FLEET_SAMPLER_MANAGEMENT_HOST?.trim() || "0.0.0.0";
  const managementPort = integer(env.PLATFORM_SIMULATION_FLEET_SAMPLER_MANAGEMENT_PORT ?? "8791", 1, 65_535, "management port");
  const metricsEndpoint = env.PLATFORM_SIMULATION_FLEET_METRICS_ENDPOINT?.trim();
  const metricsAllowedOrigins = uniqueList(env.PLATFORM_SIMULATION_FLEET_METRICS_ALLOWED_ORIGINS);
  if (metricsEndpoint && !metricsAllowedOrigins.length) {
    throw new Error("PLATFORM_SIMULATION_FLEET_METRICS_ALLOWED_ORIGINS is required with metrics endpoint");
  }
  return {
    apiBase,
    apiKeySource,
    coordinationProjectId,
    intervalMs,
    leaseMs,
    maxBackoffMs,
    managementHost,
    managementPort,
    metricsAllowedOrigins,
    ...(metricsEndpoint ? { metricsEndpoint } : {}),
    ownerId: env.PLATFORM_SIMULATION_FLEET_SAMPLER_OWNER_ID?.trim() || `${os.hostname()}:${process.pid}`,
    projectIds
  };
}

export function createSamplerManagementServer(
  runtime: ReturnType<typeof createSimulationWorkerFleetSamplerRuntime>
): Server {
  return createServer((request, response) => {
    void (async () => {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      if (request.method !== "GET") return sendJson(response, 405, { ok: false, error: "method not allowed" });
      if (url.pathname === "/healthz" || url.pathname === "/readyz") {
        const health = await runtime.health();
        const status = runtime.status();
        const ready = Boolean(status.enabled && status.startedAt && !status.stoppedAt && health.status !== "critical");
        return sendJson(response, url.pathname === "/readyz" && !ready || health.status === "critical" ? 503 : 200, {
          ok: url.pathname === "/healthz" ? health.status !== "critical" : ready,
          kind: url.pathname === "/healthz"
            ? "simulation_worker_fleet_sampler_process_health"
            : "simulation_worker_fleet_sampler_process_readiness",
          status,
          health: publicHealth(health)
        });
      }
      if (url.pathname === "/metrics") {
        const health = await runtime.health();
        const body = simulationWorkerFleetSamplerRuntimeOpenMetrics(runtime.status(), health);
        response.writeHead(200, {
          "content-type": SIMULATION_WORKER_OPENMETRICS_CONTENT_TYPE,
          "content-length": Buffer.byteLength(body)
        });
        response.end(body);
        return;
      }
      sendJson(response, 404, { ok: false, error: "not found" });
    })().catch((error: unknown) => sendJson(response, 500, {
      ok: false,
      error: error instanceof Error ? error.message : String(error)
    }));
  });
}

async function postObservation(config: ProcessConfig, apiKey: string, idempotencyKey: string, projectId?: string) {
  if (!projectId) throw new Error("fleet sampler projectId is required");
  const response = await fetch(`${config.apiBase}/api/simulation-workers/telemetry/observations?${new URLSearchParams({ projectId })}`, {
    method: "POST",
    headers: {
      accept: "application/json",
      authorization: `Bearer ${apiKey}`,
      "content-type": "application/json",
      "idempotency-key": idempotencyKey,
      "x-requested-with": "XMLHttpRequest"
    },
    body: "{}",
    redirect: "error",
    signal: AbortSignal.timeout(15_000)
  });
  const body = await response.json() as Record<string, unknown>;
  if (!response.ok) throw new Error(`fleet observation HTTP ${response.status}: ${JSON.stringify(body)}`);
  return body as never;
}

function publicHealth(health: SimulationWorkerFleetSamplerHealth) {
  return health;
}

function uniqueList(value: string | undefined): string[] {
  return Array.from(new Set((value ?? "").split(",").map((item) => item.trim()).filter(Boolean))).sort();
}

function integer(value: string, min: number, max: number, label: string): number {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`fleet sampler ${label} must be between ${min} and ${max}`);
  }
  return parsed;
}

function required(value: string | undefined, label: string): string {
  if (!value?.trim()) throw new Error(`${label} is required`);
  return value.trim();
}

function governedApiBase(value: string): string {
  const url = new URL(value);
  const privateHttpHost = ["127.0.0.1", "localhost", "::1", "foundry-platform-app"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && privateHttpHost)) {
    throw new Error("fleet sampler API base requires HTTPS outside loopback or the compose service network");
  }
  if (url.username || url.password) throw new Error("fleet sampler API credentials must not be embedded in the URL");
  return url.origin;
}

function write(value: Record<string, unknown>): void {
  process.stdout.write(`${JSON.stringify({ ok: true, ...value })}\n`);
}

function sendJson(response: import("node:http").ServerResponse, status: number, value: unknown): void {
  if (response.headersSent) return;
  const body = JSON.stringify(value);
  response.writeHead(status, { "content-type": "application/json; charset=utf-8", "content-length": Buffer.byteLength(body) });
  response.end(body);
}

function listen(server: Server, host: string, port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.off("error", reject);
      resolve();
    });
  });
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}

if (process.argv[1]?.endsWith("simulation_worker_fleet_sampler_process.js")) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.stack : String(error)}\n`);
    process.exitCode = 1;
  });
}
