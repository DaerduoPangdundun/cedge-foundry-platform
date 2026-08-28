import type {
  GovernedExternalTaskClaimResponse,
  GovernedExternalTaskCompleteRequest,
  GovernedExternalTaskRunResponse,
  GovernedExternalTaskWorkerHeartbeatResponse
} from "#shared";
import { SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_GOVERNED_TASK_ID } from "#shared/simulation";

export interface SimulationCapacityProviderTaskClient {
  heartbeatWorker(input: {
    workerId: string;
    startedAt: string;
    offlineAfterMs: number;
    version: string;
    hostname?: string;
    processId?: number;
  }): Promise<GovernedExternalTaskWorkerHeartbeatResponse>;
  claim(input: { workerId: string; leaseMs: number }): Promise<GovernedExternalTaskClaimResponse>;
  heartbeat(runId: string, input: { workerId: string; leaseToken: string; leaseMs: number }): Promise<GovernedExternalTaskRunResponse>;
  complete(runId: string, input: GovernedExternalTaskCompleteRequest): Promise<GovernedExternalTaskRunResponse>;
}

export function createHttpSimulationCapacityProviderTaskClient(options: {
  apiBase: string;
  apiKey: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}): SimulationCapacityProviderTaskClient {
  const base = apiBase(options.apiBase);
  const apiKey = required(options.apiKey, "Foundry governed-task API key");
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = integer(options.timeoutMs, 1_000, 120_000, 15_000);
  async function post<T>(path: string, body: unknown): Promise<T> {
    let response: Response;
    try {
      response = await fetchImpl(new URL(path, base), {
        method: "POST",
        headers: { Accept: "application/json", Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs)
      });
    } catch (error) {
      throw new Error(`capacity provider task API transport failed: ${error instanceof Error ? error.message : String(error)}`);
    }
    const payload = await response.json().catch(() => ({})) as Record<string, unknown>;
    if (!response.ok) throw new Error(`capacity provider task API ${response.status}: ${typeof payload.error === "string" ? payload.error : response.statusText}`);
    return payload as T;
  }
  const supportedTaskIds = [SIMULATION_WORKER_FLEET_CAPACITY_CHANGE_GOVERNED_TASK_ID];
  return {
    heartbeatWorker: (input) => post("/api/runtime/governed-tasks/workers/heartbeat", { ...input, supportedTaskIds }),
    claim: (input) => post("/api/runtime/governed-tasks/claim", { ...input, supportedTaskIds }),
    heartbeat: (runId, input) => post(`/api/runtime/governed-tasks/${encodeURIComponent(runId)}/heartbeat`, input),
    complete: (runId, input) => post(`/api/runtime/governed-tasks/${encodeURIComponent(runId)}/complete`, input)
  };
}

function apiBase(value: string): URL {
  const url = new URL(value);
  const privateHttpHost = ["127.0.0.1", "localhost", "::1", "foundry-platform-app"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && privateHttpHost)) {
    throw new Error("capacity provider Foundry API base requires HTTPS outside loopback or the private Compose service name");
  }
  if (url.username || url.password || url.search || url.hash) throw new Error("capacity provider Foundry API base must not embed credentials, query, or fragment");
  return new URL(`${url.origin}/`);
}

function required(value: string, label: string): string {
  if (!value.trim()) throw new Error(`${label} is required`);
  return value.trim();
}

function integer(value: number | undefined, min: number, max: number, fallback: number): number {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`value must be an integer between ${min} and ${max}`);
  return value;
}
