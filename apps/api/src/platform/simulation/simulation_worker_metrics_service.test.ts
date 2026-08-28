import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SimulationWorkerOperationsResponse } from "#shared/simulation";
import {
  createSimulationWorkerMetricsService,
  fleetAlerts,
  fleetMetricSamples
} from "./simulation_worker_metrics_service.js";

function snapshot(overrides: Partial<SimulationWorkerOperationsResponse["summary"]> = {}): SimulationWorkerOperationsResponse {
  return {
    ok: true,
    kind: "simulation_worker_operations",
    generatedAt: "2026-07-23T01:00:00.000Z",
    projectId: "project-one",
    items: [],
    page: { limit: 1, nextCursor: null },
    summary: {
      registrations: overrides.registrations ?? { total: 2, ready: 2, draining: 0, blocked: 0, expired: 0 },
      capacity: overrides.capacity ?? { declaredSlots: 4, activeLeases: 2, availableSlots: 2, pools: 1, saturatedWorkers: 0, orphanedActiveLeases: 0 },
      jobs: overrides.jobs ?? { queued: 0, leased: 2, retry_wait: 0, succeeded: 4, failed: 0, cancelled: 0, expired: 0, conflict: 0, claimable: 0, activeLeases: 2, staleLeases: 0 }
    }
  };
}

describe("simulation worker metrics service", () => {
  it("exports a bounded low-cardinality metric set without worker or lease identities", async () => {
    const source = snapshot();
    const service = createSimulationWorkerMetricsService({
      operations: { operations: async () => source }
    });
    const response = await service.metrics({ scope: { projectId: "project-one" } });

    assert.equal(response.kind, "simulation_worker_fleet_metrics");
    assert.equal(response.metrics.length, 22);
    assert.equal(response.alerts.length, 0);
    assert.equal(response.metrics.find((sample) => sample.name === "simulation_worker_capacity_utilization_percent")?.value, 50);
    assert.equal(response.metrics.every((sample) => !Object.hasOwn(sample.labels, "workerId") && !Object.hasOwn(sample.labels, "leaseId")), true);
    assert.deepEqual(response.policy.thresholds, { claimableJobsWarning: 10, utilizationWarningPercent: 90 });
  });

  it("raises deterministic backlog, capacity, stale, and orphan alerts", () => {
    const source = snapshot({
      capacity: { declaredSlots: 2, activeLeases: 2, availableSlots: 0, pools: 1, saturatedWorkers: 2, orphanedActiveLeases: 1 },
      jobs: { queued: 12, leased: 2, retry_wait: 0, succeeded: 0, failed: 0, cancelled: 0, expired: 0, conflict: 0, claimable: 12, activeLeases: 2, staleLeases: 1 }
    });

    assert.deepEqual(fleetAlerts(source).map((alert) => alert.kind), [
      "claimable_backlog",
      "queue_without_capacity",
      "capacity_saturated",
      "stale_job_leases",
      "orphaned_active_leases"
    ]);
    assert.equal(fleetMetricSamples(source).some((sample) => sample.labels.status === "claimable" && sample.value === 12), true);
  });

  it("fails construction for unbounded alert thresholds", () => {
    assert.throws(() => createSimulationWorkerMetricsService({
      operations: { operations: async () => snapshot() },
      thresholds: { claimableJobsWarning: 0, utilizationWarningPercent: 101 }
    }), /claimableJobsWarning/);
  });
});
