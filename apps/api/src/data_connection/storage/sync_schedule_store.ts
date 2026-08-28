import type { DataConnectionSyncScheduleRecord } from "#shared/data-connection";
import type {
  DataConnectionSyncSchedulePage,
  DataConnectionSyncSchedulePageOptions,
  DataConnectionSyncScheduleHealthSummary,
  DataConnectionSyncScheduleHealthSummaryOptions,
  DataConnectionSyncScheduleSummary,
  DataConnectionSyncScheduleSummaryOptions
} from "./data_connection_audit_persistence.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import {
  DATA_CONNECTION_AUDIT_AREA,
  DataConnectionAuditStoreError,
  writeDataConnectionAuditBatch
} from "./audit_store.js";
import {
  type DataConnectionProjectScope
} from "../scope/project_scope.js";

export interface DataConnectionSyncScheduleStore {
  write(schedule: DataConnectionSyncScheduleRecord, filters?: DataConnectionProjectScope): Promise<void>;
  remove?(schedule: DataConnectionSyncScheduleRecord, filters?: DataConnectionProjectScope): Promise<void>;
  get(scheduleId: string, filters?: DataConnectionProjectScope): Promise<DataConnectionSyncScheduleRecord | undefined>;
  listPage(options?: DataConnectionSyncSchedulePageOptions): Promise<DataConnectionSyncSchedulePage>;
  summarize?(options: DataConnectionSyncScheduleSummaryOptions): Promise<DataConnectionSyncScheduleSummary>;
  summarizeHealth?(options: DataConnectionSyncScheduleHealthSummaryOptions): Promise<DataConnectionSyncScheduleHealthSummary>;
}

export interface DataConnectionSyncScheduleStoreOptions {
  storage?: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
}

export function createDataConnectionSyncScheduleStore(
  options: DataConnectionSyncScheduleStoreOptions
): DataConnectionSyncScheduleStore {
  const storage = options.storage ?? {};
  return {
    write: (schedule, filters = {}) => writeDataConnectionSyncSchedule(schedule, storage, options.persistence, filters),
    remove: (schedule, filters = {}) => removeDataConnectionSyncSchedule(schedule, storage, options.persistence, filters),
    get: (scheduleId, filters = {}) => getStoredDataConnectionSyncSchedule(storage, options.persistence, scheduleId, filters),
    listPage: (pageOptions = {}) => listStoredDataConnectionSyncSchedulesPage(storage, options.persistence, pageOptions),
    summarize: (summaryOptions) => summarizeStoredDataConnectionSyncSchedules(storage, options.persistence, summaryOptions),
    summarizeHealth: (summaryOptions) => summarizeStoredDataConnectionSyncScheduleHealth(storage, options.persistence, summaryOptions)
  };
}

async function removeDataConnectionSyncSchedule(
  schedule: DataConnectionSyncScheduleRecord,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  filters: DataConnectionProjectScope
): Promise<void> {
  const namespace = storage.namespace?.trim() || "default";
  await writeDataConnectionAuditBatch({
    storage,
    persistence,
    errorContext: "Remove Data Connection sync schedule",
    operations: [
      {
        kind: "data-connection.sync-schedule.delete",
        namespace,
        scheduleId: schedule.scheduleId,
        ...tenantFields(filters)
      },
      {
        kind: "event.append",
        event: {
          namespace,
          area: DATA_CONNECTION_AUDIT_AREA,
          eventType: "data_connection.sync_schedule.removed",
          recordId: schedule.scheduleId,
          payload: {
            scheduleId: schedule.scheduleId,
            syncId: schedule.syncId,
            sourceId: schedule.sourceId,
            projectId: schedule.projectId,
            resourceId: schedule.resourceId,
            resourceType: schedule.resourceType,
            removedAt: new Date().toISOString()
          },
          ...tenantFields(filters)
        }
      }
    ]
  });
}

async function writeDataConnectionSyncSchedule(
  schedule: DataConnectionSyncScheduleRecord,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  filters: DataConnectionProjectScope
): Promise<void> {
  const namespace = storage.namespace?.trim() || "default";
  await writeDataConnectionAuditBatch({
    storage,
    persistence,
    errorContext: "Persist Data Connection sync schedule",
    operations: [
      {
        kind: "data-connection.sync-schedule.upsert",
        namespace,
        schedule,
        ...tenantFields(filters)
      },
      {
        kind: "event.append",
        event: {
          namespace,
          area: DATA_CONNECTION_AUDIT_AREA,
          eventType: "data_connection.sync_schedule.upserted",
          recordId: schedule.scheduleId,
          payload: {
            scheduleId: schedule.scheduleId,
            syncId: schedule.syncId,
            sourceId: schedule.sourceId,
            status: schedule.status,
            intervalMs: schedule.intervalMs,
            nextRunAt: schedule.nextRunAt,
            projectId: schedule.projectId,
            resourceId: schedule.resourceId,
            resourceType: schedule.resourceType,
            updatedAt: schedule.updatedAt
          },
          ...tenantFields(filters)
        }
      }
    ]
  });
}

export async function listStoredDataConnectionSyncSchedulesPage(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  options: DataConnectionSyncSchedulePageOptions
): Promise<DataConnectionSyncSchedulePage> {
  const namespace = storage.namespace?.trim() || "default";
  const audit = requiredSyncScheduleAuditPersistence(persistence);
  return audit.listSyncSchedulesPage(namespace, options);
}

export async function summarizeStoredDataConnectionSyncSchedules(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  options: DataConnectionSyncScheduleSummaryOptions
): Promise<DataConnectionSyncScheduleSummary> {
  const namespace = storage.namespace?.trim() || "default";
  const audit = requiredSyncScheduleAuditPersistence(persistence);
  return audit.summarizeSyncSchedules(namespace, options);
}

export async function summarizeStoredDataConnectionSyncScheduleHealth(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  options: DataConnectionSyncScheduleHealthSummaryOptions
): Promise<DataConnectionSyncScheduleHealthSummary> {
  const namespace = storage.namespace?.trim() || "default";
  const audit = requiredSyncScheduleAuditPersistence(persistence);
  return audit.summarizeSyncScheduleHealth(namespace, options);
}

async function getStoredDataConnectionSyncSchedule(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  scheduleId: string,
  filters: DataConnectionProjectScope
): Promise<DataConnectionSyncScheduleRecord | undefined> {
  const namespace = storage.namespace?.trim() || "default";
  const audit = requiredSyncScheduleAuditPersistence(persistence);
  return (await audit.getSyncSchedule(namespace, scheduleId, filters)) ?? undefined;
}

function requiredSyncScheduleAuditPersistence(
  persistence: PlatformPersistenceService | undefined
): NonNullable<PlatformPersistenceService["dataConnectionAudit"]> {
  const audit = persistence?.dataConnectionAudit;
  if (!audit) {
    throw new DataConnectionAuditStoreError(
      "PostgreSQL Data Connection audit persistence is required for sync schedule reads",
      503
    );
  }
  return audit;
}

function tenantFields(
  filters: DataConnectionProjectScope
): { organizationId?: string; spaceId?: string } {
  return {
    ...(filters.organizationId ? { organizationId: filters.organizationId } : {}),
    ...(filters.spaceId ? { spaceId: filters.spaceId } : {})
  };
}
