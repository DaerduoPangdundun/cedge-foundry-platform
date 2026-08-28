import type {
  PlatformDatasetKernelReadPlanRepairIntent,
  PlatformDatasetKernelReadPlanProofStep,
  PlatformDatasetKernelReadPlanRepairTarget
} from "./platform_dataset_kernel_projection_model.js";

export interface PlatformDatasetKernelRepairDispatchManualReviewDocket {
  kind: "platform_dataset_kernel_repair_dispatch_manual_review_docket";
  itemCount: number;
  uniqueReviewCount: number;
  duplicateReceiptCount: number;
  highPriorityCount: number;
  openReviewIds: string[];
  duplicateReviewIds: string[];
  highPriorityReviewIds: string[];
  reviewIdCounts: Record<string, number>;
  reviewSubjectCounts: Record<string, number>;
  targetCounts: Partial<Record<PlatformDatasetKernelReadPlanRepairTarget, number>>;
  actionCounts: Partial<Record<PlatformDatasetKernelReadPlanRepairIntent["action"], number>>;
  providerCounts: Partial<Record<PlatformDatasetKernelReadPlanRepairIntent["provider"], number>>;
  readPlanFailedProofStepCounts: Partial<Record<PlatformDatasetKernelReadPlanProofStep, number>>;
  reviewLaneCounts: Partial<Record<PlatformDatasetKernelRepairDispatchReviewLane, number>>;
  recommendedReviewActionCounts: Partial<Record<PlatformDatasetKernelRepairDispatchRecommendedReviewAction, number>>;
  items: PlatformDatasetKernelRepairDispatchManualReviewDocketItem[];
}

export type PlatformDatasetKernelRepairDispatchReviewLane =
  | "schema_governance"
  | "projection_ledger"
  | "projection_provider"
  | "materialization_provider";

export type PlatformDatasetKernelRepairDispatchRecommendedReviewAction =
  | "review_schema_or_lineage_contract"
  | "inspect_projection_ledger"
  | "register_projection_repair_handler"
  | "register_materialization_repair_handler";

export interface PlatformDatasetKernelRepairDispatchManualReviewDocketItem {
  kind: "platform_dataset_kernel_repair_dispatch_manual_review_item";
  reviewId: string;
  reviewSubject: string;
  dispatchId: string;
  target: PlatformDatasetKernelReadPlanRepairTarget;
  action: PlatformDatasetKernelReadPlanRepairIntent["action"];
  provider: PlatformDatasetKernelReadPlanRepairIntent["provider"];
  datasetId: string;
  transactionId: string;
  ledgerTransactionId: string;
  priority: PlatformDatasetKernelReadPlanRepairIntent["priority"];
  governedStatus?: PlatformDatasetKernelReadPlanRepairIntent["governedStatus"];
  readPlanFailedProofStep?: PlatformDatasetKernelReadPlanRepairIntent["readPlanFailedProofStep"];
  attentionReasons: string[];
  reviewLane: PlatformDatasetKernelRepairDispatchReviewLane;
  recommendedReviewAction: PlatformDatasetKernelRepairDispatchRecommendedReviewAction;
  reason: string;
}

export interface PlatformDatasetKernelRepairDispatchManualReviewSource {
  dispatchId: string;
  target: PlatformDatasetKernelReadPlanRepairTarget;
  action: PlatformDatasetKernelReadPlanRepairIntent["action"];
  provider: PlatformDatasetKernelReadPlanRepairIntent["provider"];
  datasetId: string;
  transactionId: string;
  ledgerTransactionId: string;
  priority: PlatformDatasetKernelReadPlanRepairIntent["priority"];
  governedStatus?: PlatformDatasetKernelReadPlanRepairIntent["governedStatus"];
  readPlanFailedProofStep?: PlatformDatasetKernelReadPlanRepairIntent["readPlanFailedProofStep"];
  attentionReasons: string[];
  reason: string;
}

export function platformDatasetKernelRepairDispatchManualReviewDocket(
  items: PlatformDatasetKernelRepairDispatchManualReviewDocketItem[]
): PlatformDatasetKernelRepairDispatchManualReviewDocket {
  const reviewIdCounts = countRepairManualReviewItemValues(items, "reviewId");
  const openReviewIds = Object.keys(reviewIdCounts).sort();
  return {
    kind: "platform_dataset_kernel_repair_dispatch_manual_review_docket",
    itemCount: items.length,
    uniqueReviewCount: openReviewIds.length,
    duplicateReceiptCount: items.length - openReviewIds.length,
    highPriorityCount: items.filter((item) => item.priority === "high").length,
    openReviewIds,
    duplicateReviewIds: openReviewIds.filter((reviewId) => reviewIdCounts[reviewId] > 1),
    highPriorityReviewIds: uniqueRepairManualReviewItemValues(
      items.filter((item) => item.priority === "high"),
      "reviewId"
    ),
    reviewIdCounts,
    reviewSubjectCounts: countRepairManualReviewItemValues(items, "reviewSubject"),
    targetCounts: countRepairManualReviewItemValues(items, "target"),
    actionCounts: countRepairManualReviewItemValues(items, "action"),
    providerCounts: countRepairManualReviewItemValues(items, "provider"),
    readPlanFailedProofStepCounts: countRepairManualReviewOptionalItemValues(items, "readPlanFailedProofStep"),
    reviewLaneCounts: countRepairManualReviewItemValues(items, "reviewLane"),
    recommendedReviewActionCounts: countRepairManualReviewItemValues(items, "recommendedReviewAction"),
    items
  };
}

