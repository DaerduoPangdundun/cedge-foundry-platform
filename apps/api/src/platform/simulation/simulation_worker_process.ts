import os from "node:os";
import { createServer, type Server } from "node:http";
import process from "node:process";
import { createHttpSimulationWorkerProcessClient } from "./http_simulation_worker_process_client.js";
import { createSimulationWorkerProfileExecutorRegistry, type SimulationWorkerProfileExecutor } from "./simulation_worker_process_contract.js";
import {
  loadSimulationServiceApiKey,
  simulationServiceApiKeySource,
  type SimulationServiceApiKeySource
} from "./simulation_service_api_key.js";
import {
  createNodeSimulationWorkerProcessTimerDriver,
  createSimulationWorkerProcessRuntime,
  type SimulationWorkerProcessRuntime,
  type SimulationWorkerProcessRuntimeStatus
} from "./simulation_worker_process_runtime.js";

interface ProcessConfig {
  apiBase: string;
  apiKeySource: SimulationServiceApiKeySource;
  claimLeaseMs: number;
  managementHost: string;
  managementPort: number;
  maxBackoffMs: number;
  maxConcurrency: number;
  pollIntervalMs: number;
  poolId: string;
  projectId: string;
  workerId: string;
  workerVersion: string;
}

export async function runSimulationWorkerProcess(executors: SimulationWorkerProfileExecutor[]): Promise<void> {
  const config = processConfig(process.env);
  const apiKey = await loadSimulationServiceApiKey(config.apiKeySource);
  const runtime = createSimulationWorkerProcessRuntime({
    client: createHttpSimulationWorkerProcessClient({ ...config, apiKey }),
    executors: createSimulationWorkerProfileExecutorRegistry(executors),
    projectId: config.projectId,
    workerId: config.workerId,
    workerVersion: config.workerVersion,
    poolId: config.poolId,
    labels: { role: "simulation-worker", profileFamily: "maritime-port-call-resilience" },
    maxConcurrency: config.maxConcurrency,
    claimLeaseMs: config.claimLeaseMs,
    pollIntervalMs: config.pollIntervalMs,
    maxBackoffMs: config.maxBackoffMs,
    now: () => new Date().toISOString(),
    timer: createNodeSimulationWorkerProcessTimerDriver()
  });
  const managementServer = createSimulationWorkerManagementServer(runtime);
  const status = await runtime.start();
  try {
    await listen(managementServer, config.managementHost, config.managementPort);
  } catch (error) {
    await runtime.stop();
    throw error;
  }
  let closing: Promise<void> | undefined;
  const shutdown = (signal: string) => closing ??= (async () => {
    const status = await runtime.stop();
    await close(managementServer);
    write({ kind: "simulation_worker_process_stopped", signal, status });
  })();
  process.once("SIGINT", () => { void shutdown("SIGINT"); });
  process.once("SIGTERM", () => { void shutdown("SIGTERM"); });
  write({ kind: "simulation_worker_process_started", status,
    management: { host: config.managementHost, port: config.managementPort } });
}

export function processConfig(env: NodeJS.ProcessEnv): ProcessConfig {
  const pollIntervalMs = integer(env.PLATFORM_SIMULATION_WORKER_POLL_INTERVAL_MS ?? "2000", 250, 60_000, "poll interval");
  const claimLeaseMs = integer(env.PLATFORM_SIMULATION_WORKER_CLAIM_LEASE_MS ?? "120000", 1_000, 300_000, "claim lease");
  if (claimLeaseMs <= pollIntervalMs) throw new Error("simulation worker claim lease must exceed its poll interval");
  return {
    apiBase: governedApiBase(required(env.PLATFORM_SIMULATION_WORKER_API_BASE, "PLATFORM_SIMULATION_WORKER_API_BASE")),
    apiKeySource: simulationServiceApiKeySource({
      environmentName: "PLATFORM_SIMULATION_WORKER_API_KEY",
      environmentValue: env.PLATFORM_SIMULATION_WORKER_API_KEY,
      fileName: "PLATFORM_SIMULATION_WORKER_API_KEY_FILE",
      fileValue: env.PLATFORM_SIMULATION_WORKER_API_KEY_FILE
    }),
    claimLeaseMs,
    managementHost: env.PLATFORM_SIMULATION_WORKER_MANAGEMENT_HOST?.trim() || "0.0.0.0",
    managementPort: integer(env.PLATFORM_SIMULATION_WORKER_MANAGEMENT_PORT ?? "8792", 1, 65_535, "management port"),
    maxBackoffMs: integer(env.PLATFORM_SIMULATION_WORKER_MAX_BACKOFF_MS ?? "60000", pollIntervalMs, 900_000, "max backoff"),
    maxConcurrency: integer(env.PLATFORM_SIMULATION_WORKER_MAX_CONCURRENCY ?? "1", 1, 1, "max concurrency"),
    pollIntervalMs,
    poolId: required(env.PLATFORM_SIMULATION_WORKER_POOL_ID, "PLATFORM_SIMULATION_WORKER_POOL_ID"),
    projectId: required(env.PLATFORM_SIMULATION_WORKER_PROJECT_ID, "PLATFORM_SIMULATION_WORKER_PROJECT_ID"),
    workerId: env.PLATFORM_SIMULATION_WORKER_ID?.trim() || `${os.hostname()}:${process.pid}`,
    workerVersion: required(env.PLATFORM_SIMULATION_WORKER_VERSION, "PLATFORM_SIMULATION_WORKER_VERSION")
  };
}

