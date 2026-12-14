import type {
  DataConnectionMirrorSchemaReviewRecord,
  DataConnectionMirrorSchemaSnapshotRecord,
  DataConnectionMirrorSchemaSnapshotsResponse,
  DataConnectionSourceMirrorCheckpointRecord,
  DataConnectionSourceMirrorCheckpointsResponse,
  DataConnectionSourceMirrorGovernanceResponse,
  DataConnectionSourceMirrorGovernanceSummary,
  DataConnectionSourceMirrorHealthResponse,
  DataConnectionSourceMirrorHealthSummary,
  DataConnectionSourceMirrorHealthStatus,
  DataConnectionSourceMirrorRecord,
  DataConnectionSourceMirrorRunRecord,
  DataConnectionSourceMirrorRunResponse,
  DataConnectionSourceMirrorRunsResponse,
  DataConnectionSourceMirrorsResponse
} from "#shared/data-connection";
import {
  platformDatasetKernelReadModelFromDataConnectionMirrorGovernance
} from "#shared/platform-dataset-kernel";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import { PlatformPersistenceConflictError } from "../../core/persistence/platform_persistence_helpers.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type {
  DataConnectionMirrorSchemaSnapshotFilters,
  DataConnectionMirrorSchemaReviewFilters,
  DataConnectionSourceMirrorCheckpointFilters,
  DataConnectionSourceMirrorCheckpointCursorResolution,
  DataConnectionSourceMirrorCheckpointCursorResolutionOptions,
  DataConnectionMirrorSchemaSnapshotPage,
  DataConnectionMirrorSchemaSnapshotPageOptions,
  DataConnectionSourceMirrorPage,
  DataConnectionSourceMirrorPageOptions,
  DataConnectionSourceMirrorCheckpointPage,
  DataConnectionSourceMirrorCheckpointPageOptions,
  DataConnectionSourceMirrorFilters,
  DataConnectionSourceMirrorGovernanceFilters,
  DataConnectionSourceMirrorHealthFilters,
  DataConnectionSourceMirrorRunFilters,
  DataConnectionSourceMirrorRunPage,
  DataConnectionSourceMirrorRunPageOptions,
  DataConnectionSourceMirrorRunSummary
} from "./data_connection_audit_persistence.js";
import type { DataConnectionProjectScope } from "../scope/project_scope.js";
import {
  DATA_CONNECTION_AUDIT_AREA,
  DataConnectionAuditStoreError,
  listDataConnectionAuditRecords,
  writeDataConnectionAuditBatch
} from "./audit_store.js";
import { dataConnectionMirrorSchemaReviewFromRun } from "./mirror_schema_review_store.js";

const DATA_CONNECTION_SOURCE_MIRROR_RECORD_TYPE = "source-mirror";
const DATA_CONNECTION_MIRROR_SCHEMA_SNAPSHOT_RECORD_TYPE = "mirror-schema-snapshot";
const MAX_CHECKPOINT_TRANSITION_ATTEMPTS = 8;

export interface DataConnectionSourceMirrorStore {
  writeRun(
    run: DataConnectionSourceMirrorRunRecord,
    scope?: DataConnectionProjectScope
  ): Promise<DataConnectionSourceMirrorRunResponse>;
  writeCheckpoint(
    checkpoint: DataConnectionSourceMirrorCheckpointRecord,
    scope?: DataConnectionProjectScope
  ): Promise<DataConnectionSourceMirrorCheckpointRecord>;
  transitionCheckpoint(
    checkpointId: string,
    scope: DataConnectionProjectScope,
    transition: (current: DataConnectionSourceMirrorCheckpointRecord) => DataConnectionSourceMirrorCheckpointRecord | undefined
  ): Promise<DataConnectionSourceMirrorCheckpointRecord | undefined>;
  listMirrors(limit?: number, filters?: DataConnectionSourceMirrorFilters): Promise<DataConnectionSourceMirrorRecord[]>;
  listMirrorsPage(options?: DataConnectionSourceMirrorPageOptions): Promise<DataConnectionSourceMirrorPage>;
  health(filters?: DataConnectionSourceMirrorHealthFilters): Promise<DataConnectionSourceMirrorHealthResponse>;
  governance(filters?: DataConnectionSourceMirrorGovernanceFilters): Promise<DataConnectionSourceMirrorGovernanceResponse>;
  listRunsPage(options?: DataConnectionSourceMirrorRunPageOptions): Promise<DataConnectionSourceMirrorRunPage>;
  summarizeRuns(filters?: DataConnectionSourceMirrorRunFilters): Promise<DataConnectionSourceMirrorRunSummary>;
  getCheckpoint(
    checkpointId: string,
    filters?: DataConnectionSourceMirrorCheckpointFilters
  ): Promise<DataConnectionSourceMirrorCheckpointRecord | undefined>;
  listCheckpointsPage(
    options?: DataConnectionSourceMirrorCheckpointPageOptions
  ): Promise<DataConnectionSourceMirrorCheckpointPage>;
  resolveCheckpointCursor(
    options: DataConnectionSourceMirrorCheckpointCursorResolutionOptions
  ): Promise<DataConnectionSourceMirrorCheckpointCursorResolution>;
  listSchemaSnapshots(
    limit?: number,
    filters?: DataConnectionMirrorSchemaSnapshotFilters
  ): Promise<DataConnectionMirrorSchemaSnapshotRecord[]>;
  listSchemaSnapshotsPage(
    options?: DataConnectionMirrorSchemaSnapshotPageOptions
  ): Promise<DataConnectionMirrorSchemaSnapshotPage>;
}

export interface DataConnectionSourceMirrorStoreOptions {
  storage?: PlatformStorageOptions;
  persistence?: PlatformPersistenceService;
}

