import type {
  SimulationProjectScope,
  SimulationWorkerFleetAlert,
  SimulationWorkerFleetAlertThresholds,
  SimulationWorkerFleetMetricSample,
  SimulationWorkerFleetMetricsResponse,
  SimulationWorkerOperationsResponse
} from "#shared/simulation";
import { SIMULATION_WORKER_ALERT_POLICY_SCHEMA_VERSION } from "#shared/simulation";
import type { SimulationWorkerOperationsService } from "./simulation_worker_operations_service.js";

export const DEFAULT_SIMULATION_WORKER_FLEET_ALERT_THRESHOLDS:
  SimulationWorkerFleetAlertThresholds = Object.freeze({
    claimableJobsWarning: 10,
    utilizationWarningPercent: 90
  });

export interface SimulationWorkerMetricsService {
  metrics(input: { scope?: SimulationProjectScope }): Promise<SimulationWorkerFleetMetricsResponse>;
}

export function createSimulationWorkerMetricsService(options: {
  operations: Pick<SimulationWorkerOperationsService, "operations">;
  thresholds?: SimulationWorkerFleetAlertThresholds;
}): SimulationWorkerMetricsService {
  const thresholds = normalizedThresholds(options.thresholds ?? DEFAULT_SIMULATION_WORKER_FLEET_ALERT_THRESHOLDS);
  return {
    async metrics(input) {
      // A one-row page is sufficient because the operations store computes the
      // summary over the complete project in SQL rather than from the page.
      const snapshot = await options.operations.operations({ limit: 1, scope: input.scope });
      return fleetMetricsResponse(snapshot, thresholds);
    }
  };
}

export function fleetMetricsResponse(
  snapshot: SimulationWorkerOperationsResponse,
  thresholds: SimulationWorkerFleetAlertThresholds = DEFAULT_SIMULATION_WORKER_FLEET_ALERT_THRESHOLDS
): SimulationWorkerFleetMetricsResponse {
  const normalized = normalizedThresholds(thresholds);
  const metrics = fleetMetricSamples(snapshot);
  const alerts = fleetAlerts(snapshot, normalized);
  return {
    ok: true,
    kind: "simulation_worker_fleet_metrics",
    generatedAt: snapshot.generatedAt,
    projectId: snapshot.projectId,
    policy: {
      schemaVersion: SIMULATION_WORKER_ALERT_POLICY_SCHEMA_VERSION,
      thresholds: normalized
    },
    metrics,
    alerts,
    summary: {
      warning: alerts.filter((alert) => alert.severity === "warning").length,
      critical: alerts.filter((alert) => alert.severity === "critical").length
    }
  };
}

export function fleetMetricSamples(
  snapshot: SimulationWorkerOperationsResponse
): SimulationWorkerFleetMetricSample[] {
  const labels = { projectId: snapshot.projectId };
  const { registrations, capacity, jobs } = snapshot.summary;
  return [
    ...(["ready", "draining", "blocked", "expired"] as const).map((status) => metric(
      "simulation_worker_registrations",
      "Worker registrations by effective health status.",
      registrations[status],
      { ...labels, status }
    )),
    ...(["declared", "active", "available"] as const).map((kind) => metric(
      "simulation_worker_capacity_slots",
      "Declared, active, and available worker execution slots.",
      kind === "declared" ? capacity.declaredSlots : kind === "active" ? capacity.activeLeases : capacity.availableSlots,
      { ...labels, kind }
    )),
    metric(
      "simulation_worker_capacity_utilization_percent",
      "Active worker leases as a percentage of declared capacity.",
      capacity.declaredSlots ? roundPercent(capacity.activeLeases / capacity.declaredSlots) : 0,
      labels
    ),
    metric("simulation_worker_pools", "Distinct worker pools registered in the project.", capacity.pools, labels),
    metric("simulation_worker_saturated_workers", "Ready workers with no available execution slots.", capacity.saturatedWorkers, labels),
    metric("simulation_worker_orphaned_active_leases", "Active job leases whose owning worker registration is not ready.", capacity.orphanedActiveLeases, labels),
    ...(["queued", "leased", "retry_wait", "succeeded", "failed", "cancelled", "expired", "conflict", "claimable"] as const)
      .map((status) => metric("simulation_worker_jobs", "Worker jobs by durable lifecycle state.", jobs[status], { ...labels, status })),
    metric("simulation_worker_job_active_leases", "Worker jobs with an unexpired execution lease.", jobs.activeLeases, labels),
    metric("simulation_worker_job_stale_leases", "Worker jobs whose execution lease has expired without reconciliation.", jobs.staleLeases, labels)
  ];
}

export function fleetAlerts(
  snapshot: SimulationWorkerOperationsResponse,
  thresholds: SimulationWorkerFleetAlertThresholds = DEFAULT_SIMULATION_WORKER_FLEET_ALERT_THRESHOLDS
): SimulationWorkerFleetAlert[] {
  const { capacity, jobs } = snapshot.summary;
  const utilization = capacity.declaredSlots ? roundPercent(capacity.activeLeases / capacity.declaredSlots) : 0;
  const alerts: SimulationWorkerFleetAlert[] = [];
  if (jobs.claimable >= thresholds.claimableJobsWarning) alerts.push({
    kind: "claimable_backlog",
    severity: "warning",
    message: "Claimable Simulation work exceeds the bounded backlog threshold.",
    observed: jobs.claimable,
    threshold: thresholds.claimableJobsWarning
  });
  if (jobs.claimable > 0 && capacity.availableSlots === 0) alerts.push({
    kind: "queue_without_capacity",
    severity: "critical",
    message: "Claimable Simulation work exists without ready execution capacity.",
    observed: jobs.claimable,
    threshold: 1
  });
  if (capacity.declaredSlots > 0 && utilization >= thresholds.utilizationWarningPercent) alerts.push({
    kind: "capacity_saturated",
    severity: "warning",
    message: "Simulation worker capacity utilization exceeds the warning threshold.",
    observed: utilization,
    threshold: thresholds.utilizationWarningPercent
  });
  if (jobs.staleLeases > 0) alerts.push({
    kind: "stale_job_leases",
    severity: "critical",
    message: "Simulation jobs have stale execution leases and require reconciliation.",
    observed: jobs.staleLeases,
    threshold: 1
  });
  if (capacity.orphanedActiveLeases > 0) alerts.push({
    kind: "orphaned_active_leases",
    severity: "critical",
    message: "Active Simulation leases are owned by workers without a ready registration.",
    observed: capacity.orphanedActiveLeases,
    threshold: 1
  });
  return alerts;
}

function metric(
  name: SimulationWorkerFleetMetricSample["name"],
  help: string,
  value: number,
  labels: Record<string, string>
): SimulationWorkerFleetMetricSample {
  return { name, type: "gauge", help, value, labels };
}

function normalizedThresholds(thresholds: SimulationWorkerFleetAlertThresholds): SimulationWorkerFleetAlertThresholds {
  if (!Number.isInteger(thresholds.claimableJobsWarning) || thresholds.claimableJobsWarning < 1 || thresholds.claimableJobsWarning > 100_000) {
    throw new Error("simulation worker claimableJobsWarning must be an integer between 1 and 100000");
  }
  if (!Number.isFinite(thresholds.utilizationWarningPercent) || thresholds.utilizationWarningPercent < 1 || thresholds.utilizationWarningPercent > 100) {
    throw new Error("simulation worker utilizationWarningPercent must be between 1 and 100");
  }
  return { ...thresholds };
}

function roundPercent(ratio: number): number {
  return Math.round(ratio * 10_000) / 100;
}
