import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  SimulationRun,
  SimulationWorkerResultEnvelope
} from "#shared/simulation";
import {
  SIMULATION_WORKER_PROFILE_CAPABILITY_SCHEMA_VERSION,
  SIMULATION_WORKER_REGISTRATION_SCHEMA_VERSION
} from "#shared/simulation";
import { createMemorySimulationStore } from "./memory_simulation_store.js";
import { createMemorySimulationWorkerStores } from "./memory_simulation_worker_store.js";
import { normalizeSimulationWorkerCallbackRequest } from "./simulation_worker_callback_contract.js";
import {
  createSimulationWorkerCallbackRuntimeHandler
} from "./simulation_worker_callback_runtime_handler.js";
import type { SimulationWorkerJobRecord } from "./simulation_worker_job_lifecycle.js";
import type {
  SimulationWorkerCallbackOutputReplayWriter
} from "./simulation_worker_callback_service.js";
import { createSimulationProfileRegistry } from "./profile-registry/simulation_profile_registry.js";
import { simulationProfileParametersHash } from "./profile-registry/simulation_profile_parameters_hash.js";
import { simulationCapabilityProfileDigest } from "./profile-registry/simulation_profile_contract.js";
import { createSimulationWorkerRegistrationService } from "./simulation_worker_registration_service.js";

