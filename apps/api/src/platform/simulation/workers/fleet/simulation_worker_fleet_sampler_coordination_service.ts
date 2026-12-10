import {
  SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_SCHEMA_VERSION,
  type SimulationWorkerFleetSamplerCoordinationRequest,
  type SimulationWorkerFleetSamplerCoordinationResponse,
  type SimulationWorkerFleetSamplerPublicState
} from "#shared/simulation";
import { SimulationServiceError } from "../../contracts/simulation_errors.js";
import type { SimulationWorkerFleetSamplerCoordinator } from "./simulation_worker_fleet_sampler_coordinator.js";

export interface SimulationWorkerFleetSamplerCoordinationService {
  coordinate(input: unknown): Promise<SimulationWorkerFleetSamplerCoordinationResponse>;
  status(): Promise<SimulationWorkerFleetSamplerCoordinationResponse>;
}

export function createSimulationWorkerFleetSamplerCoordinationService(options: {
  coordinator: SimulationWorkerFleetSamplerCoordinator;
}): SimulationWorkerFleetSamplerCoordinationService {
  return {
    async coordinate(input) {
      const request = coordinationRequest(input);
      if (request.action === "acquire") {
        const result = await options.coordinator.acquire(request);
        if (result.acquired) {
          return {
            ok: true,
            schemaVersion: SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_SCHEMA_VERSION,
            kind: "simulation_worker_fleet_sampler_coordination",
            action: "acquire",
            acquired: true,
            state: result.state
          };
        }
        return {
          ok: true,
          schemaVersion: SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_SCHEMA_VERSION,
          kind: "simulation_worker_fleet_sampler_coordination",
          action: "acquire",
          acquired: false,
          reason: result.reason,
          ...(result.state ? { state: result.state } : {})
        };
      }
      if (request.action === "complete") {
        const state = await options.coordinator.complete(request);
        return mutationResponse("complete", state);
      }
      const state = await options.coordinator.fail(request);
      return mutationResponse("fail", state);
    },
    async status() {
      const state = await options.coordinator.read();
      return {
        ok: true,
        schemaVersion: SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_SCHEMA_VERSION,
        kind: "simulation_worker_fleet_sampler_coordination",
        action: "status",
        ...(state ? { state } : {})
      };
    }
  };
}

function mutationResponse(
  action: "complete" | "fail",
  state: SimulationWorkerFleetSamplerPublicState | undefined
): SimulationWorkerFleetSamplerCoordinationResponse {
  return {
    ok: true,
    schemaVersion: SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_SCHEMA_VERSION,
    kind: "simulation_worker_fleet_sampler_coordination",
    action,
    accepted: Boolean(state),
    ...(state ? { state } : {})
  };
}

function coordinationRequest(input: unknown): SimulationWorkerFleetSamplerCoordinationRequest {
  if (!input || typeof input !== "object" || Array.isArray(input)) bad("request body must be an object");
  const value = input as Record<string, unknown>;
  if (value.schemaVersion !== SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_SCHEMA_VERSION) {
    bad("schema version is unsupported");
  }
  if (value.action === "acquire") {
    const request = {
      schemaVersion: SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_SCHEMA_VERSION,
      action: "acquire" as const,
      ownerId: text(value.ownerId, "ownerId", 200),
      now: timestamp(value.now, "now"),
      intervalMs: integer(value.intervalMs, "intervalMs", 10_000, 900_000),
      leaseMs: integer(value.leaseMs, "leaseMs", 10_000, 900_000)
    };
    if (request.intervalMs > request.leaseMs) bad("intervalMs must not exceed leaseMs");
    return request;
  }
  if (value.action === "complete") {
    return {
      schemaVersion: SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_SCHEMA_VERSION,
      action: "complete",
      leaseToken: text(value.leaseToken, "leaseToken", 200),
      completedAt: timestamp(value.completedAt, "completedAt"),
      failedProjectCount: integer(value.failedProjectCount, "failedProjectCount", 0, 1_000),
      sampledProjectCount: integer(value.sampledProjectCount, "sampledProjectCount", 0, 1_000)
    };
  }
  if (value.action === "fail") {
    return {
      schemaVersion: SIMULATION_WORKER_FLEET_SAMPLER_COORDINATION_SCHEMA_VERSION,
      action: "fail",
      leaseToken: text(value.leaseToken, "leaseToken", 200),
      failedAt: timestamp(value.failedAt, "failedAt"),
      error: text(value.error, "error", 500)
    };
  }
  return bad("action must be acquire, complete, or fail");
}

function text(value: unknown, field: string, max: number): string {
  if (typeof value !== "string" || !value.trim() || value.trim().length > max) {
    bad(`${field} must be non-empty and at most ${max} characters`);
  }
  return value.trim();
}

function timestamp(value: unknown, field: string): string {
  const result = text(value, field, 100);
  if (!Number.isFinite(Date.parse(result))) bad(`${field} must be an ISO timestamp`);
  return result;
}

function integer(value: unknown, field: string, min: number, max: number): number {
  if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) {
    bad(`${field} must be an integer between ${min} and ${max}`);
  }
  return value as number;
}

function bad(message: string): never {
  throw new SimulationServiceError(`simulation worker fleet sampler coordination ${message}`, 400);
}
