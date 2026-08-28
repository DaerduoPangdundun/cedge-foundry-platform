import os from "node:os";
import { createServer, type Server } from "node:http";
import process from "node:process";
import { createHttpSimulationCapacityProviderAdapter } from "./http_simulation_capacity_provider_adapter.js";
import { createHttpSimulationCapacityProviderTaskClient } from "./simulation_capacity_provider_task_client.js";
import { runSimulationCapacityProviderCycle } from "./simulation_capacity_provider_runtime.js";
import {
  loadSimulationServiceApiKey,
  simulationServiceApiKeySource,
  type SimulationServiceApiKeySource
} from "./simulation_service_api_key.js";

interface CapacityProviderProcessConfig {
  apiBase: string;
  foundryApiKeySource: SimulationServiceApiKeySource;
  providerEndpoint: string;
  providerApiKeySource: SimulationServiceApiKeySource;
  workerId: string;
  leaseMs: number;
  pollIntervalMs: number;
  reconnectBackoffMs: number;
  managementHost: string;
  managementPort: number;
}

interface CapacityProviderProcessStatus {
  state: "starting" | "ready" | "backing_off" | "draining" | "stopped";
  cycles: number;
  processed: number;
  emptyPolls: number;
  failures: number;
  lastCompletedAt?: string;
  lastError?: string;
}

export async function runSimulationCapacityProviderProcess(): Promise<void> {
  const config = capacityProviderProcessConfig(process.env);
  const [foundryApiKey, providerApiToken] = await Promise.all([
    loadSimulationServiceApiKey(config.foundryApiKeySource),
    loadSimulationServiceApiKey(config.providerApiKeySource)
  ]);
  const taskClient = createHttpSimulationCapacityProviderTaskClient({ apiBase: config.apiBase, apiKey: foundryApiKey });
  const adapter = createHttpSimulationCapacityProviderAdapter({ endpoint: config.providerEndpoint, apiToken: providerApiToken });
  const startedAt = new Date().toISOString();
  const controller = new AbortController();
  const status: CapacityProviderProcessStatus = { state: "starting", cycles: 0, processed: 0, emptyPolls: 0, failures: 0 };
  const server = managementServer(status);
  await listen(server, config.managementHost, config.managementPort);
  const stop = () => controller.abort(new Error("capacity provider process stopping"));
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  status.state = "ready";
  process.stdout.write(`${JSON.stringify({ ok: true, kind: "simulation_capacity_provider_started", workerId: config.workerId })}\n`);
  try {
    while (!controller.signal.aborted) {
      try {
        const cycle = await runSimulationCapacityProviderCycle({
          adapter,
          client: taskClient,
          workerId: config.workerId,
          workerVersion: "simulation-capacity-provider/1",
          workerStartedAt: startedAt,
          leaseMs: config.leaseMs,
          offlineAfterMs: Math.max(30_000, config.pollIntervalMs * 3),
          hostname: os.hostname(),
          processId: process.pid
        }, controller.signal);
        status.cycles += 1;
        status.lastCompletedAt = new Date().toISOString();
        delete status.lastError;
        if (cycle.status === "processed") status.processed += 1;
        if (cycle.status === "empty") status.emptyPolls += 1;
        status.state = cycle.status === "draining" ? "draining" : "ready";
        await delay(config.pollIntervalMs, controller.signal);
      } catch (error) {
        if (controller.signal.aborted) break;
        status.failures += 1;
        status.state = "backing_off";
        status.lastError = error instanceof Error ? error.message : String(error);
        await delay(config.reconnectBackoffMs, controller.signal).catch(() => undefined);
      }
    }
  } finally {
    status.state = "stopped";
    await close(server);
  }
}

