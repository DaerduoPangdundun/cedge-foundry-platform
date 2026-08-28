import { describe, expect, it } from "vitest";
import {
  buildDatasetKernelRepairSummary,
  datasetKernelRepairInventoryPath,
  normalizeDatasetKernelRepairNamespace
} from "./PersistencePanelModel";

describe("PersistencePanelModel", () => {
  it("normalizes DatasetKernel repair namespace query paths", () => {
    expect(normalizeDatasetKernelRepairNamespace("  ")).toBe("foundry-platform");
    expect(normalizeDatasetKernelRepairNamespace("tenant/a")).toBe("tenant/a");
    expect(datasetKernelRepairInventoryPath("tenant/a b")).toBe(
      "/api/runtime/persistence/dataset-kernel?namespace=tenant%2Fa+b&repairReceiptLimit=20"
    );
  });

  it("summarizes DatasetKernel repair review queues for operator actions", () => {
    const summary = buildDatasetKernelRepairSummary({
      generatedAt: "2026-06-27T02:00:00.000Z",
      namespace: "foundry-platform",
      repairDispatchPlan: {
        dispatchCount: 3,
        queuedCount: 1,
        manualReviewCount: 2,
        dispatchActionCounts: { refresh_materialization: 1, repair_governance: 2 }
      },
      repairReceiptInventory: {
        manualReviewDocket: {
          itemCount: 4,
          readPlanFailedProofStepCounts: { schema_governance: 2, projection_ledger: 1 },
          items: [
            docketItem("review-open", "global_search", "high"),
            docketItem("review-claimed", "data_connection", "normal"),
            docketItem("review-external-pending", "data_connection", "high"),
            docketItem("review-external-approved", "code_repository", "normal")
          ]
        },
        reviewLifecycleInventory: {
          claimedReviewIds: ["review-claimed"],
          closedReviewIds: [],
          statusCounts: { claimed: 1 },
          states: [
            {
              reviewId: "review-claimed",
              status: "claimed",
              updatedAt: "2026-06-27T02:01:00.000Z"
            }
          ]
        },
        reviewExternalReferenceInventory: {
          referenceCount: 2,
          externalStatusCounts: { pending: 1, approved: 1 },
          externalSystemCounts: { data_connection: 2 },
          records: [
            {
              reviewId: "review-external-pending",
              externalSystem: "data_connection",
              externalStatus: "pending",
              recordedAt: "2026-06-27T02:02:00.000Z"
            },
            {
              reviewId: "review-external-approved",
              externalSystem: "data_connection",
              externalStatus: "approved",
              recordedAt: "2026-06-27T02:03:00.000Z"
            }
          ]
        },
        reviewBacklog: {
          manualReviewCount: 4,
          actionableReviewCount: 4,
          claimedActionableReviewCount: 1,
          routingDecision: {
            status: "route_high_priority_storage_review",
            owner: "storage",
            controlAction: "claim_storage_review",
            nextReviewIds: ["review-open"]
          },
          routingQueue: {
            storageOwnedReviewIds: ["review-open", "review-claimed"],
            pendingExternallyOwnedReviewIds: ["review-external-pending"],
            decidedExternallyOwnedReviewIds: ["review-external-approved"]
          }
        }
      }
    });

    expect(summary?.namespace).toBe("foundry-platform");
    expect(summary?.controlAction).toBe("claim_storage_review");
    expect(summary?.manualReviewCount).toBe(4);
    expect(summary?.claimedReviewCount).toBe(1);
    expect(summary?.externalReferenceCount).toBe(2);
    expect(summary?.storageOwnedReviewCount).toBe(2);
    expect(summary?.dispatchCount).toBe(3);
    expect(summary?.queuedDispatchCount).toBe(1);
    expect(summary?.manualReviewDispatchCount).toBe(2);
    expect(summary?.proofStepCounts).toEqual({ schema_governance: 2, projection_ledger: 1 });
    expect(summary?.dispatchActionCounts).toEqual({ refresh_materialization: 1, repair_governance: 2 });
    expect(summary?.externalStatusCounts).toEqual({ pending: 1, approved: 1 });
    expect(summary?.rows.map((row) => [row.reviewId, row.status, row.nextAction])).toEqual([
      ["review-open", "open", "claim"],
      ["review-claimed", "claimed", "close"],
      ["review-external-pending", "external_pending", "close"],
      ["review-external-approved", "external_decided", "close"]
    ]);
    expect(summary?.rows.find((row) => row.reviewId === "review-open")?.canClaim).toBe(true);
    expect(summary?.rows.find((row) => row.reviewId === "review-external-pending")?.canClaim).toBe(false);
  });

  it("marks closed reviews as reopenable and carries orphan repair facts", () => {
    const summary = buildDatasetKernelRepairSummary({
      repairReceiptInventory: {
        manualReviewDocket: {
          items: [docketItem("review-closed", "global_search", "normal")]
        },
        reviewLifecycleInventory: {
          claimedReviewIds: [],
          closedReviewIds: ["review-closed"],
          states: []
        },
        reviewExternalReferenceInventory: {
          records: []
        },
        reviewBacklog: {
          orphanLifecycleReviewIds: ["review-orphan-lifecycle"],
          orphanExternalReferenceIds: ["review-orphan-external"],
          routingDecision: { nextReviewIds: [] },
          routingQueue: {}
        }
      }
    });

    expect(summary?.rows.map((row) => [row.reviewId, row.status, row.nextAction, row.canReopen])).toEqual([
      ["review-closed", "closed", "reopen", true],
      ["review-orphan-lifecycle", "orphan", "close", false],
      ["review-orphan-external", "orphan", "close", false]
    ]);
  });
});

function docketItem(reviewId: string, provider: string, priority: string) {
  return {
    reviewId,
    reviewSubject: `${provider}:dataset`,
    reviewLane: "schema_governance",
    recommendedReviewAction: "review_schema_or_lineage_contract",
    provider,
    governedStatus: "missing_schema_governance",
    priority
  };
}
