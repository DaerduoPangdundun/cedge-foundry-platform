import type { PlatformDatasetKernelRepairDispatchManualReviewDocket } from "./platform_dataset_kernel_repair_docket.js";
import type { PlatformDatasetKernelRepairReviewExternalReferenceInventory } from "./platform_dataset_kernel_repair_review_external_reference.js";

export interface PlatformDatasetKernelRepairReviewRoutingQueue {
  kind: "platform_dataset_kernel_repair_review_routing_queue";
  orphanLifecycleReviewIds: string[];
  orphanExternalReferenceIds: string[];
  claimedReviewIds: string[];
  externallyOwnedReviewIds: string[];
  pendingExternallyOwnedReviewIds: string[];
  decidedExternallyOwnedReviewIds: string[];
  externallyOwnedSystemCounts: PlatformDatasetKernelRepairReviewExternalReferenceInventory["externalSystemCounts"];
  externallyOwnedStatusCounts: PlatformDatasetKernelRepairReviewExternalReferenceInventory["externalStatusCounts"];
  storageOwnedReviewIds: string[];
  highPriorityStorageOwnedReviewIds: string[];
  laneCounts: PlatformDatasetKernelRepairDispatchManualReviewDocket["reviewLaneCounts"];
  highPriorityLaneCounts: PlatformDatasetKernelRepairDispatchManualReviewDocket["reviewLaneCounts"];
  providerCounts: PlatformDatasetKernelRepairDispatchManualReviewDocket["providerCounts"];
  highPriorityProviderCounts: PlatformDatasetKernelRepairDispatchManualReviewDocket["providerCounts"];
}

export type PlatformDatasetKernelRepairReviewRoutingDecisionStatus =
  | "empty"
  | "inspect_orphan_repair_facts"
  | "monitor_claimed_review"
  | "reconcile_external_owner"
  | "route_high_priority_storage_review"
  | "route_storage_review"
  | "wait_for_external_owner";

export interface PlatformDatasetKernelRepairReviewRoutingDecision {
  kind: "platform_dataset_kernel_repair_review_routing_decision";
  status: PlatformDatasetKernelRepairReviewRoutingDecisionStatus;
  owner: "external" | "none" | "storage";
  controlAction: "claim_storage_review" | "inspect_orphan_repair_facts" | "monitor_claimed_review" | "none" | "reconcile_external_owner" | "wait_for_external_owner";
  nextReviewIds: string[];
  nextReviewCount: number;
  laneCounts: PlatformDatasetKernelRepairDispatchManualReviewDocket["reviewLaneCounts"];
  providerCounts: PlatformDatasetKernelRepairDispatchManualReviewDocket["providerCounts"];
  externalOwnerSystemCounts: PlatformDatasetKernelRepairReviewExternalReferenceInventory["externalSystemCounts"];
  externalOwnerStatusCounts: PlatformDatasetKernelRepairReviewExternalReferenceInventory["externalStatusCounts"];
}

export function platformDatasetKernelRepairReviewRoutingDecision(
  routingQueue: PlatformDatasetKernelRepairReviewRoutingQueue
): PlatformDatasetKernelRepairReviewRoutingDecision {
  if (routingQueue.highPriorityStorageOwnedReviewIds.length) {
    return platformDatasetKernelRepairReviewRoutingDecisionResult(
      "route_high_priority_storage_review",
      "storage",
      "claim_storage_review",
      routingQueue.highPriorityStorageOwnedReviewIds,
      routingQueue.highPriorityLaneCounts,
      routingQueue.highPriorityProviderCounts,
      {},
      {}
    );
  }
  if (routingQueue.storageOwnedReviewIds.length) {
    return platformDatasetKernelRepairReviewRoutingDecisionResult(
      "route_storage_review",
      "storage",
      "claim_storage_review",
      routingQueue.storageOwnedReviewIds,
      routingQueue.laneCounts,
      routingQueue.providerCounts,
      {},
      {}
    );
  }
  if (routingQueue.externallyOwnedReviewIds.length) {
    const hasDecidedExternalOwner = routingQueue.decidedExternallyOwnedReviewIds.length > 0;
    return platformDatasetKernelRepairReviewRoutingDecisionResult(
      hasDecidedExternalOwner ? "reconcile_external_owner" : "wait_for_external_owner",
      "external",
      hasDecidedExternalOwner ? "reconcile_external_owner" : "wait_for_external_owner",
      hasDecidedExternalOwner ? routingQueue.decidedExternallyOwnedReviewIds : routingQueue.pendingExternallyOwnedReviewIds,
      {},
      {},
      routingQueue.externallyOwnedSystemCounts,
      routingQueue.externallyOwnedStatusCounts
    );
  }
  if (routingQueue.claimedReviewIds.length) {
    return platformDatasetKernelRepairReviewRoutingDecisionResult(
      "monitor_claimed_review",
      "storage",
      "monitor_claimed_review",
      routingQueue.claimedReviewIds,
      {},
      {},
      {},
      {}
    );
  }
  const orphanRepairFactIds = [
    ...routingQueue.orphanLifecycleReviewIds,
    ...routingQueue.orphanExternalReferenceIds
  ];
  if (orphanRepairFactIds.length) {
    return platformDatasetKernelRepairReviewRoutingDecisionResult(
      "inspect_orphan_repair_facts",
      "storage",
      "inspect_orphan_repair_facts",
      orphanRepairFactIds,
      {},
      {},
      {},
      {}
    );
  }
  return platformDatasetKernelRepairReviewRoutingDecisionResult(
    "empty",
    "none",
    "none",
    [],
    {},
    {},
    {},
    {}
  );
}

function platformDatasetKernelRepairReviewRoutingDecisionResult(
  status: PlatformDatasetKernelRepairReviewRoutingDecisionStatus,
  owner: PlatformDatasetKernelRepairReviewRoutingDecision["owner"],
  controlAction: PlatformDatasetKernelRepairReviewRoutingDecision["controlAction"],
  nextReviewIds: string[],
  laneCounts: PlatformDatasetKernelRepairReviewRoutingDecision["laneCounts"],
  providerCounts: PlatformDatasetKernelRepairReviewRoutingDecision["providerCounts"],
  externalOwnerSystemCounts: PlatformDatasetKernelRepairReviewRoutingDecision["externalOwnerSystemCounts"],
  externalOwnerStatusCounts: PlatformDatasetKernelRepairReviewRoutingDecision["externalOwnerStatusCounts"]
): PlatformDatasetKernelRepairReviewRoutingDecision {
  return {
    kind: "platform_dataset_kernel_repair_review_routing_decision",
    status,
    owner,
    controlAction,
    nextReviewIds,
    nextReviewCount: nextReviewIds.length,
    laneCounts,
    providerCounts,
    externalOwnerSystemCounts,
    externalOwnerStatusCounts
  };
}
