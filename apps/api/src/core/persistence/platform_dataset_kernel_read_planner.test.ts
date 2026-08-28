import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot
} from "#shared/platform-dataset-kernel";
import {
  executePlatformDatasetKernelReadPlan,
  planPlatformDatasetKernelGovernedActiveViewRead,
  readPlatformDatasetKernelGovernedActiveViewPlan
} from "./platform_dataset_kernel_read_planner.js";
import {
  publishPlatformDatasetKernelProjection
} from "./platform_dataset_kernel_projection_writer.js";
import {
  platformDatasetKernelProjectionLedgerWriteOperations
} from "./platform_dataset_kernel_projection_write_operations.js";
import { createMemoryPlatformPersistence } from "./platform_persistence_memory.test_support.js";

describe("platform dataset kernel read planner", () => {
  it("plans and executes a governed active-view proof chain", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-read-plan",
      generatedAt: "2026-06-24T04:00:00.000Z",
      documentCount: 1
    }, [{
      documentId: "read-plan-doc",
      id: "read-plan-doc",
      kind: "resource",
      title: "Read plan document",
      context: "Storage kernel",
      text: "Read plan document Storage kernel"
    }], {
      generatedAt: "2026-06-24T04:00:01.000Z"
    });
    assert.ok(writeProjection);
    await publishPlatformDatasetKernelProjection(persistence, writeProjection, {
      namespace: "foundry",
      actor: "read-plan-test"
    });

    const plan = planPlatformDatasetKernelGovernedActiveViewRead({ datasetId: "global-search" }, {
      namespace: "foundry",
      transactionId: "global-search-read-plan"
    });
    const read = await readPlatformDatasetKernelGovernedActiveViewPlan(persistence, plan);
    const result = await executePlatformDatasetKernelReadPlan(persistence, plan);

    assert.equal(plan.kind, "platform_dataset_kernel_read_plan");
    assert.equal(plan.strategy, "governed_active_view");
    assert.equal(plan.planId, "dataset-kernel:read:global-search:global-search-read-plan");
    assert.deepEqual(plan.proofChain, [
      "active_view",
      "dataset_transaction",
      "projection_ledger",
      "schema_governance",
      "lineage_contract",
      "row_event",
      "current_view"
    ]);
    assert.equal(read.status, "ready");
    assert.equal(read.activeView?.transactionId, "global-search-read-plan");
    assert.equal(read.ledgerTransactionId, "dataset-kernel:global_search:global-search-read-plan");
    assert.equal(result.kind, "platform_dataset_kernel_read_plan_result");
    assert.equal(result.recommendedAction, "serve_current_view");
    assert.equal(result.failedProofStep, undefined);
    assert.equal(result.read.status, "ready");
  });

  it("uses a matching projection head for bounded metadata proof", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-head-proof",
      generatedAt: "2026-06-24T04:05:00.000Z",
      documentCount: 1
    }, [{
      documentId: "head-proof-doc",
      id: "head-proof-doc",
      kind: "resource",
      title: "Head proof document",
      context: "Storage kernel",
      text: "Head proof document Storage kernel"
    }], { generatedAt: "2026-06-24T04:05:01.000Z" });
    assert.ok(writeProjection);
    await publishPlatformDatasetKernelProjection(persistence, writeProjection, {
      namespace: "foundry",
      actor: "head-proof-test"
    });
    const head = {
      dataset: writeProjection.activeView.dataset,
      datasetTransactionId: writeProjection.activeView.transactionId!,
      ledgerTransactionId: "dataset-kernel:global_search:global-search-head-proof",
      transactionSeq: 1,
      provider: writeProjection.transactions[0]!.source.provider,
      rowEventCount: writeProjection.rowEvents.length,
      projectionStatus: "ready" as const,
      createdAt: writeProjection.activeView.generatedAt
    };
    const persistenceWithHead = {
      ...persistence,
      datasetKernelProjectionHeads: {
        listLatestPage: async () => ({ items: [head] }),
        getLatest: async () => head
      }
    };

    const result = await executePlatformDatasetKernelReadPlan(
      persistenceWithHead,
      planPlatformDatasetKernelGovernedActiveViewRead({ datasetId: "global-search" }, {
        namespace: "foundry",
        transactionId: "global-search-head-proof"
      }, { proofMode: "projection_head" })
    );

    assert.equal(result.read.status, "ready");
    assert.equal(result.read.activeView?.transactionId, "global-search-head-proof");
    assert.equal(result.read.ledgerTransactionId, head.ledgerTransactionId);
    assert.equal(result.read.datasetTransaction, undefined);
    assert.equal(result.read.rowEvents, undefined);
  });

  it("does not confuse projection event count with active-view row count", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-head-fallback",
      generatedAt: "2026-06-24T04:06:00.000Z",
      documentCount: 1
    }, [{
      documentId: "head-fallback-doc",
      id: "head-fallback-doc",
      kind: "resource",
      title: "Head fallback document",
      context: "Storage kernel",
      text: "Head fallback document Storage kernel"
    }], { generatedAt: "2026-06-24T04:06:01.000Z" });
    assert.ok(writeProjection);
    await publishPlatformDatasetKernelProjection(persistence, writeProjection, {
      namespace: "foundry",
      actor: "head-fallback-test"
    });
    const mismatchedHead = {
      dataset: writeProjection.activeView.dataset,
      datasetTransactionId: writeProjection.activeView.transactionId!,
      ledgerTransactionId: "dataset-kernel:global_search:global-search-head-fallback",
      transactionSeq: 1,
      provider: writeProjection.transactions[0]!.source.provider,
      rowEventCount: writeProjection.rowEvents.length + 1,
      projectionStatus: "ready" as const,
      createdAt: writeProjection.activeView.generatedAt
    };
    const persistenceWithHead = {
      ...persistence,
      datasetKernelProjectionHeads: {
        listLatestPage: async () => ({ items: [mismatchedHead] }),
        getLatest: async () => mismatchedHead
      }
    };

    const result = await executePlatformDatasetKernelReadPlan(
      persistenceWithHead,
      planPlatformDatasetKernelGovernedActiveViewRead({ datasetId: "global-search" }, {
        namespace: "foundry",
        transactionId: "global-search-head-fallback"
      }, { proofMode: "projection_head" })
    );

    assert.equal(result.read.status, "ready");
    assert.equal(result.read.ledgerTransactionId, mismatchedHead.ledgerTransactionId);
    assert.equal(result.read.rowEvents, undefined);
    assert.equal(result.read.datasetTransaction, undefined);
  });

  it("recommends refresh when no materialized active view exists", async () => {
    const persistence = createMemoryPlatformPersistence();
    const plan = planPlatformDatasetKernelGovernedActiveViewRead({ datasetId: "missing-dataset" }, {
      namespace: "foundry"
    });

    const result = await executePlatformDatasetKernelReadPlan(persistence, plan);

    assert.equal(result.read.status, "missing_active_view");
    assert.equal(result.recommendedAction, "refresh_materialization");
    assert.equal(result.failedProofStep, "active_view");
  });

  it("recommends governance repair when schema proof is missing", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-read-plan-governance-repair",
      generatedAt: "2026-06-24T04:10:00.000Z",
      documentCount: 1
    }, [{
      documentId: "read-plan-governance-repair-doc",
      id: "read-plan-governance-repair-doc",
      kind: "resource",
      title: "Read plan governance repair document",
      context: "Storage kernel",
      text: "Read plan governance repair document Storage kernel"
    }], {
      generatedAt: "2026-06-24T04:10:01.000Z"
    });
    assert.ok(writeProjection);
    await persistence.writeBatch(
      platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, {
        namespace: "foundry",
        actor: "read-plan-governance-repair-test"
      }).filter((operation) =>
        operation.kind !== "record.upsert" ||
        operation.record.recordType !== "platform_storage_kernel.primitive.schema_governance"
      )
    );

    const result = await executePlatformDatasetKernelReadPlan(
      persistence,
      planPlatformDatasetKernelGovernedActiveViewRead({ datasetId: "global-search" }, {
        namespace: "foundry",
        transactionId: "global-search-read-plan-governance-repair"
      })
    );

    assert.equal(result.read.status, "missing_schema_governance");
    assert.equal(result.recommendedAction, "repair_governance");
    assert.equal(result.failedProofStep, "schema_governance");
  });

  it("recommends projection repair when active-view identity is invalid", async () => {
    const persistence = createMemoryPlatformPersistence();
    const writeProjection = platformDatasetKernelWriteProjectionFromGlobalSearchSnapshot({
      snapshotId: "global-search-read-plan-projection-repair",
      generatedAt: "2026-06-24T04:20:00.000Z",
      documentCount: 1
    }, [{
      documentId: "read-plan-projection-repair-doc",
      id: "read-plan-projection-repair-doc",
      kind: "resource",
      title: "Read plan projection repair document",
      context: "Storage kernel",
      text: "Read plan projection repair document Storage kernel"
    }], {
      generatedAt: "2026-06-24T04:20:01.000Z"
    });
    assert.ok(writeProjection);
    await persistence.writeBatch(
      platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, {
        namespace: "foundry",
        actor: "read-plan-projection-repair-test"
      }).map((operation) => {
        if (
          operation.kind !== "record.upsert" ||
          operation.record.recordType !== "platform_storage_kernel.primitive.active_view"
        ) {
          return operation;
        }
        return {
          ...operation,
          record: {
            ...operation.record,
            payload: {
              ...(operation.record.payload as Record<string, unknown>),
              tableId: "platform_storage_kernel.primitive.dataset_transaction"
            }
          }
        };
      })
    );

    const result = await executePlatformDatasetKernelReadPlan(
      persistence,
      planPlatformDatasetKernelGovernedActiveViewRead({ datasetId: "global-search" }, {
        namespace: "foundry",
        transactionId: "global-search-read-plan-projection-repair"
      })
    );

    assert.equal(result.read.status, "active_view_identity_mismatch");
    assert.equal(result.recommendedAction, "repair_projection");
    assert.equal(result.failedProofStep, "active_view");
  });
});
