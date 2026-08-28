import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  dispatchPlatformDatasetKernelRepairIntents
} from "./platform_dataset_kernel_repair_dispatcher.js";
import {
  readPlatformDatasetKernelRepairDispatchReceiptInventory
} from "./platform_dataset_kernel_repair_inventory.js";
import type { PlatformDatasetKernelReadPlanRepairIntent } from "./platform_dataset_kernel_projection_model.js";
import { createMemoryPlatformPersistence } from "./platform_persistence_memory.test_support.js";

describe("platform dataset kernel projection repair dispatcher", () => {
  it("queues projection repair intents as provider rebuild jobs", async () => {
    const persistence = createMemoryPlatformPersistence();
    const materializations = persistence.materializations;
    assert.ok(materializations);

    const plan = await dispatchPlatformDatasetKernelRepairIntents([projectionRepairIntent()], {
      namespace: "foundry",
      generatedAt: "2026-06-24T10:08:00.000Z",
      materializations,
      receiptStore: persistence
    });
    const jobs = await materializations.listMaterializationJobs("foundry");
    const inventory = await readPlatformDatasetKernelRepairDispatchReceiptInventory(persistence, {
      namespace: "foundry",
      limit: 10
    });

    assert.deepEqual([plan.queuedCount, plan.manualReviewCount, plan.dispatchStatusCounts, plan.dispatchActionCounts], [1, 0, { queued: 1 }, { repair_projection: 1 }]);
    assert.equal(plan.dispatches[0]?.reason, "queued projection rebuild from DatasetKernel read-plan repair intent");
    assert.equal(plan.dispatches[0]?.materializationJob?.kind, "object_index_rebuild");
    assert.deepEqual([plan.execution?.materializationQueuedCount, plan.execution?.manualReviewCount, plan.execution?.receiptStatusCounts], [1, 0, { materialization_queued: 1 }]);
    assert.equal(plan.execution?.receipts[0]?.priority, "normal");
    assert.equal(plan.execution?.receipts[0]?.governedStatus, "active_view_identity_mismatch");
    assert.deepEqual(plan.execution?.receipts[0]?.attentionReasons, ["governed_active_view_identity_mismatch"]);
    assert.equal(jobs[0]?.jobId, "dataset-kernel-repair:dataset-kernel:object_index:object-index-repair:repair_projection");
    assert.equal(jobs[0]?.materializationId, "dataset-kernel:object_index:object-index");
    assert.equal(jobs[0]?.target.kind, "projection");
    assert.equal(jobs[0]?.target.projectionId, "object_index");
    assert.equal(jobs[0]?.priority, 10);
    assert.deepEqual(jobs[0]?.diagnostics, ["governed_active_view_identity_mismatch"]);
    assert.equal(inventory.receiptCount, 1);
    assert.equal(inventory.materializationQueuedCount, 1);
    assert.equal(inventory.manualReviewDocket.itemCount, 0);
    assert.equal(inventory.receipts[0]?.status, "materialization_queued");
    assert.equal(inventory.receipts[0]?.governedStatus, "active_view_identity_mismatch");
    assert.deepEqual(inventory.receipts[0]?.attentionReasons, ["governed_active_view_identity_mismatch"]);
  });
});

function projectionRepairIntent(): PlatformDatasetKernelReadPlanRepairIntent {
  return {
    kind: "platform_dataset_kernel_read_plan_repair_intent",
    action: "repair_projection",
    target: "projection",
    priority: "normal",
    provider: "object_index",
    dataset: { datasetId: "object-index" },
    transactionId: "object-index-repair",
    ledgerTransactionId: "dataset-kernel:object_index:object-index-repair",
    governedStatus: "active_view_identity_mismatch",
    attentionReasons: ["governed_active_view_identity_mismatch"]
  };
}
