import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformAgentJobRecord } from "#shared/agents";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import type { PlatformAgentJobProgressPublication } from "./platform_agent_contract.js";
import { createPlatformAgentJobStore } from "./platform_agent_job_store.js";

function jobRecord(): PlatformAgentJobRecord {
  return {
    jobId: "job-one",
    agentId: "agent-one",
    organizationId: "org-job",
    spaceId: "space-job",
    jobType: "agent_run",
    status: "running",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "runtime-agent",
    projectBinding: {
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "runtime-agent"
    },
    createdAt: "2026-07-22T00:00:00.000Z",
    updatedAt: "2026-07-22T00:00:01.000Z",
    queuedAt: "2026-07-22T00:00:00.000Z",
    startedAt: "2026-07-22T00:00:01.000Z",
    createdBy: "tester",
    updatedBy: "tester",
    priority: 0,
    attempts: 1,
    maxAttempts: 3,
    request: {
      actor: "tester",
      input: "run"
    },
    progress: {
      stage: "running",
      message: "Runtime running.",
      updatedAt: "2026-07-22T00:00:01.000Z",
      totalSteps: 1,
      completedSteps: 0,
      failedSteps: 0,
      steps: [],
      events: []
    }
  };
}

describe("platform agent job store", () => {
  it("deduplicates persisted progress fanout across store instances", async () => {
    const persistence = createMemoryPlatformPersistence();
    const publications: PlatformAgentJobProgressPublication[] = [];
    const options = {
      namespace: "agent-job-store-test",
      persistence,
      agentPlanMaxParallelNodes: 4,
      jobProgressPublisher: {
        publish(publication: PlatformAgentJobProgressPublication) {
          publications.push(publication);
        }
      }
    };
    const firstStore = createPlatformAgentJobStore(options);
    const secondStore = createPlatformAgentJobStore(options);
    const job = jobRecord();

    await firstStore.saveJob(job);
    await secondStore.saveJob({ ...job, progress: { ...job.progress! } });

    assert.equal(publications.length, 1);
    assert.equal(publications[0]?.job.jobId, job.jobId);
  });

  it("commits job state and audit atomically within its tenant", async () => {
    const memoryPersistence = createMemoryPlatformPersistence();
    const batches: PlatformPersistenceWriteOperation[][] = [];
    const persistence: PlatformPersistenceService = {
      ...memoryPersistence,
      writeBatch: async (operations) => {
        batches.push(operations);
        await memoryPersistence.writeBatch(operations);
      }
    };
    const store = createPlatformAgentJobStore({
      namespace: "agent-job-tenant-test",
      persistence,
      agentPlanMaxParallelNodes: 4
    });
    const job = jobRecord();

    await store.saveJob(job);

    assert.equal((await store.loadJobRecord(job.jobId, {
      organizationId: job.organizationId,
      spaceId: job.spaceId
    }))?.jobId, job.jobId);
    assert.equal(await store.loadJobRecord(job.jobId, {
      organizationId: "org-other",
      spaceId: "space-other"
    }), null);
    assert.deepEqual(batches.at(-1)?.map((operation) => operation.kind), [
      "agent-job.upsert",
      "event.append"
    ]);
  });
});
