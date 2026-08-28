import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { platformDatasetKernelRepairReviewBacklog } from "./platform_dataset_kernel_repair_review_backlog.js";
import { platformDatasetKernelRepairReviewExternalReferenceInventory } from "./platform_dataset_kernel_repair_review_external_reference.js";
import {
  platformDatasetKernelRepairReviewLifecycleInventory
} from "./platform_dataset_kernel_repair_review_lifecycle.js";
import {
  platformDatasetKernelRepairDispatchManualReviewDocket,
  platformDatasetKernelRepairDispatchManualReviewDocketItem
} from "./platform_dataset_kernel_repair_docket.js";

describe("platform dataset kernel repair review external references", () => {
  it("routes external reviews from the latest external reference state", () => {
    const reviewId = "dataset-kernel-review:dataset-kernel:global_search:global-search-repair:repair_governance";
    const docket = platformDatasetKernelRepairDispatchManualReviewDocket([
      platformDatasetKernelRepairDispatchManualReviewDocketItem(reviewSource("global-search-repair"))
    ]);
    const externalReferences = platformDatasetKernelRepairReviewExternalReferenceInventory([
      externalReferenceRecord(reviewId, "pending", "2026-06-24T12:01:00.000Z"),
      externalReferenceRecord(reviewId, "approved", "2026-06-24T12:05:00.000Z")
    ]);

    const backlog = platformDatasetKernelRepairReviewBacklog(
      docket,
      platformDatasetKernelRepairReviewLifecycleInventory([]),
      externalReferences
    );

    assert.equal(externalReferences.referenceCount, 1);
    assert.deepEqual(externalReferences.externalStatusCounts, { approved: 1 });
    assert.deepEqual([
      backlog.routingQueue.pendingExternallyOwnedReviewIds,
      backlog.routingQueue.decidedExternallyOwnedReviewIds,
      backlog.routingDecision.controlAction,
      backlog.routingDecision.nextReviewIds
    ], [[], [reviewId], "reconcile_external_owner", [reviewId]]);
  });
});

function externalReferenceRecord(reviewId: string, externalStatus: string, recordedAt: string) {
  return {
    kind: "platform_dataset_kernel_repair_review_external_reference_record" as const,
    reviewId,
    externalSystem: "data_connection",
    externalReferenceKind: "mirror_schema_review",
    externalReferenceId: "mirror-schema-review-one",
    externalStatus,
    recordedAt,
    evidence: [`schema review ${externalStatus}`]
  };
}

function reviewSource(transactionId: string) {
  return {
    dispatchId: `dataset-kernel-repair:dataset-kernel:global_search:${transactionId}:repair_governance`,
    target: "governance" as const,
    action: "repair_governance" as const,
    provider: "global_search" as const,
    datasetId: "global-search",
    transactionId,
    ledgerTransactionId: `dataset-kernel:global_search:${transactionId}`,
    priority: "high" as const,
    governedStatus: "missing_schema_governance" as const,
    attentionReasons: [],
    reason: "review required"
  };
}
