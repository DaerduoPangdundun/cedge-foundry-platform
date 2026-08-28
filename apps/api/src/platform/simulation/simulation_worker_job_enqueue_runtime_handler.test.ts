import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SimulationRun } from "#shared/simulation";
import { createMemorySimulationStore } from "./memory_simulation_store.js";
import { createMemorySimulationWorkerStores } from "./memory_simulation_worker_store.js";
import { SimulationServiceError } from "./simulation_errors.js";
import { createSimulationWorkerJobEnqueueService } from "./simulation_worker_job_enqueue_service.js";
import {
  createSimulationWorkerJobEnqueueRuntimeHandler
} from "./simulation_worker_job_enqueue_runtime_handler.js";

const T0 = "2026-06-25T00:00:00.000Z";

describe("simulation worker job enqueue runtime handler", () => {
  it("loads scoped run evidence and delegates to the enqueue service", async () => {
    const ledger = createMemorySimulationStore();
    const workerStores = createMemorySimulationWorkerStores();
    await ledger.createRun(runFixture());
    const handler = createSimulationWorkerJobEnqueueRuntimeHandler({
      enqueueService: createSimulationWorkerJobEnqueueService({
        jobId: () => "job-one",
        jobs: workerStores.jobs,
        now: () => T0
      }),
      ledger
    });

    const outcome = await handler.enqueueNextTickJob({
      body: {
        inputHash: "sha256:input",
        tickIndex: 1
      },
      runId: "run-one",
      scope: { projectId: "project-one" }
    });

    assert.equal(outcome.kind, "simulation_worker_job_enqueue");
    assert.equal(outcome.created, true);
    assert.equal(outcome.job.jobId, "job-one");
    assert.equal(outcome.job.runId, "run-one");
    assert.equal(outcome.job.scenarioId, "scenario-one");
    assert.equal(outcome.job.tickIndex, 1);
    assert.equal(outcome.job.inputHash, "sha256:input");
  });

  it("keeps enqueue idempotency through the runtime boundary", async () => {
    const ledger = createMemorySimulationStore();
    const workerStores = createMemorySimulationWorkerStores();
    await ledger.createRun(runFixture());
    const handler = createSimulationWorkerJobEnqueueRuntimeHandler({
      enqueueService: createSimulationWorkerJobEnqueueService({
        jobId: () => "job-one",
        jobs: workerStores.jobs,
        now: () => T0
      }),
      ledger
    });

    const first = await handler.enqueueNextTickJob({ runId: "run-one", scope: { projectId: "project-one" } });
    const second = await handler.enqueueNextTickJob({ runId: "run-one", scope: { projectId: "project-one" } });

    assert.equal(first.created, true);
    assert.equal(second.created, false);
    assert.equal(second.job.jobId, first.job.jobId);
  });

  it("derives the rule pack from a worker-capable frozen profile binding and rejects client drift", async () => {
    const ledger = createMemorySimulationStore();
    const workerStores = createMemorySimulationWorkerStores();
    await ledger.createRun(runFixture({
      profileBinding: {
        profileId: "maritime.port_call_decision/v1", profileVersion: "1", inputSchemaVersion: "1", executionMode: "hybrid",
        rulePack: { id: "maritime.port_call_constraints", version: "1" }, parametersHash: "sha256:parameters"
      },
      snapshot: { lineage: {
        profileManifestDigest: "sha256:manifest",
        exchangeInputSchemaVersion: "1",
        acceptedProjectionSchemaVersions: ["projection/v1"]
      } }
    }));
    const handler = createSimulationWorkerJobEnqueueRuntimeHandler({
      enqueueService: createSimulationWorkerJobEnqueueService({ jobs: workerStores.jobs }), ledger
    });
    const outcome = await handler.enqueueNextTickJob({ runId: "run-one", scope: { projectId: "project-one" } });
    assert.equal(outcome.job.rulePackId, "maritime.port_call_constraints");
    assert.equal(outcome.job.requiredCapabilities?.[0]?.manifestDigest, "sha256:manifest");
    assert.equal(outcome.job.requiredCapabilities?.[0]?.projectionSchemaVersion, "projection/v1");
    assert.equal(outcome.job.requiredCapabilityKeys?.length, 1);
    await assert.rejects(
      () => handler.enqueueNextTickJob({ runId: "run-one", body: { rulePackId: "untrusted-rule-pack" }, scope: { projectId: "project-one" } }),
      /conflicts with frozen profile binding/
    );
  });

  it("fails closed when an inline-only profile is sent to the worker queue", async () => {
    const ledger = createMemorySimulationStore();
    const workerStores = createMemorySimulationWorkerStores();
    await ledger.createRun(runFixture({ profileBinding: { profileId: "maritime.port_call_decision/v1", profileVersion: "1", inputSchemaVersion: "1", executionMode: "inline", rulePack: { id: "maritime", version: "1" }, parametersHash: "sha256:parameters" } }));
    const handler = createSimulationWorkerJobEnqueueRuntimeHandler({ enqueueService: createSimulationWorkerJobEnqueueService({ jobs: workerStores.jobs }), ledger });
    await assert.rejects(
      () => handler.enqueueNextTickJob({ runId: "run-one", scope: { projectId: "project-one" } }),
      /inline-only and cannot enqueue/
    );
  });

  it("returns a stable not found error for missing or invisible runs", async () => {
    const ledger = createMemorySimulationStore();
    const workerStores = createMemorySimulationWorkerStores();
    await ledger.createRun(runFixture());
    const handler = createSimulationWorkerJobEnqueueRuntimeHandler({
      enqueueService: createSimulationWorkerJobEnqueueService({ jobs: workerStores.jobs }),
      ledger
    });

    await assert.rejects(
      () => handler.enqueueNextTickJob({ runId: "missing-run" }),
      (error) => error instanceof SimulationServiceError
        && error.status === 404
        && error.message.includes("run not found")
    );
    await assert.rejects(
      () => handler.enqueueNextTickJob({ runId: "run-one", scope: { projectId: "project-two" } }),
      (error) => error instanceof SimulationServiceError
        && error.status === 404
        && error.message.includes("run not found")
    );
  });
});

function runFixture(patch: Partial<SimulationRun> = {}): SimulationRun {
  return {
    clockMode: "manual",
    createdAt: T0,
    currentTick: 0,
    parameters: {},
    projectId: "project-one",
    runId: "run-one",
    scenarioId: "scenario-one",
    snapshot: {},
    status: "created",
    updatedAt: T0,
    ...patch
  };
}
