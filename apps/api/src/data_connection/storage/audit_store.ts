import {
  persistenceNamespace,
  rethrowConfiguredPersistenceError
} from "../../core/persistence/platform_persistence_helpers.js";
import type {
  DataConnectionMirrorSchemaSnapshotRecord,
  DataConnectionSourceMirrorCheckpointRecord,
  DataConnectionSourceMirrorRecord,
  DataConnectionSyncScheduleRecord
} from "#shared/data-connection";
import type {
  PlatformPersistenceService,
  PlatformPersistenceWriteOperation
} from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type {
  DataConnectionOperationCursor,
  DataConnectionMirrorSchemaReviewCursor,
  DataConnectionMirrorSchemaReviewFilters,
  DataConnectionMirrorSchemaSnapshotCursor,
  DataConnectionMirrorSchemaSnapshotFilters,
  DataConnectionSourceMirrorCheckpointCursor,
  DataConnectionSourceMirrorCheckpointFilters,
  DataConnectionSourceMirrorCursor,
  DataConnectionSourceMirrorFilters,
  DataConnectionSourceMirrorRunCursor,
  DataConnectionSourceMirrorRunFilters,
  DataConnectionSyncRunCursor,
  DataConnectionSyncSnapshotFilters,
  DataConnectionSyncSnapshotCursor,
  DataConnectionSyncScheduleCursor
} from "./data_connection_audit_persistence.js";
import type { DataConnectionProjectScope } from "../scope/project_scope.js";
export const DATA_CONNECTION_AUDIT_AREA = "data-connection";

export class DataConnectionAuditStoreError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

interface DataConnectionAuditPersistenceInput {
  storage?: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
  errorContext: string;
}

export interface WriteDataConnectionAuditBatchInput extends DataConnectionAuditPersistenceInput {
  operations: PlatformPersistenceWriteOperation[];
}

type DataConnectionAuditRecordFilters =
  | DataConnectionProjectScope
  | DataConnectionSyncSnapshotFilters
  | DataConnectionSourceMirrorFilters
  | DataConnectionSourceMirrorRunFilters
  | DataConnectionSourceMirrorCheckpointFilters
  | DataConnectionMirrorSchemaSnapshotFilters
  | DataConnectionMirrorSchemaReviewFilters;

export interface ListPersistedDataConnectionAuditRecordsInput extends DataConnectionAuditPersistenceInput {
  recordType: string;
  limit?: number;
  filters?: DataConnectionAuditRecordFilters;
  maxLimit?: number;
}

export interface ListDataConnectionAuditRecordsInput<T> extends ListPersistedDataConnectionAuditRecordsInput {
  recordId: (record: T) => string;
}

export async function writeDataConnectionAuditBatch({
  storage = {},
  persistence,
  operations,
  errorContext
}: WriteDataConnectionAuditBatchInput): Promise<boolean> {
  const persistenceService = requireDataConnectionAuditPersistence(persistence);
  try {
    await persistenceService.writeBatch(operations);
    return true;
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, errorContext);
    throw error;
  }
}

export async function listDataConnectionAuditRecords<T>({
  recordId,
  ...input
}: ListDataConnectionAuditRecordsInput<T>): Promise<T[]> {
  const records: T[] = [];
  const seen = new Set<string>();
  const addRecord = (record: T) => {
    const id = recordId(record);
    if (seen.has(id)) return;
    seen.add(id);
    records.push(record);
  };

  for (const record of await listPersistedDataConnectionAuditRecords<T>(input)) {
    addRecord(record);
  }
  return records;
}

