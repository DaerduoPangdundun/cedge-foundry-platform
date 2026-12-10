import { createHash } from "node:crypto";
import type {
  SimulationProjectScope,
  SimulationWorkerFleetAlertThresholds,
  SimulationWorkerFleetAlertTransitionHistoryResponse,
  SimulationWorkerFleetMetricsResponse,
  SimulationWorkerFleetObservationHistoryResponse,
  SimulationWorkerFleetObservationWriteResponse,
  SimulationWorkerFleetTelemetryRetentionPolicy
} from "#shared/simulation";
import {
  SIMULATION_WORKER_FLEET_OBSERVATION_SCHEMA_VERSION,
  SIMULATION_WORKER_FLEET_TELEMETRY_RETENTION_SCHEMA_VERSION
} from "#shared/simulation";
import {
  DEFAULT_SIMULATION_WORKER_FLEET_ALERT_THRESHOLDS,
  fleetMetricsResponse
} from "./simulation_worker_metrics_service.js";
import type { SimulationWorkerOperationsService } from "./simulation_worker_operations_service.js";
import { SimulationServiceError } from "../../contracts/simulation_errors.js";
import type { SimulationWorkerTelemetryStore } from "../../stores/simulation_worker_store.js";

export const DEFAULT_SIMULATION_WORKER_FLEET_TELEMETRY_RETENTION:
  SimulationWorkerFleetTelemetryRetentionPolicy = Object.freeze({
    schemaVersion: SIMULATION_WORKER_FLEET_TELEMETRY_RETENTION_SCHEMA_VERSION,
    observationRetentionDays: 7,
    alertEventRetentionDays: 30,
    maxObservationsPerProject: 10_080,
    maxAlertEventsPerProject: 10_000
  });

export interface SimulationWorkerTelemetryService {
  metrics(input: { scope?: SimulationProjectScope }): Promise<SimulationWorkerFleetMetricsResponse>;
  record(input: {
    idempotencyKey: string;
    scope?: SimulationProjectScope;
  }): Promise<SimulationWorkerFleetObservationWriteResponse>;
  observationHistory(input: {
    beforeObservedAt?: string;
    beforeObservationId?: string;
    limit?: number;
    scope?: SimulationProjectScope;
  }): Promise<SimulationWorkerFleetObservationHistoryResponse>;
  alertTransitionHistory(input: {
    beforeTimestamp?: string;
    beforeEventId?: string;
    limit?: number;
    scope?: SimulationProjectScope;
  }): Promise<SimulationWorkerFleetAlertTransitionHistoryResponse>;
}

