import type { PlatformTenantScope } from "../../platform/tenancy/platform_tenant_scope.js";
import type { PlatformPersistenceRecord } from "./platform_persistence_primitives.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceUpsertRecordOperation
} from "./platform_persistence_service.js";

export const PLATFORM_DATASET_KERNEL_REPAIR_REVIEW_EXTERNAL_REFERENCE_RECORD_TYPE =
  "platform_storage_kernel.repair_review_external_reference";

export interface PlatformDatasetKernelRepairReviewExternalReferenceRecord {
  kind: "platform_dataset_kernel_repair_review_external_reference_record";
  reviewId: string;
  externalSystem: string;
  externalReferenceKind: string;
  externalReferenceId: string;
  externalStatus: string;
  recordedAt: string;
  evidence: string[];
}

export interface PlatformDatasetKernelRepairReviewExternalReferenceInventory {
  kind: "platform_dataset_kernel_repair_review_external_reference_inventory";
  referenceCount: number;
  reviewIds: string[];
  externalSystemCounts: Record<string, number>;
  externalStatusCounts: Record<string, number>;
  records: PlatformDatasetKernelRepairReviewExternalReferenceRecord[];
}

export function platformDatasetKernelRepairReviewExternalReferenceInventory(
  records: PlatformDatasetKernelRepairReviewExternalReferenceRecord[]
): PlatformDatasetKernelRepairReviewExternalReferenceInventory {
  const latestRecords = latestPlatformDatasetKernelRepairReviewExternalReferenceRecords(records);
  return {
    kind: "platform_dataset_kernel_repair_review_external_reference_inventory",
    referenceCount: latestRecords.length,
    reviewIds: Array.from(new Set(latestRecords.map((record) => record.reviewId))).sort(),
    externalSystemCounts: countExternalReferenceValues(latestRecords, "externalSystem"),
    externalStatusCounts: countExternalReferenceValues(latestRecords, "externalStatus"),
    records: latestRecords.sort((left, right) =>
      left.reviewId.localeCompare(right.reviewId) ||
      left.externalSystem.localeCompare(right.externalSystem) ||
      left.externalReferenceId.localeCompare(right.externalReferenceId)
    )
  };
}

export function platformDatasetKernelRepairReviewExternalReferenceRecord(
  record: PlatformDatasetKernelRepairReviewExternalReferenceRecord,
  options: PlatformTenantScope & { namespace?: string }
): PlatformPersistenceRecord<PlatformDatasetKernelRepairReviewExternalReferenceRecord> {
  return {
    namespace: options.namespace ?? "foundry",
    area: "dataset-kernel",
    recordType: PLATFORM_DATASET_KERNEL_REPAIR_REVIEW_EXTERNAL_REFERENCE_RECORD_TYPE,
    recordId: `${record.reviewId}:${record.externalSystem}:${record.externalReferenceKind}:${record.externalReferenceId}`,
    createdAt: record.recordedAt,
    updatedAt: record.recordedAt,
    ...(options.organizationId ? { organizationId: options.organizationId } : {}),
    ...(options.spaceId ? { spaceId: options.spaceId } : {}),
    payload: record
  };
}

export function platformDatasetKernelRepairReviewExternalReferenceWriteOperation(
  record: PlatformDatasetKernelRepairReviewExternalReferenceRecord,
  options: PlatformTenantScope & { namespace?: string }
): PlatformPersistenceUpsertRecordOperation {
  return {
    kind: "record.upsert",
    record: platformDatasetKernelRepairReviewExternalReferenceRecord(record, options)
  };
}

export async function writePlatformDatasetKernelRepairReviewExternalReference(
  persistence: PlatformPersistenceService,
  record: PlatformDatasetKernelRepairReviewExternalReferenceRecord,
  options: PlatformTenantScope & { namespace?: string }
): Promise<void> {
  await persistence.writeBatch([
    platformDatasetKernelRepairReviewExternalReferenceWriteOperation(record, options)
  ]);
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

function latestPlatformDatasetKernelRepairReviewExternalReferenceRecords(
  records: PlatformDatasetKernelRepairReviewExternalReferenceRecord[]
): PlatformDatasetKernelRepairReviewExternalReferenceRecord[] {
  const latestRecords = new Map<string, PlatformDatasetKernelRepairReviewExternalReferenceRecord>();
  for (const record of records.slice().sort((left, right) => left.recordedAt.localeCompare(right.recordedAt))) {
    latestRecords.set([
      record.reviewId,
      record.externalSystem,
      record.externalReferenceKind,
      record.externalReferenceId
    ].join(":"), record);
  }
  return Array.from(latestRecords.values());
}
