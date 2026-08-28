import type {
  PlatformDatasetKernelTransactionProjectionReadModel
} from "#shared/platform-dataset-kernel";
import type {
  PlatformDatasetKernelProjectionLedgerAppendResult,
  PlatformDatasetKernelProjectionLedgerOptions,
  PlatformDatasetKernelProjectionLedgerPayload
} from "./platform_dataset_kernel_projection_model.js";
import {
  readPlatformDatasetKernelProjectionLedgerAppendResult
} from "./platform_dataset_kernel_projection_append_result.js";
import {
  platformDatasetKernelProjectionLedgerTransaction
} from "./platform_dataset_kernel_projection_transaction.js";
import {
  platformDatasetKernelProjectionLedgerWriteOperations
} from "./platform_dataset_kernel_projection_write_operations.js";
import type {
  PlatformPersistenceTransaction
} from "./platform_persistence_primitives.js";
import type {
  PlatformPersistenceService
} from "./platform_persistence_service.js";

export type * from "./platform_dataset_kernel_projection_model.js";

export async function appendPlatformDatasetKernelProjectionLedgerEntry(
  persistence: PlatformPersistenceService,
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel,
  options: PlatformDatasetKernelProjectionLedgerOptions = {}
): Promise<PlatformPersistenceTransaction<PlatformDatasetKernelProjectionLedgerPayload>> {
  assertProjectionPresent(writeProjection, "ledger");
  const transaction = platformDatasetKernelProjectionLedgerTransaction(writeProjection, options);
  await persistence.writeBatch(platformDatasetKernelProjectionLedgerWriteOperations(writeProjection, options));
  return transaction;
}

export async function appendPlatformDatasetKernelProjectionLedgerEntryAndReadActiveView(
  persistence: PlatformPersistenceService,
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel,
  options: PlatformDatasetKernelProjectionLedgerOptions = {}
): Promise<PlatformDatasetKernelProjectionLedgerAppendResult> {
  assertProjectionPresent(writeProjection, "ledger");
  const transaction = await appendPlatformDatasetKernelProjectionLedgerEntry(persistence, writeProjection, options);
  return readPlatformDatasetKernelProjectionLedgerAppendResult(persistence, writeProjection, transaction, options, "published");
}

export async function appendPlatformDatasetKernelProjectionLedgerEntryOnceAndReadActiveView(
  persistence: PlatformPersistenceService,
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel,
  options: PlatformDatasetKernelProjectionLedgerOptions = {}
): Promise<PlatformDatasetKernelProjectionLedgerAppendResult> {
  assertProjectionPresent(writeProjection, "ledger_once");
  const transaction = platformDatasetKernelProjectionLedgerTransaction(writeProjection, options);
  try {
    return await appendPlatformDatasetKernelProjectionLedgerEntryAndReadActiveView(persistence, writeProjection, options);
  } catch (error) {
    if (platformDatasetKernelProjectionLedgerTransactionAlreadyExists(error, transaction.transactionId)) {
      return readPlatformDatasetKernelProjectionLedgerAppendResult(persistence, writeProjection, transaction, options, "already_published");
    }
    throw error;
  }
}

function assertProjectionPresent(
  writeProjection: unknown,
  surface: string
): asserts writeProjection is PlatformDatasetKernelTransactionProjectionReadModel {
  if (!writeProjection) {
    throw new Error(`DatasetKernel projection publish blocked for ${surface}: projection_missing`);
  }
}

function platformDatasetKernelProjectionLedgerTransactionAlreadyExists(
  error: unknown,
  transactionId: string
): boolean {
  return error instanceof Error &&
    error.message.includes("Conflicting platform transaction id") &&
    error.message.includes(transactionId);
}