export function createSimulationWorkerTelemetryService(options: {
  operations: Pick<SimulationWorkerOperationsService, "operations">;
  telemetry: SimulationWorkerTelemetryStore;
  thresholds?: SimulationWorkerFleetAlertThresholds;
  retention?: SimulationWorkerFleetTelemetryRetentionPolicy;
  now?: () => string;
}): SimulationWorkerTelemetryService {
  const thresholds = options.thresholds ?? DEFAULT_SIMULATION_WORKER_FLEET_ALERT_THRESHOLDS;
  const retention = normalizedRetention(options.retention ?? DEFAULT_SIMULATION_WORKER_FLEET_TELEMETRY_RETENTION);
  const now = options.now ?? (() => new Date().toISOString());

  async function currentWithSnapshot(scope?: SimulationProjectScope) {
    const snapshot = await options.operations.operations({ limit: 1, scope });
    return { snapshot, metrics: fleetMetricsResponse(snapshot, thresholds) };
  }

  return {
    async metrics(input) {
      return (await currentWithSnapshot(input.scope)).metrics;
    },
    async record(input) {
      const { snapshot, metrics } = await currentWithSnapshot(input.scope);
      const observedAt = now();
      const requestKey = normalizedIdempotencyKey(input.idempotencyKey);
      const observation = {
        schemaVersion: SIMULATION_WORKER_FLEET_OBSERVATION_SCHEMA_VERSION,
        observationId: idempotentObservationId(snapshot.projectId, requestKey),
        observedAt,
        projectId: snapshot.projectId,
        policy: metrics.policy,
        summary: snapshot.summary,
        alerts: metrics.alerts
      };
      const stored = await options.telemetry.recordObservation(observation, retention, input.scope);
      return {
        ok: true,
        kind: "simulation_worker_fleet_observation_recorded",
        replayed: stored.replayed,
        generatedAt: stored.observation.observedAt,
        projectId: observation.projectId,
        retention,
        observation: stored.observation,
        transitions: stored.transitions
      };
    },
    async observationHistory(input) {
      const limit = boundedLimit(input.limit);
      validateCursor(input.beforeObservedAt, input.beforeObservationId, "observation");
      const projectId = requiredProjectId(input.scope);
      const page = await options.telemetry.listObservations({
        limit,
        ...(input.beforeObservedAt ? { beforeObservedAt: input.beforeObservedAt } : {}),
        ...(input.beforeObservationId ? { beforeObservationId: input.beforeObservationId } : {})
      }, input.scope);
      return {
        ok: true,
        kind: "simulation_worker_fleet_observation_history",
        generatedAt: now(),
        projectId,
        retention,
        items: page.observations,
        page: { limit, nextCursor: page.nextCursor ?? null }
      };
    },
    async alertTransitionHistory(input) {
      const limit = boundedLimit(input.limit);
      validateCursor(input.beforeTimestamp, input.beforeEventId, "alert event");
      const projectId = requiredProjectId(input.scope);
      const page = await options.telemetry.listAlertTransitions({
        limit,
        ...(input.beforeTimestamp ? { beforeTimestamp: input.beforeTimestamp } : {}),
        ...(input.beforeEventId ? { beforeEventId: input.beforeEventId } : {})
      }, input.scope);
      return {
        ok: true,
        kind: "simulation_worker_fleet_alert_transition_history",
        generatedAt: now(),
        projectId,
        retention,
        items: page.events,
        page: { limit, nextCursor: page.nextCursor ?? null }
      };
    }
  };
}

function normalizedIdempotencyKey(value: string): string {
  const normalized = value.trim();
  if (!normalized) {
    throw new SimulationServiceError("simulation worker telemetry idempotency key is required", 400);
  }
  if (normalized.length > 200) {
    throw new SimulationServiceError("simulation worker telemetry idempotency key exceeds 200 characters", 400);
  }
  return normalized;
}

function idempotentObservationId(projectId: string, key: string): string {
  const digest = createHash("sha256").update(`${projectId}\0${key}`, "utf8").digest("hex");
  return `simulation-worker-fleet-observation:idempotent:${digest}`;
}

function normalizedRetention(
  value: SimulationWorkerFleetTelemetryRetentionPolicy
): SimulationWorkerFleetTelemetryRetentionPolicy {
  if (value.schemaVersion !== SIMULATION_WORKER_FLEET_TELEMETRY_RETENTION_SCHEMA_VERSION) {
    throw new Error("simulation worker telemetry retention schema version is unsupported");
  }
  integerRange(value.observationRetentionDays, 1, 90, "observationRetentionDays");
  integerRange(value.alertEventRetentionDays, 1, 365, "alertEventRetentionDays");
  integerRange(value.maxObservationsPerProject, 1, 100_000, "maxObservationsPerProject");
  integerRange(value.maxAlertEventsPerProject, 1, 100_000, "maxAlertEventsPerProject");
  return { ...value };
}

function boundedLimit(limit: number | undefined): number {
  if (limit === undefined) return 100;
  integerRange(limit, 1, 500, "telemetry history limit");
  return limit;
}

function validateCursor(timestamp: string | undefined, id: string | undefined, label: string): void {
  if (Boolean(timestamp) !== Boolean(id)) {
    throw new SimulationServiceError(`simulation worker ${label} cursor requires timestamp and id`, 400);
  }
  if (timestamp && !Number.isFinite(Date.parse(timestamp))) {
    throw new SimulationServiceError(`simulation worker ${label} cursor timestamp is invalid`, 400);
  }
}

function requiredProjectId(scope?: SimulationProjectScope): string {
  const value = scope?.projectId?.trim();
  if (!value) throw new SimulationServiceError("simulation worker telemetry projectId is required", 400);
  return value;
}

function integerRange(value: number, min: number, max: number, label: string): void {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`simulation worker ${label} must be an integer between ${min} and ${max}`);
  }
}