describe("simulation worker callback runtime handler", () => {
  it("loads the run and delegates callback work through the service flow", async () => {
    const ledger = createMemorySimulationStore();
    const workerStores = createMemorySimulationWorkerStores();
    const outputReplays = outputReplayWriterFixture();
    await ledger.createRun(runFixture());
    await workerStores.jobs.createJob(jobFixture());
    await registerWorker(workerStores);
    const handler = createSimulationWorkerCallbackRuntimeHandler({
      ledger,
      now: () => T1,
      outputReplays,
      workerStores
    });

    const outcome = await handler.handleCallback({
      actor: "worker-principal",
      callback: callbackFixture(),
      scope: { projectId: "project-one" }
    });

    assert.equal(outcome.kind, "committed");
    assert.equal(outcome.result.status, "committed");
    const storedRun = await ledger.getRun("run-one");
    assert.equal(storedRun?.currentTick, 1);
    assert.equal(storedRun?.ledger?.authority, "backend_ledger");
    assert.equal(storedRun?.ledger?.committedTicks, 1);
    assert.equal(storedRun?.ledger?.lastCommittedTick, 1);
    assert.equal(outputReplays.calls.length, 1);
    assert.match(outputReplays.calls[0]?.resultId ?? "", /^simulation-worker-result:/);
  });

  it("replays duplicate committed callbacks without generating a second result", async () => {
    const ledger = createMemorySimulationStore();
    const workerStores = createMemorySimulationWorkerStores();
    const outputReplays = outputReplayWriterFixture();
    await ledger.createRun(runFixture());
    await workerStores.jobs.createJob(jobFixture());
    await registerWorker(workerStores);
    const handler = createSimulationWorkerCallbackRuntimeHandler({
      ledger,
      now: () => T1,
      outputReplays,
      workerStores
    });

    const first = await handler.handleCallback({
      actor: "worker-principal",
      callback: callbackFixture(),
      scope: { projectId: "project-one" }
    });
    const second = await handler.handleCallback({
      actor: "worker-principal",
      callback: callbackFixture(),
      scope: { projectId: "project-one" }
    });

    assert.equal(first.kind, "committed");
    assert.equal(second.kind, "replayed");
    assert.equal(second.result.resultId, first.result.resultId);
    assert.equal(outputReplays.calls.length, 1);
    assert.equal((await workerStores.results.listResultsForJob("job-one", 10)).length, 1);
    assert.equal((await ledger.getRun("run-one"))?.currentTick, 1);
  });

  it("returns a stable not found error when the callback run is missing", async () => {
    const handler = createSimulationWorkerCallbackRuntimeHandler({
      ledger: createMemorySimulationStore(),
      now: () => T1,
      workerStores: createMemorySimulationWorkerStores()
    });

    await assert.rejects(
      () => handler.handleCallback({ callback: callbackFixture() }),
      /simulation worker callback run not found/
    );
  });

  it("rejects a callback that omits the execution principal identity", async () => {
    const ledger = createMemorySimulationStore();
    await ledger.createRun(runFixture());
    const handler = createSimulationWorkerCallbackRuntimeHandler({
      ledger,
      now: () => T1,
      workerStores: createMemorySimulationWorkerStores()
    });
    await assert.rejects(
      () => handler.handleCallback({
        actor: "worker-principal",
        callback: { ...callbackFixture(), leaseOwner: undefined },
        scope: { projectId: "project-one" }
      }),
      /callback requires lease owner/
    );
  });

  it("rejects a fenced callback from a different service principal", async () => {
    const ledger = createMemorySimulationStore();
    const workerStores = createMemorySimulationWorkerStores();
    await ledger.createRun(runFixture());
    await workerStores.jobs.createJob(jobFixture());
    await registerWorker(workerStores);
    const handler = createSimulationWorkerCallbackRuntimeHandler({ ledger, now: () => T1, workerStores });

    await assert.rejects(
      () => handler.handleCallback({
        actor: "different-service-principal",
        callback: callbackFixture(),
        scope: { projectId: "project-one" }
      }),
      /simulation worker is registered to a different principal/
    );
    assert.equal((await workerStores.jobs.getJob("job-one"))?.status, "leased");
    assert.equal((await workerStores.results.listResultsForJob("job-one", 10)).length, 0);
  });

  it("rejects worker output outside the frozen Profile boundary before changing job or ledger state", async () => {
    const ledger = createMemorySimulationStore();
    const workerStores = createMemorySimulationWorkerStores();
    const profileRegistry = workerProfileRegistry();
    await ledger.createRun(runFixture({
      profile: "worker.profile/v1",
      snapshot: { frozenAt: T0, lineage: { profileManifestDigest: simulationCapabilityProfileDigest(workerManifest()) } },
      profileBinding: {
        profileId: "worker.profile/v1",
        profileVersion: "1",
        inputSchemaVersion: "input/v1",
        executionMode: "hybrid",
        rulePack: { id: "worker.rules", version: "1" },
        parametersHash: simulationProfileParametersHash({})
      }
    }));
    await workerStores.jobs.createJob(jobFixture());
    await registerWorker(workerStores);
    const handler = createSimulationWorkerCallbackRuntimeHandler({ ledger, now: () => T1, profileRegistry, workerStores });
    const callback = normalizeSimulationWorkerCallbackRequest({
      body: workerResultFixture({ events: [{ eventType: "rogue.event", payload: {} }] }),
      leaseOwner: "worker-one",
      leaseToken: "lease-token",
      params: { jobId: "job-one", runId: "run-one", tickIndex: 1 },
      receivedAt: T1
    });

    await assert.rejects(() => handler.handleCallback({ actor: "worker-principal", callback, scope: { projectId: "project-one" } }), /emitted undeclared event type rogue.event/);
    assert.equal((await ledger.getRun("run-one"))?.currentTick, 0);
    assert.equal((await workerStores.jobs.getJob("job-one"))?.status, "leased");
    assert.equal((await workerStores.results.listResultsForJob("job-one", 10)).length, 0);
  });

  it("rejects a callback when the Run lineage carries a stale Profile manifest digest", async () => {
    const ledger = createMemorySimulationStore();
    const workerStores = createMemorySimulationWorkerStores();
    const profileRegistry = workerProfileRegistry();
    await ledger.createRun(runFixture({
      profile: "worker.profile/v1",
      snapshot: { frozenAt: T0, lineage: { profileManifestDigest: "sha256:stale" } },
      profileBinding: {
        profileId: "worker.profile/v1",
        profileVersion: "1",
        inputSchemaVersion: "input/v1",
        executionMode: "hybrid",
        rulePack: { id: "worker.rules", version: "1" },
        parametersHash: simulationProfileParametersHash({})
      }
    }));
    await workerStores.jobs.createJob(jobFixture());
    await registerWorker(workerStores);
    const handler = createSimulationWorkerCallbackRuntimeHandler({ ledger, now: () => T1, profileRegistry, workerStores });

    await assert.rejects(() => handler.handleCallback({ actor: "worker-principal", callback: callbackFixture(), scope: { projectId: "project-one" } }), /Profile manifest digest is stale/);
    assert.equal((await workerStores.jobs.getJob("job-one"))?.status, "leased");
    assert.equal((await workerStores.results.listResultsForJob("job-one", 10)).length, 0);
  });
});

