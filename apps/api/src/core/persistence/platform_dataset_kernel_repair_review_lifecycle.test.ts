import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { platformDatasetKernelRepairReviewBacklog } from "./platform_dataset_kernel_repair_review_backlog.js";
import { platformDatasetKernelRepairReviewExternalReferenceInventory, platformDatasetKernelRepairReviewExternalReferenceRecord } from "./platform_dataset_kernel_repair_review_external_reference.js";
import {
  platformDatasetKernelRepairReviewLifecycleInventory,
  platformDatasetKernelRepairReviewLifecycleRecord
} from "./platform_dataset_kernel_repair_review_lifecycle.js";
import { platformDatasetKernelRepairReviewLifecycleTransitionPolicy } from "./platform_dataset_kernel_repair_review_lifecycle_policy.js";
import {
  platformDatasetKernelRepairDispatchManualReviewDocket,
  platformDatasetKernelRepairDispatchManualReviewDocketItem
} from "./platform_dataset_kernel_repair_docket.js";
import {
  readPlatformDatasetKernelRepairDispatchReceiptInventory
} from "./platform_dataset_kernel_repair_inventory.js";
import { createMemoryPlatformPersistence } from "./platform_persistence_memory.test_support.js";

describe("platform dataset kernel repair review lifecycle", () => {
  it("summarizes latest review lifecycle state by review identity", () => {
    const inventory = platformDatasetKernelRepairReviewLifecycleInventory([
      lifecycleRecord("dataset-kernel-review:one", "claim", "2026-06-24T12:00:00.000Z"),
      lifecycleRecord("dataset-kernel-review:one", "close", "2026-06-24T12:05:00.000Z"),
      lifecycleRecord("dataset-kernel-review:two", "claim", "2026-06-24T12:06:00.000Z"),
      lifecycleRecord("dataset-kernel-review:one", "reopen", "2026-06-24T12:07:00.000Z")
    ]);

    assert.equal(inventory.recordCount, 4);
    assert.deepEqual(inventory.claimedReviewIds, ["dataset-kernel-review:two"]);
    assert.deepEqual(inventory.closedReviewIds, []);
    assert.deepEqual(inventory.openReviewIds, ["dataset-kernel-review:one", "dataset-kernel-review:two"]);
    assert.equal(inventory.states[0]?.status, "open");
    assert.equal(inventory.states[0]?.controlAction, "monitor_claimed_review");
    assert.equal(inventory.states[1]?.status, "claimed");
    assert.deepEqual(inventory.statusCounts, { claimed: 1, open: 1 });
    assert.deepEqual(inventory.controlActionCounts, { claim_storage_review: 1, monitor_claimed_review: 1 });
  });

  it("reads lifecycle records beside repair receipt inventory", async () => {
    const persistence = createMemoryPlatformPersistence();
    await persistence.upsertRecord(platformDatasetKernelRepairReviewLifecycleRecord(
      lifecycleRecord("dataset-kernel-review:global-search", "claim", "2026-06-24T12:10:00.000Z"),
      {
        namespace: "foundry",
        organizationId: "org-review",
        spaceId: "space-review"
      }
    ));

    const inventory = await readPlatformDatasetKernelRepairDispatchReceiptInventory(persistence, {
      namespace: "foundry",
      organizationId: "org-review",
      spaceId: "space-review",
      limit: 10
    });

    assert.equal(inventory.manualReviewDocket.itemCount, 0);
    assert.equal(inventory.reviewLifecycleInventory.recordCount, 1);
    assert.deepEqual(inventory.reviewLifecycleInventory.claimedReviewIds, ["dataset-kernel-review:global-search"]);
    assert.deepEqual(inventory.reviewLifecycleInventory.openReviewIds, ["dataset-kernel-review:global-search"]);
    assert.deepEqual([inventory.reviewBacklog.routingDecision.controlAction, inventory.reviewBacklog.routingDecision.nextReviewIds], ["inspect_orphan_repair_facts", ["dataset-kernel-review:global-search"]]);
  });

  it("derives actionable review backlog from docket and lifecycle state", () => {
    const docket = platformDatasetKernelRepairDispatchManualReviewDocket([
      platformDatasetKernelRepairDispatchManualReviewDocketItem(reviewSource("global-search-repair", "repair_governance")),
      platformDatasetKernelRepairDispatchManualReviewDocketItem(reviewSource("global-search-ledger", "inspect_ledger"))
    ]);
    const lifecycle = platformDatasetKernelRepairReviewLifecycleInventory([
      lifecycleRecord("dataset-kernel-review:dataset-kernel:global_search:global-search-repair:repair_governance", "claim", "2026-06-24T12:00:00.000Z"),
      lifecycleRecord("dataset-kernel-review:orphan", "claim", "2026-06-24T12:06:00.000Z")
    ]);
    const externalReferences = platformDatasetKernelRepairReviewExternalReferenceInventory([
      externalReferenceRecord("dataset-kernel-review:dataset-kernel:global_search:global-search-repair:repair_governance", "pending"),
      externalReferenceRecord("dataset-kernel-review:dataset-kernel:global_search:global-search-ledger:inspect_ledger", "approved"),
      externalReferenceRecord("dataset-kernel-review:external-orphan", "pending")
    ]);

    const backlog = platformDatasetKernelRepairReviewBacklog(docket, lifecycle, externalReferences);

    assert.equal(backlog.actionableReviewCount, 2);
    assert.equal(backlog.claimedActionableReviewCount, 1);
    assert.equal(backlog.closedReviewCount, 0);
    assert.equal(backlog.externallyReferencedReviewCount, 2);
    assert.equal(backlog.orphanExternalReferenceCount, 1);
    assert.deepEqual(backlog.actionableReviewIds, [
      "dataset-kernel-review:dataset-kernel:global_search:global-search-ledger:inspect_ledger",
      "dataset-kernel-review:dataset-kernel:global_search:global-search-repair:repair_governance"
    ]);
    assert.deepEqual(backlog.externallyReferencedReviewIds, [
      "dataset-kernel-review:dataset-kernel:global_search:global-search-ledger:inspect_ledger",
      "dataset-kernel-review:dataset-kernel:global_search:global-search-repair:repair_governance"
    ]);
    assert.deepEqual([backlog.routingQueue.externallyOwnedReviewIds, backlog.routingQueue.pendingExternallyOwnedReviewIds, backlog.routingQueue.decidedExternallyOwnedReviewIds], [[
      "dataset-kernel-review:dataset-kernel:global_search:global-search-ledger:inspect_ledger",
      "dataset-kernel-review:dataset-kernel:global_search:global-search-repair:repair_governance"
    ], ["dataset-kernel-review:dataset-kernel:global_search:global-search-repair:repair_governance"], ["dataset-kernel-review:dataset-kernel:global_search:global-search-ledger:inspect_ledger"]]);
    assert.deepEqual([backlog.routingDecision.status, backlog.routingDecision.owner, backlog.routingDecision.controlAction, backlog.routingDecision.nextReviewIds, backlog.routingDecision.externalOwnerSystemCounts, backlog.routingDecision.externalOwnerStatusCounts], ["reconcile_external_owner", "external", "reconcile_external_owner", ["dataset-kernel-review:dataset-kernel:global_search:global-search-ledger:inspect_ledger"], { data_connection: 2 }, { pending: 1, approved: 1 }]);
    assert.deepEqual(backlog.closedReviewIds, []);
    assert.deepEqual(backlog.orphanLifecycleReviewIds, ["dataset-kernel-review:orphan"]);
    assert.deepEqual(backlog.orphanExternalReferenceIds, ["dataset-kernel-review:external-orphan"]);
  });

  it("gates lifecycle transitions from the reconciled review backlog", () => {
    const docket = platformDatasetKernelRepairDispatchManualReviewDocket([
      platformDatasetKernelRepairDispatchManualReviewDocketItem(reviewSource("global-search-repair", "repair_governance")),
      platformDatasetKernelRepairDispatchManualReviewDocketItem(reviewSource("global-search-ledger", "inspect_ledger"))
    ]);
    const lifecycle = platformDatasetKernelRepairReviewLifecycleInventory([
      lifecycleRecord("dataset-kernel-review:dataset-kernel:global_search:global-search-repair:repair_governance", "claim", "2026-06-24T12:00:00.000Z"),
      lifecycleRecord("dataset-kernel-review:dataset-kernel:global_search:global-search-ledger:inspect_ledger", "close", "2026-06-24T12:05:00.000Z")
    ]);
    const backlog = platformDatasetKernelRepairReviewBacklog(docket, lifecycle);
    const openReviewId = "dataset-kernel-review:dataset-kernel:global_search:global-search-repair:repair_governance";
    const closedReviewId = "dataset-kernel-review:dataset-kernel:global_search:global-search-ledger:inspect_ledger";

    assert.deepEqual([platformDatasetKernelRepairReviewLifecycleTransitionPolicy(backlog, "claim", openReviewId).allowed, platformDatasetKernelRepairReviewLifecycleTransitionPolicy(backlog, "claim", openReviewId).reason], [false, "DatasetKernel repair review is not routed for storage claim"]);
    assert.deepEqual([backlog.routingQueue.claimedReviewIds, backlog.routingQueue.storageOwnedReviewIds, backlog.routingQueue.highPriorityStorageOwnedReviewIds], [[openReviewId], [], []]);
    assert.deepEqual([backlog.routingDecision.status, backlog.routingDecision.owner, backlog.routingDecision.controlAction, backlog.routingDecision.nextReviewIds], ["monitor_claimed_review", "storage", "monitor_claimed_review", [openReviewId]]);
    assert.equal(platformDatasetKernelRepairReviewLifecycleTransitionPolicy(backlog, "close", openReviewId).allowed, true);
    const closedClaimPolicy = platformDatasetKernelRepairReviewLifecycleTransitionPolicy(backlog, "claim", closedReviewId);
    assert.deepEqual([closedClaimPolicy.allowed, closedClaimPolicy.routingStatus, closedClaimPolicy.routingOwner, closedClaimPolicy.controlAction, closedClaimPolicy.statusCode], [false, "monitor_claimed_review", "storage", "monitor_claimed_review", 409]);
    assert.equal(platformDatasetKernelRepairReviewLifecycleTransitionPolicy(backlog, "reopen", closedReviewId).allowed, true);
    assert.equal(platformDatasetKernelRepairReviewLifecycleTransitionPolicy(backlog, "reopen", openReviewId).statusCode, 409);
    assert.equal(platformDatasetKernelRepairReviewLifecycleTransitionPolicy(backlog, "claim", "dataset-kernel-review:missing").statusCode, 404);
  });

  it("reads external review references beside repair receipt inventory", async () => {
    const persistence = createMemoryPlatformPersistence();
    await persistence.upsertRecord(platformDatasetKernelRepairReviewExternalReferenceRecord(
      externalReferenceRecord("dataset-kernel-review:global-search", "pending"),
      {
        namespace: "foundry",
        organizationId: "org-review",
        spaceId: "space-review"
      }
    ));

    const inventory = await readPlatformDatasetKernelRepairDispatchReceiptInventory(persistence, {
      namespace: "foundry",
      organizationId: "org-review",
      spaceId: "space-review",
      limit: 10
    });

    assert.equal(inventory.reviewExternalReferenceInventory.referenceCount, 1);
    assert.deepEqual(inventory.reviewExternalReferenceInventory.reviewIds, ["dataset-kernel-review:global-search"]);
    assert.deepEqual(inventory.reviewExternalReferenceInventory.externalSystemCounts, { data_connection: 1 });
    assert.deepEqual(inventory.reviewExternalReferenceInventory.externalStatusCounts, { pending: 1 });
  });
});