export async function listPersistedDataConnectionAuditRecords<T>({
  storage = {},
  persistence,
  recordType,
  limit = 30,
  filters = {},
  maxLimit = 500,
  errorContext
}: ListPersistedDataConnectionAuditRecordsInput): Promise<T[]> {
  const persistenceService = requireDataConnectionAuditPersistence(persistence);
  try {
    const dataConnectionAudit = requireDedicatedDataConnectionAuditPersistence(persistenceService);
    const namespace = dataConnectionAuditPersistenceNamespace(storage);
    const bounded = boundedDataConnectionAuditLimit(limit, maxLimit);
    const projectFilters = filters as DataConnectionProjectScope;
    if (recordType === "operation") {
      const operations: unknown[] = [];
      const seenCursors = new Set<string>();
      let cursor: DataConnectionOperationCursor | undefined;
      do {
        const page = await dataConnectionAudit.listOperationsPage(namespace, {
          ...projectFilters,
          limit: Math.min(bounded - operations.length, 500),
          ...(cursor ? { cursor } : {})
        });
        operations.push(...page.operations);
        const nextCursor = page.nextCursor;
        const cursorKey = nextCursor ? `${nextCursor.finishedAt}:${nextCursor.operationId}` : "";
        cursor = nextDataConnectionAuditPaginationCursor(
          nextCursor,
          cursorKey,
          seenCursors,
          operations.length >= bounded,
          recordType
        );
      } while (cursor);
      return operations as T[];
    }
    if (recordType === "sync-run") {
      const runs: unknown[] = [];
      const seenCursors = new Set<string>();
      let cursor: DataConnectionSyncRunCursor | undefined;
      do {
        const page = await dataConnectionAudit.listSyncRunsPage(namespace, {
          ...projectFilters,
          limit: Math.min(bounded - runs.length, 500),
          ...(cursor ? { cursor } : {})
        });
        runs.push(...page.runs);
        const nextCursor = page.nextCursor;
        const cursorKey = nextCursor ? `${nextCursor.startedAt}:${nextCursor.runId}` : "";
        cursor = nextDataConnectionAuditPaginationCursor(
          nextCursor,
          cursorKey,
          seenCursors,
          runs.length >= bounded,
          recordType
        );
      } while (cursor);
      return runs as T[];
    }
    if (recordType === "sync-snapshot") {
      const snapshots: unknown[] = [];
      const seenCursors = new Set<string>();
      let cursor: DataConnectionSyncSnapshotCursor | undefined;
      do {
        const page = await dataConnectionAudit.listSyncSnapshotsPage(namespace, {
          ...(filters as DataConnectionSyncSnapshotFilters),
          limit: Math.min(bounded - snapshots.length, 500),
          ...(cursor ? { cursor } : {})
        });
        snapshots.push(...page.snapshots);
        const nextCursor = page.nextCursor;
        const cursorKey = nextCursor ? `${nextCursor.finishedAt}:${nextCursor.snapshotId}` : "";
        cursor = nextDataConnectionAuditPaginationCursor(
          nextCursor,
          cursorKey,
          seenCursors,
          snapshots.length >= bounded,
          recordType
        );
      } while (cursor);
      return snapshots as T[];
    }
    if (recordType === "sync-schedule") {
      const schedules: DataConnectionSyncScheduleRecord[] = [];
      const seenCursors = new Set<string>();
      let cursor: DataConnectionSyncScheduleCursor | undefined;
      do {
        const page = await dataConnectionAudit.listSyncSchedulesPage(namespace, {
          ...projectFilters,
          limit: Math.min(bounded - schedules.length, 500),
          ...(cursor ? { cursor } : {})
        });
        schedules.push(...page.schedules);
        const nextCursor = page.nextCursor;
        const cursorKey = nextCursor ? `${nextCursor.nextRunAt}:${nextCursor.scheduleId}` : "";
        cursor = nextDataConnectionAuditPaginationCursor(
          nextCursor,
          cursorKey,
          seenCursors,
          schedules.length >= bounded,
          recordType
        );
      } while (cursor);
      return schedules as T[];
    }
    if (recordType === "source-mirror") {
      const mirrors: DataConnectionSourceMirrorRecord[] = [];
      const seenCursors = new Set<string>();
      let cursor: DataConnectionSourceMirrorCursor | undefined;
      do {
        const page = await dataConnectionAudit.listSourceMirrorsPage(namespace, {
          ...(filters as DataConnectionSourceMirrorFilters),
          limit: Math.min(bounded - mirrors.length, 500),
          ...(cursor ? { cursor } : {})
        });
        mirrors.push(...page.mirrors);
        const nextCursor = page.nextCursor;
        const cursorKey = nextCursor ? `${nextCursor.updatedAt}:${nextCursor.mirrorId}` : "";
        cursor = nextDataConnectionAuditPaginationCursor(
          nextCursor,
          cursorKey,
          seenCursors,
          mirrors.length >= bounded,
          recordType
        );
      } while (cursor);
      return mirrors as T[];
    }
    if (recordType === "source-mirror-run") {
      const runs: unknown[] = [];
      const seenCursors = new Set<string>();
      let cursor: DataConnectionSourceMirrorRunCursor | undefined;
      do {
        const page = await dataConnectionAudit.listSourceMirrorRunsPage(namespace, {
          ...(filters as DataConnectionSourceMirrorRunFilters),
          limit: Math.min(bounded - runs.length, 500),
          ...(cursor ? { cursor } : {})
        });
        runs.push(...page.runs);
        const nextCursor = page.nextCursor;
        const cursorKey = nextCursor ? `${nextCursor.startedAt}:${nextCursor.runId}` : "";
        cursor = nextDataConnectionAuditPaginationCursor(
          nextCursor,
          cursorKey,
          seenCursors,
          runs.length >= bounded,
          recordType
        );
      } while (cursor);
      return runs as T[];
    }
    if (recordType === "source-mirror-checkpoint") {
      const checkpoints: DataConnectionSourceMirrorCheckpointRecord[] = [];
      const seenCursors = new Set<string>();
      let cursor: DataConnectionSourceMirrorCheckpointCursor | undefined;
      do {
        const page = await dataConnectionAudit.listSourceMirrorCheckpointsPage(namespace, {
          ...(filters as DataConnectionSourceMirrorCheckpointFilters),
          limit: Math.min(bounded - checkpoints.length, 500),
          ...(cursor ? { cursor } : {})
        });
        checkpoints.push(...page.checkpoints);
        const nextCursor = page.nextCursor;
        const cursorKey = nextCursor ? `${nextCursor.dueAt}:${nextCursor.checkpointId}` : "";
        cursor = nextDataConnectionAuditPaginationCursor(
          nextCursor,
          cursorKey,
          seenCursors,
          checkpoints.length >= bounded,
          recordType
        );
      } while (cursor);
      return checkpoints as T[];
    }
    if (recordType === "mirror-schema-snapshot") {
      const snapshots: DataConnectionMirrorSchemaSnapshotRecord[] = [];
      const seenCursors = new Set<string>();
      let cursor: DataConnectionMirrorSchemaSnapshotCursor | undefined;
      do {
        const page = await dataConnectionAudit.listMirrorSchemaSnapshotsPage(namespace, {
          ...(filters as DataConnectionMirrorSchemaSnapshotFilters),
          limit: Math.min(bounded - snapshots.length, 500),
          ...(cursor ? { cursor } : {})
        });
        snapshots.push(...page.snapshots);
        const nextCursor = page.nextCursor;
        const cursorKey = nextCursor ? `${nextCursor.recordedAt}:${nextCursor.snapshotId}` : "";
        cursor = nextDataConnectionAuditPaginationCursor(
          nextCursor,
          cursorKey,
          seenCursors,
          snapshots.length >= bounded,
          recordType
        );
      } while (cursor);
      return snapshots as T[];
    }
    if (recordType === "mirror-schema-review") {
      const reviews: unknown[] = [];
      const seenCursors = new Set<string>();
      let cursor: DataConnectionMirrorSchemaReviewCursor | undefined;
      do {
        const page = await dataConnectionAudit.listMirrorSchemaReviewsPage(namespace, {
          ...(filters as DataConnectionMirrorSchemaReviewFilters),
          limit: Math.min(bounded - reviews.length, 500),
          ...(cursor ? { cursor } : {})
        });
        reviews.push(...page.reviews);
        const nextCursor = page.nextCursor;
        const cursorKey = nextCursor ? `${nextCursor.requestedAt}:${nextCursor.reviewId}` : "";
        cursor = nextDataConnectionAuditPaginationCursor(
          nextCursor,
          cursorKey,
          seenCursors,
          reviews.length >= bounded,
          recordType
        );
      } while (cursor);
      return reviews as T[];
    }
    throw new DataConnectionAuditStoreError(`Unsupported Data Connection audit record type: ${recordType}`, 500);
  } catch (error) {
    rethrowConfiguredPersistenceError(persistenceService, error, errorContext);
    throw error;
  }
}

