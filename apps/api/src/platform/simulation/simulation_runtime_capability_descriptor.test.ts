import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  SIMULATION_PENDING_RECOVERY_SCHEDULER_STATUS_CAPABILITY,
  SIMULATION_PENDING_RECOVERY_SCHEDULER_STATUS_CAPABILITY_ID,
  SIMULATION_WORKER_CLOSED_LOOP_SURFACE_CAPABILITY,
  SIMULATION_WORKER_CLOSED_LOOP_SURFACE_CAPABILITY_ID
} from "./simulation_runtime_capability_descriptor.js";

describe("simulation runtime capability descriptor", () => {
  it("declares a stable pending recovery scheduler status capability", () => {
    const descriptor = SIMULATION_PENDING_RECOVERY_SCHEDULER_STATUS_CAPABILITY;

    assert.equal(descriptor.id, SIMULATION_PENDING_RECOVERY_SCHEDULER_STATUS_CAPABILITY_ID);
    assert.equal(descriptor.service, "simulation");
    assert.equal(descriptor.category, "core");
    assert.equal(descriptor.routes, undefined);
  });

  it("keeps status snapshot readiness separate from runtime preset wiring", () => {
    const domains = SIMULATION_PENDING_RECOVERY_SCHEDULER_STATUS_CAPABILITY.readiness?.domains ?? [];

    assert.equal(SIMULATION_PENDING_RECOVERY_SCHEDULER_STATUS_CAPABILITY.readiness?.status, "ready");
    assert.equal(domains.some((domain) =>
      domain.id === "status_snapshot_contract" &&
      domain.status === "ready" &&
      domain.evidence.some((item) => item.includes("defensive scheduler status snapshot"))
    ), true);
    assert.equal(domains.some((domain) =>
      domain.id === "runtime_preset_wiring" &&
      domain.status === "ready" &&
      domain.evidence.some((item) => item.includes("canonical scheduler lifecycle"))
    ), true);
    assert.equal(domains.some((domain) =>
      domain.id === "operations_surface" &&
      domain.status === "ready" &&
      domain.evidence.some((item) => item.includes("dependency health"))
    ), true);
  });

  it("does not advertise routes or operations controls", () => {
    const descriptor = SIMULATION_PENDING_RECOVERY_SCHEDULER_STATUS_CAPABILITY;

    assert.equal(descriptor.routes, undefined);
    assert.equal(descriptor.readiness?.next?.some((item) => item.includes("durable deployments")), true);
  });

  it("declares the read-only fleet surface without advertising scheduler ownership", () => {
    const descriptor = SIMULATION_WORKER_CLOSED_LOOP_SURFACE_CAPABILITY;

    assert.equal(descriptor.id, SIMULATION_WORKER_CLOSED_LOOP_SURFACE_CAPABILITY_ID);
    assert.equal(descriptor.service, "simulation");
    assert.equal(descriptor.routes?.includes(
      "/api/simulation-runs/:runId/worker-results/:resultId/output-replay"
    ), true);
    assert.equal(descriptor.routes?.includes("/api/simulation-workers/registrations"), true);
    assert.equal(descriptor.routes?.includes("/api/simulation-workers/metrics"), true);
    assert.equal(descriptor.routes?.includes("/api/simulation-workers/operations"), true);
    assert.equal(descriptor.routes?.includes("/api/simulation-workers/telemetry/observations"), true);
    assert.equal(descriptor.routes?.includes("/api/simulation-workers/telemetry/alert-events"), true);
    assert.equal(descriptor.routes?.includes("/api/simulation-workers/telemetry/sampler-coordination"), true);
    assert.equal(descriptor.routes?.includes("/api/simulation-workers/scaling/recommendation"), true);
    assert.equal(descriptor.routes?.includes("/api/simulation-workers/scaling/evaluations"), true);
    assert.equal(descriptor.routes?.includes("/api/simulation-workers/scaling/proposal-draft"), true);
    assert.equal(descriptor.routes?.includes("/api/simulation-workers/scaling/capacity-handoffs"), true);
    assert.equal(descriptor.routes?.includes("/api/simulation-workers/:workerId/heartbeat"), true);
    assert.equal(descriptor.readiness?.domains.some((domain) =>
      domain.id === "minimal_closed_loop" && domain.status === "ready"
    ), true);
    assert.equal(descriptor.readiness?.domains.some((domain) =>
      domain.id === "production_operations" &&
      domain.status === "partial" &&
      domain.evidence?.some((item) => item.includes("metrics adapter")) &&
      domain.evidence?.some((item) => item.includes("7/30-day retention")) &&
      domain.evidence?.some((item) => item.includes("stale-token fencing")) &&
      domain.evidence?.some((item) => item.includes("token-redacted")) &&
      domain.evidence?.some((item) => item.includes("simulation-ops")) &&
      domain.evidence?.some((item) => item.includes("profile-neutral Worker supervisor")) &&
      domain.evidence?.some((item) => item.includes("non-retrying blocked state")) &&
      domain.evidence?.some((item) => item.includes("horizontally scalable")) &&
      domain.evidence?.some((item) => item.includes("read-only secret-file mounts")) &&
      domain.evidence?.some((item) => item.includes("simulation-workers")) &&
      domain.evidence?.some((item) => item.includes("HTTP anti-corruption")) &&
      domain.evidence?.some((item) => item.includes("asymmetric stable windows")) &&
      domain.evidence?.some((item) => item.includes("blocked external-worker ActionType")) &&
      domain.evidence?.some((item) => item.includes("OpenMetrics sink")) &&
      domain.evidence?.some((item) => item.includes("Gotham renders")) &&
      domain.evidence?.some((item) => item.includes("server-derived owner principal")) &&
      domain.gaps?.some((gap) => gap.includes("service-account key"))
    ), true);
  });
});
