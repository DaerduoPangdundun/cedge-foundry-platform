import { primitivePersistenceRecord } from "./platform_dataset_kernel_primitive_record.js";
import { projectFileRowEventProjectionContext } from "./platform_dataset_kernel_project_file_row_event_storage.js";
import { platformDatasetKernelProjectionRowEventWriteOperation } from "./platform_dataset_kernel_projection_row_event_writer.js";
export { platformDatasetKernelProjectionRowEventWriteOperation, platformDatasetKernelStreamingProjectionRowEventWriteOperation } from "./platform_dataset_kernel_projection_row_event_writer.js";
import type { PlatformDatasetKernelTransactionProjectionReadModel, PlatformDatasetKernelStreamingTransactionProjectionReadModel } from "#shared/platform-dataset-kernel";
import type { PlatformDatasetKernelPrimitivePayload, PlatformDatasetKernelProjectionLedgerOptions, PlatformDatasetKernelProjectionLedgerPayload } from "./platform_dataset_kernel_projection_model.js";
import type {
  PlatformPersistenceRecord,
  PlatformPersistenceTransaction
} from "./platform_persistence_primitives.js";
import type {
  PlatformPersistenceWriteOperation
} from "./platform_persistence_service.js";

export function platformDatasetKernelProjectionPrimitiveWriteOperations(
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel,
  ledgerTransaction: PlatformPersistenceTransaction<PlatformDatasetKernelProjectionLedgerPayload>,
  options: PlatformDatasetKernelProjectionLedgerOptions
): PlatformPersistenceWriteOperation[] {
  const operations = platformDatasetKernelProjectionNonRowPrimitiveWriteOperations(
    writeProjection,
    ledgerTransaction,
    options
  );
  const projectFiles = projectFileRowEventProjectionContext(writeProjection);
  const rowEventOperations = writeProjection.rowEvents.map((rowEvent) =>
    platformDatasetKernelProjectionRowEventWriteOperation(rowEvent, ledgerTransaction, options, projectFiles)
  );
  // Preserve the historical primitive order: dataset transaction, row events,
  // active view, schema governance, lineage contract.
  const transactionOperationCount = writeProjection.transactions.length;
  return [
    ...operations.slice(0, transactionOperationCount),
    ...rowEventOperations,
    ...operations.slice(transactionOperationCount)
  ];
}

export function platformDatasetKernelProjectionNonRowPrimitiveWriteOperations(
  writeProjection: PlatformDatasetKernelTransactionProjectionReadModel | PlatformDatasetKernelStreamingTransactionProjectionReadModel,
  ledgerTransaction: PlatformPersistenceTransaction<PlatformDatasetKernelProjectionLedgerPayload>,
  options: PlatformDatasetKernelProjectionLedgerOptions
): PlatformPersistenceWriteOperation[] {
  const operations: PlatformPersistenceWriteOperation[] = [];
  const append = (record: PlatformPersistenceRecord<PlatformDatasetKernelPrimitivePayload>) => {
    operations.push({ kind: "record.upsert", record });
  };
  for (const transaction of writeProjection.transactions) {
    append(primitivePersistenceRecord(
      "dataset_transaction",
      transaction,
      transaction.recordId ?? transaction.transactionId,
      ledgerTransaction,
      options
    ));
  }
  append(primitivePersistenceRecord(
      "active_view",
      writeProjection.activeView,
      writeProjection.activeView.recordId ?? writeProjection.activeView.viewId,
      ledgerTransaction,
      options
  ));
  if (writeProjection.schemaGovernance) {
    append(primitivePersistenceRecord(
      "schema_governance",
      writeProjection.schemaGovernance,
      writeProjection.schemaGovernance.recordId ?? `${ledgerTransaction.transactionId}:schema-governance`,
      ledgerTransaction,
      options
    ));
  }
  append(primitivePersistenceRecord(
      "lineage_contract",
      writeProjection.lineage,
      writeProjection.lineage.recordId ?? `${ledgerTransaction.transactionId}:lineage`,
      ledgerTransaction,
      options
  ));
  return operations;
}