export function createDataConnectionSourceMirrorStore(
  options: DataConnectionSourceMirrorStoreOptions
): DataConnectionSourceMirrorStore {
  const storage = options.storage ?? {};
  return {
    writeRun: (run, scope = {}) => writeDataConnectionSourceMirrorRun(run, scope, storage, options.persistence),
    writeCheckpoint: (checkpoint, scope = {}) =>
      writeDataConnectionSourceMirrorCheckpoint(checkpoint, scope, storage, options.persistence),
    async transitionCheckpoint(checkpointId, scope, transition) {
      for (let attempt = 1; ; attempt += 1) {
        const current = await getStoredDataConnectionSourceMirrorCheckpoint(storage, options.persistence, checkpointId, scope);
        if (!current) return undefined;
        const next = transition(current);
        if (!next) return undefined;
        try {
          return await writeDataConnectionSourceMirrorCheckpoint(next, scope, storage, options.persistence, current);
        } catch (error) {
          if (!(error instanceof PlatformPersistenceConflictError) || attempt >= MAX_CHECKPOINT_TRANSITION_ATTEMPTS) throw error;
        }
      }
    },
    listMirrors: (limit = 30, filters = {}) =>
      listStoredDataConnectionSourceMirrors(storage, options.persistence, limit, filters),
    listMirrorsPage: (pageOptions = {}) =>
      listStoredDataConnectionSourceMirrorsPage(storage, options.persistence, pageOptions),
    health: (filters = {}) =>
      dataConnectionSourceMirrorHealth(storage, options.persistence, filters),
    governance: (filters = {}) =>
      dataConnectionSourceMirrorGovernance(storage, options.persistence, filters),
    listRunsPage: (pageOptions = {}) =>
      listStoredDataConnectionSourceMirrorRunsPage(storage, options.persistence, pageOptions),
    summarizeRuns: (filters = {}) =>
      summarizeStoredDataConnectionSourceMirrorRuns(storage, options.persistence, filters),
    getCheckpoint: (checkpointId, filters = {}) =>
      getStoredDataConnectionSourceMirrorCheckpoint(storage, options.persistence, checkpointId, filters),
    listCheckpointsPage: (pageOptions = {}) =>
      listStoredDataConnectionSourceMirrorCheckpointsPage(storage, options.persistence, pageOptions),
    resolveCheckpointCursor: (resolutionOptions) =>
      resolveStoredDataConnectionSourceMirrorCheckpointCursor(storage, options.persistence, resolutionOptions),
    listSchemaSnapshots: (limit = 30, filters = {}) =>
      listStoredDataConnectionMirrorSchemaSnapshots(storage, options.persistence, limit, filters),
    listSchemaSnapshotsPage: (pageOptions = {}) =>
      listStoredDataConnectionMirrorSchemaSnapshotsPage(storage, options.persistence, pageOptions)
  };
}

export async function resolveStoredDataConnectionSourceMirrorCheckpointCursor(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  options: DataConnectionSourceMirrorCheckpointCursorResolutionOptions
): Promise<DataConnectionSourceMirrorCheckpointCursorResolution> {
  const namespace = storage.namespace?.trim() || "default";
  const audit = requiredSourceMirrorCheckpointAuditPersistence(persistence);
  return audit.resolveSourceMirrorCheckpointCursor(namespace, options);
}

export async function writeDataConnectionSourceMirrorRun(
  run: DataConnectionSourceMirrorRunRecord,
  scope: DataConnectionProjectScope,
  storage: PlatformStorageOptions,
  persistence?: PlatformPersistenceService
): Promise<DataConnectionSourceMirrorRunResponse> {
  const mirror = dataConnectionSourceMirrorFromRun(run);
  const checkpoint = dataConnectionSourceMirrorCheckpointFromRun(run);
  const schemaSnapshot = dataConnectionMirrorSchemaSnapshotFromRun(run);
  const review = dataConnectionMirrorSchemaReviewFromRun(run);
  const namespace = storage.namespace?.trim() || "default";
  const tenant = {
    ...(scope.organizationId ? { organizationId: scope.organizationId } : {}),
    ...(scope.spaceId ? { spaceId: scope.spaceId } : {})
  };
  await writeDataConnectionAuditBatch({
    storage,
    persistence,
    errorContext: "Persist Data Connection source mirror run",
    operations: [
      {
        kind: "data-connection.source-mirror.upsert",
        namespace,
        ...tenant,
        mirror
      },
      {
        kind: "data-connection.source-mirror-run.upsert",
        namespace,
        ...tenant,
        run
      },
      {
        kind: "data-connection.source-mirror-checkpoint.upsert",
        namespace,
        ...tenant,
        checkpoint,
        fromRun: true
      },
      ...(schemaSnapshot ? [{
        kind: "data-connection.mirror-schema-snapshot.upsert" as const,
        namespace,
        ...tenant,
        snapshot: schemaSnapshot
      }] : []),
      ...(review ? [{
        kind: "data-connection.mirror-schema-review.upsert" as const,
        namespace,
        ...tenant,
        review
      }] : []),
      {
        kind: "event.append",
        event: {
          namespace,
          ...tenant,
          area: DATA_CONNECTION_AUDIT_AREA,
          eventType: "data_connection.source_mirror_run.recorded",
          recordId: run.runId,
          payload: {
            runId: run.runId,
            mirrorId: run.mirrorId,
            projectId: run.projectId,
            resourceId: run.resourceId,
            resourceType: run.resourceType,
            sourceId: run.sourceId,
            sourceInstanceId: run.sourceInstanceId,
            status: run.status,
            mode: run.mode,
            targetDatasetId: run.targetDatasetId,
            targetObjectTypeId: run.targetObjectTypeId,
            checkpointBefore: run.checkpointBefore,
            checkpointAfter: run.checkpointAfter,
            watermark: run.watermark,
            schemaVersion: run.schemaVersion,
            schemaDigest: run.schemaDigest,
            schemaGovernance: run.provenance.schemaGovernance,
            rowsMirrored: run.rowsMirrored,
            bytesMirrored: run.bytesMirrored,
            changesInserted: run.changesInserted,
            changesUpdated: run.changesUpdated,
            changesDeleted: run.changesDeleted,
            errorCode: run.errorCode,
            startedAt: run.startedAt,
            finishedAt: run.finishedAt
          }
        }
      }
    ]
  });
  return {
    ok: run.status !== "failed" && run.status !== "canceled",
    kind: "data_connection_source_mirror_run",
    generatedAt: new Date().toISOString(),
    run,
    mirror,
    checkpoint
  };
}

