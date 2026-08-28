import type {
  PlatformDatasetKernelTransactionProjectionReadModel
} from "#shared/platform-dataset-kernel";
import type {
  PlatformDatasetKernelProjectionLedgerOptions
} from "./platform_dataset_kernel_projection_model.js";
import {
  platformDatasetKernelProjectionPrimitiveWriteOperations
} from "./platform_dataset_kernel_projection_primitive_writer.js";
import {
  platformDatasetKernelProjectionLedgerTransaction
} from "./platform_dataset_kernel_projection_transaction.js";
import type {
  PlatformPersistenceWriteOperation
} from "./platform_persistence_service.js";

export function platformDatasetKernelProjectionLedgerWriteOperations(
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel,
  options: PlatformDatasetKernelProjectionLedgerOptions = {}
): PlatformPersistenceWriteOperation[] {
  const transaction = platformDatasetKernelProjectionLedgerTransaction(writeProjection, options);
  if (!transaction) return [];
  return [
    {
      kind: "transaction.append",
      transaction
    },
    ...platformDatasetKernelProjectionPrimitiveWriteOperations(writeProjection, transaction, options)
  ];
}

export function platformDatasetKernelProjectionLedgerAtomicWriteOperations(
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel,
  options: PlatformDatasetKernelProjectionLedgerOptions = {}
): PlatformPersistenceWriteOperation[] {
  return platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, options);
}
