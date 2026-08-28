import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMemorySimulationWorkerStores } from "./memory_simulation_worker_store.js";
import { createMemorySimulationStore } from "./memory_simulation_store.js";
import { normalizeSimulationWorkerClaimRequest } from "./simulation_worker_claim_contract.js";
import {
  createSimulationWorkerClaimRuntimeHandler
} from "./simulation_worker_claim_runtime_handler.js";
import type { SimulationWorkerJobRecord } from "./simulation_worker_job_lifecycle.js";
import {
  SIMULATION_WORKER_PROFILE_CAPABILITY_SCHEMA_VERSION,
  SIMULATION_WORKER_REGISTRATION_SCHEMA_VERSION,
  simulationWorkerProfileCapabilityKey,
  type SimulationWorkerProfileCapability
} from "#shared/simulation";

describe("simulation worker claim runtime handler", () => {
  it("claims an available job with generated token and expiry", async () => {
    const workerStores = createMemorySimulationWorkerStores();
    await workerStores.jobs.createJob(jobFixture());
    const handler = createSimulationWorkerClaimRuntimeHandler({
      now: () => T1,
      tokenId: () => "lease-token-one",
      workerStores
    });
    const registration = await registerWorker(handler);

    const outcome = await handler.claimNextJob({
      actor: "worker-principal",
      scope: { projectId: "project-one" },
      request: normalizeSimulationWorkerClaimRequest({
        body: { leaseMs: 60_000, registrationLeaseId: registration.registration.lease.leaseId, workerId: "worker-one" }
      })
    });

    assert.equal(outcome.claimed, true);
    assert.equal(outcome.job?.jobId, "job-one");
    assert.equal(outcome.leaseOwner, "worker-one");
    assert.equal(outcome.leaseToken, "lease-token-one");
    assert.equal(outcome.leaseExpiresAt, T2);
    assert.equal((await workerStores.jobs.getJob("job-one"))?.status, "leased");
  });

  it("returns an empty claim when no job is available", async () => {
    const handler = createSimulationWorkerClaimRuntimeHandler({
      now: () => T1,
      tokenId: () => "lease-token-one",
      workerStores: createMemorySimulationWorkerStores()
    });
    const registration = await registerWorker(handler);

    const outcome = await handler.claimNextJob({
      actor: "worker-principal",
      scope: { projectId: "project-one" },
      request: normalizeSimulationWorkerClaimRequest({
        body: { registrationLeaseId: registration.registration.lease.leaseId, workerId: "worker-one" }
      })
    });

    assert.deepEqual(outcome, {
      claimed: false,
      job: null,
      kind: "simulation_worker_claim"
    });
  });

  it("rejects an arbitrary worker id without a principal-owned registration lease", async () => {
    const workerStores = createMemorySimulationWorkerStores();
    await workerStores.jobs.createJob(jobFixture());
    const handler = createSimulationWorkerClaimRuntimeHandler({ workerStores });

    await assert.rejects(
      () => handler.claimNextJob({
        actor: "worker-principal",
        scope: { projectId: "project-one" },
        request: normalizeSimulationWorkerClaimRequest({
          body: {
            registrationLeaseId: "forged-registration-lease",
            workerId: "unregistered-worker"
          }
        })
      }),
      /simulation worker registration not found/
    );
    assert.equal((await workerStores.jobs.getJob("job-one"))?.status, "queued");
  });

  it("leases a Profile-bound job only to an exactly compatible worker", async () => {
    const workerStores = createMemorySimulationWorkerStores();
    const capability = capabilityFixture();
    await workerStores.jobs.createJob(jobFixture({
      requiredCapabilities: [capability],
      requiredCapabilityKeys: [simulationWorkerProfileCapabilityKey(capability)]
    }));
    const handler = createSimulationWorkerClaimRuntimeHandler({ workerStores });
    const scope = { projectId: "project-one" };
    const wrongRegistration = await handler.register({
      actor: "wrong-principal",
      scope,
      request: {
        schemaVersion: SIMULATION_WORKER_REGISTRATION_SCHEMA_VERSION,
        workerId: "wrong-worker",
        workerVersion: "1",
        capabilities: [{ ...capability, manifestDigest: "sha256:stale" }]
      }
    });

    const incompatible = await handler.claimNextJob({
      actor: "wrong-principal",
      scope,
      request: normalizeSimulationWorkerClaimRequest({
        body: { workerId: "wrong-worker", registrationLeaseId: wrongRegistration.registration.lease.leaseId, capabilities: [{ ...capability, manifestDigest: "sha256:stale" }] }
      })
    });
    assert.equal(incompatible.claimed, false);
    assert.equal((await workerStores.jobs.getJob("job-one"))?.status, "queued");

    const compatibleRegistration = await handler.register({
      actor: "compatible-principal",
      scope,
      request: {
        schemaVersion: SIMULATION_WORKER_REGISTRATION_SCHEMA_VERSION,
        workerId: "compatible-worker",
        workerVersion: "1",
        capabilities: [capability]
      }
    });
    const compatible = await handler.claimNextJob({
      actor: "compatible-principal",
      scope,
      request: normalizeSimulationWorkerClaimRequest({
        body: { workerId: "compatible-worker", registrationLeaseId: compatibleRegistration.registration.lease.leaseId, capabilities: [capability] }
      })
    });
    assert.equal(compatible.claimed, true);
    assert.equal(compatible.matchedCapabilityKey, simulationWorkerProfileCapabilityKey(capability));
  });

  it("supplies a read-only frozen execution context when a ledger is attached", async () => {
    const workerStores = createMemorySimulationWorkerStores();
    const ledger = createMemorySimulationStore();
    await ledger.createRun({ runId: "run-one", projectId: "project-one", scenarioId: "scenario-one", status: "created", clockMode: "manual", currentTick: 0, parameters: { scenario: "synthetic" }, snapshot: { snapshotId: "snapshot-one" }, createdAt: T0, updatedAt: T0, profileBinding: { profileId: "maritime.port_call_decision/v1", profileVersion: "1", inputSchemaVersion: "1", executionMode: "inline", rulePack: { id: "maritime", version: "1" }, parametersHash: "sha256:params" } });
    await workerStores.jobs.createJob(jobFixture());
    const handler = createSimulationWorkerClaimRuntimeHandler({ ledger, now: () => T1, workerStores });
    const registration = await registerWorker(handler);
    const outcome = await handler.claimNextJob({
      actor: "worker-principal",
      scope: { projectId: "project-one" },
      request: normalizeSimulationWorkerClaimRequest({ body: { registrationLeaseId: registration.registration.lease.leaseId, workerId: "worker-one" } })
    });
    assert.equal(outcome.claimed, true);
    assert.equal(outcome.execution?.profileBinding?.profileId, "maritime.port_call_decision/v1");
    assert.equal(outcome.execution?.snapshot.snapshotId, "snapshot-one");
    assert.deepEqual(outcome.execution?.parameters, { scenario: "synthetic" });
  });

  it("fails closed rather than give a worker a truncated state context", async () => {
    const workerStores = createMemorySimulationWorkerStores();
    await workerStores.jobs.createJob(jobFixture());
    const ledger = {
      getRun: async () => ({ runId: "run-one", scenarioId: "scenario-one", status: "created" as const, clockMode: "manual" as const, currentTick: 0, parameters: {}, snapshot: {}, createdAt: T0, updatedAt: T0 }),
      listState: async () => Array.from({ length: 10_000 }, (_, index) => ({ runId: "run-one", objectId: String(index), objectTypeId: "PortCall", tickIndex: 0, state: {}, derivedMetrics: {}, updatedAt: T0 }))
    };
    const handler = createSimulationWorkerClaimRuntimeHandler({ ledger, workerStores });
    const registration = await registerWorker(handler);
    await assert.rejects(
      () => handler.claimNextJob({
        actor: "worker-principal",
        scope: { projectId: "project-one" },
        request: normalizeSimulationWorkerClaimRequest({ body: { registrationLeaseId: registration.registration.lease.leaseId, workerId: "worker-one" } })
      }),
      /state-row safety limit/
    );
    const job = await workerStores.jobs.getJob("job-one");
    assert.equal(job?.status, "queued");
    assert.equal(job?.attempt, 0);
    assert.equal(job?.leaseToken, undefined);
    assert.match(job?.lastError ?? "", /claim delivery preparation failed.*state-row safety limit/);
  });
});

