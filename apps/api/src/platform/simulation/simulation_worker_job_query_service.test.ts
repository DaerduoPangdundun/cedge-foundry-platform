import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMemorySimulationWorkerStores } from "./memory_simulation_worker_store.js";
import { SimulationServiceError } from "./simulation_errors.js";
import type { SimulationWorkerJobRecord } from "./simulation_worker_job_lifecycle.js";
import {
  DEFAULT_SIMULATION_WORKER_JOB_QUERY_LIMIT,
  MAX_SIMULATION_WORKER_JOB_QUERY_LIMIT,
  createSimulationWorkerJobQueryService
} from "./simulation_worker_job_query_service.js";

const T0 = "2026-06-25T00:00:00.000Z";

describe("simulation worker job query service", () => {
  it("lists jobs for one run with bounded defaults", async () => {
    const stores = createMemorySimulationWorkerStores();
    await stores.jobs.createJob(jobFixture({ jobId: "job-one", runId: "run-one" }));
    await stores.jobs.createJob(jobFixture({ jobId: "job-two", runId: "run-two" }));
    const service = createSimulationWorkerJobQueryService({ jobs: stores.jobs });

    const result = await service.listRunJobs({ runId: " run-one " });

    assert.equal(result.kind, "simulation_worker_jobs");
    assert.equal(result.runId, "run-one");
    assert.equal(result.limit, DEFAULT_SIMULATION_WORKER_JOB_QUERY_LIMIT);
    assert.deepEqual(result.jobs.map((job) => job.jobId), ["job-one"]);
  });

  it("delegates scenario status and tick filters to the store", async () => {
    const stores = createMemorySimulationWorkerStores();
    await stores.jobs.createJob(jobFixture({ jobId: "queued-one", scenarioId: "scenario-one", tickIndex: 2 }));
    await stores.jobs.createJob(jobFixture({ jobId: "leased-one", scenarioId: "scenario-one", status: "leased", tickIndex: 2 }));
    await stores.jobs.createJob(jobFixture({ jobId: "queued-other", scenarioId: "scenario-two", tickIndex: 2 }));
    const service = createSimulationWorkerJobQueryService({ jobs: stores.jobs });

    const result = await service.listRunJobs({
      runId: "run-one",
      scenarioId: "scenario-one",
      status: ["queued", "retry_wait"],
      tickIndex: 2
    });

    assert.deepEqual(result.jobs.map((job) => job.jobId), ["queued-one"]);
  });

  it("clamps excessive limits", async () => {
    const service = createSimulationWorkerJobQueryService({
      jobs: createMemorySimulationWorkerStores().jobs
    });

    const result = await service.listRunJobs({
      limit: MAX_SIMULATION_WORKER_JOB_QUERY_LIMIT + 1,
      runId: "run-one"
    });

    assert.equal(result.limit, MAX_SIMULATION_WORKER_JOB_QUERY_LIMIT);
  });

  it("gets jobs by id and hides run mismatches", async () => {
    const stores = createMemorySimulationWorkerStores();
    await stores.jobs.createJob(jobFixture({ jobId: "job-one", runId: "run-one" }));
    const service = createSimulationWorkerJobQueryService({ jobs: stores.jobs });

    assert.equal((await service.getJob({ jobId: " job-one " })).job?.jobId, "job-one");
    assert.equal((await service.getJob({ jobId: "job-one", runId: "run-two" })).job, null);
    assert.equal((await service.getJob({ jobId: "missing-job" })).job, null);
  });

  it("rejects invalid query input before touching the store", async () => {
    const service = createSimulationWorkerJobQueryService({
      jobs: createMemorySimulationWorkerStores().jobs
    });

    await assert.rejects(
      () => service.listRunJobs({ runId: "" }),
      (error) => error instanceof SimulationServiceError
        && error.status === 400
        && error.message.includes("runId is required")
    );
    await assert.rejects(
      () => service.listRunJobs({ limit: 0, runId: "run-one" }),
      /limit must be a positive integer/
    );
    await assert.rejects(
      () => service.listRunJobs({ runId: "run-one", tickIndex: -1 }),
      /tickIndex must be a non-negative integer/
    );
    await assert.rejects(
      () => service.getJob({ jobId: "" }),
      /jobId is required/
    );
  });
});

function jobFixture(patch: Partial<SimulationWorkerJobRecord> = {}): SimulationWorkerJobRecord {
  return {
    attempt: 0,
    createdAt: T0,
    jobId: "job-one",
    maxAttempts: 3,
    runId: "run-one",
    scenarioId: "scenario-one",
    status: "queued",
    tickIndex: 1,
    updatedAt: T0,
    ...patch
  };
}
