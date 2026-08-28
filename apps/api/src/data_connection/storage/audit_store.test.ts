import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionMirrorSchemaReviewRecord,
  DataConnectionMirrorSchemaSnapshotRecord,
  DataConnectionOperationRecord,
  DataConnectionSourceMirrorCheckpointRecord,
  DataConnectionSourceMirrorRecord,
  DataConnectionSyncSnapshot
} from "#shared/data-connection";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import {
  listDataConnectionAuditRecords,
  writeDataConnectionAuditBatch
} from "./audit_store.js";

describe("data connection audit store", () => {
  it("fails closed when audit persistence pagination stalls", async () => {
    const persistence = createMemoryPlatformPersistence();
    const audit = persistence.dataConnectionAudit;
    assert.ok(audit);
    const stalledCursor = {
      finishedAt: "2026-07-22T00:00:00.000Z",
      operationId: "operation-stalled"
    };
    audit.listOperationsPage = async () => ({
      operations: [],
      limit: 2,
      nextCursor: stalledCursor
    });

    await assert.rejects(
      listDataConnectionAuditRecords<DataConnectionOperationRecord>({
        storage: { namespace: "runtime-stalled" },
        persistence,
        recordType: "operation",
        limit: 2,
        recordId: (record) => record.operationId,
        errorContext: "List stalled test audit records"
      }),
      /Data Connection operation pagination cursor did not advance/
    );
  });

  it("requires PostgreSQL persistence for Data Connection audit storage", async () => {
    await assert.rejects(
      () => writeDataConnectionAuditBatch({
        operations: [],
        errorContext: "Persist test audit records"
      }),
      /PostgreSQL persistence is required for Data Connection audit storage/
    );
    await assert.rejects(
      () => listDataConnectionAuditRecords<{ id: string }>({
        recordType: "operation",
        recordId: (record) => record.id,
        errorContext: "List test audit records"
      }),
      /PostgreSQL persistence is required for Data Connection audit storage/
    );
  });

  it("writes and lists audit records through PostgreSQL persistence", async () => {
    const persistence = createMemoryPlatformPersistence();
    await writeDataConnectionAuditBatch({
      storage: { namespace: "runtime-one" },
      persistence,
      errorContext: "Persist test audit records",
      operations: [
        {
          kind: "data-connection.operation.upsert",
          namespace: "runtime-one",
          operation: {
            operationId: "persisted",
            projectId: "project-one",
            operationType: "test_source",
            targetKind: "source",
            targetId: "source-one",
            targetName: "Source one",
            status: "completed",
            detail: "Completed",
            diagnostics: [],
            icon: "database",
            createdAt: "2026-06-03T00:00:00.000Z",
            finishedAt: "2026-06-03T00:00:00.000Z",
            provenance: {
              provider: "data_connection_operation",
              registryVersion: "test",
              configurationMode: "configured_overlay"
            }
          }
        }
      ]
    });

    const records = await listDataConnectionAuditRecords<DataConnectionOperationRecord>({
      storage: { namespace: "runtime-one" },
      persistence,
      recordType: "operation",
      limit: 7,
      filters: { projectId: "project-one" },
      recordId: (record) => record.operationId,
      errorContext: "List test audit records"
    });

    assert.deepEqual(records.map((record) => ({ id: record.operationId, projectId: record.projectId })), [
      { id: "persisted", projectId: "project-one" }
    ]);
  });

  it("lists mirror schema reviews beyond the first persistence page", async () => {
    const firstCursor = {
      requestedAt: "2026-06-24T00:00:01.000Z",
      reviewId: "review-page-one"
    };
    const target = {
      reviewId: "review-page-two",
      mirrorId: "mirror-one",
      runId: "run-one",
      sourceId: "source-one",
      sourceName: "Source one",
      fieldFingerprint: "fingerprint-two",
      change: {
        status: "changed",
        changedAt: "2026-06-24T00:00:00.000Z",
        addedFields: [],
        removedFields: [],
        changedFields: ["status"]
      },
      status: "pending",
      requestedAt: "2026-06-24T00:00:00.000Z",
      evidence: [],
      provenance: {
        provider: "source_mirror_schema_review",
        sourceSystem: "test"
      }
    } as DataConnectionMirrorSchemaReviewRecord;
    const pageCalls: unknown[] = [];
    const persistence = {
      dataConnectionAudit: {
        listMirrorSchemaReviews: async () => {
          throw new Error("fixed-window mirror schema review list should not be used");
        },
        listMirrorSchemaReviewsPage: async (_namespace: string, options = {}) => {
          pageCalls.push(options);
          return pageCalls.length === 1
            ? {
                reviews: [{
                  ...target,
                  reviewId: firstCursor.reviewId,
                  requestedAt: firstCursor.requestedAt
                }],
                nextCursor: firstCursor
              }
            : { reviews: [target] };
        }
      }
    } as unknown as PlatformPersistenceService;

    const records = await listDataConnectionAuditRecords<DataConnectionMirrorSchemaReviewRecord>({
      storage: { namespace: "runtime-one" },
      persistence,
      recordType: "mirror-schema-review",
      limit: 2,
      filters: { projectId: "project-one" },
      recordId: (record) => record.reviewId,
      errorContext: "List test mirror schema reviews"
    });

    assert.deepEqual(records.map((record) => record.reviewId), [firstCursor.reviewId, target.reviewId]);
    assert.deepEqual(pageCalls, [
      { projectId: "project-one", limit: 2 },
      { projectId: "project-one", limit: 1, cursor: firstCursor }
    ]);
  });

  it("lists source mirrors beyond the first persistence page", async () => {
    const firstCursor = {
      updatedAt: "2026-06-24T00:00:01.000Z",
      mirrorId: "mirror-page-one"
    };
    const target = {
      mirrorId: "mirror-page-two",
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "data-connection-source",
      sourceId: "source-one",
      sourceName: "Source one",
      mode: "snapshot",
      status: "healthy",
      targetDatasetId: "dataset-one",
      createdAt: "2026-06-24T00:00:00.000Z",
      updatedAt: "2026-06-24T00:00:00.000Z",
      diagnostics: [],
      provenance: {
        provider: "source_mirror",
        sourceSystem: "test"
      }
    } as DataConnectionSourceMirrorRecord;
    const pageCalls: unknown[] = [];
    const persistence = {
      dataConnectionAudit: {
        listSourceMirrors: async () => {
          throw new Error("fixed-window source mirror list should not be used");
        },
        listSourceMirrorsPage: async (_namespace: string, options = {}) => {
          pageCalls.push(options);
          return pageCalls.length === 1
            ? {
                mirrors: [{
                  ...target,
                  mirrorId: firstCursor.mirrorId,
                  updatedAt: firstCursor.updatedAt
                }],
                nextCursor: firstCursor
              }
            : { mirrors: [target] };
        }
      }
    } as unknown as PlatformPersistenceService;

    const records = await listDataConnectionAuditRecords<DataConnectionSourceMirrorRecord>({
      storage: { namespace: "runtime-one" },
      persistence,
      recordType: "source-mirror",
      limit: 2,
      filters: { projectId: "project-one" },
      recordId: (record) => record.mirrorId,
      errorContext: "List test source mirrors"
    });

    assert.deepEqual(records.map((record) => record.mirrorId), [firstCursor.mirrorId, target.mirrorId]);
    assert.deepEqual(pageCalls, [
      { projectId: "project-one", limit: 2 },
      { projectId: "project-one", limit: 1, cursor: firstCursor }
    ]);
  });

  it("lists sync snapshots beyond the first persistence page", async () => {
    const firstCursor = {
      finishedAt: "2026-06-24T00:00:01.000Z",
      snapshotId: "sync-snapshot-page-one"
    };
    const target = syncSnapshotRecord({
      snapshotId: "sync-snapshot-page-two",
      finishedAt: "2026-06-24T00:00:00.000Z"
    });
    const pageCalls: unknown[] = [];
    const persistence = {
      dataConnectionAudit: {
        listSyncSnapshots: async () => {
          throw new Error("fixed-window sync snapshot list should not be used");
        },
        listSyncSnapshotsPage: async (_namespace: string, options = {}) => {
          pageCalls.push(options);
          return pageCalls.length === 1
            ? {
                total: 2,
                totalMode: "exact" as const,
                snapshots: [syncSnapshotRecord({
                  snapshotId: firstCursor.snapshotId,
                  finishedAt: firstCursor.finishedAt
                })],
                nextCursor: firstCursor
              }
            : { total: 2, totalMode: "exact" as const, snapshots: [target] };
        }
      }
    } as unknown as PlatformPersistenceService;

    const records = await listDataConnectionAuditRecords<DataConnectionSyncSnapshot>({
      storage: { namespace: "runtime-one" },
      persistence,
      recordType: "sync-snapshot",
      limit: 2,
      filters: { projectId: "project-one", sourceId: "source-one" },
      recordId: (record) => record.snapshotId,
      errorContext: "List test sync snapshots"
    });

    assert.deepEqual(records.map((record) => record.snapshotId), [firstCursor.snapshotId, target.snapshotId]);
    assert.deepEqual(pageCalls, [
      { projectId: "project-one", sourceId: "source-one", limit: 2 },
      { projectId: "project-one", sourceId: "source-one", limit: 1, cursor: firstCursor }
    ]);
  });

  it("lists source mirror checkpoints beyond the first persistence page", async () => {
    const firstCursor = {
      dueAt: "2026-06-24T00:00:01.000Z",
      checkpointId: "checkpoint-page-one"
    };
    const target = {
      checkpointId: "checkpoint-page-two",
      mirrorId: "mirror-one",
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "data-connection-source",
      sourceId: "source-one",
      sourceName: "Source one",
      mode: "snapshot",
      status: "ready",
      targetDatasetId: "dataset-one",
      nextRunAt: "2026-06-24T00:00:00.000Z",
      createdAt: "2026-06-24T00:00:00.000Z",
      updatedAt: "2026-06-24T00:00:00.000Z",
      diagnostics: [],
      provenance: {
        provider: "source_mirror_checkpoint",
        sourceSystem: "test"
      }
    } as DataConnectionSourceMirrorCheckpointRecord;
    const pageCalls: unknown[] = [];
    const persistence = {
      dataConnectionAudit: {
        listSourceMirrorCheckpoints: async () => {
          throw new Error("fixed-window source mirror checkpoint list should not be used");
        },
        listSourceMirrorCheckpointsPage: async (_namespace: string, options = {}) => {
          pageCalls.push(options);
          return pageCalls.length === 1
            ? {
                checkpoints: [{
                  ...target,
                  checkpointId: firstCursor.checkpointId,
                  nextRunAt: firstCursor.dueAt,
                  updatedAt: firstCursor.dueAt
                }],
                nextCursor: firstCursor
              }
            : { checkpoints: [target] };
        }
      }
    } as unknown as PlatformPersistenceService;

    const records = await listDataConnectionAuditRecords<DataConnectionSourceMirrorCheckpointRecord>({
      storage: { namespace: "runtime-one" },
      persistence,
      recordType: "source-mirror-checkpoint",
      limit: 2,
      filters: { projectId: "project-one" },
      recordId: (record) => record.checkpointId,
      errorContext: "List test source mirror checkpoints"
    });

    assert.deepEqual(records.map((record) => record.checkpointId), [firstCursor.checkpointId, target.checkpointId]);
    assert.deepEqual(pageCalls, [
      { projectId: "project-one", limit: 2 },
      { projectId: "project-one", limit: 1, cursor: firstCursor }
    ]);
  });

  it("lists mirror schema snapshots beyond the first persistence page", async () => {
    const firstCursor = {
      recordedAt: "2026-06-24T00:00:01.000Z",
      snapshotId: "snapshot-page-one"
    };
    const target = {
      snapshotId: "snapshot-page-two",
      mirrorId: "mirror-one",
      runId: "run-one",
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "data-connection-source",
      sourceId: "source-one",
      sourceName: "Source one",
      mode: "snapshot",
      targetDatasetId: "dataset-one",
      fieldFingerprint: "fingerprint-two",
      change: {
        status: "first_seen",
        changedAt: "2026-06-24T00:00:00.000Z",
        addedFields: ["id"],
        removedFields: [],
        changedFields: []
      },
      artifacts: [],
      artifactCount: 0,
      fieldCount: 0,
      recordedAt: "2026-06-24T00:00:00.000Z",
      evidence: [],
      provenance: {
        provider: "source_mirror_schema_snapshot",
        sourceSystem: "test"
      }
    } as DataConnectionMirrorSchemaSnapshotRecord;
    const pageCalls: unknown[] = [];
    const persistence = {
      dataConnectionAudit: {
        listMirrorSchemaSnapshots: async () => {
          throw new Error("fixed-window mirror schema snapshot list should not be used");
        },
        listMirrorSchemaSnapshotsPage: async (_namespace: string, options = {}) => {
          pageCalls.push(options);
          return pageCalls.length === 1
            ? {
                snapshots: [{
                  ...target,
                  snapshotId: firstCursor.snapshotId,
                  recordedAt: firstCursor.recordedAt
                }],
                nextCursor: firstCursor
              }
            : { snapshots: [target] };
        }
      }
    } as unknown as PlatformPersistenceService;

    const records = await listDataConnectionAuditRecords<DataConnectionMirrorSchemaSnapshotRecord>({
      storage: { namespace: "runtime-one" },
      persistence,
      recordType: "mirror-schema-snapshot",
      limit: 2,
      filters: { projectId: "project-one" },
      recordId: (record) => record.snapshotId,
      errorContext: "List test mirror schema snapshots"
    });

    assert.deepEqual(records.map((record) => record.snapshotId), [firstCursor.snapshotId, target.snapshotId]);
    assert.deepEqual(pageCalls, [
      { projectId: "project-one", limit: 2 },
      { projectId: "project-one", limit: 1, cursor: firstCursor }
    ]);
  });
});

function syncSnapshotRecord(overrides: Partial<DataConnectionSyncSnapshot> = {}): DataConnectionSyncSnapshot {
  return {
    snapshotId: "sync-snapshot-test",
    runId: "sync-run-test",
    projectId: "project-one",
    resourceId: "resource-one",
    resourceType: "data-connection-source",
    syncId: "sync-one",
    syncName: "Sync one",
    sourceId: "source-one",
    sourceInstanceId: "source-one",
    status: "completed",
    mode: "manual",
    target: "Target one",
    dryRun: true,
    rows: 1,
    startedAt: "2026-06-24T00:00:00.000Z",
    finishedAt: "2026-06-24T00:00:00.000Z",
    ontologyDataSources: ["ontology/source-one"],
    toolNames: ["source.sync"],
    blockers: [],
    schemaDigest: "schema-digest",
    contentDigest: "content-digest",
    diagnostics: [],
    provenance: {
      provider: "sync_run",
      registryVersion: "test",
      sourceInstanceId: "source-one"
    },
    ...overrides,
    providerVersion: overrides.providerVersion ?? "test"
  };
}
