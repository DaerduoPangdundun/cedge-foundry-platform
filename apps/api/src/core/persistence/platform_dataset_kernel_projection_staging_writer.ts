import { type PlatformDatasetKernelTransactionProjectionReadModel } from "#shared/platform-dataset-kernel";
import { projectFileRowEventProjectionContext } from "./platform_dataset_kernel_project_file_row_event_storage.js";
import {
  platformDatasetKernelProjectionNonRowPrimitiveWriteOperations,
  platformDatasetKernelProjectionRowEventWriteOperation
} from "./platform_dataset_kernel_projection_primitive_writer.js";
import {
  platformDatasetKernelProjectionLedgerTransaction
} from "./platform_dataset_kernel_projection_transaction.js";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "./platform_persistence_service.js";
import { assertPlatformDatasetKernelProjectionPublishable } from "./platform_dataset_kernel_projection_validation.js";
import type { PlatformDatasetKernelProjectionPublishOptions } from "./platform_dataset_kernel_projection_writer.js";

export interface PlatformDatasetKernelProjectionStageOptions
  extends PlatformDatasetKernelProjectionPublishOptions {
  batchSize?: number;
  transformOperations?: (
    operations: PlatformPersistenceWriteOperation[]
  ) => PlatformPersistenceWriteOperation[];
}

export interface PlatformDatasetKernelProjectionStageResult {
  stagedRowEventCount: number;
  batchCount: number;
  finalOperations: PlatformPersistenceWriteOperation[];
}

export async function stagePlatformDatasetKernelProjectionRowEvents(
  persistence: Pick<PlatformPersistenceService, "writeBatch">,
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel,
  options: PlatformDatasetKernelProjectionStageOptions = {}
): Promise<PlatformDatasetKernelProjectionStageResult> {
  assertPlatformDatasetKernelProjectionPublishable(writeProjection);
  const batchSize = Math.max(1, Math.min(Math.floor(options.batchSize ?? 1_000), 5_000));
  const ledgerTransaction = platformDatasetKernelProjectionLedgerTransaction(writeProjection, options);
  let batch: PlatformPersistenceWriteOperation[] = [];
  let batchCount = 0;
  let stagedRowEventCount = 0;
  const flush = async () => {
    if (!batch.length) return;
    const operations = options.transformOperations ? options.transformOperations(batch) : batch;
    await persistence.writeBatch(operations);
    stagedRowEventCount += batch.length;
    batchCount += 1;
    batch = [];
  };
  const projectFiles = projectFileRowEventProjectionContext(writeProjection);
  for (const rowEvent of writeProjection.rowEvents) {
    batch.push(platformDatasetKernelProjectionRowEventWriteOperation(rowEvent, ledgerTransaction, options, projectFiles));
    if (batch.length >= batchSize) await flush();
  }
  await flush();
  return {
    stagedRowEventCount,
    batchCount,
    finalOperations: [
      { kind: "transaction.append", transaction: ledgerTransaction },
      ...platformDatasetKernelProjectionNonRowPrimitiveWriteOperations(
        writeProjection,
        ledgerTransaction,
        options
      )
    ]
  };
}
