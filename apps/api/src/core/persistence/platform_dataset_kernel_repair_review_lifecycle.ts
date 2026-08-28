import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type {
  PlatformDatasetKernelRepairReviewRoutingDecision
} from "./platform_dataset_kernel_repair_review_routing.js";
import type { PlatformPersistenceRecord } from "./platform_persistence_primitives.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceUpsertRecordOperation
} from "./platform_persistence_service.js";

export const PLATFORM_DATASET_KERNEL_REPAIR_REVIEW_LIFECYCLE_RECORD_TYPE =
  "platform_storage_kernel.repair_review_lifecycle";

export type PlatformDatasetKernelRepairReviewLifecycleAction =
  | "claim"
  | "close"
  | "reopen";

export type PlatformDatasetKernelRepairReviewLifecycleStatus =
  | "claimed"
  | "closed"
  | "open";

export interface PlatformDatasetKernelRepairReviewLifecycleRecord {
  kind: "platform_dataset_kernel_repair_review_lifecycle_record";
  reviewId: string;
  action: PlatformDatasetKernelRepairReviewLifecycleAction;
  actor: string;
  recordedAt: string;
  routingStatus: PlatformDatasetKernelRepairReviewRoutingDecision["status"];
  routingOwner: PlatformDatasetKernelRepairReviewRoutingDecision["owner"];
  controlAction: PlatformDatasetKernelRepairReviewRoutingDecision["controlAction"];
  reason?: string;
}

export interface PlatformDatasetKernelRepairReviewLifecycleState {
  reviewId: string;
  status: PlatformDatasetKernelRepairReviewLifecycleStatus;
  actor: string;
  updatedAt: string;
  routingStatus: PlatformDatasetKernelRepairReviewRoutingDecision["status"];
  routingOwner: PlatformDatasetKernelRepairReviewRoutingDecision["owner"];
  controlAction: PlatformDatasetKernelRepairReviewRoutingDecision["controlAction"];
  reason?: string;
}

export interface PlatformDatasetKernelRepairReviewLifecycleInventory {
  kind: "platform_dataset_kernel_repair_review_lifecycle_inventory";
  recordCount: number;
  claimedReviewIds: string[];
  closedReviewIds: string[];
  openReviewIds: string[];
  statusCounts: Record<PlatformDatasetKernelRepairReviewLifecycleState["status"], number>;
  routingStatusCounts: Record<PlatformDatasetKernelRepairReviewLifecycleState["routingStatus"], number>;
  routingOwnerCounts: Record<PlatformDatasetKernelRepairReviewLifecycleState["routingOwner"], number>;
  controlActionCounts: Record<PlatformDatasetKernelRepairReviewLifecycleState["controlAction"], number>;
  states: PlatformDatasetKernelRepairReviewLifecycleState[];
  records: PlatformDatasetKernelRepairReviewLifecycleRecord[];
}

export function platformDatasetKernelRepairReviewLifecycleInventory(
  records: PlatformDatasetKernelRepairReviewLifecycleRecord[]
): PlatformDatasetKernelRepairReviewLifecycleInventory {
  const states = Array.from(platformDatasetKernelRepairReviewLifecycleStates(records).values())
    .sort((left, right) => left.reviewId.localeCompare(right.reviewId));
  return {
    kind: "platform_dataset_kernel_repair_review_lifecycle_inventory",
    recordCount: records.length,
    claimedReviewIds: states.filter((state) => state.status === "claimed").map((state) => state.reviewId),
    closedReviewIds: states.filter((state) => state.status === "closed").map((state) => state.reviewId),
    openReviewIds: states.filter((state) => state.status !== "closed").map((state) => state.reviewId),
    statusCounts: countLifecycleStateValues(states, "status"),
    routingStatusCounts: countLifecycleStateValues(states, "routingStatus"),
    routingOwnerCounts: countLifecycleStateValues(states, "routingOwner"),
    controlActionCounts: countLifecycleStateValues(states, "controlAction"),
    states,
    records
  };
}

export function platformDatasetKernelRepairReviewLifecycleRecord(
  record: PlatformDatasetKernelRepairReviewLifecycleRecord,
  options: PlatformTenantScope & { namespace?: string }
): PlatformPersistenceRecord<PlatformDatasetKernelRepairReviewLifecycleRecord> {
  return {
    namespace: options.namespace ?? "foundry",
    area: "dataset-kernel",
    recordType: PLATFORM_DATASET_KERNEL_REPAIR_REVIEW_LIFECYCLE_RECORD_TYPE,
    recordId: `${record.reviewId}:${record.recordedAt}:${record.action}`,
    createdAt: record.recordedAt,
    updatedAt: record.recordedAt,
    ...(options.organizationId ? { organizationId: options.organizationId } : {}),
    ...(options.spaceId ? { spaceId: options.spaceId } : {}),
    payload: record
  };
}

export function platformDatasetKernelRepairReviewLifecycleWriteOperation(
  record: PlatformDatasetKernelRepairReviewLifecycleRecord,
  options: PlatformTenantScope & { namespace?: string }
): PlatformPersistenceUpsertRecordOperation {
  return {
    kind: "record.upsert",
    record: platformDatasetKernelRepairReviewLifecycleRecord(record, options)
  };
}

export async function writePlatformDatasetKernelRepairReviewLifecycle(
  persistence: PlatformPersistenceService,
  record: PlatformDatasetKernelRepairReviewLifecycleRecord,
  options: PlatformTenantScope & { namespace?: string }
): Promise<void> {
  await persistence.writeBatch([
    platformDatasetKernelRepairReviewLifecycleWriteOperation(record, options)
  ]);
}

function countLifecycleStateValues<TKey extends "status" | "routingStatus" | "routingOwner" | "controlAction">(
  states: PlatformDatasetKernelRepairReviewLifecycleState[],
  key: TKey
): Record<PlatformDatasetKernelRepairReviewLifecycleState[TKey], number> {
  return states.reduce((counts, state) => {
    counts[state[key]] = (counts[state[key]] ?? 0) + 1;
    return counts;
  }, {} as Record<PlatformDatasetKernelRepairReviewLifecycleState[TKey], number>);
}

function platformDatasetKernelRepairReviewLifecycleStates(
  records: PlatformDatasetKernelRepairReviewLifecycleRecord[]
): Map<string, PlatformDatasetKernelRepairReviewLifecycleState> {
  return records
    .slice()
    .sort((left, right) => left.recordedAt.localeCompare(right.recordedAt))
    .reduce((states, record) => {
      states.set(record.reviewId, {
        reviewId: record.reviewId,
        status: platformDatasetKernelRepairReviewLifecycleStatus(record.action),
        actor: record.actor,
        updatedAt: record.recordedAt,
        routingStatus: record.routingStatus,
        routingOwner: record.routingOwner,
        controlAction: record.controlAction,
        ...(record.reason ? { reason: record.reason } : {})
      });
      return states;
    }, new Map<string, PlatformDatasetKernelRepairReviewLifecycleState>());
}

function platformDatasetKernelRepairReviewLifecycleStatus(
  action: PlatformDatasetKernelRepairReviewLifecycleAction
): PlatformDatasetKernelRepairReviewLifecycleStatus {
  if (action === "claim") return "claimed";
  if (action === "close") return "closed";
  return "open";
}
