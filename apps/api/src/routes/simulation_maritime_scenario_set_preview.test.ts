import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createPlatformSimulationService } from "../platform/simulation/platform_simulation.js";
import { createSimulationProfileDispatcher } from "../platform/simulation/profile-registry/simulation_profile_dispatcher.js";
import { createSimulationProfileRegistry } from "../platform/simulation/profile-registry/simulation_profile_registry.js";
import { createMaritimePortCallResilienceProfile } from "../platform/simulation/capabilities/maritime-port-call/maritime_port_call_resilience_profile.js";
import { MARITIME_PORT_CALL_RESILIENCE_PROFILE_MANIFEST } from "../platform/simulation/capabilities/maritime-port-call/maritime_port_call_resilience_profile_manifest.js";
import { simulationCapabilityProfileDigest } from "../platform/simulation/profile-registry/simulation_profile_contract.js";
import { createMaritimePortCallResilienceTickRunner } from "../platform/simulation/capabilities/maritime-port-call/maritime_port_call_resilience_runner.js";
import { createMemorySimulationWorkerStores } from "../platform/simulation/memory_simulation_worker_store.js";
import { createSimulationWorkerCallbackRuntimeHandler } from "../platform/simulation/simulation_worker_callback_runtime_handler.js";
import { createSimulationWorkerClaimRuntimeHandler } from "../platform/simulation/simulation_worker_claim_runtime_handler.js";
import { createSimulationWorkerJobEnqueueRuntimeHandler } from "../platform/simulation/simulation_worker_job_enqueue_runtime_handler.js";
import { createSimulationWorkerJobEnqueueService } from "../platform/simulation/simulation_worker_job_enqueue_service.js";
import { DEFAULT_SIMULATION_LIMITS } from "../platform/simulation/simulation_limits.js";
import { createMemorySimulationStore } from "../platform/simulation/simulation_store.js";
import { PLATFORM_PERMISSION_SIMULATION_WORKER_EXECUTE } from "../platform/identity/platform_auth.js";
import type { PlatformObjectRecord, PlatformSavedObjectSetResponse } from "#shared/objects";
import {
  SIMULATION_WORKER_OWNER_HEADER,
  SIMULATION_WORKER_PROFILE_CAPABILITY_SCHEMA_VERSION,
  SIMULATION_WORKER_REGISTRATION_SCHEMA_VERSION,
  SIMULATION_WORKER_TOKEN_HEADER
} from "#shared/simulation";
import {
  authService,
  projectService,
  type JsonObject,
  withSimulationApi
} from "./simulation_worker_closed_loop_test_helpers.js";

