import type {
  DataConnectionMirroredDatasetRowEventRecord,
  DataConnectionMirroredDatasetRowRecord,
  DataConnectionSourceMirrorRunRecord
} from "./data_connection.js";
import {
  platformDatasetKernelWriteProjectionFromDataConnectionMirror
} from "./platform_dataset_kernel_data_connection.js";
import type {
  PlatformDatasetKernelTransactionProjectionReadModel
} from "./platform_dataset_kernel_transaction_plan.js";
import type { PlatformMirrorKernelProvider } from "./platform_mirror_kernel_core.js";

export interface PlatformMirrorKernelDatasetTransactionProjection {
  kind: "platform_mirror_kernel_dataset_transaction_projection";
  mirrorProvider: PlatformMirrorKernelProvider;
  datasetProvider: "data_connection_mirror";
  generatedAt: string;
  projection: PlatformDatasetKernelTransactionProjectionReadModel;
}

export function platformMirrorKernelDatasetTransactionProjectionFromDataConnectionMirror(
  events: DataConnectionMirroredDatasetRowEventRecord[],
  rows: DataConnectionMirroredDatasetRowRecord[],
  options: { generatedAt: string; mirrorRun?: DataConnectionSourceMirrorRunRecord; transactionId?: string }
): PlatformMirrorKernelDatasetTransactionProjection | undefined {
  const projectionEvents = platformMirrorKernelDatasetProjectionRowEvents(events);
  const projectionRows = platformMirrorKernelDatasetProjectionRows(rows);
  const projection = platformDatasetKernelWriteProjectionFromDataConnectionMirror(projectionEvents, projectionRows, options);
  if (!projection) return undefined;
  return {
    kind: "platform_mirror_kernel_dataset_transaction_projection",
    mirrorProvider: "data_connection_source_mirror",
    datasetProvider: "data_connection_mirror",
    generatedAt: options.generatedAt,
    projection
  };
}

function platformMirrorKernelDatasetProjectionRowEvents(
  events: DataConnectionMirroredDatasetRowEventRecord[]
): DataConnectionMirroredDatasetRowEventRecord[] {
  const byRowKey = new Map<string, DataConnectionMirroredDatasetRowEventRecord>();
  for (const event of events) {
    const normalized = platformMirrorKernelDatasetProjectionRowEvent(event);
    const key = platformMirrorKernelDatasetProjectionEventKey(normalized);
    const existing = byRowKey.get(key);
    if (!existing || existing.committedAt.localeCompare(normalized.committedAt) <= 0) {
      byRowKey.set(key, normalized);
    }
  }
  return Array.from(byRowKey.values())
    .sort((left, right) => left.committedAt.localeCompare(right.committedAt) || left.eventId.localeCompare(right.eventId));
}

function platformMirrorKernelDatasetProjectionRowEvent(
  event: DataConnectionMirroredDatasetRowEventRecord
): DataConnectionMirroredDatasetRowEventRecord {
  const schemaDigest = event.provenance.schemaGovernance?.schemaDigest ?? event.schemaDigest;
  return {
    ...event,
    ...(schemaDigest ? { schemaDigest } : {}),
    ...(event.operation === "delete" && !event.deletedAt ? { deletedAt: event.committedAt } : {})
  };
}

function platformMirrorKernelDatasetProjectionRows(
  rows: DataConnectionMirroredDatasetRowRecord[]
): DataConnectionMirroredDatasetRowRecord[] {
  return rows.map((row) => ({
    ...row,
    ...(platformMirrorKernelDatasetProjectionSchemaDigest(row) ? {
      schemaDigest: platformMirrorKernelDatasetProjectionSchemaDigest(row)
    } : {})
  }));
}

function platformMirrorKernelDatasetProjectionSchemaDigest(
  row: DataConnectionMirroredDatasetRowRecord
): string | undefined {
  return row.provenance.schemaGovernance?.schemaDigest ?? row.schemaDigest;
}

function platformMirrorKernelDatasetProjectionEventKey(
  event: DataConnectionMirroredDatasetRowEventRecord
): string {
  return [
    event.targetDatasetId ?? event.mirrorId,
    event.rowId,
    event.sourcePrimaryKey
  ].join(":");
}
