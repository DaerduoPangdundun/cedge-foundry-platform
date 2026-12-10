import { isDeepStrictEqual } from "node:util";
import {
  PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS,
  platformDatasetKernelFixedValueDigest,
  platformDatasetKernelRowEventFromProvider,
  type PlatformDatasetKernelRowEvent,
  type PlatformDatasetKernelSchemaGovernance,
  type PlatformDatasetKernelTransaction,
  type PlatformDatasetKernelTransactionProjectionReadModel
} from "#shared/platform-dataset-kernel";

export const compactProjectFileRowEventKind = "platform_dataset_kernel_project_file_row_event_v1";
const provider = "project_resource_files";

export interface CompactProjectFileRowEvent {
  kind: typeof compactProjectFileRowEventKind;
  dataset: PlatformDatasetKernelRowEvent["dataset"];
  source: { provider: typeof provider };
  transactionId: string;
  contentDigest: string;
  committedAt: string;
  fileName: string;
  sizeBytes: number;
  mimeType?: string;
  schemaProofDigest: string;
}

export interface ProjectFileRowEventStorageContext {
  transaction: PlatformDatasetKernelTransaction;
  schema: PlatformDatasetKernelSchemaGovernance;
  schemaProofDigest: string;
}

export function projectFileRowEventStorageContext(
  transaction?: PlatformDatasetKernelTransaction
): ProjectFileRowEventStorageContext | undefined {
  const schema = transaction?.schemaGovernance;
  if (transaction?.source?.provider !== provider || !schema) return undefined;
  return {
    transaction, schema,
    schemaProofDigest: platformDatasetKernelFixedValueDigest("project-file-row-schema", schema)
  };
}

export function projectFileRowEventProjectionContext(
  projection: PlatformDatasetKernelTransactionProjectionReadModel
): ProjectFileRowEventStorageContext | undefined {
  const transaction = projection.transactions[0];
  if (projection.projectionPlan.provider !== provider
    || !isDeepStrictEqual(projection.schemaGovernance, transaction?.schemaGovernance)) return undefined;
  return projectFileRowEventStorageContext(transaction);
}

export function compactProjectFileRowEvent<T extends PlatformDatasetKernelRowEvent>(
  event: T,
  context?: ProjectFileRowEventStorageContext
): T | CompactProjectFileRowEvent {
  if (!context || event.source?.provider !== provider || !event.recordId || !event.transactionId || !event.contentDigest
    || !event.payload || typeof event.payload !== "object" || Array.isArray(event.payload)) return event;
  const { fileName, sizeBytes, mimeType } = event.payload;
  if (typeof fileName !== "string" || typeof sizeBytes !== "number"
    || (mimeType !== undefined && typeof mimeType !== "string")) return event;

  const compact: CompactProjectFileRowEvent = {
    kind: compactProjectFileRowEventKind,
    dataset: event.dataset,
    source: { provider },
    transactionId: event.transactionId,
    contentDigest: event.contentDigest,
    committedAt: event.committedAt,
    fileName,
    sizeBytes,
    ...(Object.hasOwn(event.payload, "mimeType") ? { mimeType } : {}),
    schemaProofDigest: context.schemaProofDigest
  };
  return isDeepStrictEqual(event, restoreCompactProjectFileRowEvent(compact, event.recordId, context)) ? compact : event;
}

export function isCompactProjectFileRowEvent(value: unknown): value is CompactProjectFileRowEvent {
  return typeof value === "object" && value !== null
    && (value as { kind?: unknown }).kind === compactProjectFileRowEventKind;
}

export function restoreCompactProjectFileRowEvent(
  stored: CompactProjectFileRowEvent,
  recordId: string | undefined,
  context?: ProjectFileRowEventStorageContext
): PlatformDatasetKernelRowEvent | undefined {
  if (!context || stored.source?.provider !== provider || stored.schemaProofDigest !== context.schemaProofDigest
    || stored.transactionId !== context.transaction.transactionId
    || !isDeepStrictEqual(stored.dataset, context.transaction.dataset)
    || typeof stored.contentDigest !== "string" || !stored.contentDigest.trim()
    || typeof stored.committedAt !== "string" || !stored.committedAt
    || typeof stored.fileName !== "string" || !stored.fileName.trim()
    || !Number.isSafeInteger(stored.sizeBytes) || stored.sizeBytes < 0
    || (stored.mimeType !== undefined && typeof stored.mimeType !== "string")) return undefined;

  const { dataset, transactionId, contentDigest, committedAt, fileName, sizeBytes, mimeType } = stored;
  const recordPrefix = `${PLATFORM_DATASET_KERNEL_PRIMITIVE_TABLE_IDS.row_event}:${transactionId}:`;
  if (!recordId?.startsWith(recordPrefix)) return undefined;
  const rowId = recordId.slice(recordPrefix.length);
  if (!rowId.trim()) return undefined;
  const event = platformDatasetKernelRowEventFromProvider(provider, {
    eventId: `${transactionId}:${rowId}`,
    rowId, dataset, operation: "upsert", transactionId, sourcePrimaryKey: rowId, contentDigest,
    payload: { fileId: rowId, fileName, sizeBytes, ...(Object.hasOwn(stored, "mimeType") ? { mimeType } : {}) },
    searchText: fileName,
    committedAt,
    diagnostics: context.transaction.operation === "compact" ? ["project-resource-file-compaction"] : [],
    source: { sourceId: rowId, sourceSystem: provider, runId: transactionId },
    schemaGovernance: context.schema
  });
  return recordId === event.recordId ? event : undefined;
}