describe("simulation preview exchange route", () => {
  it("keeps Foundry source identities separate from a maritime projection", async () => {
    await withSimulationApi(async ({ request }) => {
      const response = await request("/api/simulations/exchanges/preview?projectId=project-one", {
        method: "POST",
        body: fixture()
      });
      assert.equal(response.status, 200, JSON.stringify(response.body));
      assert.equal(response.body.kind, "simulation_preview_exchange");
      assert.equal(response.body.schemaVersion, "platform.simulation-preview-exchange/v1");
      const projection = response.body.projection as JsonObject;
      const result = projection.payload as JsonObject;
      assert.equal(result.dataClass, "computed_projection");
      assert.equal(result.subjectCount, 3);
      assert.equal((result.truthBoundary as JsonObject).governance, "offline_or_shadow_no_external_write");
      assert.match(String(result.scenarioSetDigest), /^sha256:[a-f0-9]{64}$/);
      assert.equal(((response.body.sourceSnapshot as JsonObject).membershipVersion), "membership-route-v1");
      assert.equal(((response.body.scenario as JsonObject).assumptionsDataClass), "scenario_assumption");
      assert.equal(((response.body.evidence as JsonObject).status), "preview_only");
      assert.equal(((response.body.governance as JsonObject).externalWrites), false);
    }, context());
  });

  it("returns 400 when assumptions reference an object outside the declared source selection", async () => {
    await withSimulationApi(async ({ request }) => {
      const body = fixture();
      body.scenario.assumptions.portCalls[0].portCallId = "forged-call";
      const response = await request("/api/simulations/exchanges/preview?projectId=project-one", {
        method: "POST",
        body
      });
      assert.equal(response.status, 400);
      assert.match(String(response.body.error), /correspond exactly/);
    }, context());
  });

  it("fails closed before materialization when the caller carries a stale Profile contract", async () => {
    await withSimulationApi(async ({ request }) => {
      const body = fixture();
      body.simulationBinding.manifestDigest = `sha256:${"0".repeat(64)}`;
      const stale = await request("/api/simulations/exchanges/preview?projectId=project-one", { method: "POST", body });
      assert.equal(stale.status, 400);
      assert.match(String(stale.body.error), /manifest digest is stale/);

      body.simulationBinding.manifestDigest = simulationCapabilityProfileDigest(MARITIME_PORT_CALL_RESILIENCE_PROFILE_MANIFEST);
      body.simulationBinding.acceptedProjectionSchemaVersions = ["maritime.port_call_resilience.projection/v0"];
      const incompatibleProjection = await request("/api/simulations/exchanges/preview?projectId=project-one", { method: "POST", body });
      assert.equal(incompatibleProjection.status, 400);
      assert.match(String(incompatibleProjection.body.error), /does not accept projection schemaVersion/);
    }, context());
  });

  it("commits a standard Run ledger and restores the same exchange idempotently", async () => {
    const runtime = runContext();
    await withSimulationApi(async ({ request }) => {
      const body = fixture();
      body.governance.mode = "shadow";
      body.scenarioId = "scenario-exchange-route";
      body.runId = "run-exchange-route";
      body.snapshotId = "snapshot-exchange-route";
      const first = await request("/api/simulations/exchanges/runs?projectId=project-one", { method: "POST", body });
      assert.equal(first.status, 200, JSON.stringify(first.body));
      assert.equal(first.body.kind, "simulation_run_exchange");
      const run = first.body.run as JsonObject;
      assert.equal(run.runId, "run-exchange-route");
      assert.equal(run.currentTick, 1);
      assert.equal((run.profileBinding as JsonObject).profileId, "maritime.port_call_resilience/v1");
      assert.equal(((run.snapshot as JsonObject).lineage as JsonObject).profileManifestDigest, simulationCapabilityProfileDigest(MARITIME_PORT_CALL_RESILIENCE_PROFILE_MANIFEST));
      assert.deepEqual(((run.snapshot as JsonObject).lineage as JsonObject).acceptedProjectionSchemaVersions, ["maritime.port_call_resilience.projection/v1"]);
      const evidence = first.body.evidence as JsonObject;
      assert.equal((evidence.eventIds as unknown[]).length, 2);
      assert.equal((evidence.metricIds as unknown[]).length, 7);
      assert.equal((evidence.objectStateRefs as unknown[]).length, 1);
      assert.deepEqual(first.body.reused, { scenario: false, run: false, committedTick: false });

      const repeated = await request("/api/simulations/exchanges/runs?projectId=project-one", { method: "POST", body });
      assert.equal(repeated.status, 200, JSON.stringify(repeated.body));
      assert.equal((repeated.body.run as JsonObject).runId, run.runId);
      assert.equal((repeated.body.run as JsonObject).currentTick, 1);
      assert.deepEqual(repeated.body.reused, { scenario: true, run: true, committedTick: true });
      assert.equal(repeated.body.tick, undefined);
    }, runtime.context);
  });

  it("does not persist a preview-mode exchange through the run endpoint", async () => {
    const runtime = runContext();
    await withSimulationApi(async ({ request }) => {
      const response = await request("/api/simulations/exchanges/runs?projectId=project-one", { method: "POST", body: fixture() });
      assert.equal(response.status, 400);
      assert.match(String(response.body.error), /governance.mode=shadow/);
    }, runtime.context);
  });

  it("reconciles concurrent delivery without duplicating the committed ledger", async () => {
    const runtime = runContext();
    await withSimulationApi(async ({ request }) => {
      const body = fixture();
      body.governance.mode = "shadow";
      body.scenarioId = "scenario-concurrent-exchange";
      body.runId = "run-concurrent-exchange";
      body.snapshotId = "snapshot-concurrent-exchange";
      const [left, right] = await Promise.all([
        request("/api/simulations/exchanges/runs?projectId=project-one", { method: "POST", body }),
        request("/api/simulations/exchanges/runs?projectId=project-one", { method: "POST", body })
      ]);
      assert.equal(left.status, 200, JSON.stringify(left.body));
      assert.equal(right.status, 200, JSON.stringify(right.body));
      const evidence = await runtime.simulation.proposalEvidence({ runId: "run-concurrent-exchange", limit: 500 }, { projectId: "project-one" });
      assert.equal(evidence.evidence.eventIds.length, 2);
      assert.equal(evidence.evidence.metricIds.length, 7);
      assert.equal(evidence.evidence.objectStateRefs.length, 1);
      const committed = await runtime.simulation.getRun("run-concurrent-exchange", { projectId: "project-one" });
      assert.equal(committed?.run.currentTick, 1);
    }, runtime.context);
  });

  it("hands a frozen exchange to the durable worker loop and reconciles the committed result", async () => {
    const runtime = asyncRunContext();
    await withSimulationApi(async ({ request }) => {
      const capabilities = await request("/api/simulations/capabilities", { method: "GET" });
      assert.equal(capabilities.status, 200, JSON.stringify(capabilities.body));
      const profile = (capabilities.body.profiles as JsonObject[])[0];
      assert.deepEqual((profile.exchange as JsonObject).jobSchemaVersions, ["platform.simulation-exchange-job/v1"]);
      assert.deepEqual((profile.exchange as JsonObject).projectionSchemaVersions, ["maritime.port_call_resilience.projection/v1"]);
      const exchange = fixture();
      exchange.governance.mode = "shadow";
      exchange.scenarioId = "scenario-async-exchange";
      exchange.runId = "run-async-exchange";
      exchange.snapshotId = "snapshot-async-exchange";
      const body = {
        schemaVersion: "platform.simulation-exchange-job/v1",
        exchange,
        execution: { maxAttempts: 4 }
      };
      const exchangePath = "/api/simulations/exchanges/jobs?projectId=project-one&resourceId=workshop-one&resourceType=runtime-workshop";
      const accepted = await request(exchangePath, { method: "POST", body });
      assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
      assert.equal(accepted.body.kind, "simulation_exchange_job");
      assert.equal(accepted.body.status, "queued");
      assert.equal((accepted.body.run as JsonObject).currentTick, 0);
      assert.equal((accepted.body.run as JsonObject).resourceId, undefined, "exchange ledger remains project-scoped while source authorization is resource-scoped");
      assert.equal(((accepted.body.run as JsonObject).profileBinding as JsonObject).executionMode, "hybrid");
      assert.equal((accepted.body.job as JsonObject).status, "queued");
      assert.equal((accepted.body.job as JsonObject).maxAttempts, 4);

      const repeated = await request(exchangePath, { method: "POST", body });
      assert.equal(repeated.status, 200, JSON.stringify(repeated.body));
      assert.deepEqual(repeated.body.reused, { scenario: true, run: true, job: true });
      assert.equal((repeated.body.job as JsonObject).jobId, (accepted.body.job as JsonObject).jobId);

      const capability = {
        schemaVersion: SIMULATION_WORKER_PROFILE_CAPABILITY_SCHEMA_VERSION,
        profileId: MARITIME_PORT_CALL_RESILIENCE_PROFILE_MANIFEST.profileId,
        profileVersion: MARITIME_PORT_CALL_RESILIENCE_PROFILE_MANIFEST.profileVersion,
        manifestDigest: simulationCapabilityProfileDigest(MARITIME_PORT_CALL_RESILIENCE_PROFILE_MANIFEST),
        executionInputSchemaVersion: MARITIME_PORT_CALL_RESILIENCE_PROFILE_MANIFEST.inputSchemaVersion,
        exchangeInputSchemaVersion: "maritime.port_call_resilience.input/v1",
        projectionSchemaVersion: "maritime.port_call_resilience.projection/v1",
        rulePack: MARITIME_PORT_CALL_RESILIENCE_PROFILE_MANIFEST.rulePack
      };
      const registered = await request("/api/simulation-workers/registrations?projectId=project-one", {
        method: "POST",
        body: {
          schemaVersion: SIMULATION_WORKER_REGISTRATION_SCHEMA_VERSION,
          workerId: "resilience-worker-one",
          workerVersion: "1",
          capabilities: [capability],
          maxConcurrency: 1
        }
      });
      assert.equal(registered.status, 200, JSON.stringify(registered.body));

      const claim = await request("/api/simulation-workers/jobs/claim?projectId=project-one", {
        method: "POST",
        body: {
          capabilities: [capability],
          leaseMs: 60_000,
          registrationLeaseId: (registered.body.registration as JsonObject).lease
            ? ((registered.body.registration as JsonObject).lease as JsonObject).leaseId
            : undefined,
          runId: "run-async-exchange",
          tickIndex: 1,
          workerId: "resilience-worker-one"
        }
      });
      assert.equal(claim.status, 200, JSON.stringify(claim.body));
      assert.equal(claim.body.claimed, true);
      assert.equal(typeof claim.body.matchedCapabilityKey, "string");
      const execution = claim.body.execution as JsonObject;
      assert.equal((execution.profileBinding as JsonObject).profileId, "maritime.port_call_resilience/v1");
      assert.equal((execution.snapshot as JsonObject).snapshotId, "snapshot-async-exchange");

      const output = await createMaritimePortCallResilienceTickRunner().advance({
        currentState: execution.currentState as any[],
        run: execution as any,
        request: { simTime: "2026-07-23T02:00:00.000Z" },
        intents: [],
        limits: DEFAULT_SIMULATION_LIMITS,
        scope: { projectId: "project-one" }
      });
      const job = claim.body.job as JsonObject;
      const callback = await request(
        `/api/simulation-runs/run-async-exchange/worker-jobs/${String(job.jobId)}/ticks/1/result?projectId=project-one`,
        {
          method: "POST",
          headers: {
            [SIMULATION_WORKER_OWNER_HEADER]: "resilience-worker-one",
            [SIMULATION_WORKER_TOKEN_HEADER]: String(claim.body.leaseToken)
          },
          body: {
            jobId: job.jobId,
            runId: "run-async-exchange",
            tickIndex: 1,
            status: "completed",
            workerVersion: "maritime-resilience-worker/1",
            inputHash: job.inputHash,
            ...output
          }
        }
      );
      assert.equal(callback.status, 200, JSON.stringify(callback.body));
      assert.equal(callback.body.kind, "committed");

      const completed = await request(exchangePath, { method: "POST", body });
      assert.equal(completed.status, 200, JSON.stringify(completed.body));
      assert.equal(completed.body.status, "completed");
      assert.equal(completed.body.job, null);
      assert.equal(((completed.body.exchange as JsonObject).evidence as JsonObject).status, "committed_run");
      assert.equal((((completed.body.exchange as JsonObject).evidence as JsonObject).eventIds as unknown[]).length, 2);
      assert.equal((((completed.body.exchange as JsonObject).evidence as JsonObject).metricIds as unknown[]).length, 7);
    }, runtime.context);
  });
});

