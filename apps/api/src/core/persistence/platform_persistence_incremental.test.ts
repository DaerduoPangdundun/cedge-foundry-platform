import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMemoryPlatformPersistence } from "./platform_persistence_memory.test_support.js";

describe("platform persistence incremental stream semantics", () => {
  it("keeps transaction ids immutable and checkpoint progress monotonic", async () => {
    const persistence = createMemoryPlatformPersistence();
    const base = {
      namespace: "incremental-test",
      area: "foundry-config",
      stream: "workspace",
      transactionId: "tx-1",
      transactionType: "APPEND" as const,
      subjectId: "draft-one",
      createdAt: "2026-06-13T00:00:00.000Z",
      createdBy: "tester"
    };

    const first = await persistence.appendTransaction?.({
      ...base,
      payload: { version: 1 }
    });
    const duplicate = await persistence.appendTransaction?.({
      ...base,
      payload: { version: 1 }
    });

    assert.equal(first?.transactionSeq, duplicate?.transactionSeq);
    assert.equal(duplicate?.transactionType, "APPEND");
    assert.deepEqual(duplicate?.payload, { version: 1 });

    await assert.rejects(
      () => persistence.appendTransaction?.({
        ...base,
        transactionType: "DELETE",
        payload: { version: 2 },
        createdAt: "2026-06-13T00:01:00.000Z"
      }) ?? Promise.resolve(),
      /Conflicting platform transaction id/
    );

    await persistence.setProjectionCheckpoint?.({
      namespace: "incremental-test",
      area: "foundry-config",
      projectionId: "projection-one",
      stream: "workspace",
      checkpointSeq: 100,
      state: { highWatermark: "tx-100" },
      updatedAt: "2026-06-13T00:10:00.000Z"
    });
    await persistence.setProjectionCheckpoint?.({
      namespace: "incremental-test",
      area: "foundry-config",
      projectionId: "projection-one",
      stream: "workspace",
      checkpointSeq: 80,
      state: { highWatermark: "tx-80" },
      updatedAt: "2026-06-13T00:05:00.000Z"
    });
    await persistence.setProjectionCheckpoint?.({
      namespace: "incremental-test",
      area: "foundry-config",
      projectionId: "projection-one",
      stream: "workspace",
      checkpointSeq: 100,
      state: { highWatermark: "tx-100-refreshed" },
      updatedAt: "2026-06-13T00:11:00.000Z"
    });
    await persistence.setProjectionCheckpoint?.({
      namespace: "incremental-test",
      area: "foundry-config",
      projectionId: "projection-one",
      stream: "workspace",
      checkpointSeq: 100,
      state: { highWatermark: "tx-100-stale" },
      updatedAt: "2026-06-13T00:09:00.000Z"
    });

    const checkpoint = await persistence.getProjectionCheckpoint?.({
      namespace: "incremental-test",
      area: "foundry-config",
      projectionId: "projection-one",
      stream: "workspace"
    });
    assert.equal(checkpoint?.checkpointSeq, 100);
    assert.deepEqual(checkpoint?.state, { highWatermark: "tx-100-refreshed" });
  });

  it("coordinates projection workers with token-guarded leases", async () => {
    const persistence = createMemoryPlatformPersistence();
    const base = {
      namespace: "incremental-test",
      area: "foundry-config",
      projectionId: "projection-one",
      stream: "workspace"
    };

    const first = await persistence.claimProjectionLease?.({
      ...base,
      workerId: "worker-a",
      leaseToken: "token-a",
      claimedAt: "2026-06-13T00:00:00.000Z",
      leaseUntil: "2026-06-13T00:05:00.000Z"
    });
    assert.equal(first?.workerId, "worker-a");
    assert.equal(first?.leaseToken, "token-a");

    const blocked = await persistence.claimProjectionLease?.({
      ...base,
      workerId: "worker-b",
      leaseToken: "token-b",
      claimedAt: "2026-06-13T00:01:00.000Z",
      leaseUntil: "2026-06-13T00:06:00.000Z"
    });
    assert.equal(blocked, null);

    const renewed = await persistence.claimProjectionLease?.({
      ...base,
      workerId: "worker-a",
      leaseToken: "token-a",
      claimedAt: "2026-06-13T00:02:00.000Z",
      leaseUntil: "2026-06-13T00:07:00.000Z"
    });
    assert.equal(renewed?.leaseUntil, "2026-06-13T00:07:00.000Z");

    const staleRelease = await persistence.releaseProjectionLease?.({
      ...base,
      workerId: "worker-a",
      leaseToken: "wrong-token"
    });
    assert.equal(staleRelease, false);

    const expiredClaim = await persistence.claimProjectionLease?.({
      ...base,
      workerId: "worker-b",
      leaseToken: "token-b",
      claimedAt: "2026-06-13T00:08:00.000Z",
      leaseUntil: "2026-06-13T00:13:00.000Z"
    });
    assert.equal(expiredClaim?.workerId, "worker-b");

    const oldTokenRelease = await persistence.releaseProjectionLease?.({
      ...base,
      workerId: "worker-a",
      leaseToken: "token-a"
    });
    assert.equal(oldTokenRelease, false);

    const released = await persistence.releaseProjectionLease?.({
      ...base,
      workerId: "worker-b",
      leaseToken: "token-b"
    });
    assert.equal(released, true);
  });

  it("claims a projection lease and reads the next transaction page from the checkpoint", async () => {
    const persistence = createMemoryPlatformPersistence();
    const base = {
      namespace: "incremental-test",
      area: "foundry-config",
      stream: "workspace"
    };
    await persistence.appendTransaction?.({
      ...base,
      transactionId: "tx-1",
      transactionType: "APPEND",
      subjectId: "draft-one",
      payload: { version: 1 },
      createdAt: "2026-06-13T00:00:00.000Z"
    });
    await persistence.appendTransaction?.({
      ...base,
      transactionId: "tx-2",
      transactionType: "UPDATE",
      subjectId: "draft-one",
      payload: { version: 2 },
      createdAt: "2026-06-13T00:01:00.000Z"
    });
    await persistence.appendTransaction?.({
      ...base,
      transactionId: "tx-3",
      transactionType: "UPDATE",
      subjectId: "draft-one",
      payload: { version: 3 },
      createdAt: "2026-06-13T00:02:00.000Z"
    });
    await persistence.setProjectionCheckpoint?.({
      ...base,
      projectionId: "projection-one",
      checkpointSeq: 1,
      state: { consumed: "tx-1" },
      updatedAt: "2026-06-13T00:03:00.000Z"
    });

    const batch = await persistence.claimProjectionBatch?.<{ version: number }, { consumed: string }>({
      ...base,
      projectionId: "projection-one",
      workerId: "worker-a",
      leaseToken: "token-a",
      claimedAt: "2026-06-13T00:04:00.000Z",
      leaseUntil: "2026-06-13T00:09:00.000Z",
      limit: 1
    });

    assert.equal(batch?.lease.workerId, "worker-a");
    assert.equal(batch?.checkpoint?.checkpointSeq, 1);
    assert.deepEqual(batch?.checkpoint?.state, { consumed: "tx-1" });
    assert.deepEqual(batch?.transactions.map((transaction) => transaction.transactionId), ["tx-2"]);

    const blocked = await persistence.claimProjectionBatch?.({
      ...base,
      projectionId: "projection-one",
      workerId: "worker-b",
      leaseToken: "token-b",
      claimedAt: "2026-06-13T00:05:00.000Z",
      leaseUntil: "2026-06-13T00:10:00.000Z"
    });
    assert.equal(blocked, null);
  });

  it("completes a projection batch only with the active lease token", async () => {
    const persistence = createMemoryPlatformPersistence();
    const base = {
      namespace: "incremental-test",
      area: "foundry-config",
      stream: "workspace",
      projectionId: "projection-one"
    };
    await persistence.setProjectionCheckpoint?.({
      ...base,
      checkpointSeq: 1,
      state: { consumed: "tx-1" },
      updatedAt: "2026-06-13T00:00:00.000Z"
    });
    await persistence.claimProjectionBatch?.({
      ...base,
      workerId: "worker-a",
      leaseToken: "token-a",
      claimedAt: "2026-06-13T00:01:00.000Z",
      leaseUntil: "2026-06-13T00:06:00.000Z"
    });

    const wrongToken = await persistence.completeProjectionBatch?.({
      ...base,
      workerId: "worker-a",
      leaseToken: "wrong-token",
      checkpoint: {
        ...base,
        checkpointSeq: 2,
        state: { consumed: "tx-2" },
        updatedAt: "2026-06-13T00:02:00.000Z"
      }
    });
    assert.equal(wrongToken, false);
    assert.equal((await persistence.getProjectionCheckpoint?.(base))?.checkpointSeq, 1);

    const completed = await persistence.completeProjectionBatch?.({
      ...base,
      workerId: "worker-a",
      leaseToken: "token-a",
      checkpoint: {
        ...base,
        checkpointSeq: 2,
        state: { consumed: "tx-2" },
        updatedAt: "2026-06-13T00:03:00.000Z"
      }
    });
    assert.equal(completed, true);
    assert.equal((await persistence.getProjectionCheckpoint?.(base))?.checkpointSeq, 2);

    const reclaimed = await persistence.claimProjectionBatch?.({
      ...base,
      workerId: "worker-b",
      leaseToken: "token-b",
      claimedAt: "2026-06-13T00:04:00.000Z",
      leaseUntil: "2026-06-13T00:09:00.000Z"
    });
    assert.equal(reclaimed?.lease.workerId, "worker-b");
  });

  it("reports projection health from checkpoints, leases, and transaction stream heads", async () => {
    const persistence = createMemoryPlatformPersistence();
    const base = {
      namespace: "incremental-test",
      area: "foundry-config",
      stream: "workspace",
      projectionId: "projection-one"
    };
    await persistence.appendTransaction?.({
      ...base,
      transactionId: "tx-1",
      transactionType: "APPEND",
      subjectId: "draft-one",
      payload: { version: 1 },
      createdAt: "2026-06-13T00:00:00.000Z"
    });
    await persistence.appendTransaction?.({
      ...base,
      transactionId: "tx-2",
      transactionType: "UPDATE",
      subjectId: "draft-one",
      payload: { version: 2 },
      createdAt: "2026-06-13T00:01:00.000Z"
    });
    await persistence.setProjectionCheckpoint?.({
      ...base,
      checkpointSeq: 1,
      snapshotTransactionId: "tx-1",
      state: { consumed: "tx-1" },
      updatedAt: "2026-06-13T00:02:00.000Z"
    });

    const health = await persistence.projectionHealth?.();

    assert.equal(health?.kind, "platform_persistence_projection_health");
    assert.equal(health?.summary.projections, 1);
    assert.equal(health?.summary.pendingTransactions, 1);
    assert.equal(health?.projections[0]?.status, "lagging");
    assert.equal(health?.projections[0]?.checkpointSeq, 1);
    assert.equal(health?.projections[0]?.latestTransactionSeq, 2);
    assert.equal("state" in (health?.projections[0] ?? {}), false);
  });

  it("queues and claims materialization jobs through the persistence extension", async () => {
    const persistence = createMemoryPlatformPersistence();
    const job = {
      jobId: "materialization-job-one",
      materializationId: "object-index:support-request",
      kind: "object_index_rebuild" as const,
      status: "queued" as const,
      target: {
        kind: "object_type" as const,
        projectId: "project-one",
        objectTypeId: "SupportRequest"
      },
      trigger: "projection_lag" as const,
      requestedAt: "2026-06-19T00:00:00.000Z",
      queuedAt: "2026-06-19T00:00:00.000Z",
      updatedAt: "2026-06-19T00:00:00.000Z",
      priority: 50,
      inputCheckpointSeq: 42,
      progress: { phase: "queued" }
    };

    await persistence.materializations?.upsertMaterializationJob("foundry", job);
    const queued = await persistence.materializations?.listMaterializationJobs("foundry", {
      projectId: "project-one",
      kind: "object_index_rebuild"
    });
    assert.deepEqual(queued?.map((record) => record.jobId), ["materialization-job-one"]);

    const claimed = await persistence.materializations?.claimNextMaterializationJob?.("foundry", {
      workerId: "worker-a",
      leaseMs: 60_000,
      kinds: ["object_index_rebuild"],
      projectId: "project-one",
      now: "2026-06-19T00:01:00.000Z"
    });

    assert.equal(claimed?.jobId, "materialization-job-one");
    assert.equal(claimed?.status, "running");
    assert.equal(claimed?.workerId, "worker-a");
    assert.equal(claimed?.leaseUntil, "2026-06-19T00:02:00.000Z");
    assert.deepEqual(claimed?.progress, {
      phase: "running",
      message: "running object_index_rebuild materialization"
    });
  });
});