function lifecycleRecord(
  reviewId: string,
  action: "claim" | "close" | "reopen",
  recordedAt: string
) {
  return {
    kind: "platform_dataset_kernel_repair_review_lifecycle_record" as const,
    reviewId,
    action,
    actor: "storage-admin",
    recordedAt,
    routingStatus: action === "claim" ? "route_storage_review" as const : "monitor_claimed_review" as const,
    routingOwner: "storage" as const,
    controlAction: action === "claim" ? "claim_storage_review" as const : "monitor_claimed_review" as const,
    reason: `${action} review`
  };
}

function externalReferenceRecord(reviewId: string, externalStatus: string) {
  return {
    kind: "platform_dataset_kernel_repair_review_external_reference_record" as const,
    reviewId,
    externalSystem: "data_connection",
    externalReferenceKind: "mirror_schema_review",
    externalReferenceId: "mirror-schema-review-one",
    externalStatus,
    recordedAt: "2026-06-24T12:01:00.000Z",
    evidence: ["schema review linked"]
  };
}

function reviewSource(transactionId: string, action: "repair_governance" | "inspect_ledger") {
  return {
    dispatchId: `dataset-kernel-repair:dataset-kernel:global_search:${transactionId}:${action}`,
    target: action === "repair_governance" ? "governance" as const : "ledger" as const,
    action,
    provider: "global_search" as const,
    datasetId: "global-search",
    transactionId,
    ledgerTransactionId: `dataset-kernel:global_search:${transactionId}`,
    priority: "high" as const,
    governedStatus: action === "repair_governance" ? "missing_schema_governance" as const : "projection_ledger_mismatch" as const,
    attentionReasons: [],
    reason: "review required"
  };
}