export async function listStoredDataConnectionSourceMirrors(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  limit: number,
  filters: DataConnectionSourceMirrorFilters
): Promise<DataConnectionSourceMirrorRecord[]> {
  const page = await listStoredDataConnectionSourceMirrorsPage(storage, persistence, {
    ...filters,
    limit
  });
  return page.mirrors;
}

export async function listStoredDataConnectionSourceMirrorsPage(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  options: DataConnectionSourceMirrorPageOptions
): Promise<DataConnectionSourceMirrorPage> {
  const namespace = storage.namespace?.trim() || "default";
  if (persistence?.dataConnectionAudit?.listSourceMirrorsPage) {
    return persistence.dataConnectionAudit.listSourceMirrorsPage(namespace, options);
  }
  const limit = options.limit ?? 30;
  const { cursor: _cursor, limit: _limit, ...filters } = options;
  const mirrors = await listDataConnectionAuditRecords<DataConnectionSourceMirrorRecord>({
    storage,
    persistence,
    recordType: DATA_CONNECTION_SOURCE_MIRROR_RECORD_TYPE,
    limit,
    filters,
    recordId: (mirror) => mirror.mirrorId,
    errorContext: "List Data Connection source mirrors"
  });
  return { mirrors };
}

export async function listStoredDataConnectionSourceMirrorRunsPage(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  options: DataConnectionSourceMirrorRunPageOptions
): Promise<DataConnectionSourceMirrorRunPage> {
  const namespace = storage.namespace?.trim() || "default";
  const audit = requiredSourceMirrorRunAuditPersistence(persistence);
  return audit.listSourceMirrorRunsPage(namespace, options);
}

export async function summarizeStoredDataConnectionSourceMirrorRuns(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  filters: DataConnectionSourceMirrorRunFilters
): Promise<DataConnectionSourceMirrorRunSummary> {
  const namespace = storage.namespace?.trim() || "default";
  const audit = requiredSourceMirrorRunAuditPersistence(persistence);
  return audit.summarizeSourceMirrorRuns(namespace, filters);
}

function requiredSourceMirrorRunAuditPersistence(
  persistence: PlatformPersistenceService | undefined
): NonNullable<PlatformPersistenceService["dataConnectionAudit"]> {
  const audit = persistence?.dataConnectionAudit;
  if (!audit) {
    throw new DataConnectionAuditStoreError(
      "PostgreSQL Data Connection audit persistence is required for source mirror run reads",
      503
    );
  }
  return audit;
}

export async function dataConnectionSourceMirrorHealth(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  filters: DataConnectionSourceMirrorHealthFilters
): Promise<DataConnectionSourceMirrorHealthResponse> {
  requireSourceMirrorSummaryScope(filters, "health");
  const staleAfterSeconds = normalizedStaleAfterSeconds(filters.staleAfterSeconds);
  const normalizedFilters = { ...filters, staleAfterSeconds };
  return dataConnectionSourceMirrorHealthResponse(
    await dataConnectionSourceMirrorHealthSummaryForStore(storage, persistence, normalizedFilters),
    staleAfterSeconds
  );
}

export async function dataConnectionSourceMirrorGovernance(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  filters: DataConnectionSourceMirrorGovernanceFilters
): Promise<DataConnectionSourceMirrorGovernanceResponse> {
  requireSourceMirrorSummaryScope(filters, "governance");
  const namespace = storage.namespace?.trim() || "default";
  const staleAfterSeconds = normalizedStaleAfterSeconds(filters.staleAfterSeconds);
  const normalizedFilters = { ...filters, staleAfterSeconds };
  const audit = persistence?.dataConnectionAudit;
  if (!audit || typeof audit.summarizeSourceMirrorGovernance !== "function") {
    throw new DataConnectionAuditStoreError("Data Connection source mirror governance aggregate is unavailable", 503);
  }
  return dataConnectionSourceMirrorGovernanceResponse(
    await audit.summarizeSourceMirrorGovernance(namespace, normalizedFilters),
    staleAfterSeconds
  );
}

async function dataConnectionSourceMirrorHealthSummaryForStore(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  filters: DataConnectionSourceMirrorHealthFilters
): Promise<DataConnectionSourceMirrorHealthSummary> {
  const namespace = storage.namespace?.trim() || "default";
  const audit = persistence?.dataConnectionAudit;
  if (!audit || typeof audit.summarizeSourceMirrorHealth !== "function") {
    throw new DataConnectionAuditStoreError("Data Connection source mirror health aggregate is unavailable", 503);
  }
  return audit.summarizeSourceMirrorHealth(namespace, filters);
}

export async function getStoredDataConnectionSourceMirrorCheckpoint(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  checkpointId: string,
  filters: DataConnectionSourceMirrorCheckpointFilters
): Promise<DataConnectionSourceMirrorCheckpointRecord | undefined> {
  const namespace = storage.namespace?.trim() || "default";
  const audit = requiredSourceMirrorCheckpointAuditPersistence(persistence);
  return (await audit.getSourceMirrorCheckpoint(namespace, checkpointId, filters)) ?? undefined;
}

