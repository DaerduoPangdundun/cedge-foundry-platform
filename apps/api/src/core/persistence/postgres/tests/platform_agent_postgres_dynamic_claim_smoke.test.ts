import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  PlatformAgentJobProgress,
  PlatformAgentJobRecord,
  PlatformAgentJobRuntimeDynamicSubplanWorkItem
} from "#shared/agents";

const RUN_POSTGRES_SMOKE = process.env.FOUNDRY_AGENT_HARNESS_POSTGRES_SMOKE === "1";
const PROJECT_ID = "agent-postgres-dynamic-claim-smoke-project";
const RESOURCE_ID = "agent-postgres-dynamic-claim-smoke-resource";

describe("Agent harness PostgreSQL dynamic claim smoke", () => {
  it("claims projected dynamic nodes from PostgreSQL without duplicate work", {
    skip: RUN_POSTGRES_SMOKE
      ? false
      : "Set FOUNDRY_AGENT_HARNESS_POSTGRES_SMOKE=1 with FOUNDRY_DATABASE_URL or DATABASE_URL to run this PostgreSQL smoke."
  }, async () => {
    const { platformDatabaseUrl, PostgresPlatformPersistenceService } = await import("../platform_persistence_postgres.js");
    const connectionString = platformDatabaseUrl();
    assert.ok(connectionString, "FOUNDRY_DATABASE_URL or DATABASE_URL is required for the PostgreSQL dynamic claim smoke.");

    const namespace = `agent-postgres-dynamic-claim-smoke-${Date.now()}`;
    const persistence = new PostgresPlatformPersistenceService(process.cwd(), connectionString);
    try {
      const nodeIds = Array.from({ length: 12 }, (_, index) => `agent-plan:model:turn:${index + 1}`);
      await persistence.writeBatch([{
        kind: "agent-job.upsert",
        namespace,
        job: agentJobRecord("job-dynamic-a", "worker-a", progressWithDynamicModelTurns(nodeIds))
      }, {
        kind: "agent-job.upsert",
        namespace,
        job: agentJobRecord("job-dynamic-b", "worker-b", progressWithDynamicModelTurns([
          "agent-plan:model:turn:101"
        ]), 80)
      }]);

      const workItems = nodeIds.map((nodeId): PlatformAgentJobRuntimeDynamicSubplanWorkItem => ({
        kind: "model_turn",
        nodeId,
        source: "durable_dynamic_subplan"
      }));
      const first = await persistence.agents?.claimAgentJobRuntimeDynamicNodes?.(namespace, {
        jobId: "job-dynamic-a",
        workerId: "worker-a",
        leaseMs: 30_000,
        maxWorkItems: 5,
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: "runtime-agent",
        workItems
      });
      const second = await persistence.agents?.claimAgentJobRuntimeDynamicNodes?.(namespace, {
        jobId: "job-dynamic-a",
        workerId: "worker-a",
        leaseMs: 30_000,
        maxWorkItems: 5,
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: "runtime-agent",
        workItems
      });
      const third = await persistence.agents?.claimAgentJobRuntimeDynamicNodes?.(namespace, {
        jobId: "job-dynamic-a",
        workerId: "worker-a",
        leaseMs: 30_000,
        maxWorkItems: 5,
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: "runtime-agent",
        workItems
      });
      const otherWorker = await persistence.agents?.claimNextAgentJobRuntimeDynamicNodes?.(namespace, {
        workerId: "worker-b",
        leaseMs: 30_000,
        maxWorkItems: 1,
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: "runtime-agent"
      });
      const stored = await persistence.agents?.getAgentJob(namespace, "job-dynamic-a", {
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: "runtime-agent"
      });

      assert.deepEqual(first?.claimedWorkItems.map((item) => item.nodeId), nodeIds.slice(0, 5));
      assert.deepEqual(second?.claimedWorkItems.map((item) => item.nodeId), nodeIds.slice(5, 10));
      assert.deepEqual(third?.claimedWorkItems.map((item) => item.nodeId), nodeIds.slice(10, 12));
      assert.equal(otherWorker?.job.jobId, "job-dynamic-b");
      assert.deepEqual(otherWorker?.claimedWorkItems.map((item) => item.nodeId), ["agent-plan:model:turn:101"]);

      const runningNodeIds = stored?.progress?.plan?.nodes
        .filter((node) => node.status === "running")
        .map((node) => node.nodeId) ?? [];
      assert.deepEqual(runningNodeIds, nodeIds);
      assert.equal(new Set(runningNodeIds).size, nodeIds.length);
      assert.equal(stored?.progress?.events?.filter((event) =>
        event.metadata?.kind === "runtime_dynamic_subplan_claim"
      ).length, 3);
    } finally {
      await closePostgresPersistence(persistence);
    }
  });

  it("stress checks concurrent PostgreSQL dynamic node claims and lease expiry", {
    skip: RUN_POSTGRES_SMOKE
      ? false
      : "Set FOUNDRY_AGENT_HARNESS_POSTGRES_SMOKE=1 with FOUNDRY_DATABASE_URL or DATABASE_URL to run this PostgreSQL smoke."
  }, async () => {
    const { platformDatabaseUrl, PostgresPlatformPersistenceService } = await import("../platform_persistence_postgres.js");
    const connectionString = platformDatabaseUrl();
    assert.ok(connectionString, "FOUNDRY_DATABASE_URL or DATABASE_URL is required for the PostgreSQL dynamic contention smoke.");

    const namespace = `agent-postgres-dynamic-contention-smoke-${Date.now()}`;
    const persistence = new PostgresPlatformPersistenceService(process.cwd(), connectionString);
    try {
      const nodeIds = Array.from({ length: 40 }, (_, index) => `agent-plan:model:turn:${index + 1}`);
      await persistence.writeBatch([{
        kind: "agent-job.upsert",
        namespace,
        job: agentJobRecord("job-dynamic-contention", "worker-a", progressWithDynamicModelTurns(nodeIds))
      }]);

      const workItems = nodeIds.map((nodeId): PlatformAgentJobRuntimeDynamicSubplanWorkItem => ({
        kind: "model_turn",
        nodeId,
        source: "durable_dynamic_subplan"
      }));
      const workerIds = ["worker-a", "worker-b", "worker-c", "worker-d"];
      const claims = await Promise.all(workerIds.map((workerId) =>
        persistence.agents?.claimAgentJobRuntimeDynamicNodes?.(namespace, {
          jobId: "job-dynamic-contention",
          workerId,
          leaseMs: 1000,
          maxWorkItems: 10,
          projectId: PROJECT_ID,
          resourceId: RESOURCE_ID,
          resourceType: "runtime-agent",
          workItems
        })
      ));

      const claimedNodeIds = claims.flatMap((claim) => claim?.claimedWorkItems.map((item) => item.nodeId) ?? []);
      assert.equal(claimedNodeIds.length, nodeIds.length);
      assert.equal(new Set(claimedNodeIds).size, nodeIds.length);
      assert.deepEqual([...claimedNodeIds].sort(sortNodeIds), nodeIds);

      const duplicate = await persistence.agents?.claimAgentJobRuntimeDynamicNodes?.(namespace, {
        jobId: "job-dynamic-contention",
        workerId: "worker-e",
        leaseMs: 30_000,
        maxWorkItems: 40,
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: "runtime-agent",
        workItems
      });
      assert.deepEqual(duplicate?.claimedWorkItems, []);

      await sleep(1250);

      const reclaimed = await persistence.agents?.claimAgentJobRuntimeDynamicNodes?.(namespace, {
        jobId: "job-dynamic-contention",
        workerId: "worker-reclaimer",
        leaseMs: 30_000,
        maxWorkItems: 40,
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: "runtime-agent",
        workItems
      });
      const reclaimedNodeIds = reclaimed?.claimedWorkItems.map((item) => item.nodeId) ?? [];
      assert.equal(reclaimedNodeIds.length, nodeIds.length);
      assert.deepEqual([...reclaimedNodeIds].sort(sortNodeIds), nodeIds);

      const stored = await persistence.agents?.getAgentJob(namespace, "job-dynamic-contention", {
        projectId: PROJECT_ID,
        resourceId: RESOURCE_ID,
        resourceType: "runtime-agent"
      });
      const activeLeases = stored?.progress?.plan?.nodes
        .filter((node) => node.status === "running")
        .map((node) => ({
          nodeId: node.nodeId,
          workerId: node.lease?.workerId
        })) ?? [];
      assert.equal(activeLeases.length, nodeIds.length);
      assert.equal(new Set(activeLeases.map((lease) => lease.nodeId)).size, nodeIds.length);
      assert.equal(activeLeases.filter((lease) => lease.workerId === "worker-reclaimer").length, nodeIds.length);
      assert.equal(stored?.progress?.events?.filter((event) =>
        event.metadata?.kind === "runtime_dynamic_subplan_claim"
      ).length, workerIds.length + 1);
    } finally {
      await closePostgresPersistence(persistence);
    }
  });
});