function context() {
  return {
    simulation: createPlatformSimulationService(),
    objects: {
      async getSavedObjectSet() { return savedObjectSet(); }
    },
    auth: authService("member_user", []),
    projects: projectService("member", "member_user")
  };
}

function runContext() {
  const registry = createSimulationProfileRegistry([createMaritimePortCallResilienceProfile()]);
  const simulation = createPlatformSimulationService({
    profileRegistry: registry,
    adapters: { tickRunner: createSimulationProfileDispatcher(registry) }
  });
  return {
    simulation,
    context: {
      simulation,
      objects: { async getSavedObjectSet() { return savedObjectSet(); } },
      auth: authService("member_user", [PLATFORM_PERMISSION_SIMULATION_WORKER_EXECUTE]),
      projects: projectService("member", "member_user")
    }
  };
}

function asyncRunContext() {
  const registry = createSimulationProfileRegistry([createMaritimePortCallResilienceProfile()]);
  const ledger = createMemorySimulationStore();
  const simulation = createPlatformSimulationService({
    store: ledger,
    storePersistence: "memory",
    profileRegistry: registry,
    adapters: { tickRunner: createSimulationProfileDispatcher(registry) }
  });
  const workerStores = createMemorySimulationWorkerStores();
  const workerClaims = createSimulationWorkerClaimRuntimeHandler({
    ledger,
    tokenId: () => "resilience-lease-token",
    workerStores
  });
  return {
    simulation,
    context: {
      simulation,
      objects: { async getSavedObjectSet() { return savedObjectSet(); } },
      auth: authService("member_user", [PLATFORM_PERMISSION_SIMULATION_WORKER_EXECUTE]),
      projects: {
        ...projectService("member", "member_user"),
        getResource: async (projectId: string, resourceId: string) => ({
          ok: true as const,
          kind: "platform_project_resource" as const,
          generatedAt: "2026-07-23T00:00:00.000Z",
          resource: {
            projectId,
            resourceId,
            resourceType: "runtime-workshop",
            name: "Workshop",
            kind: "workspace" as const,
            status: "active" as const,
            icon: "applications",
            tags: [],
            createdAt: "2026-07-23T00:00:00.000Z",
            createdBy: "member_user",
            updatedAt: "2026-07-23T00:00:00.000Z",
            updatedBy: "member_user"
          }
        })
      },
      workerJobEnqueues: createSimulationWorkerJobEnqueueRuntimeHandler({
        enqueueService: createSimulationWorkerJobEnqueueService({ jobs: workerStores.jobs }),
        ledger
      }),
      workerClaims,
      workerRegistrations: workerClaims,
      workerCallbacks: createSimulationWorkerCallbackRuntimeHandler({ ledger, profileRegistry: registry, workerStores })
    }
  };
}

