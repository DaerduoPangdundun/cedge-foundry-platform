import type { PlatformDatasetKernelRepairDispatchManualReviewDocket } from "./platform_dataset_kernel_repair_docket.js";
import type {
  PlatformDatasetKernelRepairReviewExternalReferenceInventory,
  PlatformDatasetKernelRepairReviewExternalReferenceRecord
} from "./platform_dataset_kernel_repair_review_external_reference.js";
import type {
  PlatformDatasetKernelRepairReviewLifecycleInventory
} from "./platform_dataset_kernel_repair_review_lifecycle.js";
import {
  platformDatasetKernelRepairReviewRoutingDecision,
  type PlatformDatasetKernelRepairReviewRoutingDecision,
  type PlatformDatasetKernelRepairReviewRoutingQueue
} from "./platform_dataset_kernel_repair_review_routing.js";

export interface PlatformDatasetKernelRepairReviewBacklog {
  kind: "platform_dataset_kernel_repair_review_backlog";
  manualReviewCount: number;
  actionableReviewCount: number;
  claimedActionableReviewCount: number;
  closedReviewCount: number;
  externallyReferencedReviewCount: number;
  orphanLifecycleReviewCount: number;
  orphanExternalReferenceCount: number;
  manualReviewIds: string[];
  actionableReviewIds: string[];
  claimedActionableReviewIds: string[];
  unclaimedActionableReviewIds: string[];
  routingQueue: PlatformDatasetKernelRepairReviewRoutingQueue;
  routingDecision: PlatformDatasetKernelRepairReviewRoutingDecision;
  closedReviewIds: string[];
  externallyReferencedReviewIds: string[];
  orphanLifecycleReviewIds: string[];
  orphanExternalReferenceIds: string[];
}

const EMPTY_REPAIR_REVIEW_EXTERNAL_REFERENCE_INVENTORY: PlatformDatasetKernelRepairReviewExternalReferenceInventory = {
  kind: "platform_dataset_kernel_repair_review_external_reference_inventory",
  referenceCount: 0,
  reviewIds: [],
  externalSystemCounts: {},
  externalStatusCounts: {},
  records: []
};