function dataConnectionAuditPersistenceNamespace(storage: PlatformStorageOptions = {}): string {
  return persistenceNamespace(storage.namespace);
}

function requireDataConnectionAuditPersistence(
  persistence: PlatformPersistenceService | undefined
): PlatformPersistenceService {
  if (!persistence) {
    throw new DataConnectionAuditStoreError("PostgreSQL persistence is required for Data Connection audit storage", 503);
  }
  return persistence;
}

function requireDedicatedDataConnectionAuditPersistence(
  persistence: PlatformPersistenceService
): NonNullable<PlatformPersistenceService["dataConnectionAudit"]> {
  if (!persistence.dataConnectionAudit) {
    throw new DataConnectionAuditStoreError("PostgreSQL Data Connection audit persistence is required", 503);
  }
  return persistence.dataConnectionAudit;
}

function boundedDataConnectionAuditLimit(limit = 30, maxLimit = 500): number {
  return Math.max(1, Math.min(Number.isFinite(limit) ? Math.floor(limit) : 30, maxLimit));
}

function nextDataConnectionAuditPaginationCursor<T>(
  nextCursor: T | undefined,
  cursorKey: string,
  seenCursors: Set<string>,
  reachedLimit: boolean,
  recordType: string
): T | undefined {
  if (reachedLimit || !nextCursor) return undefined;
  if (!cursorKey || seenCursors.has(cursorKey)) {
    throw new Error(`Data Connection ${recordType} pagination cursor did not advance`);
  }
  seenCursors.add(cursorKey);
  return nextCursor;
}