export function createSimulationWorkerManagementServer(runtime: SimulationWorkerProcessRuntime): Server {
  return createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (request.method !== "GET") return sendJson(response, 405, { ok: false, error: "method not allowed" });
    const status = runtime.status();
    if (url.pathname === "/healthz" || url.pathname === "/readyz") {
      const healthy = status.state !== "stopped";
      const ready = status.state === "ready";
      return sendJson(response, url.pathname === "/readyz" ? (ready ? 200 : 503) : (healthy ? 200 : 503), {
        ok: url.pathname === "/readyz" ? ready : healthy,
        kind: url.pathname === "/readyz" ? "simulation_worker_process_readiness" : "simulation_worker_process_health",
        status
      });
    }
    if (url.pathname === "/metrics") return sendMetrics(response, status);
    return sendJson(response, 404, { ok: false, error: "not found" });
  });
}

function sendMetrics(response: import("node:http").ServerResponse, status: SimulationWorkerProcessRuntimeStatus): void {
  const state = ["created", "starting", "ready", "backing_off", "blocked", "draining", "stopped"].indexOf(status.state);
  const values = { simulation_worker_process_state: state, simulation_worker_process_in_flight: status.inFlight,
    simulation_worker_process_claims_total: status.claims, simulation_worker_process_completed_total: status.completed,
    simulation_worker_process_failed_total: status.failed, simulation_worker_process_empty_polls_total: status.emptyPolls,
    simulation_worker_process_consecutive_failures: status.consecutiveFailures };
  const body = `${Object.entries(values).map(([name, value]) => `# TYPE ${name} gauge\n${name} ${value}`).join("\n")}\n# EOF\n`;
  response.writeHead(200, { "content-type": "application/openmetrics-text; version=1.0.0; charset=utf-8",
    "content-length": Buffer.byteLength(body) });
  response.end(body);
}

function governedApiBase(value: string): string {
  const url = new URL(value);
  const privateHttpHost = ["127.0.0.1", "localhost", "::1", "foundry-platform-app"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && privateHttpHost)) {
    throw new Error("simulation worker API base requires HTTPS outside loopback or the compose service network");
  }
  if (url.username || url.password) throw new Error("simulation worker API credentials must not be embedded in the URL");
  return url.origin;
}
function integer(value: string, min: number, max: number, label: string): number { const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) throw new Error(`simulation worker ${label} must be between ${min} and ${max}`); return parsed; }
function required(value: string | undefined, label: string): string { if (!value?.trim()) throw new Error(`${label} is required`); return value.trim(); }
function write(value: Record<string, unknown>): void { process.stdout.write(`${JSON.stringify({ ok: true, ...value })}\n`); }
function sendJson(response: import("node:http").ServerResponse, code: number, value: unknown): void { const body = JSON.stringify(value);
  response.writeHead(code, { "content-type": "application/json; charset=utf-8", "content-length": Buffer.byteLength(body) }); response.end(body); }
function listen(server: Server, host: string, port: number): Promise<void> { return new Promise((resolve, reject) => { server.once("error", reject);
  server.listen(port, host, () => { server.off("error", reject); resolve(); }); }); }
function close(server: Server): Promise<void> { return new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); }