export async function listStoredDataConnectionSourceMirrorCheckpointsPage(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  options: DataConnectionSourceMirrorCheckpointPageOptions
): Promise<DataConnectionSourceMirrorCheckpointPage> {
  const namespace = storage.namespace?.trim() || "default";
  const audit = requiredSourceMirrorCheckpointAuditPersistence(persistence);
  return audit.listSourceMirrorCheckpointsPage(namespace, options);
}

function requiredSourceMirrorCheckpointAuditPersistence(
  persistence: PlatformPersistenceService | undefined
): NonNullable<PlatformPersistenceService["dataConnectionAudit"]> {
  const audit = persistence?.dataConnectionAudit;
  if (!audit) {
    throw new DataConnectionAuditStoreError(
      "PostgreSQL Data Connection audit persistence is required for source mirror checkpoint reads",
      503
    );
  }
  return audit;
}

export async function listStoredDataConnectionMirrorSchemaSnapshots(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  limit: number,
  filters: DataConnectionMirrorSchemaSnapshotFilters
): Promise<DataConnectionMirrorSchemaSnapshotRecord[]> {
  const page = await listStoredDataConnectionMirrorSchemaSnapshotsPage(storage, persistence, {
    ...filters,
    limit
  });
  return page.snapshots;
}

export async function listStoredDataConnectionMirrorSchemaSnapshotsPage(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  options: DataConnectionMirrorSchemaSnapshotPageOptions
): Promise<DataConnectionMirrorSchemaSnapshotPage> {
  const namespace = storage.namespace?.trim() || "default";
  if (persistence?.dataConnectionAudit?.listMirrorSchemaSnapshotsPage) {
    return persistence.dataConnectionAudit.listMirrorSchemaSnapshotsPage(namespace, options);
  }
  return { snapshots: [] };
}

export async function writeDataConnectionSourceMirrorCheckpoint(
  checkpoint: DataConnectionSourceMirrorCheckpointRecord,
  scope: DataConnectionProjectScope,
  storage: PlatformStorageOptions,
  persistence?: PlatformPersistenceService,
  expectedCheckpoint?: DataConnectionSourceMirrorCheckpointRecord
): Promise<DataConnectionSourceMirrorCheckpointRecord> {
  const namespace = storage.namespace?.trim() || "default";
  const tenant = {
    ...(scope.organizationId ? { organizationId: scope.organizationId } : {}),
    ...(scope.spaceId ? { spaceId: scope.spaceId } : {})
  };
  await writeDataConnectionAuditBatch({
    storage,
    persistence,
    errorContext: "Persist Data Connection source mirror checkpoint",
    operations: [{
      kind: "data-connection.source-mirror-checkpoint.upsert",
      namespace,
      ...tenant,
      checkpoint,
      ...(expectedCheckpoint ? { expectedCheckpoint } : {})
    }]
  });
  return checkpoint;
}

function committedMirrorPosition(run: DataConnectionSourceMirrorRunRecord) {
  // The history record can contain attempted progress. Only a completed run publishes it.
  const completed = run.status === "completed";
  const checkpoint = (completed ? run.checkpointAfter?.trim() : undefined) || run.checkpointBefore?.trim();
  return {
    ...(checkpoint ? { checkpoint } : {}),
    ...(completed && run.watermark ? { watermark: run.watermark } : {})
  };
}

export function dataConnectionSourceMirrorFromRun(
  run: DataConnectionSourceMirrorRunRecord
): DataConnectionSourceMirrorRecord {
  const successful = run.status === "completed";
  const failed = run.status === "failed";
  return {
    mirrorId: run.mirrorId,
    ...(run.projectId ? { projectId: run.projectId } : {}),
    ...(run.resourceId ? { resourceId: run.resourceId } : {}),
    ...(run.resourceType ? { resourceType: run.resourceType } : {}),
    sourceId: run.sourceId,
    sourceName: run.sourceName,
    ...(run.sourceInstanceId ? { sourceInstanceId: run.sourceInstanceId } : {}),
    mode: run.mode,
    status: mirrorStatusFromRunStatus(run.status),
    ...(run.targetDatasetId ? { targetDatasetId: run.targetDatasetId } : {}),
    ...(run.targetObjectTypeId ? { targetObjectTypeId: run.targetObjectTypeId } : {}),
    ...committedMirrorPosition(run),
    ...(run.schemaVersion ? { schemaVersion: run.schemaVersion } : {}),
    ...(run.schemaDigest ? { schemaDigest: run.schemaDigest } : {}),
    lastRunId: run.runId,
    ...(successful ? { lastSuccessfulRunId: run.runId } : {}),
    ...(successful && run.finishedAt ? { lastSuccessfulRunAt: run.finishedAt } : {}),
    ...(failed ? { lastFailedRunId: run.runId } : {}),
    ...(failed && run.finishedAt ? { lastFailedRunAt: run.finishedAt } : {}),
    ...(failed && (run.errorMessage ?? run.errorCode) ? { lastError: run.errorMessage ?? run.errorCode } : {}),
    ...(run.rowsMirrored !== undefined ? { rowsMirrored: run.rowsMirrored } : {}),
    ...(run.bytesMirrored !== undefined ? { bytesMirrored: run.bytesMirrored } : {}),
    createdAt: run.startedAt,
    updatedAt: run.finishedAt ?? run.startedAt,
    ...(run.security ? { security: run.security } : {}),
    diagnostics: run.diagnostics,
    provenance: run.provenance
  };
}

