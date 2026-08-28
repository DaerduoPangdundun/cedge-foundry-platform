import {
  SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_ROUTE,
  SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_SCHEMA_VERSION,
  type SimulationWorkerFleetSamplerCoordinationRequest,
  type SimulationWorkerFleetSamplerCoordinationResponse
} from "#shared/simulation";
import type { SimulationWorkerFleetSamplerCoordinator } from "./simulation_worker_fleet_sampler_coordinator.js";

export function createHttpSimulationWorkerFleetSamplerCoordinator(options: {
  apiBase: string;
  apiKey: string;
  projectId: string;
  timeoutMs?: number;
  fetch?: typeof fetch;
}): SimulationWorkerFleetSamplerCoordinator {
  const fetcher = options.fetch ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 15_000;
  const endpoint = `${options.apiBase}${SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_ROUTE}?${new URLSearchParams({
    projectId: options.projectId
  })}`;

  async function request(
    method: "GET" | "POST",
    body?: SimulationWorkerFleetSamplerCoordinationRequest
  ): Promise<SimulationWorkerFleetSamplerCoordinationResponse> {
    const response = await fetcher(endpoint, {
      method,
      headers: {
        accept: "application/json",
        authorization: `Bearer ${options.apiKey}`,
        "x-requested-with": "XMLHttpRequest",
        ...(body ? { "content-type": "application/json" } : {})
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs)
    });
    const value = await response.json() as SimulationWorkerFleetSamplerCoordinationResponse | { error?: unknown };
    if (!response.ok) {
      const message = "error" in value && typeof value.error === "string" ? value.error : JSON.stringify(value);
      throw new Error(`fleet sampler coordination HTTP ${response.status}: ${message}`);
    }
    if (!("kind" in value) || value.kind !== "simulation_worker_fleet_sampler_coordination") {
      throw new Error("fleet sampler coordination returned an invalid response");
    }
    if (value.schemaVersion !== SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_SCHEMA_VERSION) {
      throw new Error("fleet sampler coordination returned an unsupported schema version");
    }
    return value;
  }

  return {
    async acquire(input) {
      const response = await request("POST", {
        schemaVersion: SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_SCHEMA_VERSION,
        action: "acquire",
        ...input
      });
      if (response.action !== "acquire") throw new Error("fleet sampler coordination action mismatch");
      if (response.acquired) {
        if (!response.state.leaseToken) throw new Error("fleet sampler coordination omitted its fencing token");
        return { acquired: true, state: response.state };
      }
      return {
        acquired: false,
        reason: response.reason,
        ...(response.state ? { state: response.state } : {})
      };
    },
    async complete(input) {
      const response = await request("POST", {
        schemaVersion: SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_SCHEMA_VERSION,
        action: "complete",
        ...input
      });
      if (response.action !== "complete") throw new Error("fleet sampler coordination action mismatch");
      return response.accepted ? response.state : undefined;
    },
    async fail(input) {
      const response = await request("POST", {
        schemaVersion: SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_SCHEMA_VERSION,
        action: "fail",
        ...input
      });
      if (response.action !== "fail") throw new Error("fleet sampler coordination action mismatch");
      return response.accepted ? response.state : undefined;
    },
    async read() {
      const response = await request("GET");
      if (response.action !== "status") throw new Error("fleet sampler coordination action mismatch");
      return response.state;
    }
  };
}
