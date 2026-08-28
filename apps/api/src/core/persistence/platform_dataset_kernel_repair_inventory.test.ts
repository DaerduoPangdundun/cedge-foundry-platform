import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  readPlatformDatasetKernelRepairDispatchReceiptInventory
} from "./platform_dataset_kernel_repair_inventory.js";
import {
  platformDatasetKernelRepairDispatchReceiptRecord,
  type PlatformDatasetKernelRepairDispatchReceipt
} from "./platform_dataset_kernel_repair_receipt.js";
import {
  platformDatasetKernelRepairReviewExternalReferenceWriteOperation
} from "./platform_dataset_kernel_repair_review_external_reference.js";
import {
  platformDatasetKernelRepairReviewLifecycleWriteOperation
} from "./platform_dataset_kernel_repair_review_lifecycle.js";
import { createMemoryPlatformPersistence } from "./platform_persistence_memory.test_support.js";

describe("platform dataset kernel repair inventory", () => {
  it("computes repair state from all cursor pages while limiting returned receipt samples", async () => {
    const persistence = createMemoryPlatformPersistence();
    const namespace = "foundry";
    const tenant = {
      organizationId: "org-repair-inventory",
      spaceId: "space-repair-inventory"
    };

    await persistence.writeBatch(Array.from({ length: 25 }, (_value, index) => {
      const receipt = repairReceipt(index);
      const generatedAt = timestamp(index);
      return {
        kind: "record.upsert" as const,
        record: platformDatasetKernelRepairDispatchReceiptRecord(receipt, generatedAt, namespace, tenant)
      };
    }));
    await persistence.writeBatch(Array.from({ length: 25 }, (_value, index) =>
      platformDatasetKernelRepairReviewLifecycleWriteOperation({
        kind: "platform_dataset_kernel_repair_review_lifecycle_record",
        reviewId: repairReviewId(index),
        action: "claim",
        actor: "storage-reviewer",
        recordedAt: timestamp(index),
        routingStatus: "route_high_priority_storage_review",
        routingOwner: "storage",
        controlAction: "claim_storage_review"
      }, { namespace, ...tenant })
    ));
    await persistence.writeBatch(Array.from({ length: 25 }, (_value, index) =>
      platformDatasetKernelRepairReviewExternalReferenceWriteOperation({
        kind: "platform_dataset_kernel_repair_review_external_reference_record",
        reviewId: repairReviewId(index),
        externalSystem: "jira",
        externalReferenceKind: "issue",
        externalReferenceId: `DK-${String(index).padStart(3, "0")}`,
        externalStatus: "open",
        recordedAt: timestamp(index),
        evidence: [`review-${index}`]
      }, { namespace, ...tenant })
    ));

    const inventory = await readPlatformDatasetKernelRepairDispatchReceiptInventory(persistence, {
      namespace,
      ...tenant,
      limit: 5
    });

    assert.equal(inventory.receiptCount, 25);
    assert.equal(inventory.manualReviewCount, 25);
    assert.equal(inventory.manualReviewDocket.itemCount, 25);
    assert.equal(inventory.reviewLifecycleInventory.recordCount, 25);
    assert.equal(inventory.reviewLifecycleInventory.claimedReviewIds.length, 25);
    assert.equal(inventory.reviewExternalReferenceInventory.referenceCount, 25);
    assert.equal(inventory.reviewExternalReferenceInventory.externalStatusCounts.open, 25);
    assert.equal(inventory.receipts.length, 5);
    assert.deepEqual(inventory.receipts.map((receipt) => receipt.dispatchId), [
      "dispatch-024",
      "dispatch-023",
      "dispatch-022",
      "dispatch-021",
      "dispatch-020"
    ]);
  });
});

function repairReceipt(index: number): PlatformDatasetKernelRepairDispatchReceipt {
  return {
    kind: "platform_dataset_kernel_repair_dispatch_receipt",
    dispatchId: `dispatch-${String(index).padStart(3, "0")}`,
    status: "manual_review",
    target: "governance",
    action: "repair_governance",
    provider: "global_search",
    datasetId: `dataset-${String(index).padStart(3, "0")}`,
    transactionId: `tx-${String(index).padStart(3, "0")}`,
    ledgerTransactionId: `dataset-kernel:global_search:dataset-${String(index).padStart(3, "0")}:tx-${String(index).padStart(3, "0")}`,
    priority: "high",
    governedStatus: "missing_schema_governance",
    attentionReasons: ["governed_missing_schema_governance"],
    reason: "schema or lineage governance repair requires review"
  };
}

function repairReviewId(index: number): string {
  const padded = String(index).padStart(3, "0");
  return `dataset-kernel-review:dataset-kernel:global_search:dataset-${padded}:tx-${padded}:repair_governance`;
}

function timestamp(index: number): string {
  return new Date(Date.UTC(2026, 5, 24, 10, 0, index)).toISOString();
}