export function dataConnectionSourceMirrorCheckpointFromRun(
  run: DataConnectionSourceMirrorRunRecord
): DataConnectionSourceMirrorCheckpointRecord {
  const successful = run.status === "completed";
  const failed = run.status === "failed";
  const position = committedMirrorPosition(run);
  return {
    checkpointId: `source-mirror-checkpoint:${run.mirrorId}`,
    mirrorId: run.mirrorId,
    ...(run.projectId ? { projectId: run.projectId } : {}),
    ...(run.resourceId ? { resourceId: run.resourceId } : {}),
    ...(run.resourceType ? { resourceType: run.resourceType } : {}),
    sourceId: run.sourceId,
    sourceName: run.sourceName,
    ...(run.sourceInstanceId ? { sourceInstanceId: run.sourceInstanceId } : {}),
    mode: run.mode,
    status: checkpointStatusFromRunStatus(run.status),
    ...(run.targetDatasetId ? { targetDatasetId: run.targetDatasetId } : {}),
    ...(run.targetObjectTypeId ? { targetObjectTypeId: run.targetObjectTypeId } : {}),
    ...position,
    ...(failed && position.checkpoint ? { replayFromCheckpoint: position.checkpoint } : {}),
    ...(failed && (run.errorMessage ?? run.errorCode) ? { replayReason: run.errorMessage ?? run.errorCode } : {}),
    ...(run.schemaVersion ? { schemaVersion: run.schemaVersion } : {}),
    ...(run.schemaDigest ? { schemaDigest: run.schemaDigest } : {}),
    lastRunId: run.runId,
    ...(successful ? { lastSuccessfulRunId: run.runId } : {}),
    ...(successful && run.finishedAt ? { lastSuccessfulRunAt: run.finishedAt } : {}),
    ...(failed ? { lastFailedRunId: run.runId } : {}),
    ...(failed && run.finishedAt ? { lastFailedRunAt: run.finishedAt } : {}),
    ...(run.rowsMirrored !== undefined ? { rowsMirrored: run.rowsMirrored } : {}),
    ...(run.bytesMirrored !== undefined ? { bytesMirrored: run.bytesMirrored } : {}),
    createdAt: run.startedAt,
    updatedAt: run.finishedAt ?? run.startedAt,
    ...(run.security ? { security: run.security } : {}),
    diagnostics: run.diagnostics,
    provenance: {
      provider: "source_mirror_checkpoint",
      sourceSystem: run.provenance.sourceSystem,
      ...(run.provenance.registryVersion ? { registryVersion: run.provenance.registryVersion } : {}),
      ...(run.provenance.schemaGovernance ? { schemaGovernance: run.provenance.schemaGovernance } : {})
    }
  };
}

export function dataConnectionMirrorSchemaSnapshotFromRun(
  run: DataConnectionSourceMirrorRunRecord
): DataConnectionMirrorSchemaSnapshotRecord | undefined {
  const governance = run.provenance.schemaGovernance;
  if (!governance) return undefined;
  const change = governance.change ?? {
    status: "unchanged" as const,
    changedAt: run.finishedAt ?? run.startedAt,
    addedFields: [],
    removedFields: [],
    changedFields: []
  };
  const fieldCount = governance.artifacts.reduce((total, artifact) => total + artifact.fieldCount, 0);
  return {
    snapshotId: `mirror-schema-snapshot:${run.runId}`,
    mirrorId: run.mirrorId,
    runId: run.runId,
    ...(run.projectId ? { projectId: run.projectId } : {}),
    ...(run.resourceId ? { resourceId: run.resourceId } : {}),
    ...(run.resourceType ? { resourceType: run.resourceType } : {}),
    sourceId: run.sourceId,
    sourceName: run.sourceName,
    ...(run.sourceInstanceId ? { sourceInstanceId: run.sourceInstanceId } : {}),
    mode: run.mode,
    ...(run.targetDatasetId ? { targetDatasetId: run.targetDatasetId } : {}),
    ...(run.targetObjectTypeId ? { targetObjectTypeId: run.targetObjectTypeId } : {}),
    ...(run.schemaVersion ? { schemaVersion: run.schemaVersion } : {}),
    ...(governance.schemaDigest ?? run.schemaDigest ? { schemaDigest: governance.schemaDigest ?? run.schemaDigest } : {}),
    ...(change.previousSchemaDigest ? { previousSchemaDigest: change.previousSchemaDigest } : {}),
    fieldFingerprint: governance.fieldFingerprint,
    ...(change.previousFieldFingerprint ? { previousFieldFingerprint: change.previousFieldFingerprint } : {}),
    change,
    artifacts: governance.artifacts,
    artifactCount: governance.artifacts.length,
    fieldCount,
    recordedAt: change.changedAt,
    evidence: [...governance.evidence],
    ...(run.security ? { security: run.security } : {}),
    provenance: {
      provider: "source_mirror_schema_snapshot",
      sourceSystem: run.provenance.sourceSystem,
      ...(run.provenance.registryVersion ? { registryVersion: run.provenance.registryVersion } : {})
    }
  };
}

export function dataConnectionSourceMirrorsResponse(
  mirrors: DataConnectionSourceMirrorRecord[],
  page: { limit?: number; nextCursor?: DataConnectionSourceMirrorPage["nextCursor"] } = {}
): DataConnectionSourceMirrorsResponse {
  const latestSuccessfulRunAt = latestTimestamp(mirrors.map((mirror) => mirror.lastSuccessfulRunAt));
  const maxLagSeconds = maxFiniteNumber(mirrors.map((mirror) => mirror.lagSeconds));
  return {
    ok: true,
    kind: "data_connection_source_mirrors",
    generatedAt: new Date().toISOString(),
    items: mirrors,
    page: { limit: page.limit ?? mirrors.length, nextCursor: page.nextCursor ?? null },
    summary: {
        total: mirrors.length,
        healthy: mirrors.filter((mirror) => mirror.status === "healthy").length,
        running: mirrors.filter((mirror) => mirror.status === "running").length,
        lagging: mirrors.filter((mirror) => mirror.status === "lagging").length,
        failed: mirrors.filter((mirror) => mirror.status === "failed").length,
        paused: mirrors.filter((mirror) => mirror.status === "paused").length,
        ...(maxLagSeconds !== undefined ? { maxLagSeconds } : {}),
        ...(latestSuccessfulRunAt ? { latestSuccessfulRunAt } : {})
    }
};
}