export function capacityProviderProcessConfig(env: NodeJS.ProcessEnv): CapacityProviderProcessConfig {
  const pollIntervalMs = integer(env.PLATFORM_SIMULATION_CAPACITY_PROVIDER_POLL_INTERVAL_MS ?? "5000", 1_000, 300_000, "poll interval");
  const leaseMs = integer(env.PLATFORM_SIMULATION_CAPACITY_PROVIDER_LEASE_MS ?? "120000", 30_000, 600_000, "lease");
  if (leaseMs <= pollIntervalMs * 2) throw new Error("capacity provider lease must exceed two poll intervals");
  return {
    apiBase: required(
      env.PLATFORM_SIMULATION_CAPACITY_PROVIDER_FOUNDRY_API_BASE,
      "PLATFORM_SIMULATION_CAPACITY_PROVIDER_FOUNDRY_API_BASE"
    ),
    foundryApiKeySource: simulationServiceApiKeySource({
      environmentName: "PLATFORM_SIMULATION_CAPACITY_PROVIDER_FOUNDRY_API_KEY",
      environmentValue: env.PLATFORM_SIMULATION_CAPACITY_PROVIDER_FOUNDRY_API_KEY,
      fileName: "PLATFORM_SIMULATION_CAPACITY_PROVIDER_FOUNDRY_API_KEY_FILE",
      fileValue: env.PLATFORM_SIMULATION_CAPACITY_PROVIDER_FOUNDRY_API_KEY_FILE
    }),
    providerEndpoint: required(env.PLATFORM_SIMULATION_CAPACITY_PROVIDER_ENDPOINT, "PLATFORM_SIMULATION_CAPACITY_PROVIDER_ENDPOINT"),
    providerApiKeySource: simulationServiceApiKeySource({
      environmentName: "PLATFORM_SIMULATION_CAPACITY_PROVIDER_API_KEY",
      environmentValue: env.PLATFORM_SIMULATION_CAPACITY_PROVIDER_API_KEY,
      fileName: "PLATFORM_SIMULATION_CAPACITY_PROVIDER_API_KEY_FILE",
      fileValue: env.PLATFORM_SIMULATION_CAPACITY_PROVIDER_API_KEY_FILE
    }),
    workerId: env.PLATFORM_SIMULATION_CAPACITY_PROVIDER_WORKER_ID?.trim() || `${os.hostname()}:${process.pid}`,
    leaseMs,
    pollIntervalMs,
    reconnectBackoffMs: integer(env.PLATFORM_SIMULATION_CAPACITY_PROVIDER_RECONNECT_BACKOFF_MS ?? "5000", 1_000, 300_000, "reconnect backoff"),
    managementHost: env.PLATFORM_SIMULATION_CAPACITY_PROVIDER_MANAGEMENT_HOST?.trim() || "0.0.0.0",
    managementPort: integer(env.PLATFORM_SIMULATION_CAPACITY_PROVIDER_MANAGEMENT_PORT ?? "8793", 1, 65_535, "management port")
  };
}

function managementServer(status: CapacityProviderProcessStatus): Server {
  return createServer((request, response) => {
    const path = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
    if (request.method !== "GET") return json(response, 405, { ok: false, error: "method not allowed" });
    if (path === "/healthz") return json(response, status.state === "stopped" ? 503 : 200, { ok: status.state !== "stopped", status });
    if (path === "/readyz") return json(response, status.state === "ready" ? 200 : 503, { ok: status.state === "ready", status });
    if (path === "/metrics") {
      const body = `${Object.entries({
        simulation_capacity_provider_cycles_total: status.cycles,
        simulation_capacity_provider_processed_total: status.processed,
        simulation_capacity_provider_empty_polls_total: status.emptyPolls,
        simulation_capacity_provider_failures_total: status.failures
      }).map(([name, value]) => `# TYPE ${name} counter\n${name} ${value}`).join("\n")}\n# EOF\n`;
      response.writeHead(200, { "content-type": "application/openmetrics-text; version=1.0.0; charset=utf-8", "content-length": Buffer.byteLength(body) });
      response.end(body);
      return;
    }
    return json(response, 404, { ok: false, error: "not found" });
  });
}

function required(value: string | undefined, label: string): string { if (!value?.trim()) throw new Error(`${label} is required`); return value.trim(); }
function integer(value: string, min: number, max: number, label: string): number { const parsed = Number(value); if (!Number.isInteger(parsed) || parsed < min || parsed > max) throw new Error(`capacity provider ${label} must be between ${min} and ${max}`); return parsed; }
function delay(ms: number, signal: AbortSignal): Promise<void> { return new Promise((resolve, reject) => { if (signal.aborted) return reject(signal.reason); const timer = setTimeout(resolve, ms); signal.addEventListener("abort", () => { clearTimeout(timer); reject(signal.reason); }, { once: true }); }); }
function json(response: import("node:http").ServerResponse, code: number, value: unknown): void { const body = JSON.stringify(value); response.writeHead(code, { "content-type": "application/json", "content-length": Buffer.byteLength(body) }); response.end(body); }
function listen(server: Server, host: string, port: number): Promise<void> { return new Promise((resolve, reject) => { server.once("error", reject); server.listen(port, host, () => { server.off("error", reject); resolve(); }); }); }
function close(server: Server): Promise<void> { return new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())); }
