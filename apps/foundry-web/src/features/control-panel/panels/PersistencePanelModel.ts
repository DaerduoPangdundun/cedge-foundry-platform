export type DatasetKernelRepairLifecycleAction = "claim" | "close" | "reopen";

export const DEFAULT_DATASET_KERNEL_REPAIR_NAMESPACE = "foundry-platform";
export const DATASET_KERNEL_REPAIR_RECEIPT_LIMIT = 20;

export interface DatasetKernelRepairReviewRow {
  reviewId: string;
  reviewSubject?: string;
  reviewLane?: string;
  recommendedReviewAction?: string;
  provider?: string;
  governedStatus?: string;
  priority?: string;
  status: "open" | "claimed" | "closed" | "external_pending" | "external_decided" | "orphan";
  updatedAt?: string;
  nextAction: DatasetKernelRepairLifecycleAction;
  canClaim: boolean;
  canClose: boolean;
  canMarkExternal: boolean;
  canReopen: boolean;
}

export interface DatasetKernelRepairSummary {
  generatedAt?: string;
  namespace: string;
  routingStatus?: string;
  routingOwner?: string;
  controlAction?: string;
  nextReviewIds: string[];
  manualReviewCount: number;
  actionableReviewCount: number;
  claimedReviewCount: number;
  externalReferenceCount: number;
  storageOwnedReviewCount: number;
  repairReceiptCount: number;
  materializationQueuedCount: number;
  dispatchCount: number;
  queuedDispatchCount: number;
  manualReviewDispatchCount: number;
  rows: DatasetKernelRepairReviewRow[];
  proofStepCounts: Record<string, number>;
  dispatchActionCounts: Record<string, number>;
  lifecycleStatusCounts: Record<string, number>;
  externalStatusCounts: Record<string, number>;
  externalSystemCounts: Record<string, number>;
}

export interface DatasetKernelPersistenceResponse {
  generatedAt?: string;
  namespace?: string;
  repairDispatchPlan?: unknown;
  repairReceiptInventory?: unknown;
}

export function normalizeDatasetKernelRepairNamespace(value: string): string {
  const trimmed = value.trim();
  return trimmed || DEFAULT_DATASET_KERNEL_REPAIR_NAMESPACE;
}

export function datasetKernelRepairInventoryPath(namespace: string): string {
  const params = new URLSearchParams();
  params.set("namespace", normalizeDatasetKernelRepairNamespace(namespace));
  params.set("repairReceiptLimit", String(DATASET_KERNEL_REPAIR_RECEIPT_LIMIT));
  return `/api/runtime/persistence/dataset-kernel?${params.toString()}`;
}

type JsonRecord = Record<string, unknown>;

function recordValue(value: unknown): JsonRecord | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as JsonRecord
    : null;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function numberValue(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
    : [];
}

function countRecord(value: unknown): Record<string, number> {
  const record = recordValue(value);
  if (!record) return {};
  return Object.fromEntries(Object.entries(record).filter((entry): entry is [string, number] => Number.isFinite(entry[1])));
}

function indexedRecords(value: unknown, idKey: string): Map<string, JsonRecord> {
  const rows = Array.isArray(value) ? value : [];
  return rows.reduce((index, item) => {
    const record = recordValue(item);
    const id = record ? stringValue(record[idKey]) : undefined;
    if (record && id) index.set(id, record);
    return index;
  }, new Map<string, JsonRecord>());
}

