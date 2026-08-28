import type {
  PlatformDatasetKernelTransactionProjectionReadModel
} from "#shared/platform-dataset-kernel";
import {
  readPlatformDatasetKernelConfirmedActiveView
} from "./platform_dataset_kernel_active_view_reader.js";
import type {
  PlatformDatasetKernelProjectionLedgerAppendResult,
  PlatformDatasetKernelProjectionLedgerOptions,
  PlatformDatasetKernelProjectionLedgerPayload
} from "./platform_dataset_kernel_projection_model.js";
import {
  platformDatasetKernelProjectionPublishReceiptFromLedgerTransaction
} from "./platform_dataset_kernel_projection_receipt.js";
import type {
  PlatformPersistenceTransaction
} from "./platform_persistence_primitives.js";
import type {
  PlatformPersistenceService
} from "./platform_persistence_service.js";

export async function readPlatformDatasetKernelProjectionLedgerAppendResult(
  persistence: PlatformPersistenceService,
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel,
  transaction: PlatformPersistenceTransaction<PlatformDatasetKernelProjectionLedgerPayload>,
  options: PlatformDatasetKernelProjectionLedgerOptions,
  status: "published" | "already_published"
): Promise<PlatformDatasetKernelProjectionLedgerAppendResult> {
  const activeView = await readPlatformDatasetKernelConfirmedActiveView(persistence, writeProjection, options);
  return {
    transaction,
    ...(activeView ? { activeView } : {}),
    receipt: platformDatasetKernelProjectionPublishReceiptFromLedgerTransaction(writeProjection, transaction, activeView, status),
    ...(status === "already_published" ? { alreadyAppended: true } : {})
  };
}
