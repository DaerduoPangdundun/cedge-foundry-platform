import type { PlatformDatasetKernelPrimitiveTableId } from "#shared/platform-dataset-kernel";
import {
  PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS
} from "#shared/platform-dataset-kernel";
import type { PlatformDatasetKernelPrimitivePayload, PlatformDatasetKernelProjectionLedgerOptions, PlatformDatasetKernelProjectionLedgerPayload } from "./platform_dataset_kernel_projection_model.js";
import {
  PLATFORM_DATASET_KERNEL_PROJECTION_AREA
} from "./platform_dataset_kernel_projection_model.js";
import type {
  PlatformPersistenceRecord,
  PlatformPersistenceTransaction
} from "./platform_persistence_primitives.js";

export function primitivePersistenceRecord<T extends PlatformDatasetKernelPrimitivePayload>(
  primitive: keyof typeof PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS,
  payload: T,
  recordId: string,
  ledgerTransaction: Pick<
    PlatformPersistenceTransaction<PlatformDatasetKernelProjectionLedgerPayload>,
    "namespace" | "transactionId" | "createdAt" | "organizationId" | "spaceId"
  >,
  options: PlatformDatasetKernelProjectionLedgerOptions
): PlatformPersistenceRecord<T> {
  const recordType = PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS[primitive] as PlatformDatasetKernelPrimitiveTableId;
  const timestamp = primitiveUpdatedAt(payload, ledgerTransaction.createdAt);
  return {
    namespace: ledgerTransaction.namespace,
    area: PLATFORM_DATASET_KERNEL_PROJECTION_AREA,
    recordType,
    recordId,
    ...(options.organizationId ? { organizationId: options.organizationId } : {}),
    ...(options.spaceId ? { spaceId: options.spaceId } : {}),
    payload,
    createdAt: timestamp,
    updatedAt: timestamp
  };
}

function primitiveUpdatedAt(
  payload: PlatformDatasetKernelPrimitivePayload,
  fallback: string
): string {
  if ("committedAt" in payload) return payload.committedAt;
  if ("generatedAt" in payload) return payload.generatedAt;
  if (
    "transactionCommittedAt" in payload &&
    typeof payload.transactionCommittedAt === "string" &&
    payload.transactionCommittedAt
  ) {
    return payload.transactionCommittedAt;
  }
  return fallback;
}