function agentJobRecord(
  jobId: string,
  workerId: string,
  progress: PlatformAgentJobProgress,
  priority = 50
): PlatformAgentJobRecord {
  return {
    jobId,
    agentId: "agent-postgres-dynamic-claim-smoke",
    jobType: "agent_run",
    status: "running",
    projectId: PROJECT_ID,
    resourceId: RESOURCE_ID,
    resourceType: "runtime-agent",
    projectBinding: {
      projectId: PROJECT_ID,
      resourceId: RESOURCE_ID,
      resourceType: "runtime-agent"
    },
    createdAt: "2026-06-17T00:00:00.000Z",
    updatedAt: "2026-06-17T00:00:00.000Z",
    queuedAt: "2026-06-17T00:00:00.000Z",
    startedAt: "2026-06-17T00:00:00.000Z",
    createdBy: "postgres-smoke",
    updatedBy: "postgres-smoke",
    priority,
    attempts: 1,
    maxAttempts: 3,
    workerId,
    leaseUntil: "2999-01-01T00:00:00.000Z",
    request: {
      actor: "postgres-smoke",
      input: "Run PostgreSQL dynamic claim smoke."
    },
    progress
  };
}

function progressWithDynamicModelTurns(nodeIds: string[]): PlatformAgentJobProgress {
  return {
    stage: "running",
    message: "PostgreSQL dynamic claim smoke.",
    updatedAt: "2026-06-17T00:00:00.000Z",
    totalSteps: nodeIds.length,
    completedSteps: 0,
    failedSteps: 0,
    steps: [],
    events: [{
      eventId: "event-runtime-dynamic-subplan-smoke",
      createdAt: "2026-06-17T00:00:00.000Z",
      stage: "running",
      message: "Merged runtime dynamic DAG subplan into durable job plan.",
      metadata: {
        kind: "runtime_dynamic_subplan",
        runtimeSubplanDynamicNodeIds: nodeIds,
        runnableDynamicNodeIds: nodeIds,
        readyDynamicNodeIds: nodeIds,
        waitingDynamicNodeIds: [],
        blockedDynamicNodeIds: [],
        runningDynamicNodeIds: []
      }
    }],
    plan: {
      planId: "agent-run-plan:postgres-dynamic-claim-smoke",
      version: 1,
      updatedAt: "2026-06-17T00:00:00.000Z",
      currentNodeId: nodeIds[0],
      nodes: nodeIds.map((nodeId) => ({
        nodeId,
        kind: "model_turn" as const,
        status: "pending" as const,
        label: nodeId
      })),
      edges: [],
      readiness: {
        readyNodeIds: nodeIds,
        waitingNodeIds: [],
        blockedNodeIds: [],
        runningNodeIds: [],
        completedNodeIds: [],
        failedNodeIds: [],
        canceledNodeIds: []
      },
      scheduling: {
        runnableNodeIds: nodeIds,
        deferredReadyNodeIds: [],
        runningNodeIds: [],
        availableSlots: nodeIds.length,
        maxParallelNodes: nodeIds.length,
        concurrencySaturated: false
      }
    }
  };
}

async function closePostgresPersistence(persistence: unknown): Promise<void> {
  const pool = (persistence as unknown as { pool?: { end: () => Promise<void> } }).pool;
  await pool?.end();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sortNodeIds(left: string, right: string): number {
  return nodeIdOrdinal(left) - nodeIdOrdinal(right);
}

function nodeIdOrdinal(nodeId: string): number {
  const value = Number(nodeId.split(":").at(-1));
  return Number.isFinite(value) ? value : Number.MAX_SAFE_INTEGER;
}