function fixture(): any {
  return {
    schemaVersion: "platform.simulation-preview-exchange/v1",
    simulationBinding: {
      schemaVersion: "platform.simulation-profile-binding/v1",
      profileId: MARITIME_PORT_CALL_RESILIENCE_PROFILE_MANIFEST.profileId,
      profileVersion: MARITIME_PORT_CALL_RESILIENCE_PROFILE_MANIFEST.profileVersion,
      manifestDigest: simulationCapabilityProfileDigest(MARITIME_PORT_CALL_RESILIENCE_PROFILE_MANIFEST),
      inputSchemaVersion: "maritime.port_call_resilience.input/v1",
      acceptedProjectionSchemaVersions: ["maritime.port_call_resilience.projection/v1"],
      actionTypeIds: []
    },
    exchangeId: "exchange-route",
    projectId: "project-one",
    source: {
      kind: "saved_object_set",
      savedObjectSetId: "saved-object-set:route-port-calls",
      selectedObjects: ["call-a", "call-b", "call-c"].map((objectId) => ({ objectTypeId: "PortCall", objectId }))
    },
    scenario: {
      scenarioSetId: "scenario-set-route",
      profileId: "maritime.port_call_resilience/v1",
      inputSchemaVersion: "maritime.port_call_resilience.input/v1",
      horizonMinutes: 360,
      deterministicSeed: "route-seed",
      assumptions: {
        portCalls: [assignment("call-a", 0), assignment("call-b", 45), assignment("call-c", 80)],
        queuePrecedence: [
          { relationshipId: "a-b", beforePortCallId: "call-a", afterPortCallId: "call-b" },
          { relationshipId: "b-c", beforePortCallId: "call-b", afterPortCallId: "call-c" }
        ],
        berths: [{ berthId: "berth-a", capacity: 1 }],
        disruptions: [{
          disruptionId: "outage",
          kind: "resource_capacity_loss",
          startsAtMinute: 30,
          durationMinutes: 70,
          berthIds: ["berth-a"]
        }]
      },
      objectiveIds: ["expected_wait_minutes", "recovery_time_minutes"]
    },
    governance: { mode: "preview", externalWrites: false }
  };
}

