import assert from "node:assert/strict";
import test from "node:test";
import type { SimulationWorkerFleetMetricsResponse } from "#shared/simulation";
import {
  simulationWorkerFleetOpenMetrics,
  simulationWorkerFleetSamplerRuntimeOpenMetrics
} from "./simulation_worker_fleet_openmetrics.js";

test("renders bounded OpenMetrics without worker or lease identities", () => {
  const response: SimulationWorkerFleetMetricsResponse = {
    ok: true,
    kind: "simulation_worker_fleet_metrics",
    generatedAt: "2026-07-23T04:00:00.000Z",
    projectId: "project-one",
    policy: {
      schemaVersion: "platform.simulation-worker-alert-policy/v1",
      thresholds: { claimableJobsWarning: 10, utilizationWarningPercent: 90 }
    },
    metrics: [{
      name: "simulation_worker_registrations",
      type: "gauge",
      help: "Worker registrations by effective health status.",
      value: 2,
      labels: { projectId: "project-one", status: "ready" }
    }],
    alerts: [{
      kind: "capacity_saturated",
      severity: "warning",
      message: "bounded",
      observed: 100,
      threshold: 90
    }],
    summary: { warning: 1, critical: 0 }
  };
  const output = simulationWorkerFleetOpenMetrics(response);
  assert.match(output, /# TYPE simulation_worker_registrations gauge/);
  assert.match(output, /simulation_worker_registrations\{projectId="project-one",status="ready"\} 2/);
  assert.match(output, /simulation_worker_fleet_alert_active\{kind="capacity_saturated",projectId="project-one",severity="warning"\} 1/);
  assert.match(output, /simulation_worker_fleet_alert_active\{kind="stale_job_leases",projectId="project-one",severity="critical"\} 0/);
  assert.match(output, /simulation_worker_fleet_snapshot_generated_timestamp_seconds\{projectId="project-one"\} 1784779200/);
  assert.equal(output.endsWith("# EOF\n"), true);
  assert.doesNotMatch(output, /workerId|leaseId|worker-one|lease-one/);
});

test("exports bounded supervisor metrics without owner or fencing identities", () => {
  const output = simulationWorkerFleetSamplerRuntimeOpenMetrics({
    enabled: true,
    inFlight: false,
    intervalMs: 60_000,
    maxBackoffMs: 900_000,
    cyclesCompleted: 4,
    cyclesDeferred: 2,
    cyclesFailed: 1,
    cyclesSkipped: 3,
    consecutiveFailures: 1,
    lastCompletedAt: "2026-07-23T04:00:00.000Z",
    nextEligibleAt: "2026-07-23T04:01:00.000Z",
    startedAt: "2026-07-23T03:00:00.000Z"
  }, {
    status: "degraded",
    reason: "partial_failure",
    intervalMs: 60_000
  });
  assert.match(output, /simulation_worker_fleet_sampler_cycles_total\{outcome="completed"\} 4/);
  assert.match(output, /simulation_worker_fleet_sampler_health\{reason="partial_failure",status="degraded"\} 1/);
  assert.doesNotMatch(output, /ownerId|leaseToken|projectId/);
});

test("rejects invalid names and non-finite values before export", () => {
  const base = {
    ok: true,
    kind: "simulation_worker_fleet_metrics",
    generatedAt: "2026-07-23T04:00:00.000Z",
    projectId: "project-one",
    policy: {
      schemaVersion: "platform.simulation-worker-alert-policy/v1",
      thresholds: { claimableJobsWarning: 10, utilizationWarningPercent: 90 }
    },
    alerts: [],
    summary: { warning: 0, critical: 0 }
  } as const;
  assert.throws(() => simulationWorkerFleetOpenMetrics({
    ...base,
    metrics: [{ name: "bad-name", type: "gauge", help: "bad", value: 1, labels: {} }]
  } as unknown as SimulationWorkerFleetMetricsResponse), /name is invalid/);
  assert.throws(() => simulationWorkerFleetOpenMetrics({
    ...base,
    metrics: [{ name: "valid_name", type: "gauge", help: "bad", value: Number.NaN, labels: {} }]
  } as unknown as SimulationWorkerFleetMetricsResponse), /not finite/);
});
