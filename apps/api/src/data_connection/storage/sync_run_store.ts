import type {
  DataConnectionRegistryResponse,
  DataConnectionSyncRunRecord,
  DataConnectionSyncSnapshot
} from "#shared/data-connection";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformPersistenceWriteOperation } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import { buildDataConnectionSyncSnapshot } from "../sync/lineage.js";
import { dataConnectionRunsRoot } from "./paths.js";
import {
  DATA_CONNECTION_AUDIT_AREA,
  DataConnectionAuditStoreError,
  writeDataConnectionAuditBatch
} from "./audit_store.js";
import type {
  DataConnectionSyncRunPage,
  DataConnectionSyncRunPageOptions,
  DataConnectionSyncSnapshotPage,
  DataConnectionSyncSnapshotPageOptions
} from "./data_connection_audit_persistence.js";
import type { DataConnectionProjectScope } from "../scope/project_scope.js";

export interface DataConnectionSyncRunStore {
  root: string;
  prepareWrite(
    registry: DataConnectionRegistryResponse,
    run: DataConnectionSyncRunRecord,
    scope?: DataConnectionProjectScope
  ): DataConnectionSyncRunPreparedWrite;
  write(
    registry: DataConnectionRegistryResponse,
    run: DataConnectionSyncRunRecord,
    scope?: DataConnectionProjectScope
  ): Promise<DataConnectionSyncSnapshot>;
  listRunsPage(options?: DataConnectionSyncRunPageOptions): Promise<DataConnectionSyncRunPage>;
  listSnapshotsPage(options?: DataConnectionSyncSnapshotPageOptions): Promise<DataConnectionSyncSnapshotPage>;
}

export interface DataConnectionSyncRunPreparedWrite {
  snapshot: DataConnectionSyncSnapshot;
  operations: PlatformPersistenceWriteOperation[];
}

export interface DataConnectionSyncRunStoreOptions {
  appRoot: string;
  storage?: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
}

export function createDataConnectionSyncRunStore(options: DataConnectionSyncRunStoreOptions): DataConnectionSyncRunStore {
  const storage = options.storage ?? {};
  return {
    root: dataConnectionRunsRoot(options.appRoot, storage),
    prepareWrite: (registry, run, scope = {}) => prepareDataConnectionRunWrite(registry, run, scope, storage),
    write: (registry, run, scope = {}) =>
      writeDataConnectionRun(options.appRoot, registry, run, scope, storage, options.persistence),
    listRunsPage: (pageOptions = {}) =>
      listStoredDataConnectionSyncRunsPage(options.appRoot, storage, options.persistence, pageOptions),
    listSnapshotsPage: (pageOptions = {}) =>
      listStoredDataConnectionSyncSnapshotsPage(storage, options.persistence, pageOptions)
  };
}

async function writeDataConnectionRun(
  _appRoot: string,
  registry: DataConnectionRegistryResponse,
  run: DataConnectionSyncRunRecord,
  scope: DataConnectionProjectScope,
  storage: PlatformStorageOptions,
  persistence?: PlatformPersistenceService
): Promise<DataConnectionSyncSnapshot> {
  const prepared = prepareDataConnectionRunWrite(registry, run, scope, storage);
  await writeDataConnectionAuditBatch({
    storage,
    persistence,
    errorContext: "Persist Data Connection sync run",
    operations: prepared.operations
  });
  return prepared.snapshot;
}