const T0 = "2026-06-25T00:00:00.000Z";
const T1 = "2026-06-25T00:01:00.000Z";
const T2 = "2026-06-25T00:02:00.000Z";

function jobFixture(patch: Partial<SimulationWorkerJobRecord> = {}): SimulationWorkerJobRecord {
  return {
    attempt: 0,
    createdAt: T0,
    jobId: "job-one",
    maxAttempts: 2,
    projectId: "project-one",
    runId: "run-one",
    scenarioId: "scenario-one",
    status: "queued",
    tickIndex: 1,
    updatedAt: T0,
    ...patch
  };
}

function capabilityFixture(): SimulationWorkerProfileCapability {
  return {
    schemaVersion: SIMULATION_WORKER_PROFILE_CAPABILITY_SCHEMA_VERSION,
    profileId: "maritime.port_call_resilience/v1",
    profileVersion: "1",
    manifestDigest: "sha256:manifest",
    executionInputSchemaVersion: "platform.simulation-scenario-set/v1",
    exchangeInputSchemaVersion: "maritime.input/v1",
    projectionSchemaVersion: "maritime.projection/v1",
    rulePack: { id: "maritime.rule-pack", version: "1" }
  };
}

async function registerWorker(
  handler: ReturnType<typeof createSimulationWorkerClaimRuntimeHandler>,
  workerId = "worker-one"
) {
  return handler.register({
    actor: "worker-principal",
    scope: { projectId: "project-one" },
    request: {
      schemaVersion: SIMULATION_WORKER_REGISTRATION_SCHEMA_VERSION,
      workerId,
      workerVersion: "1",
      capabilities: [capabilityFixture()]
    }
  });
}
