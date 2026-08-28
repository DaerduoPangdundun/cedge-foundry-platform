import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createMemoryPlatformPersistence } from "../core/persistence/platform_persistence_memory.test_support.js";
import {
  DATASET_KERNEL_REPAIR_REVIEW_ID,
  manualReviewReceiptRecord,
  pendingExternalReviewReferenceRecord,
  withDatasetKernelRepairReviewApi
} from "./persistence_dataset_kernel_repair_review_test_support.js";

describe("DatasetKernel repair review lifecycle route transitions", () => {
  it("enforces close and reopen transitions for known manual-review work", async () => {
    const persistence = createMemoryPlatformPersistence();
    await persistence.upsertRecord(manualReviewReceiptRecord());

    await withDatasetKernelRepairReviewApi(persistence, async ({ request }) => {
      const prematureReopenResponse = await lifecycleRequest(request, "reopen");
      assert.equal(prematureReopenResponse.status, 409);
      assert.equal(prematureReopenResponse.body.error, "DatasetKernel repair review can be reopened only after it is closed");

      const prematureCloseResponse = await lifecycleRequest(request, "close");
      assert.equal(prematureCloseResponse.status, 409);
      assert.equal(prematureCloseResponse.body.error, "DatasetKernel repair review must be claimed or externally decided before close");

      const firstClaimResponse = await lifecycleRequest(request, "claim");
      assert.equal(firstClaimResponse.status, 202);

      const closeResponse = await lifecycleRequest(request, "close");
      assert.equal(closeResponse.status, 202);

      const closedClaimResponse = await lifecycleRequest(request, "claim");
      assert.equal(closedClaimResponse.status, 409);
      assert.equal(closedClaimResponse.body.error, "DatasetKernel repair review is closed; reopen it before claim or close");

      const reopenResponse = await lifecycleRequest(request, "reopen");
      assert.equal(reopenResponse.status, 202);

      const claimResponse = await lifecycleRequest(request, "claim");
      assert.equal(claimResponse.status, 202);
    });
  });

  it("blocks storage claim while a review is pending external ownership", async () => {
    const persistence = createMemoryPlatformPersistence();
    await persistence.upsertRecord(manualReviewReceiptRecord());
    await persistence.upsertRecord(pendingExternalReviewReferenceRecord());

    await withDatasetKernelRepairReviewApi(persistence, async ({ request }) => {
      const claimResponse = await lifecycleRequest(request, "claim");

      assert.equal(claimResponse.status, 409);
      assert.equal(claimResponse.body.error, "DatasetKernel repair review is not routed for storage claim");
    });
  });
});

function lifecycleRequest(
  request: (path: string, options?: { method?: string; body?: unknown }) => Promise<{ status: number; body: Record<string, unknown> }>,
  action: "claim" | "close" | "reopen"
) {
  return request("/api/runtime/persistence/dataset-kernel/repairs/reviews/lifecycle", {
    method: "POST",
    body: {
      namespace: "foundry-platform",
      reviewId: DATASET_KERNEL_REPAIR_REVIEW_ID,
      action
    }
  });
}
