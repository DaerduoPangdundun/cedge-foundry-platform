import { assertPlatformDatasetKernelProjectionPublishable } from "./platform_dataset_kernel_projection_validation.js";
export { stagePlatformDatasetKernelProjectionRowEvents, type PlatformDatasetKernelProjectionStageOptions, type PlatformDatasetKernelProjectionStageResult } from "./platform_dataset_kernel_projection_staging_writer.js";
import { type PlatformDatasetKernelProjectionPublishReceipt, type PlatformDatasetKernelTransactionProjectionReadModel } from "#shared/platform-dataset-kernel";
import {
  appendPlatformDatasetKernelProjectionLedgerEntryAndReadActiveView,
  appendPlatformDatasetKernelProjectionLedgerEntryOnceAndReadActiveView
} from "./platform_dataset_kernel_projection_ledger.js";
import {
  platformDatasetKernelProjectionLedgerAtomicWriteOperations
} from "./platform_dataset_kernel_projection_write_operations.js";
import {
  platformDatasetKernelProjectionPublishReceiptFromActiveView
} from "./platform_dataset_kernel_projection_receipt.js";
import type {
  PlatformDatasetKernelProjectionLedgerAppendResult,
  PlatformDatasetKernelProjectionLedgerOptions
} from "./platform_dataset_kernel_projection_model.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "./platform_persistence_service.js";

type ProjectionCommitContract = { decision?: string; blockers?: string[]; transactionId?: string; rowEventCount?: number; activeView?: { transactionId?: string }; };

export type PlatformDatasetKernelProjectionPublishOptions =
  PlatformDatasetKernelProjectionLedgerOptions;

export type PlatformDatasetKernelProjectionPublishResult =
  PlatformDatasetKernelProjectionLedgerAppendResult;

export function platformDatasetKernelProjectionResultWithActiveView<T extends object>(
  result: T,
  activeView: PlatformDatasetKernelProjectionPublishResult["activeView"]
): T {
  return activeView ? { ...result, activeView } : result;
}

export function platformDatasetKernelProjectionPublishWriteOperations(
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel,
  options: PlatformDatasetKernelProjectionPublishOptions = {}
): PlatformPersistenceWriteOperation[] {
  assertPlatformDatasetKernelProjectionPublishable(writeProjection);
  return platformDatasetKernelProjectionLedgerAtomicWriteOperations(writeProjection, options);
}

export function platformDatasetKernelProjectionPublishResultFromActiveView(
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel,
  activeView: PlatformDatasetKernelProjectionPublishResult["activeView"],
  status: PlatformDatasetKernelProjectionPublishReceipt["status"] = "published"
): PlatformDatasetKernelProjectionPublishResult {
  assertPlatformDatasetKernelProjectionPublishable(writeProjection);
  const receipt = platformDatasetKernelProjectionPublishReceiptFromActiveView(writeProjection, activeView, status);
  return {
    ...(activeView ? { activeView } : {}),
    ...(receipt ? { receipt } : {})
  };
}

export async function publishPlatformDatasetKernelProjection(
  persistence: PlatformPersistenceService,
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel,
  options: PlatformDatasetKernelProjectionPublishOptions = {}
): Promise<PlatformDatasetKernelProjectionPublishResult> {
  assertPlatformDatasetKernelProjectionPublishable(writeProjection);
  return appendPlatformDatasetKernelProjectionLedgerEntryAndReadActiveView(persistence, writeProjection, options);
}

export async function publishPlatformDatasetKernelProjectionOnce(
  persistence: PlatformPersistenceService,
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel,
  options: PlatformDatasetKernelProjectionPublishOptions = {}
): Promise<PlatformDatasetKernelProjectionPublishResult> {
  assertPlatformDatasetKernelProjectionPublishable(writeProjection);
  return appendPlatformDatasetKernelProjectionLedgerEntryOnceAndReadActiveView(persistence, writeProjection, options);
}
