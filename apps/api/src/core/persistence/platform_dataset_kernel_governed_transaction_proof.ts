import type {
  PlatformDatasetKernelDatasetRef,
  PlatformDatasetKernelTransaction
} from "#shared/platform-dataset-kernel";
import {
  PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS,
  PLATFORM_DATASET_KERNEL_VERSION
} from "#shared/platform-dataset-kernel";
import type {
  PlatformDatasetKernelGovernedActiveViewReadStatus
} from "./platform_dataset_kernel_governed_read_status.js";

export function platformDatasetKernelGovernedTransactionProofStatus(input: {
  dataset: Pick<PlatformDatasetKernelDatasetRef, "datasetId">;
  datasetTransaction: PlatformDatasetKernelTransaction;
}): Extract<
  PlatformDatasetKernelGovernedActiveViewReadStatus,
  | "dataset_transaction_identity_mismatch"
  | "dataset_transaction_not_committed"
  | "dataset_transaction_temporal_mismatch"
> | undefined {
  if (!platformDatasetKernelTransactionHasPrimitiveIdentity(input.datasetTransaction, input.dataset)) {
    return "dataset_transaction_identity_mismatch";
  }
  if (input.datasetTransaction.status !== "committed") return "dataset_transaction_not_committed";
  if (!platformDatasetKernelTransactionHasValidTemporalCursor(input.datasetTransaction)) {
    return "dataset_transaction_temporal_mismatch";
  }
  return undefined;
}

function platformDatasetKernelTransactionHasPrimitiveIdentity(
  datasetTransaction: PlatformDatasetKernelTransaction,
  dataset: Pick<PlatformDatasetKernelDatasetRef, "datasetId">
): boolean {
  return datasetTransaction.kernelVersion === PLATFORM_DATASET_KERNEL_VERSION &&
    datasetTransaction.tableId === PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.dataset_transaction &&
    Boolean(datasetTransaction.recordId?.trim()) &&
    Boolean(datasetTransaction.transactionId?.trim()) &&
    datasetTransaction.dataset.datasetId === dataset.datasetId;
}

function platformDatasetKernelTransactionHasValidTemporalCursor(
  datasetTransaction: PlatformDatasetKernelTransaction
): boolean {
  if (!platformDatasetKernelValidTemporalCursor(datasetTransaction.createdAt)) return false;
  if (!platformDatasetKernelValidTemporalCursor(datasetTransaction.committedAt)) return false;
  return datasetTransaction.createdAt <= datasetTransaction.committedAt;
}

function platformDatasetKernelValidTemporalCursor(cursor: string | undefined): cursor is string {
  return typeof cursor === "string" && cursor.length > 0 && !Number.isNaN(Date.parse(cursor));
}