function workerProfileRegistry() {
  return createSimulationProfileRegistry([{
    manifest: workerManifest(),
    tickRunner: { mode: "inline", async advance() { return { diagnostics: [], events: [], metrics: [], statePatches: [] }; } }
  }]);
}

function workerManifest() {
  return {
    profileId: "worker.profile/v1",
    profileVersion: "1",
    inputSchemaVersion: "input/v1",
    executionMode: "hybrid" as const,
    rulePack: { id: "worker.rules", version: "1" },
    supportedObjectTypeIds: ["city_zone"],
    eventTypePrefixes: ["worker."],
    metricKeyPrefixes: ["worker."],
    allowedActionTypeIds: []
  };
}

async function registerWorker(workerStores: ReturnType<typeof createMemorySimulationWorkerStores>) {
  return createSimulationWorkerRegistrationService({
    registrations: workerStores.registrations,
    now: () => T1,
    leaseId: () => "registration-lease-one"
  }).register({
    actor: "worker-principal",
    scope: { projectId: "project-one" },
    request: {
      schemaVersion: SIMULATION_WORKER_REGISTRATION_SCHEMA_VERSION,
      workerId: "worker-one",
      workerVersion: "callback-test",
      capabilities: [{
        schemaVersion: SIMULATION_WORKER_PROFILE_CAPABILITY_SCHEMA_VERSION,
        profileId: "worker.profile/v1",
        profileVersion: "1",
        manifestDigest: "sha256:worker-profile",
        executionInputSchemaVersion: "input/v1",
        exchangeInputSchemaVersion: "exchange/v1",
        projectionSchemaVersion: "projection/v1",
        rulePack: { id: "worker.rules", version: "1" }
      }]
    }
  });
}

const T0 = "2026-06-25T00:00:00.000Z";
const T1 = "2026-06-25T00:01:00.000Z";
const T2 = "2026-06-25T00:02:00.000Z";

function callbackFixture() {
  return normalizeSimulationWorkerCallbackRequest({
    body: workerResultFixture(),
    leaseOwner: "worker-one",
    leaseToken: "lease-token",
    params: {
      jobId: "job-one",
      runId: "run-one",
      tickIndex: 1
    },
    receivedAt: T1
  });
}

function workerResultFixture(
  patch: Partial<SimulationWorkerResultEnvelope> = {}
): SimulationWorkerResultEnvelope {
  return {
    completedAt: T2,
    diagnostics: [],
    events: [{ eventType: "worker.event", payload: { ok: true } }],
    jobId: "job-one",
    metrics: [{ metricKey: "worker.metric", metricValue: 1 }],
    runId: "run-one",
    statePatches: [{
      objectId: "zone-one",
      objectTypeId: "city_zone",
      state: { value: 1 }
    }],
    status: "completed",
    tickIndex: 1,
    workerVersion: "worker-test",
    ...patch
  };
}

function runFixture(patch: Partial<SimulationRun> = {}): SimulationRun {
  return {
    clockMode: "manual",
    createdAt: T0,
    currentTick: 0,
    parameters: {},
    projectId: "project-one",
    runId: "run-one",
    scenarioId: "scenario-one",
    snapshot: { frozenAt: T0 },
    status: "running",
    updatedAt: T0,
    ...patch
  };
}

function jobFixture(patch: Partial<SimulationWorkerJobRecord> = {}): SimulationWorkerJobRecord {
  return {
    attempt: 1,
    createdAt: T0,
    jobId: "job-one",
    leaseExpiresAt: T2,
    leaseOwner: "worker-one",
    leaseToken: "lease-token",
    maxAttempts: 2,
    projectId: "project-one",
    runId: "run-one",
    scenarioId: "scenario-one",
    status: "leased",
    tickIndex: 1,
    updatedAt: T1,
    ...patch
  };
}

function outputReplayWriterFixture() {
  const calls: Array<Parameters<SimulationWorkerCallbackOutputReplayWriter["putWorkerOutputReplay"]>[0]> = [];
  const writer: SimulationWorkerCallbackOutputReplayWriter & { calls: typeof calls } = {
    calls,
    async putWorkerOutputReplay(input) {
      calls.push(input);
      return input.replayedResult;
    }
  };
  return writer;
}