export function dataConnectionSourceMirrorCheckpointsResponse(
  checkpoints: DataConnectionSourceMirrorCheckpointRecord[],
  page: { limit?: number; nextCursor?: DataConnectionSourceMirrorCheckpointPage["nextCursor"] } = {}
): DataConnectionSourceMirrorCheckpointsResponse {
  const now = new Date().toISOString();
  const latestSuccessfulRunAt = latestTimestamp(checkpoints.map((checkpoint) => checkpoint.lastSuccessfulRunAt));
  return {
    ok: true,
    kind: "data_connection_source_mirror_checkpoints",
    generatedAt: new Date().toISOString(),
    items: checkpoints,
    page: { limit: page.limit ?? checkpoints.length, nextCursor: page.nextCursor ?? null },
    summary: {
        total: checkpoints.length,
        ready: checkpoints.filter((checkpoint) => checkpoint.status === "ready").length,
        running: checkpoints.filter((checkpoint) => checkpoint.status === "running").length,
        replayRequired: checkpoints.filter((checkpoint) => checkpoint.status === "replay_required").length,
        blocked: checkpoints.filter((checkpoint) => checkpoint.status === "blocked").length,
        paused: checkpoints.filter((checkpoint) => checkpoint.status === "paused").length,
        due: checkpoints.filter((checkpoint) => dataConnectionSourceMirrorCheckpointIsRunnableDue(checkpoint, now)).length,
        ...(latestSuccessfulRunAt ? { latestSuccessfulRunAt } : {})
    }
};
}

export function dataConnectionSourceMirrorHealthResponse(
  summary: DataConnectionSourceMirrorHealthSummary,
  staleAfterSeconds = DEFAULT_SOURCE_MIRROR_STALE_AFTER_SECONDS
): DataConnectionSourceMirrorHealthResponse {
  const health = deriveDataConnectionSourceMirrorHealth(summary);
  return {
    ok: health.status !== "critical",
    kind: "data_connection_source_mirror_health",
    generatedAt: new Date().toISOString(),
    health: {
      status: health.status,
      staleAfterSeconds: normalizedStaleAfterSeconds(staleAfterSeconds),
      reasons: health.reasons
    },
    summary
  };
}

export function dataConnectionSourceMirrorGovernanceResponse(
  summary: DataConnectionSourceMirrorGovernanceSummary,
  staleAfterSeconds = DEFAULT_SOURCE_MIRROR_STALE_AFTER_SECONDS
): DataConnectionSourceMirrorGovernanceResponse {
  const health = deriveDataConnectionSourceMirrorHealth(summary.mirrors);
  const generatedAt = new Date().toISOString();
  const response: Omit<DataConnectionSourceMirrorGovernanceResponse, "kernel"> = {
    ok: health.status !== "critical",
    kind: "data_connection_source_mirror_governance",
    generatedAt,
    health: {
      status: health.status,
      staleAfterSeconds: normalizedStaleAfterSeconds(staleAfterSeconds),
      reasons: health.reasons
    },
    summary
  };
  return {
    ...response,
    kernel: platformDatasetKernelReadModelFromDataConnectionMirrorGovernance(response)
  };
}

export function dataConnectionSourceMirrorHealthSummary(
  mirrors: DataConnectionSourceMirrorRecord[],
  checkpoints: DataConnectionSourceMirrorCheckpointRecord[],
  reviews: DataConnectionMirrorSchemaReviewRecord[],
  options: {
    staleAfterSeconds?: number;
    now?: Date;
  } = {}
): DataConnectionSourceMirrorHealthSummary {
  const staleAfterSeconds = normalizedStaleAfterSeconds(options.staleAfterSeconds);
  const now = options.now ?? new Date();
  const staleCutoffMs = now.getTime() - staleAfterSeconds * 1000;
  const staleMirrors = mirrors.filter((mirror) => mirrorIsStale(mirror, staleCutoffMs));
  const maxLagSeconds = maxFiniteNumber(mirrors.map((mirror) => mirror.lagSeconds));
  const latestSuccessfulRunAt = latestTimestamp(mirrors.map((mirror) => mirror.lastSuccessfulRunAt));
  const latestCheckpointSuccessfulRunAt = latestTimestamp(checkpoints.map((checkpoint) => checkpoint.lastSuccessfulRunAt));
  const latestPendingRequestedAt = latestTimestamp(reviews
    .filter((review) => review.status === "pending")
    .map((review) => review.requestedAt));
  const nowIso = now.toISOString();
  return {
    totalMirrors: mirrors.length,
    healthyMirrors: mirrors.filter((mirror) => mirror.status === "healthy").length,
    runningMirrors: mirrors.filter((mirror) => mirror.status === "running").length,
    laggingMirrors: mirrors.filter((mirror) => mirror.status === "lagging").length,
    failedMirrors: mirrors.filter((mirror) => mirror.status === "failed").length,
    pausedMirrors: mirrors.filter((mirror) => mirror.status === "paused").length,
    staleMirrors: staleMirrors.length,
    ...(maxLagSeconds !== undefined ? { maxLagSeconds } : {}),
    ...(latestSuccessfulRunAt ? { latestSuccessfulRunAt } : {}),
    checkpoints: {
      total: checkpoints.length,
      ready: checkpoints.filter((checkpoint) => checkpoint.status === "ready").length,
      running: checkpoints.filter((checkpoint) => checkpoint.status === "running").length,
      replayRequired: checkpoints.filter((checkpoint) => checkpoint.status === "replay_required").length,
      blocked: checkpoints.filter((checkpoint) => checkpoint.status === "blocked").length,
      paused: checkpoints.filter((checkpoint) => checkpoint.status === "paused").length,
      due: checkpoints.filter((checkpoint) => dataConnectionSourceMirrorCheckpointIsRunnableDue(checkpoint, nowIso)).length,
      retryDue: checkpoints.filter((checkpoint) =>
        checkpoint.status === "replay_required"
        && (!checkpoint.nextRunAt || checkpoint.nextRunAt <= nowIso)
      ).length,
      retryWaiting: checkpoints.filter((checkpoint) =>
        checkpoint.status === "replay_required"
        && !!checkpoint.nextRunAt
        && checkpoint.nextRunAt > nowIso
      ).length,
      circuitOpen: checkpoints.filter((checkpoint) => checkpoint.status === "blocked").length,
      activeLeases: checkpoints.filter((checkpoint) =>
        checkpoint.status === "running"
        && !!checkpoint.leaseExpiresAt
        && checkpoint.leaseExpiresAt > nowIso
      ).length,
      expiredLeases: checkpoints.filter((checkpoint) =>
        checkpoint.status === "running"
        && !!checkpoint.leaseExpiresAt
        && checkpoint.leaseExpiresAt <= nowIso
      ).length,
      maxConsecutiveFailures: maxFiniteNumber(
        checkpoints.map((checkpoint) => checkpoint.consecutiveFailures)
      ) ?? 0,
      ...(latestCheckpointSuccessfulRunAt ? { latestSuccessfulRunAt: latestCheckpointSuccessfulRunAt } : {})
    },
    schemaReviews: {
      pending: reviews.filter((review) => review.status === "pending").length,
      changed: reviews.filter((review) => review.change.status === "changed").length,
      ...(latestPendingRequestedAt ? { latestPendingRequestedAt } : {})
    }
  };
}

