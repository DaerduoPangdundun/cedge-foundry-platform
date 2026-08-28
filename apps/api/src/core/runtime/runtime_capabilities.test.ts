import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformRuntimeServices } from "./platform_runtime_services.js";
import { createPlatformRuntimeCapabilityRegistry, PLATFORM_SERVICE_CAPABILITIES } from "./runtime_capabilities.js";
import {
  SIMULATION_PENDING_RECOVERY_SCHEDULER_STATUS_CAPABILITY_ID,
  SIMULATION_WORKER_CLOSED_LOOP_SURFACE_CAPABILITY_ID
} from "../../platform/simulation/simulation_runtime_capability_descriptor.js";

describe("runtime service capability descriptors", () => {
  it("advertises the configuration-governed map runtime and health route without a service attachment", () => {
    const registry = createPlatformRuntimeCapabilityRegistry({} as PlatformRuntimeServices);
    const descriptor = registry.getDescriptor("core.map-runtime");
    assert.ok(descriptor);
    assert.equal(descriptor.service, undefined);
    assert.ok(descriptor.routes?.includes("/api/map/health"));
  });

  it("installs shared runtime rate limits through a dedicated capability", () => {
    const descriptor = PLATFORM_SERVICE_CAPABILITIES.find((capability) => capability.id === "core.rate-limits");
    const rateLimits = {};
    const installed = createPlatformRuntimeCapabilityRegistry({
      rateLimits
    } as unknown as PlatformRuntimeServices);
    const missing = createPlatformRuntimeCapabilityRegistry({} as PlatformRuntimeServices);

    assert.ok(descriptor);
    assert.equal(descriptor.service, "rateLimits");
    assert.equal(descriptor.routes, undefined);
    assert.equal(installed.has("core.rate-limits"), true);
    assert.equal(installed.getService("rateLimits"), rateLimits);
    assert.equal(missing.has("core.rate-limits"), false);
  });

  it("advertises Agent Studio runtime, harness, job, and budget routes", () => {
    const descriptor = PLATFORM_SERVICE_CAPABILITIES.find((capability) => capability.id === "core.agents");

    assert.ok(descriptor);
    assert.ok(descriptor.routes);
    assert.equal(descriptor.service, "agents");
    const routes = descriptor.routes ?? [];
    assert.equal(routes.includes("/api/agents/:agentId/provider-usage"), true);
    assert.equal(routes.includes("/api/agents/:agentId/provider-usage/alerts"), true);
    assert.equal(routes.includes("/api/agents/:agentId/runtime-budget-policy"), true);
    assert.equal(routes.includes("/api/agents/:agentId/conversations/:conversationId"), true);
    assert.equal(routes.includes("/api/agents/:agentId/harness-suites/:suiteId/jobs"), true);
    assert.equal(routes.includes("/api/agents/runtime-dynamic-node-queue"), true);
    assert.equal(routes.includes("/api/agents/:agentId/jobs/:jobId/progress/stream"), true);
    assert.equal(descriptor.readiness?.status, "partial");
    assert.equal(
      descriptor.readiness?.domains.some((domain) => domain.id === "ontology_native" && domain.status === "ready"),
      true
    );
    assert.equal(
      descriptor.readiness?.domains.some(
        (domain) =>
          domain.id === "orchestration" &&
          domain.status === "partial" &&
          domain.gaps?.some((gap) => gap.includes("owning agent_run job payload"))
      ),
      true
    );
    assert.equal(
      descriptor.readiness?.domains.some((domain) => domain.id === "harness" && domain.status === "ready"),
      true
    );
    assert.equal(
      descriptor.readiness?.domains.some(
        (domain) =>
          domain.id === "high_intensity_runtime" &&
          domain.evidence?.some((item) => item.includes("scoped progress fanout")) &&
          domain.evidence?.some((item) => item.includes("Redis JSON pub/sub")) &&
          domain.evidence?.some((item) => item.includes("active row storage")) &&
          domain.evidence?.some((item) => item.includes("terminalEvidence")) &&
          domain.evidence?.some((item) => item.includes("lifecycleAuthority.terminalRows")) &&
          domain.gaps?.some((gap) => gap.includes("Default-on cross-process progress bus")) &&
          domain.gaps?.some((gap) => gap.includes("terminal dynamic-node lifecycle ownership"))
      ),
      true
    );
  });

  it("advertises the agent job scheduler control surface", () => {
    const descriptor = PLATFORM_SERVICE_CAPABILITIES.find((capability) => capability.id === "core.agent-job-scheduler");

    assert.ok(descriptor);
    assert.equal(descriptor.service, "agentJobScheduler");
    assert.deepEqual(descriptor.routes, [
      "/api/runtime/agents/jobs/scheduler",
      "/api/runtime/agents/jobs/scheduler/start",
      "/api/runtime/agents/jobs/scheduler/stop",
      "/api/runtime/agents/jobs/scheduler/run",
      "/api/runtime/agents/jobs/dynamic-node-queue"
    ]);
  });

  it("advertises the agent session cleanup scheduler control surface", () => {
    const descriptor = PLATFORM_SERVICE_CAPABILITIES.find(
      (capability) => capability.id === "core.agent-session-cleanup-scheduler"
    );

    assert.ok(descriptor);
    assert.equal(descriptor.service, "agentSessionCleanupScheduler");
    assert.deepEqual(descriptor.routes, [
      "/api/runtime/agents/sessions/cleanup-scheduler",
      "/api/runtime/agents/sessions/cleanup-scheduler/start",
      "/api/runtime/agents/sessions/cleanup-scheduler/stop",
      "/api/runtime/agents/sessions/cleanup-scheduler/run"
    ]);
  });

  it("advertises the detached Simulation sandbox foundation", () => {
    const descriptor = PLATFORM_SERVICE_CAPABILITIES.find((capability) => capability.id === "core.simulation");

    assert.ok(descriptor);
    assert.equal(descriptor.service, "simulation");
    assert.equal(descriptor.readiness?.status, "partial");
    assert.equal(
      descriptor.readiness?.domains.some((domain) => domain.id === "detached_ledger" && domain.status === "ready"),
      true
    );
    assert.equal(
      descriptor.readiness?.domains.some(
        (domain) =>
          domain.id === "scale_path" && domain.gaps?.some((gap) => gap.includes("PostgreSQL simulation tables"))
      ),
      true
    );
    assert.deepEqual(descriptor.routes, [
      "/api/simulations/capabilities",
      "/api/simulations/scenarios",
      "/api/simulations/scenarios/:scenarioId",
      "/api/simulations/scenarios/:scenarioId/runs",
      "/api/simulation-runs/:runId",
      "/api/simulation-runs/:runId/ticks",
      "/api/simulation-runs/:runId/events",
      "/api/simulation-runs/:runId/metrics",
      "/api/simulation-runs/:runId/state"
    ]);
  });

  it("advertises the wired Simulation pending recovery scheduler without mutation routes", () => {
    const descriptor = PLATFORM_SERVICE_CAPABILITIES.find(
      (capability) => capability.id === SIMULATION_PENDING_RECOVERY_SCHEDULER_STATUS_CAPABILITY_ID
    );

    assert.ok(descriptor);
    assert.equal(descriptor.service, "simulation");
    assert.equal(descriptor.routes, undefined);
    assert.equal(
      descriptor.readiness?.domains.some(
        (domain) => domain.id === "status_snapshot_contract" && domain.status === "ready"
      ),
      true
    );
    assert.equal(
      descriptor.readiness?.domains.some(
        (domain) =>
          domain.id === "runtime_preset_wiring" &&
          domain.status === "ready" &&
          domain.evidence.some((item) => item.includes("canonical scheduler lifecycle"))
      ),
      true
    );
    assert.equal(descriptor.readiness?.status, "ready");
  });

  it("advertises Simulation worker closed-loop routes as a separate capability", () => {
    const descriptor = PLATFORM_SERVICE_CAPABILITIES.find(
      (capability) => capability.id === SIMULATION_WORKER_CLOSED_LOOP_SURFACE_CAPABILITY_ID
    );

    assert.ok(descriptor);
    assert.equal(descriptor.service, "simulation");
    assert.equal(
      descriptor.routes?.includes("/api/simulation-runs/:runId/worker-results/:resultId/output-replay"),
      true
    );
    assert.equal(
      descriptor.readiness?.domains.some((domain) => domain.id === "minimal_closed_loop" && domain.status === "ready"),
      true
    );
    assert.equal(
      descriptor.readiness?.domains.some(
        (domain) => domain.id === "production_operations" && domain.status === "partial"
      ),
      true
    );
  });

  it("installs Simulation extension metadata only with the simulation service", () => {
    const installed = createPlatformRuntimeCapabilityRegistry({
      simulation: {}
    } as unknown as PlatformRuntimeServices);
    const missing = createPlatformRuntimeCapabilityRegistry({} as PlatformRuntimeServices);

    assert.equal(installed.has(SIMULATION_PENDING_RECOVERY_SCHEDULER_STATUS_CAPABILITY_ID), true);
    assert.equal(installed.has(SIMULATION_WORKER_CLOSED_LOOP_SURFACE_CAPABILITY_ID), true);
    assert.equal(missing.has(SIMULATION_PENDING_RECOVERY_SCHEDULER_STATUS_CAPABILITY_ID), false);
    assert.equal(missing.has(SIMULATION_WORKER_CLOSED_LOOP_SURFACE_CAPABILITY_ID), false);
  });
});
