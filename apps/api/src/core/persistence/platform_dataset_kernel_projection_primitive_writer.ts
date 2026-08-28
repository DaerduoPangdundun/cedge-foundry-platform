import type {
  PlatformDatasetKernelPrimitiveTableId,
  PlatformDatasetKernelTransactionProjectionReadModel,
  PlatformDatasetKernelStreamingTransactionProjectionReadModel
} from "#shared/platform-dataset-kernel";
import {
  PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS
} from "#shared/platform-dataset-kernel";
import type {
  PlatformDatasetKernelPrimitivePayload,
  PlatformDatasetKernelPrimitiveRecord,
  PlatformDatasetKernelProjectionLedgerOptions,
  PlatformDatasetKernelProjectionLedgerPayload
} from "./platform_dataset_kernel_projection_model.js";
import {
  PLATFORM_DATASET_KERNEL_PROJECTION_AREA
} from "./platform_dataset_kernel_projection_model.js";
import type { PlatformDatasetKernelStoredRowEvent } from "./platform_dataset_kernel_projection_model.js";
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
  const rowEventOperations = writeProjection.rowEvents.map((rowEvent) =>
    platformDatasetKernelProjectionRowEventWriteOperation(rowEvent, ledgerTransaction, options)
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

export function platformDatasetKernelProjectionRowEventWriteOperation(
  rowEvent: PlatformDatasetKernelStoredRowEvent,
  ledgerTransaction: PlatformPersistenceTransaction<PlatformDatasetKernelProjectionLedgerPayload>,
  options: PlatformDatasetKernelProjectionLedgerOptions
): PlatformPersistenceWriteOperation {
  return {
    kind: "record.upsert",
    record: primitivePersistenceRecord(
      "row_event",
      platformDatasetKernelStoredRowEvent(rowEvent, options),
      rowEvent.recordId ?? rowEvent.eventId,
      ledgerTransaction,
      options
    )
  };
}

export function platformDatasetKernelStreamingProjectionRowEventWriteOperation(
  rowEvent: PlatformDatasetKernelStoredRowEvent,
  context: {
    namespace: string;
    transactionId: string;
    createdAt: string;
    organizationId?: string;
    spaceId?: string;
  },
  options: PlatformDatasetKernelProjectionLedgerOptions
): PlatformPersistenceWriteOperation {
  return {
    kind: "record.upsert",
    record: primitivePersistenceRecord(
      "row_event",
      platformDatasetKernelStoredRowEvent(rowEvent, options),
      rowEvent.recordId ?? rowEvent.eventId,
      context,
      options
    )
  };
}

function platformDatasetKernelStoredRowEvent(
  rowEvent: PlatformDatasetKernelStoredRowEvent,
  options: PlatformDatasetKernelProjectionLedgerOptions
): PlatformDatasetKernelStoredRowEvent {
  if (
    options.dataConnectionRowEventStorage !== "mirror_event_reference"
    || rowEvent.source.provider !== "data_connection_mirror"
  ) {
    return rowEvent;
  }

  // Keep only the compact proof identity (dataset/source, digest, operation,
  // and temporal cursor).  The dedicated Data Connection event journal owns
  // payload, search text, diagnostics, schema evidence, and row lineage.  The
  // reader hydrates those fields under the same tenant scope.
  return {
    kernelVersion: rowEvent.kernelVersion,
    ...(rowEvent.tableId ? { tableId: rowEvent.tableId } : {}),
    ...(rowEvent.recordId ? { recordId: rowEvent.recordId } : {}),
    eventId: rowEvent.eventId,
    rowId: rowEvent.rowId,
    dataset: rowEvent.dataset,
    operation: rowEvent.operation,
    ...(rowEvent.transactionId ? { transactionId: rowEvent.transactionId } : {}),
    ...(rowEvent.sourcePrimaryKey ? { sourcePrimaryKey: rowEvent.sourcePrimaryKey } : {}),
    ...(rowEvent.contentDigest ? { contentDigest: rowEvent.contentDigest } : {}),
    payload: {},
    diagnostics: [],
    committedAt: rowEvent.committedAt,
    ...(rowEvent.ingestedAt ? { ingestedAt: rowEvent.ingestedAt } : {}),
    ...(rowEvent.deletedAt ? { deletedAt: rowEvent.deletedAt } : {}),
    source: rowEvent.source,
    dataConnectionRowEventReference: {
      kind: "platform_dataset_kernel_data_connection_row_event_reference",
      namespace: options.namespace ?? "default",
      eventId: rowEvent.eventId
    }
  };
}

function primitivePersistenceRecord<T extends PlatformDatasetKernelPrimitivePayload>(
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