function dataConnectionSourceMirrorCheckpointIsRunnableDue(
  checkpoint: DataConnectionSourceMirrorCheckpointRecord,
  now: string
): boolean {
  if (checkpoint.status === "running") {
    return Boolean(checkpoint.leaseExpiresAt && checkpoint.leaseExpiresAt <= now);
  }
  if (checkpoint.status === "replay_required") {
    return !checkpoint.nextRunAt || checkpoint.nextRunAt <= now;
  }
  if (checkpoint.status === "ready") {
    return Boolean(checkpoint.nextRunAt && checkpoint.nextRunAt <= now);
  }
  return false;
}

export function dataConnectionSourceMirrorGovernanceSummary(
  healthSummary: DataConnectionSourceMirrorHealthSummary,
  reviews: DataConnectionMirrorSchemaReviewRecord[],
  snapshots: DataConnectionMirrorSchemaSnapshotRecord[]
): DataConnectionSourceMirrorGovernanceSummary {
  const latestPendingRequestedAt = latestTimestamp(reviews
    .filter((review) => review.status === "pending")
    .map((review) => review.requestedAt));
  const latestDecidedAt = latestTimestamp(reviews.map((review) => review.decidedAt));
  const latestRecordedAt = latestTimestamp(snapshots.map((snapshot) => snapshot.recordedAt));
  return {
    mirrors: healthSummary,
    schemaReviews: {
      total: reviews.length,
      pending: reviews.filter((review) => review.status === "pending").length,
      approved: reviews.filter((review) => review.status === "approved").length,
      rejected: reviews.filter((review) => review.status === "rejected").length,
      superseded: reviews.filter((review) => review.status === "superseded").length,
      changed: reviews.filter((review) => review.change.status === "changed").length,
      ...(latestPendingRequestedAt ? { latestPendingRequestedAt } : {}),
      ...(latestDecidedAt ? { latestDecidedAt } : {})
    },
    schemaSnapshots: {
      total: snapshots.length,
      changed: snapshots.filter((snapshot) => snapshot.change.status === "changed").length,
      unchanged: snapshots.filter((snapshot) => snapshot.change.status === "unchanged").length,
      firstSeen: snapshots.filter((snapshot) => snapshot.change.status === "first_seen").length,
      artifactCount: snapshots.reduce((total, snapshot) => total + snapshot.artifactCount, 0),
      fieldCount: snapshots.reduce((total, snapshot) => total + snapshot.fieldCount, 0),
      ...(latestRecordedAt ? { latestRecordedAt } : {})
    }
  };
}

export function dataConnectionMirrorSchemaSnapshotsResponse(
  snapshots: DataConnectionMirrorSchemaSnapshotRecord[],
  page: { limit?: number; nextCursor?: DataConnectionMirrorSchemaSnapshotPage["nextCursor"] } = {}
): DataConnectionMirrorSchemaSnapshotsResponse {
  return {
    ok: true,
    kind: "data_connection_mirror_schema_snapshots",
    generatedAt: new Date().toISOString(),
    items: snapshots,
    page: { limit: page.limit ?? snapshots.length, nextCursor: page.nextCursor ?? null },
    summary: {
        total: snapshots.length,
        changed: snapshots.filter((snapshot) => snapshot.change.status === "changed").length,
        unchanged: snapshots.filter((snapshot) => snapshot.change.status === "unchanged").length,
        firstSeen: snapshots.filter((snapshot) => snapshot.change.status === "first_seen").length,
        artifactCount: snapshots.reduce((total, snapshot) => total + snapshot.artifactCount, 0),
        fieldCount: snapshots.reduce((total, snapshot) => total + snapshot.fieldCount, 0)
    }
};
}

