import { compactProjectFileRowEvent, type ProjectFileRowEventStorageContext } from "./platform_dataset_kernel_project_file_row_event_storage.js";
import type { PlatformDatasetKernelProjectionLedgerOptions, PlatformDatasetKernelProjectionLedgerPayload } from "./platform_dataset_kernel_projection_model.js";
import type { PlatformDatasetKernelStoredRowEvent } from "./platform_dataset_kernel_projection_model.js";
import type { PlatformPersistenceTransaction } from "./platform_persistence_primitives.js";
import type {
  PlatformPersistenceWriteOperation
} from "./platform_persistence_service.js";
import { primitivePersistenceRecord } from "./platform_dataset_kernel_primitive_record.js";

export function platformDatasetKernelProjectionRowEventWriteOperation(
  rowEvent: PlatformDatasetKernelStoredRowEvent,
  ledgerTransaction: PlatformPersistenceTransaction<PlatformDatasetKernelProjectionLedgerPayload>,
  options: PlatformDatasetKernelProjectionLedgerOptions,
  projectFiles?: ProjectFileRowEventStorageContext
): PlatformPersistenceWriteOperation {
  return {
    kind: "record.upsert",
    record: primitivePersistenceRecord(
      "row_event",
      compactProjectFileRowEvent(platformDatasetKernelStoredRowEvent(rowEvent, options), projectFiles),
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
