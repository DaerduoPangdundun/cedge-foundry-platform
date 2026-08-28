import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  platformDatasetKernelRepairDispatchPlan
} from "./platform_dataset_kernel_repair_dispatcher.js";
import type { PlatformDatasetKernelReadPlanRepairIntent } from "./platform_dataset_kernel_projection_model.js";

describe("platform dataset kernel ledger repair dispatcher", () => {
  it("routes ledger repair intents to the projection-ledger review lane", () => {
    const plan = platformDatasetKernelRepairDispatchPlan([ledgerRepairIntent()], {
      generatedAt: "2026-06-24T10:06:00.000Z"
    });

    assert.deepEqual([plan.queuedCount, plan.manualReviewCount, plan.dispatchStatusCounts, plan.dispatchActionCounts], [0, 1, { manual_review: 1 }, { inspect_ledger: 1 }]);
    assert.equal(plan.dispatches[0]?.reason, "projection ledger repair requires inspection");
    assert.equal(plan.manualReviewDocket.highPriorityCount, 0);
    assert.deepEqual(plan.manualReviewDocket.targetCounts, { ledger: 1 });
    assert.deepEqual(plan.manualReviewDocket.actionCounts, { inspect_ledger: 1 });
    assert.deepEqual(plan.manualReviewDocket.reviewLaneCounts, { projection_ledger: 1 });
    assert.deepEqual(plan.manualReviewDocket.recommendedReviewActionCounts, { inspect_projection_ledger: 1 });
    assert.equal(plan.manualReviewDocket.items[0]?.reviewId, "dataset-kernel-review:dataset-kernel:global_search:global-search-ledger-repair:inspect_ledger");
    assert.equal(plan.manualReviewDocket.items[0]?.reviewSubject, "global_search:global-search");
    assert.equal(plan.manualReviewDocket.items[0]?.reviewLane, "projection_ledger");
    assert.equal(plan.manualReviewDocket.items[0]?.recommendedReviewAction, "inspect_projection_ledger");
  });
});

function ledgerRepairIntent(): PlatformDatasetKernelReadPlanRepairIntent {
  return {
    kind: "platform_dataset_kernel_read_plan_repair_intent",
    action: "inspect_ledger",
    target: "ledger",
    priority: "normal",
    provider: "global_search",
    dataset: { datasetId: "global-search" },
    transactionId: "global-search-ledger-repair",
    ledgerTransactionId: "dataset-kernel:global_search:global-search-ledger-repair",
    governedStatus: "projection_ledger_mismatch",
    attentionReasons: ["governed_projection_ledger_mismatch"]
  };
}