export function dataConnectionSourceMirrorRunsResponse(
  runs: DataConnectionSourceMirrorRunRecord[],
  page: DataConnectionSourceMirrorRunsResponse["page"] = {
    limit: Math.max(1, runs.length),
    nextCursor: null
  },
  summary: DataConnectionSourceMirrorRunsResponse["summary"] = summarizeSourceMirrorRunRecords(runs)
): DataConnectionSourceMirrorRunsResponse {
  return {
    ok: true,
    kind: "data_connection_source_mirror_runs",
    generatedAt: new Date().toISOString(),
    items: runs,
    page: { limit: page.limit, nextCursor: page.nextCursor ?? null },
    summary
};
}

function summarizeSourceMirrorRunRecords(
  runs: DataConnectionSourceMirrorRunRecord[]
): DataConnectionSourceMirrorRunsResponse["summary"] {
  const latestFinishedAt = latestTimestamp(runs.map((run) => run.finishedAt));
  return {
    total: runs.length,
    running: runs.filter((run) => run.status === "running").length,
    completed: runs.filter((run) => run.status === "completed").length,
    failed: runs.filter((run) => run.status === "failed").length,
    canceled: runs.filter((run) => run.status === "canceled").length,
    rowsMirrored: runs.reduce((total, run) => total + (run.rowsMirrored ?? 0), 0),
    bytesMirrored: runs.reduce((total, run) => total + (run.bytesMirrored ?? 0), 0),
    ...(latestFinishedAt ? { latestFinishedAt } : {})
  };
}

function checkpointStatusFromRunStatus(
  status: DataConnectionSourceMirrorRunRecord["status"]
): DataConnectionSourceMirrorCheckpointRecord["status"] {
  if (status === "queued" || status === "running") return "running";
  if (status === "completed") return "ready";
  if (status === "failed") return "replay_required";
  return "paused";
}

function mirrorStatusFromRunStatus(
  status: DataConnectionSourceMirrorRunRecord["status"]
): DataConnectionSourceMirrorRecord["status"] {
  if (status === "queued" || status === "running") return "running";
  if (status === "completed") return "healthy";
  if (status === "failed") return "failed";
  return "paused";
}

function latestTimestamp(values: Array<string | undefined>): string | undefined {
  return values
    .filter((value): value is string => Boolean(value))
    .sort((left, right) => right.localeCompare(left))[0];
}

function maxFiniteNumber(values: Array<number | undefined>): number | undefined {
  const finite = values.filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  return finite.length ? Math.max(...finite) : undefined;
}

const DEFAULT_SOURCE_MIRROR_STALE_AFTER_SECONDS = 24 * 60 * 60;

function normalizedStaleAfterSeconds(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_SOURCE_MIRROR_STALE_AFTER_SECONDS;
  return Math.max(60, Math.min(Math.floor(value), 90 * 24 * 60 * 60));
}

function mirrorIsStale(mirror: DataConnectionSourceMirrorRecord, staleCutoffMs: number): boolean {
  if (!mirror.lastSuccessfulRunAt) return true;
  const lastSuccessfulAt = Date.parse(mirror.lastSuccessfulRunAt);
  return Number.isNaN(lastSuccessfulAt) || lastSuccessfulAt <= staleCutoffMs;
}

function deriveDataConnectionSourceMirrorHealth(summary: DataConnectionSourceMirrorHealthSummary): {
  status: DataConnectionSourceMirrorHealthStatus;
  reasons: string[];
} {
  const reasons: string[] = [];
  if (summary.failedMirrors) reasons.push("failed_mirrors");
  if (summary.syncSchedules?.blocked) reasons.push("sync_schedule_circuit_open");
  if (summary.checkpoints.circuitOpen) reasons.push("checkpoint_circuit_open");
  if (summary.checkpoints.retryDue) reasons.push("checkpoint_retry_due");
  if (summary.checkpoints.expiredLeases) reasons.push("expired_checkpoint_leases");
  if (reasons.length) return { status: "critical", reasons };
  if (summary.laggingMirrors) reasons.push("lagging_mirrors");
  // A mirror that is only refreshed on demand has no freshness contract to
  // violate.  Keep the stale count in the summary for operator visibility,
  // but do not turn the generic 24-hour age heuristic into an alert unless a
  // schedule-backed freshness contract actually promises a run.
  const hasFreshnessContract = summary.syncSchedules
    ? summary.syncSchedules.active > 0 || summary.syncSchedules.due > 0
    : true;
  if (summary.staleMirrors && hasFreshnessContract) reasons.push("stale_mirrors");
  if (summary.staleMirrors && !hasFreshnessContract) reasons.push("on_demand_mirrors");
  if (summary.checkpoints.retryWaiting) reasons.push("checkpoint_retry_waiting");
  if (summary.checkpoints.due) reasons.push("due_checkpoints");
  if (summary.schemaReviews.pending) reasons.push("pending_schema_reviews");
  if (summary.runningMirrors || summary.checkpoints.running) reasons.push("running_mirrors");
  if (reasons.some((reason) => reason !== "on_demand_mirrors")) return { status: "attention", reasons };
  if (reasons.length) return { status: "healthy", reasons };
  return { status: "healthy", reasons: ["all_mirrors_current"] };
}

function requireSourceMirrorSummaryScope(
  filters: DataConnectionSourceMirrorHealthFilters | DataConnectionSourceMirrorGovernanceFilters,
  summary: "health" | "governance"
): void {
  if (filters.global === true || sourceMirrorSummaryScopeIsBounded(filters)) return;
  throw new Error(`Data Connection source mirror ${summary} summary requires bounded scope or global=true`);
}

function sourceMirrorSummaryScopeIsBounded(filters: DataConnectionSourceMirrorHealthFilters | DataConnectionSourceMirrorGovernanceFilters): boolean {
  return Boolean(
    filters.projectId
      || filters.mirrorId
      || (filters.sourceId && filters.sourceInstanceId)
      || (filters.targetDatasetId && filters.targetObjectTypeId)
      || (filters.targetDatasetId && filters.schemaDigest)
  );
}
