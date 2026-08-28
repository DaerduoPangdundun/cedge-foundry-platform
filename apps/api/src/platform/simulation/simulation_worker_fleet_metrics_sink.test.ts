import assert from "node:assert/strict";
import test from "node:test";
import { SIMULATION_WORKER_FLEET_OBSERVATION_SCHEMA_VERSION } from "#shared/simulation";
import type { SimulationWorkerFleetObservation } from "#shared/simulation";
import {
  createPrometheusSimulationWorkerFleetMetricsSink,
  prometheusFleetMetricsText
} from "./simulation_worker_fleet_metrics_sink.js";

const observation: SimulationWorkerFleetObservation = {
  schemaVersion: SIMULATION_WORKER_FLEET_OBSERVATION_SCHEMA_VERSION,
  observationId: "observation-one",
  observedAt: "2026-07-23T04:00:00.000Z",
  projectId: "project-one",
  policy: { schemaVersion: "platform.simulation-worker-alert-policy/v1", thresholds: { claimableJobsWarning: 10, utilizationWarningPercent: 90 } },
  summary: {
    registrations: { total: 1, ready: 1, draining: 0, blocked: 0, expired: 0 },
    capacity: { declaredSlots: 1, activeLeases: 0, availableSlots: 1, pools: 1, saturatedWorkers: 0, orphanedActiveLeases: 0 },
    jobs: { queued: 0, leased: 0, retry_wait: 0, succeeded: 1, failed: 0, cancelled: 0, expired: 0, conflict: 0, claimable: 0, activeLeases: 0, staleLeases: 0 }
  },
  alerts: []
};

test("exports the bounded fleet set without worker, lease, run, or job identities", () => {
  const text = prometheusFleetMetricsText(observation);
  assert.match(text, /^# HELP simulation_worker_registrations/m);
  assert.match(text, /# TYPE simulation_worker_fleet_alert_active gauge/);
  assert.equal(text.endsWith("# EOF\n"), true);
  for (const forbidden of ["workerId", "leaseId", "runId", "jobId", "observationId"]) {
    assert.equal(text.includes(forbidden), false);
  }
});

test("pushes only to an allowlisted governed endpoint", async () => {
  let request: { input: string; init: RequestInit } | undefined;
  const sink = createPrometheusSimulationWorkerFleetMetricsSink({
    endpoint: "https://metrics.example.test/fleet",
    allowedOrigins: ["https://metrics.example.test"],
    bearerToken: "secret",
    fetchImpl: async (input, init) => {
      request = { input: String(input), init: init ?? {} };
      return new Response(null, { status: 202 });
    }
  });
  await sink.publish(observation);
  assert.equal(request!.input, "https://metrics.example.test/fleet");
  assert.equal(request!.init.redirect, "error");
  assert.equal(
    (request!.init.headers as Record<string, string>)["content-type"],
    "application/openmetrics-text; version=1.0.0; charset=utf-8"
  );
  assert.equal((request!.init.headers as Record<string, string>).authorization, "Bearer secret");
  assert.throws(() => createPrometheusSimulationWorkerFleetMetricsSink({
    endpoint: "http://metrics.example.test/fleet",
    allowedOrigins: ["http://metrics.example.test"]
  }), /requires HTTPS/);
  assert.throws(() => createPrometheusSimulationWorkerFleetMetricsSink({
    endpoint: "https://evil.example.test/fleet",
    allowedOrigins: ["https://metrics.example.test"]
  }), /not allowlisted/);
});