export function platformDatasetKernelRepairReviewBacklog(
  docket: PlatformDatasetKernelRepairDispatchManualReviewDocket,
  lifecycle: PlatformDatasetKernelRepairReviewLifecycleInventory,
  externalReferences: PlatformDatasetKernelRepairReviewExternalReferenceInventory =
    EMPTY_REPAIR_REVIEW_EXTERNAL_REFERENCE_INVENTORY
): PlatformDatasetKernelRepairReviewBacklog {
  const manualReviewIds = docket.openReviewIds;
  const manualReviewIdSet = new Set(manualReviewIds);
  const closedReviewIds = manualReviewIds.filter((reviewId) => lifecycle.closedReviewIds.includes(reviewId));
  const actionableReviewIds = manualReviewIds.filter((reviewId) => !lifecycle.closedReviewIds.includes(reviewId));
  const claimedActionableReviewIds = actionableReviewIds.filter((reviewId) => lifecycle.claimedReviewIds.includes(reviewId));
  const externallyReferencedReviewIds = externalReferences.reviewIds
    .filter((reviewId) => manualReviewIdSet.has(reviewId))
    .sort();
  const externalReferenceIdSet = new Set(externallyReferencedReviewIds);
  const externallyReferencedActionableReviewIds = actionableReviewIds
    .filter((reviewId) => externalReferenceIdSet.has(reviewId))
    .sort();
  const externallyReferencedActionableReviewIdSet = new Set(externallyReferencedActionableReviewIds);
  const externallyOwnedReferenceRecords = externalReferences.records
    .filter((record) => externallyReferencedActionableReviewIdSet.has(record.reviewId));
  const pendingExternallyOwnedReviewIdSet = new Set(externallyOwnedReferenceRecords
    .filter((record) => record.externalStatus === "pending")
    .map((record) => record.reviewId));
  const unclaimedActionableReviewIds = actionableReviewIds
    .filter((reviewId) => !lifecycle.claimedReviewIds.includes(reviewId));
  const highPriorityReviewIdSet = new Set(docket.highPriorityReviewIds);
  const storageOwnedRoutingReviewIds = unclaimedActionableReviewIds
    .filter((reviewId) => !externalReferenceIdSet.has(reviewId));
  const highPriorityStorageOwnedRoutingReviewIds = storageOwnedRoutingReviewIds
    .filter((reviewId) => highPriorityReviewIdSet.has(reviewId));
  const orphanExternalReferenceIds = externalReferences.reviewIds
    .filter((reviewId) => !manualReviewIdSet.has(reviewId))
    .sort();
  const orphanLifecycleReviewIds = lifecycle.states
    .map((state) => state.reviewId)
    .filter((reviewId) => !manualReviewIdSet.has(reviewId))
    .sort();
  const routingQueue: PlatformDatasetKernelRepairReviewRoutingQueue = {
    kind: "platform_dataset_kernel_repair_review_routing_queue",
    orphanLifecycleReviewIds,
    orphanExternalReferenceIds,
    claimedReviewIds: claimedActionableReviewIds,
    externallyOwnedReviewIds: externallyReferencedActionableReviewIds,
    pendingExternallyOwnedReviewIds: externallyReferencedActionableReviewIds
      .filter((reviewId) => pendingExternallyOwnedReviewIdSet.has(reviewId)),
    decidedExternallyOwnedReviewIds: externallyReferencedActionableReviewIds
      .filter((reviewId) => !pendingExternallyOwnedReviewIdSet.has(reviewId)),
    externallyOwnedSystemCounts: countExternalReferenceValues(externallyOwnedReferenceRecords, "externalSystem"),
    externallyOwnedStatusCounts: countExternalReferenceValues(externallyOwnedReferenceRecords, "externalStatus"),
    storageOwnedReviewIds: storageOwnedRoutingReviewIds.slice().sort(),
    highPriorityStorageOwnedReviewIds: highPriorityStorageOwnedRoutingReviewIds.slice().sort(),
    laneCounts: countBacklogDocketItemReviewLanes(docket, storageOwnedRoutingReviewIds),
    highPriorityLaneCounts: countBacklogDocketItemReviewLanes(docket, highPriorityStorageOwnedRoutingReviewIds),
    providerCounts: countBacklogDocketItemProviders(docket, storageOwnedRoutingReviewIds),
    highPriorityProviderCounts: countBacklogDocketItemProviders(docket, highPriorityStorageOwnedRoutingReviewIds)
  };
  return {
    kind: "platform_dataset_kernel_repair_review_backlog",
    manualReviewCount: manualReviewIds.length,
    actionableReviewCount: actionableReviewIds.length,
    claimedActionableReviewCount: claimedActionableReviewIds.length,
    closedReviewCount: closedReviewIds.length,
    externallyReferencedReviewCount: externallyReferencedReviewIds.length,
    orphanLifecycleReviewCount: lifecycle.states.filter((state) => !manualReviewIdSet.has(state.reviewId)).length,
    orphanExternalReferenceCount: orphanExternalReferenceIds.length,
    manualReviewIds,
    actionableReviewIds,
    claimedActionableReviewIds,
    unclaimedActionableReviewIds,
    routingQueue,
    routingDecision: platformDatasetKernelRepairReviewRoutingDecision(routingQueue),
    closedReviewIds,
    externallyReferencedReviewIds,
    orphanLifecycleReviewIds,
    orphanExternalReferenceIds
  };
}

function countExternalReferenceValues<TKey extends "externalSystem" | "externalStatus">(
  records: PlatformDatasetKernelRepairReviewExternalReferenceRecord[],
  key: TKey
): Record<PlatformDatasetKernelRepairReviewExternalReferenceRecord[TKey], number> {
  return records.reduce((counts, record) => {
    counts[record[key]] = (counts[record[key]] ?? 0) + 1;
    return counts;
  }, {} as Record<PlatformDatasetKernelRepairReviewExternalReferenceRecord[TKey], number>);
}

function countBacklogDocketItemReviewLanes(
  docket: PlatformDatasetKernelRepairDispatchManualReviewDocket,
  reviewIds: string[]
): PlatformDatasetKernelRepairDispatchManualReviewDocket["reviewLaneCounts"] {
  const reviewIdSet = new Set(reviewIds);
  return docket.items
    .filter((item) => reviewIdSet.has(item.reviewId))
    .reduce((counts, item) => {
      counts[item.reviewLane] = (counts[item.reviewLane] ?? 0) + 1;
      return counts;
    }, {} as PlatformDatasetKernelRepairDispatchManualReviewDocket["reviewLaneCounts"]);
}

function countBacklogDocketItemProviders(
  docket: PlatformDatasetKernelRepairDispatchManualReviewDocket,
  reviewIds: string[]
): PlatformDatasetKernelRepairDispatchManualReviewDocket["providerCounts"] {
  const reviewIdSet = new Set(reviewIds);
  return docket.items
    .filter((item) => reviewIdSet.has(item.reviewId))
    .reduce((counts, item) => {
      counts[item.provider] = (counts[item.provider] ?? 0) + 1;
      return counts;
    }, {} as PlatformDatasetKernelRepairDispatchManualReviewDocket["providerCounts"]);
}
