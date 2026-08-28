import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformPersistenceService } from "./platform_persistence_service.js";
import { createMemoryPlatformPersistence } from "./platform_persistence_memory.test_support.js";
import {
  type PlatformProjectionBatchPersistence,
  runPlatformProjectionBatch,
  runPlatformProjectionLeaseTask
} from "./platform_projection_runner.js";

const BASE = {
  namespace: "projection-runner-test",
  area: "foundry-config",
  stream: "workspace",
  projectionId: "projection-one",
  workerId: "worker-a",
  leaseMs: 300000,
  leaseTokenFactory: () => "token-a",
  clock: { now: () => new Date("2026-06-13T00:10:00.000Z") }
};

describe("platform projection runner", () => {
  it("claims a batch, projects transactions, and completes the checkpoint", async () => {
    const persistence = createMemoryPlatformPersistence();
    await appendTransaction(persistence, "tx-1", 1);
    await appendTransaction(persistence, "tx-2", 2);

    const result = await runPlatformProjectionBatch<{ version: number }, { projected: string }>({
      ...BASE,
      persistence: requireProjectionBatchPersistence(persistence),
      project: (batch) => {
        assert.deepEqual(batch.transactions.map((transaction) => transaction.transactionId), ["tx-1", "tx-2"]);
        return { projected: "tx-2" };
      }
    });

    assert.equal(result.status, "completed");
    assert.equal(result.transactionCount, 2);
    assert.equal(result.checkpoint?.checkpointSeq, 2);
    assert.equal(result.checkpoint?.snapshotTransactionId, "tx-2");
    assert.deepEqual((await persistence.getProjectionCheckpoint?.(BASE))?.state, { projected: "tx-2" });
  });

  it("releases the lease when the claimed batch is empty", async () => {
    const persistence = createMemoryPlatformPersistence();

    const result = await runPlatformProjectionBatch({
      ...BASE,
      persistence: requireProjectionBatchPersistence(persistence),
      project: () => {
        throw new Error("empty batches must not project");
      }
    });

    assert.equal(result.status, "empty");
    const reclaimed = await persistence.claimProjectionBatch?.({
      ...BASE,
      workerId: "worker-b",
      leaseToken: "token-b",
      claimedAt: "2026-06-13T00:11:00.000Z",
      leaseUntil: "2026-06-13T00:16:00.000Z"
    });
    assert.equal(reclaimed?.lease.workerId, "worker-b");
  });

  it("does not advance the checkpoint when completion loses the active lease", async () => {
    const persistence = createMemoryPlatformPersistence();
    await appendTransaction(persistence, "tx-1", 1);

    const result = await runPlatformProjectionBatch<{ version: number }, { projected: string }>({
      ...BASE,
      persistence: requireProjectionBatchPersistence(persistence),
      project: async () => {
        assert.equal(await persistence.releaseProjectionLease?.({
          ...BASE,
          leaseToken: "token-a"
        }), true);
        await persistence.claimProjectionBatch?.({
          ...BASE,
          workerId: "worker-b",
          leaseToken: "token-b",
          claimedAt: "2026-06-13T00:11:00.000Z",
          leaseUntil: "2026-06-13T00:16:00.000Z"
        });
        return { projected: "tx-1" };
      }
    });

    assert.equal(result.status, "lost_lease");
    assert.equal(await persistence.getProjectionCheckpoint?.(BASE), null);
  });

  it("renews the projection lease while a long-running batch is still projecting", async () => {
    const persistence = createMemoryPlatformPersistence();
    await appendTransaction(persistence, "tx-1", 1);
    let releaseProjection!: () => void;
    let markProjectionStarted!: () => void;
    const projectionStarted = new Promise<void>((resolve) => { markProjectionStarted = resolve; });
    const projectionRelease = new Promise<void>((resolve) => { releaseProjection = resolve; });

    const run = runPlatformProjectionBatch<{ version: number }, { projected: string }>({
      ...BASE,
      persistence: requireProjectionBatchPersistence(persistence),
      leaseMs: 1_000,
      clock: { now: () => new Date() },
      project: async () => {
        markProjectionStarted();
        await projectionRelease;
        return { projected: "tx-1" };
      }
    });
    await projectionStarted;
    await new Promise<void>((resolve) => setTimeout(resolve, 1_100));

    const contenderAt = new Date();
    const contender = await persistence.claimProjectionBatch?.({
      namespace: BASE.namespace,
      area: BASE.area,
      stream: BASE.stream,
      projectionId: BASE.projectionId,
      workerId: "worker-b",
      leaseToken: "token-b",
      claimedAt: contenderAt.toISOString(),
      leaseUntil: new Date(contenderAt.getTime() + 60_000).toISOString()
    });
    assert.equal(contender, null);

    releaseProjection();
    const result = await run;
    assert.equal(result.status, "completed");
    assert.equal((await persistence.getProjectionCheckpoint?.(BASE))?.checkpointSeq, 1);
  });

  it("fails closed without advancing the checkpoint when lease renewal is rejected", async () => {
    const persistence = createMemoryPlatformPersistence();
    await appendTransaction(persistence, "tx-1", 1);
    const projectionPersistence = requireProjectionBatchPersistence(persistence);
    const rejectingRenewal: PlatformProjectionBatchPersistence = {
      ...projectionPersistence,
      claimProjectionLease: async () => null
    };

    const result = await runPlatformProjectionBatch<{ version: number }, { projected: string }>({
      ...BASE,
      persistence: rejectingRenewal,
      leaseMs: 1_000,
      clock: { now: () => new Date() },
      project: async () => {
        await new Promise<void>((resolve) => setTimeout(resolve, 450));
        return { projected: "tx-1" };
      }
    });

    assert.equal(result.status, "lost_lease");
    assert.equal(await persistence.getProjectionCheckpoint?.(BASE), null);
  });

  it("releases a task-only projection lease when the task fails", async () => {
    const persistence = createMemoryPlatformPersistence();
    const projectionPersistence = requireProjectionBatchPersistence(persistence);

    await assert.rejects(
      runPlatformProjectionLeaseTask({
        ...BASE,
        persistence: projectionPersistence,
        task: async () => { throw new Error("drain failed"); }
      }),
      /drain failed/
    );

    const claimed = await projectionPersistence.claimProjectionLease({
      ...BASE,
      workerId: "worker-b",
      leaseToken: "token-b",
      claimedAt: "2026-06-13T00:10:01.000Z",
      leaseUntil: "2026-06-13T00:15:01.000Z"
    });
    assert.equal(claimed?.workerId, "worker-b");
  });
});

async function appendTransaction(
  persistence: ReturnType<typeof createMemoryPlatformPersistence>,
  transactionId: string,
  version: number
): Promise<void> {
  await persistence.appendTransaction?.({
    namespace: BASE.namespace,
    area: BASE.area,
    stream: BASE.stream,
    transactionId,
    transactionType: "UPDATE",
    subjectId: "draft-one",
    payload: { version },
    createdAt: `2026-06-13T00:0${version}:00.000Z`
  });
}

function requireProjectionBatchPersistence(persistence: PlatformPersistenceService): PlatformProjectionBatchPersistence {
  assert.equal(typeof persistence.claimProjectionLease, "function");
  assert.equal(typeof persistence.claimProjectionBatch, "function");
  assert.equal(typeof persistence.completeProjectionBatch, "function");
  assert.equal(typeof persistence.releaseProjectionLease, "function");
  return persistence as PlatformProjectionBatchPersistence;
}