export function buildDatasetKernelRepairSummary(response: DatasetKernelPersistenceResponse | null): DatasetKernelRepairSummary | null {
  const inventory = recordValue(response?.repairReceiptInventory);
  if (!inventory) return null;
  const repairDispatchPlan = recordValue(response?.repairDispatchPlan);
  const manualReviewDocket = recordValue(inventory.manualReviewDocket);
  const reviewBacklog = recordValue(inventory.reviewBacklog);
  const routingDecision = recordValue(reviewBacklog?.routingDecision);
  const routingQueue = recordValue(reviewBacklog?.routingQueue);
  const lifecycleInventory = recordValue(inventory.reviewLifecycleInventory);
  const externalInventory = recordValue(inventory.reviewExternalReferenceInventory);
  const docketItems = Array.isArray(manualReviewDocket?.items) ? manualReviewDocket.items : [];
  const lifecycleByReview = indexedRecords(lifecycleInventory?.states, "reviewId");
  const latestExternalByReview = latestExternalReferenceByReview(externalInventory?.records);
  const closedReviewIds = new Set(stringList(lifecycleInventory?.closedReviewIds));
  const claimedReviewIds = new Set(stringList(lifecycleInventory?.claimedReviewIds));
  const pendingExternalReviewIds = new Set(stringList(routingQueue?.pendingExternallyOwnedReviewIds));
  const decidedExternalReviewIds = new Set(stringList(routingQueue?.decidedExternallyOwnedReviewIds));
  const orphanLifecycleReviewIds = stringList(reviewBacklog?.orphanLifecycleReviewIds);
  const orphanExternalReferenceIds = stringList(reviewBacklog?.orphanExternalReferenceIds);
  const rows = [
    ...docketItems.flatMap((item) => {
      const record = recordValue(item);
      const reviewId = stringValue(record?.reviewId);
      if (!record || !reviewId) return [];
      const lifecycle = lifecycleByReview.get(reviewId);
      const latestExternal = latestExternalByReview.get(reviewId);
      const status = repairReviewRowStatus({
        reviewId,
        closedReviewIds,
        claimedReviewIds,
        pendingExternalReviewIds,
        decidedExternalReviewIds
      });
      return [{
        reviewId,
        reviewSubject: stringValue(record.reviewSubject),
        reviewLane: stringValue(record.reviewLane),
        recommendedReviewAction: stringValue(record.recommendedReviewAction),
        provider: stringValue(record.provider),
        governedStatus: stringValue(record.governedStatus),
        priority: stringValue(record.priority),
        status,
        updatedAt: stringValue(lifecycle?.updatedAt) ?? stringValue(latestExternal?.recordedAt),
        nextAction: repairReviewNextAction(status),
        canClaim: status === "open",
        canClose: status === "open" || status === "claimed" || status === "external_decided",
        canMarkExternal: status === "open" || status === "claimed",
        canReopen: status === "closed"
      } satisfies DatasetKernelRepairReviewRow];
    }),
    ...orphanLifecycleReviewIds.map((reviewId): DatasetKernelRepairReviewRow => ({
      reviewId,
      status: "orphan",
      nextAction: "close",
      canClaim: false,
      canClose: false,
      canMarkExternal: false,
      canReopen: false
    })),
    ...orphanExternalReferenceIds.map((reviewId): DatasetKernelRepairReviewRow => ({
      reviewId,
      status: "orphan",
      nextAction: "close",
      canClaim: false,
      canClose: false,
      canMarkExternal: false,
      canReopen: false
    }))
  ];
  return {
    generatedAt: response?.generatedAt,
    namespace: response?.namespace ?? "foundry",
    routingStatus: stringValue(routingDecision?.status),
    routingOwner: stringValue(routingDecision?.owner),
    controlAction: stringValue(routingDecision?.controlAction),
    nextReviewIds: stringList(routingDecision?.nextReviewIds),
    manualReviewCount: numberValue(manualReviewDocket?.itemCount) ?? numberValue(reviewBacklog?.manualReviewCount) ?? rows.length,
    actionableReviewCount: numberValue(reviewBacklog?.actionableReviewCount) ?? 0,
    claimedReviewCount: numberValue(reviewBacklog?.claimedActionableReviewCount) ?? stringList(lifecycleInventory?.claimedReviewIds).length,
    externalReferenceCount: numberValue(externalInventory?.referenceCount) ?? 0,
    storageOwnedReviewCount: stringList(routingQueue?.storageOwnedReviewIds).length,
    repairReceiptCount: numberValue(inventory.receiptCount) ?? 0,
    materializationQueuedCount: numberValue(inventory.materializationQueuedCount) ?? 0,
    dispatchCount: numberValue(repairDispatchPlan?.dispatchCount) ?? 0,
    queuedDispatchCount: numberValue(repairDispatchPlan?.queuedCount) ?? 0,
    manualReviewDispatchCount: numberValue(repairDispatchPlan?.manualReviewCount) ?? 0,
    rows,
    proofStepCounts: countRecord(manualReviewDocket?.readPlanFailedProofStepCounts),
    dispatchActionCounts: countRecord(repairDispatchPlan?.dispatchActionCounts),
    lifecycleStatusCounts: countRecord(lifecycleInventory?.statusCounts),
    externalStatusCounts: countRecord(externalInventory?.externalStatusCounts),
    externalSystemCounts: countRecord(externalInventory?.externalSystemCounts)
  };
}

function latestExternalReferenceByReview(value: unknown): Map<string, JsonRecord> {
  const records = Array.isArray(value)
    ? value.map(recordValue).filter((record): record is JsonRecord => Boolean(record))
    : [];
  return records
    .slice()
    .sort((left, right) => (stringValue(left.recordedAt) ?? "").localeCompare(stringValue(right.recordedAt) ?? ""))
    .reduce((index, record) => {
      const reviewId = stringValue(record.reviewId);
      if (reviewId) index.set(reviewId, record);
      return index;
    }, new Map<string, JsonRecord>());
}

function repairReviewRowStatus({
  reviewId,
  closedReviewIds,
  claimedReviewIds,
  pendingExternalReviewIds,
  decidedExternalReviewIds
}: {
  reviewId: string;
  closedReviewIds: Set<string>;
  claimedReviewIds: Set<string>;
  pendingExternalReviewIds: Set<string>;
  decidedExternalReviewIds: Set<string>;
}): DatasetKernelRepairReviewRow["status"] {
  if (closedReviewIds.has(reviewId)) return "closed";
  if (pendingExternalReviewIds.has(reviewId)) return "external_pending";
  if (decidedExternalReviewIds.has(reviewId)) return "external_decided";
  if (claimedReviewIds.has(reviewId)) return "claimed";
  return "open";
}

function repairReviewNextAction(status: DatasetKernelRepairReviewRow["status"]): DatasetKernelRepairLifecycleAction {
  if (status === "closed") return "reopen";
  if (status === "open") return "claim";
  return "close";
}
