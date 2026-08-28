import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  dispatchPlatformDatasetKernelRepairIntents,
  PLATFORM_DATASET_KERNEL_REPAIR_WRITE_CONCURRENCY,
  platformDatasetKernelRepairDispatchPlan
} from "./platform_dataset_kernel_repair_dispatcher.js";
import { readPlatformDatasetKernelRepairDispatchReceiptInventory } from "./platform_dataset_kernel_repair_inventory.js";
import { PLATFORM_DATASET_KERNEL_REPAIR_DISPATCH_RECEIPT_RECORD_TYPE, type PlatformDatasetKernelRepairDispatchReceipt } from "./platform_dataset_kernel_repair_receipt.js";
import type {
  PlatformDatasetKernelReadPlanRepairIntent
} from "./platform_dataset_kernel_projection_model.js";
import { createMemoryPlatformPersistence } from "./platform_persistence_memory.test_support.js";

describe("platform dataset kernel repair dispatcher", () => {
  it("bounds repair job and receipt writes while preserving receipt order", async () => {
    let activeMaterializationWrites = 0;
    let peakMaterializationWrites = 0;
    let activeReceiptWrites = 0;
    let peakReceiptWrites = 0;
    const materializationJobIds: string[] = [];
    const receiptIds: string[] = [];
    const intents = Array.from({ length: 24 }, (_, index) => repairIntent({
      transactionId: `repair-${index}`,
      ledgerTransactionId: `dataset-kernel:global_search:repair-${index}`
    }));

    const plan = await dispatchPlatformDatasetKernelRepairIntents(intents, {
      namespace: "foundry",
      generatedAt: "2026-08-13T12:00:00.000Z",
      materializations: {
        async upsertMaterializationJob(_namespace, job) {
          activeMaterializationWrites += 1;
          peakMaterializationWrites = Math.max(peakMaterializationWrites, activeMaterializationWrites);
          await Promise.resolve();
          materializationJobIds.push(job.jobId);
          activeMaterializationWrites -= 1;
        }
      },
      receiptStore: {
        async upsertRecord(record) {
          activeReceiptWrites += 1;
          peakReceiptWrites = Math.max(peakReceiptWrites, activeReceiptWrites);
          await Promise.resolve();
          receiptIds.push(record.recordId);
          activeReceiptWrites -= 1;
        }
      }
    });

    assert.equal(materializationJobIds.length, intents.length);
    assert.equal(receiptIds.length, intents.length);
    assert.equal(peakMaterializationWrites, PLATFORM_DATASET_KERNEL_REPAIR_WRITE_CONCURRENCY);
    assert.equal(peakReceiptWrites, PLATFORM_DATASET_KERNEL_REPAIR_WRITE_CONCURRENCY);
    assert.deepEqual(
      plan.execution?.receipts.map((receipt) => receipt.transactionId),
      intents.map((intent) => intent.transactionId)
    );
  });

  it("queues materialization refresh intents as deterministic jobs", async () => {
    const persistence = createMemoryPlatformPersistence();
    const materializations = persistence.materializations;
    assert.ok(materializations);
    const intent = repairIntent({
      action: "refresh_materialization",
      target: "materialization",
      provider: "global_search",
      governedStatus: "missing_active_view",
      attentionReasons: ["active_view_missing"]
    });

    const plan = await dispatchPlatformDatasetKernelRepairIntents([intent], {
      namespace: "foundry",
      organizationId: "org-repair",
      spaceId: "space-repair",
      generatedAt: "2026-06-24T10:00:00.000Z",
      actor: "dataset-kernel-test",
      materializations,
      receiptStore: persistence
    });
    const jobs = await materializations.listMaterializationJobs("foundry", {
      organizationId: "org-repair",
      spaceId: "space-repair"
    });
    const receipts = await persistence.listRecords<PlatformDatasetKernelRepairDispatchReceipt>({
      namespace: "foundry",
      area: "dataset-kernel",
      recordType: PLATFORM_DATASET_KERNEL_REPAIR_DISPATCH_RECEIPT_RECORD_TYPE,
      organizationId: "org-repair",
      spaceId: "space-repair",
      limit: 10
    });
    const inventory = await readPlatformDatasetKernelRepairDispatchReceiptInventory(persistence, {
      namespace: "foundry",
      organizationId: "org-repair",
      spaceId: "space-repair",
      limit: 10
    });

    assert.equal(plan.kind, "platform_dataset_kernel_repair_dispatch_plan");
    assert.deepEqual([plan.queuedCount, plan.manualReviewCount, plan.dispatchStatusCounts, plan.dispatchActionCounts], [1, 0, { queued: 1 }, { refresh_materialization: 1 }]);
    assert.equal(plan.dispatches[0]?.status, "queued");
    assert.equal(plan.dispatches[0]?.materializationJob?.kind, "global_search_rebuild");
    assert.equal(plan.execution?.kind, "platform_dataset_kernel_repair_dispatch_execution_receipt");
    assert.deepEqual([plan.execution?.materializationQueuedCount, plan.execution?.manualReviewCount, plan.execution?.receiptStatusCounts], [1, 0, { materialization_queued: 1 }]);
    assert.equal(plan.execution?.receipts[0]?.status, "materialization_queued");
    assert.equal(plan.execution?.receipts[0]?.materializationJobId, "dataset-kernel-repair:dataset-kernel:global_search:global-search-repair:refresh_materialization");
    assert.equal(plan.execution?.receipts[0]?.governedStatus, "missing_active_view");
    assert.deepEqual(plan.execution?.receipts[0]?.attentionReasons, ["active_view_missing"]);
    assert.equal(jobs[0]?.jobId, "dataset-kernel-repair:dataset-kernel:global_search:global-search-repair:refresh_materialization");
    assert.equal(jobs[0]?.materializationId, "dataset-kernel:global_search:global-search");
    assert.equal(jobs[0]?.priority, 100);
    assert.deepEqual(jobs[0]?.diagnostics, ["active_view_missing"]);
    assert.equal(receipts.length, 1);
    assert.equal(receipts[0]?.payload.status, "materialization_queued");
    assert.equal(receipts[0]?.payload.materializationJobId, "dataset-kernel-repair:dataset-kernel:global_search:global-search-repair:refresh_materialization");
    assert.equal(receipts[0]?.payload.priority, "high");
    assert.equal(receipts[0]?.payload.governedStatus, "missing_active_view");
    assert.deepEqual(receipts[0]?.payload.attentionReasons, ["active_view_missing"]);
    assert.equal(inventory.kind, "platform_dataset_kernel_repair_dispatch_receipt_inventory");
    assert.equal(inventory.receiptCount, 1);
    assert.equal(inventory.materializationQueuedCount, 1);
    assert.equal(inventory.manualReviewCount, 0);
    assert.equal(inventory.manualReviewDocket.itemCount, 0);
    assert.equal(plan.manualReviewDocket.itemCount, 0);
    assert.equal(inventory.receipts[0]?.status, "materialization_queued");
  });

  it("keeps governance repair intents in manual review", () => {
    const intent = repairIntent({
      action: "repair_governance",
      target: "governance",
      governedStatus: "missing_schema_governance",
      attentionReasons: ["governed_missing_schema_governance"]
    });

    const plan = platformDatasetKernelRepairDispatchPlan([intent], {
      generatedAt: "2026-06-24T10:05:00.000Z"
    });

    assert.deepEqual([plan.queuedCount, plan.manualReviewCount, plan.dispatchStatusCounts, plan.dispatchActionCounts], [0, 1, { manual_review: 1 }, { repair_governance: 1 }]);
    assert.equal(plan.dispatches[0]?.status, "manual_review");
    assert.equal(plan.dispatches[0]?.reason, "schema or lineage governance repair requires review");
    assert.equal(plan.dispatches[0]?.priority, "high");
    assert.equal(plan.dispatches[0]?.governedStatus, "missing_schema_governance");
    assert.deepEqual(plan.dispatches[0]?.attentionReasons, ["governed_missing_schema_governance"]);
    assert.equal(plan.manualReviewDocket.itemCount, 1);
    assert.equal(plan.manualReviewDocket.highPriorityCount, 1);
    assert.deepEqual(plan.manualReviewDocket.targetCounts, { governance: 1 });
    assert.deepEqual(plan.manualReviewDocket.actionCounts, { repair_governance: 1 });
    assert.deepEqual(plan.manualReviewDocket.providerCounts, { global_search: 1 });
    assert.deepEqual(plan.manualReviewDocket.reviewLaneCounts, { schema_governance: 1 });
    assert.deepEqual(plan.manualReviewDocket.recommendedReviewActionCounts, { review_schema_or_lineage_contract: 1 });
    assert.equal(plan.manualReviewDocket.items[0]?.kind, "platform_dataset_kernel_repair_dispatch_manual_review_item");
    assert.equal(plan.manualReviewDocket.items[0]?.reviewId, "dataset-kernel-review:dataset-kernel:global_search:global-search-repair:repair_governance");
    assert.equal(plan.manualReviewDocket.items[0]?.reviewSubject, "global_search:global-search");
    assert.equal(plan.manualReviewDocket.items[0]?.reviewLane, "schema_governance");
    assert.equal(plan.manualReviewDocket.items[0]?.recommendedReviewAction, "review_schema_or_lineage_contract");
    assert.equal(plan.manualReviewDocket.items[0]?.governedStatus, "missing_schema_governance");
    assert.equal(plan.dispatches[0]?.materializationJob, undefined);
    assert.equal(plan.execution, undefined);
  });

  it("records manual review receipts during execution without queueing jobs", async () => {
    const persistence = createMemoryPlatformPersistence();
    const materializations = persistence.materializations;
    assert.ok(materializations);
    const intent = repairIntent({
      action: "repair_governance",
      target: "governance",
      governedStatus: "missing_schema_governance",
      attentionReasons: ["governed_missing_schema_governance"]
    });

    const plan = await dispatchPlatformDatasetKernelRepairIntents([intent], {
      namespace: "foundry",
      generatedAt: "2026-06-24T10:10:00.000Z",
      materializations,
      receiptStore: persistence
    });
    const jobs = await materializations.listMaterializationJobs("foundry");
    const receipts = await persistence.listRecords<PlatformDatasetKernelRepairDispatchReceipt>({
      namespace: "foundry",
      area: "dataset-kernel",
      recordType: PLATFORM_DATASET_KERNEL_REPAIR_DISPATCH_RECEIPT_RECORD_TYPE,
      limit: 10
    });
    const inventory = await readPlatformDatasetKernelRepairDispatchReceiptInventory(persistence, {
      namespace: "foundry",
      limit: 10
    });

    assert.deepEqual([plan.execution?.materializationQueuedCount, plan.execution?.manualReviewCount, plan.execution?.receiptStatusCounts], [0, 1, { manual_review: 1 }]);
    assert.equal(plan.execution?.receipts[0]?.status, "manual_review");
    assert.equal(plan.execution?.receipts[0]?.reason, "schema or lineage governance repair requires review");
    assert.equal(plan.execution?.receipts[0]?.priority, "high");
    assert.equal(plan.execution?.receipts[0]?.governedStatus, "missing_schema_governance");
    assert.deepEqual(plan.execution?.receipts[0]?.attentionReasons, ["governed_missing_schema_governance"]);
    assert.deepEqual(jobs, []);
    assert.equal(receipts[0]?.payload.status, "manual_review");
    assert.equal(receipts[0]?.payload.governedStatus, "missing_schema_governance");
    assert.deepEqual(receipts[0]?.payload.attentionReasons, ["governed_missing_schema_governance"]);
    assert.equal(inventory.receiptCount, 1);
    assert.equal(inventory.materializationQueuedCount, 0);
    assert.equal(inventory.manualReviewCount, 1);
    assert.equal(inventory.manualReviewDocket.kind, "platform_dataset_kernel_repair_dispatch_manual_review_docket");
    assert.equal(inventory.manualReviewDocket.itemCount, 1);
    assert.equal(inventory.manualReviewDocket.highPriorityCount, 1);
    assert.deepEqual(inventory.manualReviewDocket.targetCounts, { governance: 1 });
    assert.deepEqual(inventory.manualReviewDocket.actionCounts, { repair_governance: 1 });
    assert.deepEqual(inventory.manualReviewDocket.providerCounts, { global_search: 1 });
    assert.deepEqual(inventory.manualReviewDocket.reviewLaneCounts, { schema_governance: 1 });
    assert.deepEqual(inventory.manualReviewDocket.recommendedReviewActionCounts, { review_schema_or_lineage_contract: 1 });
    assert.equal(inventory.manualReviewDocket.items[0]?.reviewId, "dataset-kernel-review:dataset-kernel:global_search:global-search-repair:repair_governance");
    assert.equal(inventory.manualReviewDocket.items[0]?.reviewSubject, "global_search:global-search");
    assert.equal(inventory.manualReviewDocket.items[0]?.recommendedReviewAction, "review_schema_or_lineage_contract");
    assert.equal(inventory.manualReviewDocket.items[0]?.governedStatus, "missing_schema_governance");
    assert.equal(inventory.receipts[0]?.reason, "schema or lineage governance repair requires review");
    assert.equal(inventory.receipts[0]?.governedStatus, "missing_schema_governance");
    assert.deepEqual(inventory.receipts[0]?.attentionReasons, ["governed_missing_schema_governance"]);
  });
});

function repairIntent(
  overrides: Partial<PlatformDatasetKernelReadPlanRepairIntent>
): PlatformDatasetKernelReadPlanRepairIntent {
  return {
    kind: "platform_dataset_kernel_read_plan_repair_intent",
    action: "refresh_materialization",
    target: "materialization",
    priority: "high",
    provider: "global_search",
    dataset: { datasetId: "global-search" },
    transactionId: "global-search-repair",
    ledgerTransactionId: "dataset-kernel:global_search:global-search-repair",
    attentionReasons: [],
    ...overrides
  };
}
