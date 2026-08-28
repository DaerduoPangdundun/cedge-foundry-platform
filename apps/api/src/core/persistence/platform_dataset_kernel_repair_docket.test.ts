import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  platformDatasetKernelRepairDispatchManualReviewDocket,
  platformDatasetKernelRepairDispatchManualReviewDocketItem
} from "./platform_dataset_kernel_repair_docket.js";
import type { PlatformDatasetKernelRepairDispatchManualReviewSource } from "./platform_dataset_kernel_repair_docket.js";

describe("platform dataset kernel repair docket", () => {
  it("summarizes duplicate review receipts by stable review identity", () => {
    const duplicateGovernanceReview = reviewSource({
      dispatchId: "dispatch:governance:retry",
      ledgerTransactionId: "dataset-kernel:global_search:global-search-repair"
    });
    const ledgerReview = reviewSource({
      dispatchId: "dispatch:ledger",
      action: "inspect_ledger",
      target: "ledger",
      transactionId: "global-search-ledger-repair",
      ledgerTransactionId: "dataset-kernel:global_search:global-search-ledger-repair",
      priority: "normal",
      governedStatus: "projection_ledger_mismatch",
      readPlanFailedProofStep: "projection_ledger",
      attentionReasons: ["governed_projection_ledger_mismatch"],
      reason: "projection ledger repair requires inspection"
    });

    const docket = platformDatasetKernelRepairDispatchManualReviewDocket([
      platformDatasetKernelRepairDispatchManualReviewDocketItem(reviewSource()),
      platformDatasetKernelRepairDispatchManualReviewDocketItem(duplicateGovernanceReview),
      platformDatasetKernelRepairDispatchManualReviewDocketItem(ledgerReview)
    ]);

    assert.equal(docket.itemCount, 3);
    assert.equal(docket.uniqueReviewCount, 2);
    assert.equal(docket.duplicateReceiptCount, 1);
    assert.deepEqual(docket.openReviewIds, [
      "dataset-kernel-review:dataset-kernel:global_search:global-search-ledger-repair:inspect_ledger",
      "dataset-kernel-review:dataset-kernel:global_search:global-search-repair:repair_governance"
    ]);
    assert.deepEqual(docket.duplicateReviewIds, [
      "dataset-kernel-review:dataset-kernel:global_search:global-search-repair:repair_governance"
    ]);
    assert.deepEqual(docket.highPriorityReviewIds, [
      "dataset-kernel-review:dataset-kernel:global_search:global-search-repair:repair_governance"
    ]);
    assert.deepEqual(docket.reviewIdCounts, {
      "dataset-kernel-review:dataset-kernel:global_search:global-search-repair:repair_governance": 2,
      "dataset-kernel-review:dataset-kernel:global_search:global-search-ledger-repair:inspect_ledger": 1
    });
    assert.deepEqual(docket.reviewSubjectCounts, {
      "global_search:global-search": 3
    });
    assert.deepEqual(docket.reviewLaneCounts, {
      projection_ledger: 1,
      schema_governance: 2
    });
    assert.deepEqual(docket.readPlanFailedProofStepCounts, {
      projection_ledger: 1,
      schema_governance: 2
    });
    assert.deepEqual(docket.recommendedReviewActionCounts, {
      inspect_projection_ledger: 1,
      review_schema_or_lineage_contract: 2
    });
  });
});

function reviewSource(
  overrides: Partial<PlatformDatasetKernelRepairDispatchManualReviewSource> = {}
): PlatformDatasetKernelRepairDispatchManualReviewSource {
  return {
    dispatchId: "dispatch:governance",
    action: "repair_governance",
    target: "governance",
    provider: "global_search",
    datasetId: "global-search",
    transactionId: "global-search-repair",
    ledgerTransactionId: "dataset-kernel:global_search:global-search-repair",
    priority: "high",
    governedStatus: "missing_schema_governance",
    readPlanFailedProofStep: "schema_governance",
    attentionReasons: ["governed_missing_schema_governance"],
    reason: "schema or lineage governance repair requires review",
    ...overrides
  };
}
