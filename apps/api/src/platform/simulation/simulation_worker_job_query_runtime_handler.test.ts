import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SimulationRun } from "#shared/simulation";
import { createMemorySimulationStore } from "./memory_simulation_store.js";
import { createMemorySimulationWorkerStores } from "./memory_simulation_worker_store.js";
import { SimulationServiceError } from "./simulation_errors.js";
import type { SimulationWorkerJobRecord } from "./simulation_worker_job_lifecycle.js";
import { createSimulationWorkerJobQueryService } from "./simulation_worker_job_query_service.js";
import {
  createSimulationWorkerJobQueryRuntimeHandler
} from "./simulation_worker_job_query_runtime_handler.js";

const T0 = "2026-06-25T00:00:00.000Z";

describe("simulation worker job query runtime handler", () => {
  it("loads scoped run evidence before listing worker jobs", async () => {
    const { handler, ledger, workerStores } = runtimeFixture();
    await ledger.createRun(runFixture());
    await workerStores.jobs.createJob(jobFixture({ jobId: "job-one", tickIndex: 1 }));
    await workerStores.jobs.createJob(jobFixture({ jobId: "job-two", scenarioId: "scenario-two", tickIndex: 1 }));

    const result = await handler.listRunJobs({
      runId: "run-one",
      scope: { projectId: "project-one" },
      tickIndex: 1
    });

    assert.equal(result.kind, "simulation_worker_jobs");
    assert.equal(result.runId, "run-one");
    assert.deepEqual(result.jobs.map((job) => job.jobId), ["job-one"]);
  });

  it("loads scoped run evidence before getting a worker job", async () => {
    const { handler, ledger, workerStores } = runtimeFixture();
    await ledger.createRun(runFixture());
    await workerStores.jobs.createJob(jobFixture({ jobId: "job-one", runId: "run-one" }));
    await workerStores.jobs.createJob(jobFixture({ jobId: "job-two", runId: "run-two" }));

    const visible = await handler.getJob({
      jobId: "job-one",
      runId: "run-one",
      scope: { projectId: "project-one" }
    });
    const hidden = await handler.getJob({
      jobId: "job-two",
      runId: "run-one",
      scope: { projectId: "project-one" }
    });

    assert.equal(visible.job?.jobId, "job-one");
    assert.equal(hidden.job, null);
  });

  it("returns a stable not found error for missing or invisible runs", async () => {
    const { handler, ledger } = runtimeFixture();
    await ledger.createRun(runFixture());

    await assert.rejects(
      () => handler.listRunJobs({ runId: "missing-run" }),
      (error) => error instanceof SimulationServiceError
        && error.status === 404
        && error.message.includes("run not found")
    );
    await assert.rejects(
      () => handler.getJob({
        jobId: "job-one",
        runId: "run-one",
        scope: { projectId: "project-two" }
      }),
      (error) => error instanceof SimulationServiceError
        && error.status === 404
        && error.message.includes("run not found")
    );
  });
});

function runtimeFixture() {
  const ledger = createMemorySimulationStore();
  const workerStores = createMemorySimulationWorkerStores();
  const handler = createSimulationWorkerJobQueryRuntimeHandler({
    ledger,
    queryService: createSimulationWorkerJobQueryService({
      jobs: workerStores.jobs
    })
  });
  return { handler, ledger, workerStores };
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
    snapshot: {},
    status: "created",
    updatedAt: T0,
    ...patch
  };
}

function jobFixture(patch: Partial<SimulationWorkerJobRecord> = {}): SimulationWorkerJobRecord {
  return {
    attempt: 0,
    createdAt: T0,
    jobId: "job-one",
    maxAttempts: 3,
    projectId: "project-one",
    runId: "run-one",
    scenarioId: "scenario-one",
    status: "queued",
    tickIndex: 1,
    updatedAt: T0,
    ...patch
  };
}
