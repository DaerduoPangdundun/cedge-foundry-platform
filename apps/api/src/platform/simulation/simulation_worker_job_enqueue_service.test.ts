import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  SIMULATION_WORKER_PROFILE_CAPABILITY_SCHEMA_VERSION,
  simulationWorkerProfileCapabilityKey,
  type SimulationRun,
  type SimulationWorkerProfileCapability
} from "#shared/simulation";
import { createMemorySimulationWorkerStores } from "./memory_simulation_worker_store.js";
import { SimulationServiceError } from "./simulation_errors.js";
import {
  DEFAULT_SIMULATION_WORKER_JOB_MAX_ATTEMPTS,
  createSimulationWorkerJobEnqueueService
} from "./simulation_worker_job_enqueue_service.js";
import type { SimulationWorkerJobRecord } from "./simulation_worker_job_lifecycle.js";

const T0 = "2026-06-25T00:00:00.000Z";

describe("simulation worker job enqueue service", () => {
  it("enqueues a queued job for the next tick", async () => {
    const stores = createMemorySimulationWorkerStores();
    const service = createSimulationWorkerJobEnqueueService({
      jobId: () => "job-next",
      jobs: stores.jobs,
      now: () => T0
    });

    const result = await service.enqueueNextTickJob({
      inputHash: "sha256:input",
      run: runFixture(),
      rulePackId: "rule-pack-one"
    });

    assert.equal(result.kind, "simulation_worker_job_enqueue");
    assert.equal(result.created, true);
    assert.equal(result.job.jobId, "job-next");
    assert.equal(result.job.status, "queued");
    assert.equal(result.job.attempt, 0);
    assert.equal(result.job.maxAttempts, DEFAULT_SIMULATION_WORKER_JOB_MAX_ATTEMPTS);
    assert.equal(result.job.tickIndex, 3);
    assert.equal(result.job.inputHash, "sha256:input");
    assert.equal(result.job.rulePackId, "rule-pack-one");
    assert.equal(result.job.createdAt, T0);
    assert.equal(result.job.updatedAt, T0);
  });

  it("returns an existing active job for the same run tick", async () => {
    const stores = createMemorySimulationWorkerStores();
    await stores.jobs.createJob(jobFixture({ jobId: "existing-job", tickIndex: 3 }));
    const service = createSimulationWorkerJobEnqueueService({
      jobId: () => "new-job",
      jobs: stores.jobs,
      now: () => T0
    });

    const result = await service.enqueueNextTickJob({ run: runFixture() });
    const activeJobs = await stores.jobs.listJobs({
      runId: "run-one",
      status: ["queued", "leased", "retry_wait"],
      tickIndex: 3
    }, 10);

    assert.equal(result.created, false);
    assert.equal(result.job.jobId, "existing-job");
    assert.deepEqual(activeJobs.map((job) => job.jobId), ["existing-job"]);
  });

  it("rejects idempotent reuse when the active job freezes another capability", async () => {
    const stores = createMemorySimulationWorkerStores();
    const existingCapability = capabilityFixture("sha256:old");
    await stores.jobs.createJob(jobFixture({
      jobId: "existing-job",
      tickIndex: 3,
      requiredCapabilities: [existingCapability],
      requiredCapabilityKeys: [simulationWorkerProfileCapabilityKey(existingCapability)]
    }));
    const service = createSimulationWorkerJobEnqueueService({ jobs: stores.jobs });

    await assert.rejects(
      () => service.enqueueNextTickJob({
        run: runFixture(),
        requiredCapabilities: [capabilityFixture("sha256:new")]
      }),
      /capability requirement conflicts/
    );
  });

  it("allows the same explicit job id in separate run tenants", async () => {
    const stores = createMemorySimulationWorkerStores();
    const service = createSimulationWorkerJobEnqueueService({ jobs: stores.jobs, now: () => T0 });
    const tenantA = { organizationId: "org-a", spaceId: "space-a" };
    const tenantB = { organizationId: "org-b", spaceId: "space-b" };

    await service.enqueueNextTickJob({
      jobId: "shared-job",
      run: runFixture({ ...tenantA, runId: "run-a" })
    });
    await service.enqueueNextTickJob({
      jobId: "shared-job",
      run: runFixture({ ...tenantB, runId: "run-b" })
    });

    assert.equal((await stores.jobs.getJob("shared-job", tenantA))?.runId, "run-a");
    assert.equal((await stores.jobs.getJob("shared-job", tenantB))?.runId, "run-b");
  });


  it("rejects non-next tick enqueue requests", async () => {
    const stores = createMemorySimulationWorkerStores();
    const service = createSimulationWorkerJobEnqueueService({ jobs: stores.jobs });

    await assert.rejects(
      () => service.enqueueNextTickJob({ run: runFixture(), tickIndex: 4 }),
      (error) => error instanceof SimulationServiceError
        && error.status === 409
        && error.message.includes("next tick")
    );
  });

  it("rejects terminal runs", async () => {
    const stores = createMemorySimulationWorkerStores();
    const service = createSimulationWorkerJobEnqueueService({ jobs: stores.jobs });

    await assert.rejects(
      () => service.enqueueNextTickJob({ run: runFixture({ status: "completed" }) }),
      (error) => error instanceof SimulationServiceError
        && error.status === 409
        && error.message.includes("cannot enqueue")
    );
  });

  it("supports explicit job id and max attempts", async () => {
    const stores = createMemorySimulationWorkerStores();
    const service = createSimulationWorkerJobEnqueueService({
      jobs: stores.jobs,
      now: () => T0
    });

    const result = await service.enqueueNextTickJob({
      jobId: "explicit-job",
      maxAttempts: 5,
      run: runFixture({ status: "created" })
    });

    assert.equal(result.created, true);
    assert.equal(result.job.jobId, "explicit-job");
    assert.equal(result.job.maxAttempts, 5);
  });
});

function runFixture(
  patch: Partial<Pick<
    SimulationRun,
    "currentTick" | "organizationId" | "runId" | "scenarioId" | "spaceId" | "status"
  >> = {}
): Pick<
  SimulationRun,
  "currentTick" | "organizationId" | "runId" | "scenarioId" | "spaceId" | "status"
> {
  return {
    currentTick: 2,
    runId: "run-one",
    scenarioId: "scenario-one",
    status: "running",
    ...patch
  };
}

function jobFixture(patch: Partial<SimulationWorkerJobRecord> = {}): SimulationWorkerJobRecord {
  return {
    attempt: 0,
    createdAt: T0,
    jobId: "job-one",
    maxAttempts: 2,
    runId: "run-one",
    scenarioId: "scenario-one",
    status: "queued",
    tickIndex: 1,
    updatedAt: T0,
    ...patch
  };
}

function capabilityFixture(manifestDigest: string): SimulationWorkerProfileCapability {
  return {
    schemaVersion: SIMULATION_WORKER_PROFILE_CAPABILITY_SCHEMA_VERSION,
    profileId: "profile/v1",
    profileVersion: "1",
    manifestDigest,
    executionInputSchemaVersion: "execution/v1",
    exchangeInputSchemaVersion: "exchange/v1",
    projectionSchemaVersion: "projection/v1",
    rulePack: { id: "rule-pack", version: "1" }
  };
}
