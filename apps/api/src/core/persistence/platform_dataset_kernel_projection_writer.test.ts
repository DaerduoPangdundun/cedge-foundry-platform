import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  platformDatasetKernelReadModelFromTransactionProjectionPlan,
  platformDatasetKernelTransactionProjectionPlan,
  platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot,
  type PlatformDatasetKernelTransactionProjectionReadModel
} from "#shared/platform-dataset-kernel";
import {
  listPlatformDatasetKernelProjectionTestEntries
} from "./platform_dataset_kernel_projection_test_support.js";
import {
  platformDatasetKernelProjectionPublishResultFromActiveView,
  platformDatasetKernelProjectionPublishWriteOperations,
  publishPlatformDatasetKernelProjection,
  publishPlatformDatasetKernelProjectionOnce,
  stagePlatformDatasetKernelProjectionRowEvents
} from "./platform_dataset_kernel_projection_writer.js";
import { createMemoryPlatformPersistence } from "./platform_persistence_memory.test_support.js";
import { readPlatformDatasetKernelDatasetActiveView } from "./platform_dataset_kernel_projection_reader.js";

describe("platform dataset kernel projection writer", () => {
  it("rejects missing projection publishes instead of treating them as no-op writes", async () => {
    const persistence = createMemoryPlatformPersistence();
    const missingProjection = undefined as unknown as PlatformDatasetKernelTransactionProjectionReadModel;

    assert.throws(
      () => platformDatasetKernelProjectionPublishWriteOperations(missingProjection, { namespace: "foundry" }),
      /DatasetKernel projection publish blocked for projection_writer: projection_missing/
    );
    assert.throws(
      () => platformDatasetKernelProjectionPublishResultFromActiveView(missingProjection, undefined),
      /DatasetKernel projection publish blocked for projection_writer: projection_missing/
    );
    await assert.rejects(
      () => publishPlatformDatasetKernelProjection(persistence, missingProjection, { namespace: "foundry" }),
      /DatasetKernel projection publish blocked for projection_writer: projection_missing/
    );
    await assert.rejects(
      () => publishPlatformDatasetKernelProjectionOnce(persistence, missingProjection, { namespace: "foundry" }),
      /DatasetKernel projection publish blocked for projection_writer: projection_missing/
    );
  });

  it("revalidates projection closure before publishing to the ledger", async () => {
    const persistence = createMemoryPlatformPersistence();
    const blockedProjection = mismatchedActiveViewProjection();

    assert.throws(
      () => platformDatasetKernelProjectionPublishWriteOperations(blockedProjection, { namespace: "foundry" }),
      /DatasetKernel projection publish blocked for global_search: active_view_transaction_mismatch/
    );
    await assert.rejects(
      () => publishPlatformDatasetKernelProjection(persistence, blockedProjection, { namespace: "foundry" }),
      /DatasetKernel projection publish blocked for global_search: active_view_transaction_mismatch/
    );
    await assert.rejects(
      () => publishPlatformDatasetKernelProjectionOnce(persistence, blockedProjection, { namespace: "foundry" }),
      /DatasetKernel projection publish blocked for global_search: active_view_transaction_mismatch/
    );
    assert.throws(
      () => platformDatasetKernelProjectionPublishResultFromActiveView(blockedProjection, blockedProjection.activeView),
      /DatasetKernel projection publish blocked for global_search: active_view_transaction_mismatch/
    );

    const entries = await listPlatformDatasetKernelProjectionTestEntries(persistence, {
      namespace: "foundry"
    });
    assert.deepEqual(entries, []);
  });

  it("requires the projection commit contract to allow publish", async () => {
    const persistence = createMemoryPlatformPersistence();
    const projection = staleCommitContractProjection();

    assert.throws(
      () => platformDatasetKernelProjectionPublishWriteOperations(projection, { namespace: "foundry" }),
      /DatasetKernel projection publish blocked for global_search: commit_contract_decision_reject, commit_contract_blockers_present/
    );
    await assert.rejects(
      () => publishPlatformDatasetKernelProjection(persistence, projection, { namespace: "foundry" }),
      /DatasetKernel projection publish blocked for global_search: commit_contract_decision_reject, commit_contract_blockers_present/
    );
  });

  it("stages large row-event sets in bounded fragments and switches the active view only on final commit", async () => {
    const persistence = createMemoryPlatformPersistence();
    const oldProjection = largeGlobalSearchProjection("staged-old", 1);
    const nextProjection = largeGlobalSearchProjection("staged-next", 2_501);
    await publishPlatformDatasetKernelProjection(persistence, oldProjection, { namespace: "foundry" });

    let largestBatch = 0;
    const staged = await stagePlatformDatasetKernelProjectionRowEvents({
      writeBatch: async (operations) => {
        largestBatch = Math.max(largestBatch, operations.length);
        await persistence.writeBatch(operations);
      }
    }, nextProjection, {
      namespace: "foundry",
      batchSize: 1_000
    });

    assert.equal(staged.stagedRowEventCount, 2_501);
    assert.equal(staged.batchCount, 3);
    assert.equal(largestBatch, 1_000);
    assert.equal(staged.finalOperations.some((operation) =>
      operation.kind === "record.upsert"
      && operation.record.recordType === "platform_storage_kernel.primitive.row_event"
    ), false);
    assert.equal((await readPlatformDatasetKernelDatasetActiveView(persistence, {
      datasetId: "global-search"
    }, { namespace: "foundry" }))?.transactionId, "staged-old");

    await persistence.writeBatch(staged.finalOperations);
    assert.equal((await readPlatformDatasetKernelDatasetActiveView(persistence, {
      datasetId: "global-search"
    }, { namespace: "foundry" }))?.transactionId, "staged-next");
  });

  it("does not produce final publish operations when a staged fragment fails", async () => {
    const projection = largeGlobalSearchProjection("staged-failure", 2_001);
    let batchCount = 0;
    await assert.rejects(
      () => stagePlatformDatasetKernelProjectionRowEvents({
        writeBatch: async () => {
          batchCount += 1;
          if (batchCount === 2) throw new Error("injected fragment failure");
        }
      }, projection, { namespace: "foundry", batchSize: 1_000 }),
      /injected fragment failure/
    );
    assert.equal(batchCount, 2);
  });
});

