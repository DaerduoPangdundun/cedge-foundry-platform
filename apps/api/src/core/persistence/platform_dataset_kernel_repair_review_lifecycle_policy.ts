import type {
  PlatformDatasetKernelRepairReviewBacklog
} from "./platform_dataset_kernel_repair_review_backlog.js";
import type {
  PlatformDatasetKernelRepairReviewRoutingDecision
} from "./platform_dataset_kernel_repair_review_routing.js";
import type {
  PlatformDatasetKernelRepairReviewLifecycleAction
} from "./platform_dataset_kernel_repair_review_lifecycle.js";

export interface PlatformDatasetKernelRepairReviewLifecycleTransitionPolicy {
  kind: "platform_dataset_kernel_repair_review_lifecycle_transition_policy";
  reviewId: string;
  action: PlatformDatasetKernelRepairReviewLifecycleAction;
  allowed: boolean;
  routingStatus: PlatformDatasetKernelRepairReviewRoutingDecision["status"];
  routingOwner: PlatformDatasetKernelRepairReviewRoutingDecision["owner"];
  controlAction: PlatformDatasetKernelRepairReviewRoutingDecision["controlAction"];
  reason?: string;
  statusCode?: 404 | 409;
}

export function platformDatasetKernelRepairReviewLifecycleTransitionPolicy(
  backlog: PlatformDatasetKernelRepairReviewBacklog,
  action: PlatformDatasetKernelRepairReviewLifecycleAction,
  reviewId: string
): PlatformDatasetKernelRepairReviewLifecycleTransitionPolicy {
  const policy = (
    allowed: boolean,
    details: Pick<PlatformDatasetKernelRepairReviewLifecycleTransitionPolicy, "reason" | "statusCode"> = {}
  ): PlatformDatasetKernelRepairReviewLifecycleTransitionPolicy => ({
    kind: "platform_dataset_kernel_repair_review_lifecycle_transition_policy",
    reviewId,
    action,
    allowed,
    routingStatus: backlog.routingDecision.status,
    routingOwner: backlog.routingDecision.owner,
    controlAction: backlog.routingDecision.controlAction,
    ...details
  });
  if (!backlog.manualReviewIds.includes(reviewId)) {
    return policy(false, {
      reason: "DatasetKernel repair review id is not present in the manual-review docket",
      statusCode: 404
    });
  }
  const isClosed = backlog.closedReviewIds.includes(reviewId);
  if (action === "reopen") {
    return isClosed
      ? policy(true)
      : policy(false, {
          reason: "DatasetKernel repair review can be reopened only after it is closed",
          statusCode: 409
        });
  }
  if (isClosed) {
    return policy(false, {
      reason: "DatasetKernel repair review is closed; reopen it before claim or close",
      statusCode: 409
    });
  }
  if (action === "claim" && !platformDatasetKernelRepairReviewIsStorageClaimable(backlog, reviewId)) {
    return policy(false, {
      reason: "DatasetKernel repair review is not routed for storage claim",
      statusCode: 409
    });
  }
  if (action === "close" && !platformDatasetKernelRepairReviewIsClosable(backlog, reviewId)) {
    return policy(false, {
      reason: "DatasetKernel repair review must be claimed or externally decided before close",
      statusCode: 409
    });
  }
  return policy(true);
}

function platformDatasetKernelRepairReviewIsStorageClaimable(
  backlog: PlatformDatasetKernelRepairReviewBacklog,
  reviewId: string
): boolean {
  return backlog.routingQueue.storageOwnedReviewIds.includes(reviewId);
}

function platformDatasetKernelRepairReviewIsClosable(
  backlog: PlatformDatasetKernelRepairReviewBacklog,
  reviewId: string
): boolean {
  return backlog.claimedActionableReviewIds.includes(reviewId) ||
    backlog.routingQueue.decidedExternallyOwnedReviewIds.includes(reviewId);
}