export function platformDatasetKernelRepairDispatchManualReviewDocketItem(
  item: PlatformDatasetKernelRepairDispatchManualReviewSource
): PlatformDatasetKernelRepairDispatchManualReviewDocketItem {
  return {
    kind: "platform_dataset_kernel_repair_dispatch_manual_review_item",
    reviewId: platformDatasetKernelRepairDispatchManualReviewId(item),
    reviewSubject: `${item.provider}:${item.datasetId}`,
    dispatchId: item.dispatchId,
    target: item.target,
    action: item.action,
    provider: item.provider,
    datasetId: item.datasetId,
    transactionId: item.transactionId,
    ledgerTransactionId: item.ledgerTransactionId,
    priority: item.priority,
    ...(item.governedStatus ? { governedStatus: item.governedStatus } : {}),
    ...(item.readPlanFailedProofStep ? { readPlanFailedProofStep: item.readPlanFailedProofStep } : {}),
    attentionReasons: item.attentionReasons,
    reviewLane: platformDatasetKernelRepairDispatchReviewLane(item.target),
    recommendedReviewAction: platformDatasetKernelRepairDispatchRecommendedReviewAction(item.target),
    reason: item.reason
  };
}

function platformDatasetKernelRepairDispatchReviewLane(
  target: PlatformDatasetKernelReadPlanRepairTarget
): PlatformDatasetKernelRepairDispatchReviewLane {
  if (target === "governance") return "schema_governance";
  if (target === "ledger") return "projection_ledger";
  if (target === "projection") return "projection_provider";
  return "materialization_provider";
}

function platformDatasetKernelRepairDispatchRecommendedReviewAction(
  target: PlatformDatasetKernelReadPlanRepairTarget
): PlatformDatasetKernelRepairDispatchRecommendedReviewAction {
  if (target === "governance") return "review_schema_or_lineage_contract";
  if (target === "ledger") return "inspect_projection_ledger";
  if (target === "projection") return "register_projection_repair_handler";
  return "register_materialization_repair_handler";
}

function platformDatasetKernelRepairDispatchManualReviewId(
  item: PlatformDatasetKernelRepairDispatchManualReviewSource
): string {
  return platformDatasetKernelRepairReviewId(item);
}

export function platformDatasetKernelRepairReviewId(
  item: Pick<PlatformDatasetKernelRepairDispatchManualReviewSource, "ledgerTransactionId" | "action">
): string {
  return `dataset-kernel-review:${item.ledgerTransactionId}:${item.action}`;
}

function countRepairManualReviewItemValues<TKey extends "reviewId" | "reviewSubject" | "target" | "action" | "provider" | "reviewLane" | "recommendedReviewAction">(
  items: PlatformDatasetKernelRepairDispatchManualReviewDocketItem[],
  key: TKey
): Record<PlatformDatasetKernelRepairDispatchManualReviewDocketItem[TKey], number> {
  return items.reduce((counts, item) => {
    counts[item[key]] = (counts[item[key]] ?? 0) + 1;
    return counts;
  }, {} as Record<PlatformDatasetKernelRepairDispatchManualReviewDocketItem[TKey], number>);
}

function countRepairManualReviewOptionalItemValues<TKey extends "readPlanFailedProofStep">(
  items: PlatformDatasetKernelRepairDispatchManualReviewDocketItem[],
  key: TKey
): Partial<Record<NonNullable<PlatformDatasetKernelRepairDispatchManualReviewDocketItem[TKey]>, number>> {
  return items.reduce((counts, item) => {
    const value = item[key];
    if (value) counts[value] = (counts[value] ?? 0) + 1;
    return counts;
  }, {} as Partial<Record<NonNullable<PlatformDatasetKernelRepairDispatchManualReviewDocketItem[TKey]>, number>>);
}

function uniqueRepairManualReviewItemValues<TKey extends "reviewId">(
  items: PlatformDatasetKernelRepairDispatchManualReviewDocketItem[],
  key: TKey
): PlatformDatasetKernelRepairDispatchManualReviewDocketItem[TKey][] {
  return Array.from(new Set(items.map((item) => item[key]))).sort();
}