function assignment(portCallId: string, plannedArrivalMinute: number) {
  return { portCallId, berthId: "berth-a", plannedArrivalMinute, serviceDurationMinutes: 30, priority: 0 };
}

function savedObjectSet(): PlatformSavedObjectSetResponse {
  const records: PlatformObjectRecord[] = ["call-a", "call-b", "call-c"].map((objectId, index) => ({
    objectTypeId: "PortCall",
    objectId,
    updatedAt: `2026-07-23T00:0${index}:00.000Z`,
    properties: { sourceId: "oceans-x" }
  }));
  return {
    ok: true,
    kind: "saved_object_set",
    generatedAt: "2026-07-23T01:00:00.000Z",
    objectSet: {
      objectSetId: "saved-object-set:route-port-calls",
      sourceObjectSetId: "object-set:route-port-calls",
      name: "Route port calls",
      projectId: "project-one",
      query: { objectTypeId: "PortCall", projectId: "project-one" },
      objectTypeId: "PortCall",
      total: records.length,
      objectIds: records.map((record) => record.objectId),
      membershipVersion: "membership-route-v1",
      savedAt: "2026-07-23T00:00:00.000Z",
      updatedAt: "2026-07-23T00:00:00.000Z"
    },
    records,
    access: { ok: true, mode: "use", checkedAt: "2026-07-23T01:00:00.000Z" }
  };
}