function largeGlobalSearchProjection(
  transactionId: string,
  rowEventCount: number
): PlatformDatasetKernelTransactionProjectionReadModel {
  const generatedAt = transactionId === "staged-old"
    ? "2026-06-25T02:00:00.000Z"
    : transactionId === "staged-next"
      ? "2026-06-25T02:01:00.000Z"
      : "2026-06-25T02:02:00.000Z";
  const base = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
    snapshotId: transactionId,
    generatedAt,
    documentCount: rowEventCount
  }, [{
    documentId: `${transactionId}:document`,
    id: `${transactionId}:document`,
    kind: "resource",
    title: transactionId,
    context: "Storage kernel",
    text: transactionId
  }], { generatedAt });
  const template = base.rowEvents[0]!;
  const rowEvents = Array.from({ length: rowEventCount }, (_, index) => ({
    ...template,
    recordId: `${transactionId}:record:${index}`,
    eventId: `${transactionId}:event:${index}`,
    rowId: `${transactionId}:row:${index}`,
    sourcePrimaryKey: `${transactionId}:source:${index}`,
    transactionId,
    contentDigest: `${transactionId}:digest:${index}`
  }));
  const transaction = {
    ...base.transactions[0]!,
    transactionId,
    recordId: `${transactionId}:transaction`,
    metrics: { rowCount: rowEventCount }
  };
  const activeView = {
    ...base.activeView,
    transactionId,
    transactionCommittedAt: generatedAt,
    generatedAt
  };
  return platformDatasetKernelReadModelFromTransactionProjectionPlan(
    platformDatasetKernelTransactionProjectionPlan({
      provider: "global_search",
      generatedAt,
      transaction,
      rowEvents,
      activeView,
      ...(base.schemaGovernance ? { schemaGovernance: base.schemaGovernance } : {}),
      lineage: base.lineage
    })
  );
}

function mismatchedActiveViewProjection(): PlatformDatasetKernelTransactionProjectionReadModel {
  const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
    snapshotId: "global-search-writer-preflight",
    generatedAt: "2026-06-23T03:00:00.000Z",
    documentCount: 1
  }, [{
    documentId: "writer-preflight-doc",
    id: "writer-preflight-doc",
    kind: "resource",
    title: "Writer preflight document",
    context: "Storage kernel",
    text: "Writer preflight document"
  }], {
    generatedAt: "2026-06-23T03:00:01.000Z"
  });
  if (!writeProjection) throw new Error("expected global search write projection");
  const activeView = {
    ...writeProjection.activeView,
    transactionId: "global-search-other-transaction"
  };
  return {
    ...writeProjection,
    activeView,
    projectionPlan: {
      ...writeProjection.projectionPlan,
      status: "ready",
      blockers: [],
      commitContract: {
        ...writeProjection.projectionPlan.commitContract,
        activeView: {
          ...writeProjection.projectionPlan.commitContract.activeView,
          transactionId: activeView.transactionId
        }
      }
    }
  };
}

function staleCommitContractProjection(): PlatformDatasetKernelTransactionProjectionReadModel {
  const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
    snapshotId: "global-search-stale-commit-contract",
    generatedAt: "2026-06-25T01:00:00.000Z",
    documentCount: 1
  }, [{
    documentId: "stale-commit-contract-doc",
    id: "stale-commit-contract-doc",
    kind: "resource",
    title: "Stale commit contract document",
    context: "Storage kernel",
    text: "Stale commit contract document"
  }], {
    generatedAt: "2026-06-25T01:00:01.000Z"
  });
  if (!writeProjection) throw new Error("expected global search write projection");
  return {
    ...writeProjection,
    projectionPlan: {
      ...writeProjection.projectionPlan,
      commitContract: {
        ...writeProjection.projectionPlan.commitContract,
        decision: "reject",
        blockers: ["forced_stale_contract"]
      }
    }
  };
}
