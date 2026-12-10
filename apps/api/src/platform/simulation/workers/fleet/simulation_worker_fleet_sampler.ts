import type { SimulationWorkerTelemetryService } from "../services/simulation_worker_telemetry_service.js";
import type { SimulationWorkerFleetMetricsSink } from "./simulation_worker_fleet_metrics_sink.js";
import type {
  SimulationWorkerFleetSamplerCoordinator,
  SimulationWorkerFleetSamplerPublicState
} from "./simulation_worker_fleet_sampler_coordinator.js";

export interface SimulationWorkerFleetSamplerProjectResult {
  projectId: string;
  status: "recorded" | "failed";
  replayed?: boolean;
  observationId?: string;
  error?: string;
}

export type SimulationWorkerFleetSamplerOutcome =
  | { kind: "skipped"; reason: "lease_held" | "backoff"; state?: SimulationWorkerFleetSamplerPublicState }
  | {
      kind: "ran";
      ownerId: string;
      sampledAt: string;
      windowStartedAt: string;
      projects: SimulationWorkerFleetSamplerProjectResult[];
      state: SimulationWorkerFleetSamplerPublicState;
    };

export async function runSimulationWorkerFleetSamplerOnce(input: {
  coordinator: SimulationWorkerFleetSamplerCoordinator;
  intervalMs: number;
  leaseMs: number;
  listProjectIds: () => Promise<string[]>;
  now: string;
  ownerId: string;
  sink?: SimulationWorkerFleetMetricsSink;
  telemetry: Pick<SimulationWorkerTelemetryService, "record">;
}): Promise<SimulationWorkerFleetSamplerOutcome> {
  validateInput(input);
  const acquired = await input.coordinator.acquire({
    intervalMs: input.intervalMs,
    leaseMs: input.leaseMs,
    now: input.now,
    ownerId: input.ownerId
  });
  if (acquired.acquired === false) {
    return { kind: "skipped", reason: acquired.reason, ...(acquired.state ? { state: acquired.state } : {}) };
  }
  const lease = acquired.state;
  try {
    const projectIds = normalizedProjectIds(await input.listProjectIds());
    const windowStartedAt = samplingWindowStart(input.now, input.intervalMs);
    const projects: SimulationWorkerFleetSamplerProjectResult[] = [];
    for (const projectId of projectIds) {
      let recorded: Awaited<ReturnType<SimulationWorkerTelemetryService["record"]>> | undefined;
      try {
        recorded = await input.telemetry.record({
          idempotencyKey: `fleet-sampler:${input.intervalMs}:${windowStartedAt}`,
          scope: { projectId }
        });
        await input.sink?.publish(recorded.observation);
        projects.push({
          projectId,
          status: "recorded",
          replayed: recorded.replayed,
          observationId: recorded.observation.observationId
        });
      } catch (error) {
        projects.push({
          projectId,
          status: "failed",
          error: errorMessage(error),
          ...(recorded ? { replayed: recorded.replayed, observationId: recorded.observation.observationId } : {})
        });
      }
    }
    const state = await input.coordinator.complete({
      completedAt: input.now,
      failedProjectCount: projects.filter((project) => project.status === "failed").length,
      leaseToken: lease.leaseToken,
      sampledProjectCount: projects.filter((project) => project.status === "recorded").length
    });
    if (!state) throw new Error("fleet sampler lease was lost before completion");
    return { kind: "ran", ownerId: input.ownerId, sampledAt: input.now, windowStartedAt, projects, state };
  } catch (error) {
    await input.coordinator.fail({
      error: errorMessage(error),
      failedAt: input.now,
      leaseToken: lease.leaseToken
    });
    throw error;
  }
}

export function samplingWindowStart(now: string, intervalMs: number): string {
  const timestamp = Date.parse(now);
  if (!Number.isFinite(timestamp)) throw new Error("fleet sampler now is invalid");
  if (!Number.isInteger(intervalMs) || intervalMs < 10_000 || intervalMs > 900_000) {
    throw new Error("fleet sampler intervalMs must be between 10000 and 900000");
  }
  return new Date(Math.floor(timestamp / intervalMs) * intervalMs).toISOString();
}

function normalizedProjectIds(values: string[]): string[] {
  const projects = Array.from(new Set(values.map((value) => value.trim()).filter(Boolean))).sort();
  if (projects.length > 1_000) throw new Error("fleet sampler project batch exceeds 1000");
  return projects;
}

function validateInput(input: { intervalMs: number; leaseMs: number; now: string; ownerId: string }): void {
  samplingWindowStart(input.now, input.intervalMs);
  if (!input.ownerId.trim()) throw new Error("fleet sampler ownerId is required");
  if (!Number.isInteger(input.leaseMs) || input.leaseMs < input.intervalMs || input.leaseMs > 900_000) {
    throw new Error("fleet sampler leaseMs must cover one interval and remain at most 900000");
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