function prepareDataConnectionRunWrite(
  registry: DataConnectionRegistryResponse,
  run: DataConnectionSyncRunRecord,
  scope: DataConnectionProjectScope,
  storage: PlatformStorageOptions
): DataConnectionSyncRunPreparedWrite {
  const snapshot = buildDataConnectionSyncSnapshot(registry, run);
  const persistedRun = dataConnectionSyncRunAuditRecord(run);
  const namespace = storage.namespace?.trim() || "default";
  const tenant = {
    ...(scope.organizationId ? { organizationId: scope.organizationId } : {}),
    ...(scope.spaceId ? { spaceId: scope.spaceId } : {})
  };
  const materializationOperations = dataConnectionMaterializationFinalOperations(
    namespace,
    tenant,
    run
  );
  return {
    snapshot,
    operations: [
      {
        kind: "data-connection.sync-run.upsert",
        namespace,
        ...tenant,
        run: persistedRun
      },
      {
        kind: "data-connection.sync-snapshot.upsert",
        namespace,
        ...tenant,
        snapshot
      },
      {
        kind: "event.append",
        event: {
          namespace,
          ...tenant,
          area: DATA_CONNECTION_AUDIT_AREA,
          eventType: "data_connection.sync_run.created",
          recordId: run.runId,
          payload: {
            runId: run.runId,
            snapshotId: snapshot.snapshotId,
            projectId: run.projectId,
            resourceId: run.resourceId,
            resourceType: run.resourceType,
            sourceInstanceId: snapshot.sourceInstanceId,
            syncId: run.syncId,
            sourceId: run.sourceId,
            status: run.status,
            dryRun: run.dryRun,
            rows: run.rows,
            objectRefs: run.objectRefs,
            materializationTarget: run.materializationTarget,
            materializationTargets: run.materializationTargets,
            materializationVersionId: run.materialization?.versionId,
            startedAt: run.startedAt,
            finishedAt: run.finishedAt
          }
        }
      },
      {
        kind: "event.append",
        event: {
          namespace,
          ...tenant,
          area: DATA_CONNECTION_AUDIT_AREA,
          eventType: "data_connection.sync_snapshot.materialized",
          recordId: snapshot.snapshotId,
          payload: {
            snapshotId: snapshot.snapshotId,
            runId: snapshot.runId,
            projectId: snapshot.projectId,
            resourceId: snapshot.resourceId,
            resourceType: snapshot.resourceType,
            syncId: snapshot.syncId,
            sourceId: snapshot.sourceId,
            sourceInstanceId: snapshot.sourceInstanceId,
            status: snapshot.status,
            rows: snapshot.rows,
            objectRefs: snapshot.objectRefs,
            schemaDigest: snapshot.schemaDigest,
            contentDigest: snapshot.contentDigest,
            materializationTarget: snapshot.materializationTarget,
            materializationTargets: snapshot.materializationTargets,
            materializationVersionId: snapshot.materialization?.versionId,
            finishedAt: snapshot.finishedAt
          }
        }
      },
      ...materializationOperations
    ]
  };
}

export function dataConnectionSyncRunAuditRecord(
  run: DataConnectionSyncRunRecord
): DataConnectionSyncRunRecord {
  const { artifacts: _artifacts, ...auditRecord } = run;
  return auditRecord;
}

function dataConnectionMaterializationFinalOperations(
  namespace: string,
  tenant: Pick<DataConnectionProjectScope, "organizationId" | "spaceId">,
  run: DataConnectionSyncRunRecord
): PlatformPersistenceWriteOperation[] {
  const transaction = run.materialization;
  if (!transaction) return [];
  const event = (
    phase: "validated" | "committed" | "aborted" | "dry_run",
    occurredAt: string
  ): PlatformPersistenceWriteOperation => ({
    kind: "event.append",
    event: {
      namespace,
      ...tenant,
      area: DATA_CONNECTION_AUDIT_AREA,
      eventType: `data_connection.materialization.${phase}`,
      recordId: transaction.transactionId,
      payload: {
        transactionId: transaction.transactionId,
        versionId: transaction.versionId,
        phase,
        target: transaction.target,
        targets: transaction.targets,
        runId: run.runId,
        syncId: run.syncId,
        sourceId: run.sourceId,
        projectId: run.projectId,
        resourceId: run.resourceId,
        resourceType: run.resourceType,
        occurredAt,
        diagnostics: transaction.diagnostics
      }
    }
  });
  if (transaction.phase === "committed") {
    return [
      event("validated", transaction.validatedAt ?? run.finishedAt),
      event("committed", transaction.committedAt ?? run.finishedAt)
    ];
  }
  if (transaction.phase === "aborted") {
    return [event("aborted", transaction.abortedAt ?? run.finishedAt)];
  }
  if (transaction.phase === "dry_run") {
    return [event("dry_run", run.finishedAt)];
  }
  return [];
}

export async function listStoredDataConnectionSyncRunsPage(
  _appRoot: string,
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  options: DataConnectionSyncRunPageOptions
): Promise<DataConnectionSyncRunPage> {
  const namespace = storage.namespace?.trim() || "default";
  const audit = persistence?.dataConnectionAudit;
  if (!audit) {
    throw new DataConnectionAuditStoreError(
      "PostgreSQL Data Connection audit persistence is required for sync run paging",
      503
    );
  }
  return audit.listSyncRunsPage(namespace, options);
}

export async function listStoredDataConnectionSyncSnapshotsPage(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  options: DataConnectionSyncSnapshotPageOptions
): Promise<DataConnectionSyncSnapshotPage> {
  const namespace = storage.namespace?.trim() || "default";
  const audit = requiredSyncSnapshotAuditPersistence(persistence);
  return audit.listSyncSnapshotsPage(namespace, options);
}

function requiredSyncSnapshotAuditPersistence(
  persistence: PlatformPersistenceService | undefined
): NonNullable<PlatformPersistenceService["dataConnectionAudit"]> {
  const audit = persistence?.dataConnectionAudit;
  if (!audit) {
    throw new DataConnectionAuditStoreError(
      "PostgreSQL Data Connection audit persistence is required for sync snapshot reads",
      503
    );
  }
  return audit;
}
