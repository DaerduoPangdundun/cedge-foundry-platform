import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  DataConnectionMirrorSchemaReviewRecord,
  DataConnectionMirrorSchemaSnapshotRecord,
  DataConnectionSourceMirrorAlertEventRecord,
  DataConnectionSourceMirrorAlertNotificationRecord,
  DataConnectionSourceMirrorAlertRecord,
  DataConnectionSourceMirrorAlertSubscriptionRecord,
  DataConnectionSourceMirrorCheckpointRecord,
  DataConnectionSourceMirrorRecord,
  DataConnectionSourceMirrorRunRecord,
  DataConnectionSyncScheduleRecord,
  DataConnectionSyncRunRecord,
  DataConnectionSyncSnapshot
} from "#shared/data-connection";
import {
  PostgresDataConnectionAuditPersistence,
  upsertPostgresDataConnectionMirrorSchemaSnapshot,
  upsertPostgresDataConnectionMirrorSchemaReview,
  upsertPostgresDataConnectionSourceMirrorAlert,
  upsertPostgresDataConnectionSourceMirrorAlertNotification,
  upsertPostgresDataConnectionSourceMirrorAlertSubscription,
  upsertPostgresDataConnectionSourceMirrorCheckpoint,
  upsertPostgresDataConnectionSourceMirrorRun,
  upsertPostgresDataConnectionSourceMirror,
  upsertPostgresDataConnectionSyncSchedule
} from "../domains/platform_persistence_postgres_data_connection.js";
import {
  mirrorSchemaReviewRecord,
  mirrorSchemaSnapshotRecord,
  sourceMirrorCheckpointRecord
} from "./platform_persistence_postgres_data_connection_audit.test_support.js";

const TEST_TENANT = { organizationId: "org-one", spaceId: "space-one" } as const;

describe("Postgres Data Connection audit persistence", () => {
  it("upserts and pages sync schedules through the Data Connection audit domain", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const visible = syncScheduleRecord({
      scheduleId: "schedule-visible",
      projectId: "demo-manufacturing-ops",
      resourceId: "windchill-source",
      nextRunAt: "2026-06-14T12:00:00.000Z"
    });
    const pool = {
      connect: async () => postgresClient((sql, params) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_data_connection_sync_schedules")) {
          return { rows: [syncScheduleRecordRow(visible)], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      })
    };

    await upsertPostgresDataConnectionSyncSchedule(postgresClient((sql, params) => {
      queries.push({ sql, params });
      return { rows: [], rowCount: 1 };
    }) as never, {
      kind: "data-connection.sync-schedule.upsert",
      namespace: "runtime-one",
      ...TEST_TENANT, schedule: visible
    });
    const audit = new PostgresDataConnectionAuditPersistence(pool as never, async () => undefined);
    const page = await audit.listSyncSchedulesPage("runtime-one", {
      ...TEST_TENANT, projectId: "demo-manufacturing-ops",
      resourceId: "windchill-source",
      limit: 10
    });

    const upsert = queries.find((query) => query.sql.includes("insert into platform_data_connection_sync_schedules"));
    assert.ok(upsert);
    assert.equal(upsert.params?.[3], "schedule-visible");
    assert.equal(upsert.params?.[4], "sync-windchill-parts-bom");
    assert.equal(upsert.params?.[6], "active");
    assert.deepEqual(page.schedules.map((schedule) => schedule.scheduleId), ["schedule-visible"]);
    assert.equal(queries.some((query) => query.sql.includes("project_id =")), true);
    assert.equal(queries.some((query) => query.sql.includes("platform_records")), false);
  });

  it("pages sync runs through keyset cursors", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const first = syncRunRecord({
      runId: "sync-run-page-b",
      startedAt: "2026-06-14T11:00:00.000Z"
    });
    const second = syncRunRecord({
      runId: "sync-run-page-a",
      startedAt: "2026-06-14T10:00:00.000Z"
    });
    const pool = {
      connect: async () => postgresClient((sql, params) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_execution_records")) {
          return {
            rows: [
              syncRunPageRow(first),
              syncRunPageRow(second)
            ],
            rowCount: 2
          };
        }
        return { rows: [], rowCount: 0 };
      })
    };
    const audit = new PostgresDataConnectionAuditPersistence(pool as never, async () => undefined);

    const page = await audit.listSyncRunsPage("runtime-one", {
      ...TEST_TENANT, projectId: "demo-manufacturing-ops",
      branchName: "feature/orders",
      sourceId: "source-windchill-wrs-core",
      syncId: "sync-windchill-parts-bom",
      limit: 1,
      cursor: { startedAt: "2026-06-14T12:00:00.000Z", runId: "sync-run-page-c" }
    });

    assert.deepEqual(page.runs.map((run) => run.runId), ["sync-run-page-b"]);
    assert.deepEqual(page.nextCursor, { startedAt: "2026-06-14T11:00:00.000Z", runId: "sync-run-page-b" });
    const pageQuery = queries.find((query) => query.sql.includes("from platform_execution_records"));
    assert.ok(pageQuery);
    assert.match(pageQuery.sql, /metadata @> \$6::jsonb/);
    assert.match(pageQuery.sql, /coalesce\(nullif\(body->>'branchName', ''\), 'main'\) = \$7/);
    assert.match(pageQuery.sql, /correlation_id = \$8/);
    assert.match(pageQuery.sql, /started_at < \$9::timestamptz/);
    assert.match(pageQuery.sql, /execution_id < \$10/);
    assert.equal(pageQuery.params?.at(-1), 2);
  });

  it("pages sync snapshots through keyset cursors and artifact filters", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const first = syncSnapshotRecord({
      snapshotId: "sync-snapshot-page-b",
      finishedAt: "2026-06-14T11:00:00.000Z"
    });
    const second = syncSnapshotRecord({
      snapshotId: "sync-snapshot-page-a",
      finishedAt: "2026-06-14T10:00:00.000Z"
    });
    const pool = {
      connect: async () => postgresClient((sql, params) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_execution_records")) {
          return {
            rows: [syncSnapshotPageRow(first), syncSnapshotPageRow(second)],
            rowCount: 2
          };
        }
        return { rows: [], rowCount: 0 };
      })
    };
    const audit = new PostgresDataConnectionAuditPersistence(pool as never, async () => undefined);

    const page = await audit.listSyncSnapshotsPage("runtime-one", {
      ...TEST_TENANT, projectId: "demo-manufacturing-ops",
      branchName: "main",
      sourceId: "source-windchill-wrs-core",
      syncId: "sync-windchill-parts-bom",
      limit: 1,
      cursor: { finishedAt: "2026-06-14T12:00:00.000Z", snapshotId: "sync-snapshot-page-c" }
    });

    assert.equal(page.total, 2);
    assert.equal(page.totalMode, "lower_bound");
    assert.deepEqual(page.snapshots.map((snapshot) => snapshot.snapshotId), ["sync-snapshot-page-b"]);
    assert.deepEqual(page.nextCursor, {
      finishedAt: "2026-06-14T11:00:00.000Z",
      snapshotId: "sync-snapshot-page-b"
    });
    const pageQueries = queries.filter((query) => query.sql.includes("from platform_execution_records"));
    assert.equal(pageQueries.length, 1);
    const pageQuery = pageQueries[0];
    assert.ok(pageQuery);
    assert.doesNotMatch(pageQuery.sql, /with scoped_total as/);
    assert.doesNotMatch(pageQuery.sql, /count\(\*\)/);
    assert.match(pageQuery.sql, /order by finished_at desc, execution_id desc/);
    assert.match(pageQuery.sql, /metadata @> \$6::jsonb/);
    assert.match(pageQuery.sql, /coalesce\(nullif\(body->>'branchName', ''\), 'main'\) = \$7/);
    assert.match(pageQuery.sql, /correlation_id = \$8/);
    assert.match(pageQuery.sql, /finished_at < \$9::timestamptz/);
    assert.match(pageQuery.sql, /execution_id < \$10/);
    assert.equal(pageQuery.params?.at(-1), 2);
  });

  it("returns an explicit lower-bound total when a cursor page is empty", async () => {
    const pool = {
      connect: async () => postgresClient((sql) => {
        if (sql.includes("from platform_execution_records")) {
          return { rows: [], rowCount: 0 };
        }
        return { rows: [], rowCount: 0 };
      })
    };
    const audit = new PostgresDataConnectionAuditPersistence(pool as never, async () => undefined);

    const page = await audit.listSyncSnapshotsPage("runtime-one", {
      ...TEST_TENANT, projectId: "demo-manufacturing-ops",
      limit: 2,
      cursor: { finishedAt: "2026-06-01T00:00:00.000Z", snapshotId: "oldest" }
    });

    assert.equal(page.total, 0);
    assert.equal(page.totalMode, "lower_bound");
    assert.deepEqual(page.snapshots, []);
    assert.equal(page.nextCursor, undefined);
  });

  it("returns an exact total when the first bounded snapshot page is exhausted", async () => {
    const snapshot = syncSnapshotRecord({ snapshotId: "only-snapshot" });
    const pool = {
      connect: async () => postgresClient((sql) => sql.includes("from platform_execution_records")
        ? { rows: [syncSnapshotPageRow(snapshot)], rowCount: 1 }
        : { rows: [], rowCount: 0 })
    };
    const audit = new PostgresDataConnectionAuditPersistence(pool as never, async () => undefined);

    const page = await audit.listSyncSnapshotsPage("runtime-one", {
      ...TEST_TENANT, limit: 2
    });

    assert.equal(page.total, 1);
    assert.equal(page.totalMode, "exact");
    assert.deepEqual(page.snapshots.map((record) => record.snapshotId), ["only-snapshot"]);
    assert.equal(page.nextCursor, undefined);
  });

  it("upserts and lists source mirror state through the Data Connection audit domain", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const visible = sourceMirrorRecord({
      mirrorId: "mirror-visible",
      projectId: "demo-manufacturing-ops",
      resourceId: "postgres-source",
      status: "healthy",
      checkpoint: "lsn:16/B374D848",
      watermark: "2026-06-21T00:30:00.000Z",
      lagSeconds: 12,
      rowsMirrored: 50_000
    });
    const pool = {
      connect: async () => postgresClient((sql, params) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_data_connection_source_mirrors")) {
          return { rows: [sourceMirrorRecordRow(visible)], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      })
    };

    await upsertPostgresDataConnectionSourceMirror(postgresClient((sql, params) => {
      queries.push({ sql, params });
      return { rows: [], rowCount: 1 };
    }) as never, {
      kind: "data-connection.source-mirror.upsert",
      namespace: "runtime-one",
      ...TEST_TENANT, mirror: visible
    });
    const audit = new PostgresDataConnectionAuditPersistence(pool as never, async () => undefined);
    const listed = await audit.listSourceMirrors("runtime-one", 10, {
      ...TEST_TENANT, projectId: "demo-manufacturing-ops",
      resourceId: "postgres-source",
      mirrorId: "mirror-visible",
      sourceId: "source-postgresql",
      sourceInstanceId: "source-postgresql:demo",
      status: "healthy",
      mode: "incremental",
      targetDatasetId: "dataset:postgres-source",
      targetObjectTypeId: "ontology:PostgresRecord",
      schemaDigest: "schema-digest-one"
    });
    const exact = await audit.getSourceMirror("runtime-one", "mirror-visible", {
      ...TEST_TENANT, projectId: "demo-manufacturing-ops",
      resourceId: "postgres-source",
      sourceId: "source-postgresql",
      status: "healthy",
      mode: "incremental",
      targetDatasetId: "dataset:postgres-source",
      targetObjectTypeId: "ontology:PostgresRecord",
      schemaDigest: "schema-digest-one"
    });

    const upsert = queries.find((query) => query.sql.includes("insert into platform_data_connection_source_mirrors"));
    assert.ok(upsert);
    assert.equal(upsert.params?.[3], "mirror-visible");
    assert.equal(upsert.params?.[4], "source-postgresql");
    assert.equal(upsert.params?.[6], "healthy");
    assert.equal(upsert.params?.[7], "incremental");
    assert.equal(upsert.params?.[13], "lsn:16/B374D848");
    assert.equal(upsert.params?.[19], 12);
    assert.deepEqual(listed.map((mirror) => mirror.mirrorId), ["mirror-visible"]);
    assert.equal(exact?.mirrorId, "mirror-visible");
    assert.equal(listed[0]?.checkpoint, "lsn:16/B374D848");
    assert.equal(queries.some((query) => query.sql.includes("mirror_id = $4")), true);
    assert.equal(queries.some((query) => query.sql.includes("project_id =")), true);
    assert.equal(queries.some((query) => query.sql.includes("source_id =")), true);
    assert.equal(queries.some((query) => query.sql.includes("source_instance_id =")), true);
    assert.equal(queries.some((query) => query.sql.includes("status =")), true);
    assert.equal(queries.some((query) => query.sql.includes("mode =")), true);
    assert.equal(queries.some((query) => query.sql.includes("target_dataset_id =")), true);
    assert.equal(queries.some((query) => query.sql.includes("target_object_type_id =")), true);
    assert.equal(queries.some((query) => query.sql.includes("schema_digest =")), true);
    assert.equal(queries.some((query) => query.sql.includes("platform_records")), false);
  });

  it("pages source mirror state through keyset cursors", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const first = sourceMirrorRecord({
      mirrorId: "mirror-b",
      updatedAt: "2026-06-21T00:06:00.000Z"
    });
    const second = sourceMirrorRecord({
      mirrorId: "mirror-a",
      updatedAt: "2026-06-21T00:05:00.000Z"
    });
    const pool = {
      connect: async () => postgresClient((sql, params) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_data_connection_source_mirrors")) {
          return {
            rows: [
              sourceMirrorPageRow(first),
              sourceMirrorPageRow(second)
            ],
            rowCount: 2
          };
        }
        return { rows: [], rowCount: 0 };
      })
    };
    const audit = new PostgresDataConnectionAuditPersistence(pool as never, async () => undefined);

    const page = await audit.listSourceMirrorsPage("runtime-one", {
      ...TEST_TENANT, projectId: "demo-manufacturing-ops",
      limit: 1,
      cursor: { updatedAt: "2026-06-21T00:07:00.000Z", mirrorId: "mirror-c" }
    });

    assert.deepEqual(page.mirrors.map((mirror) => mirror.mirrorId), ["mirror-b"]);
    assert.deepEqual(page.nextCursor, { updatedAt: "2026-06-21T00:06:00.000Z", mirrorId: "mirror-b" });
    const pageQuery = queries.find((query) => query.sql.includes("from platform_data_connection_source_mirrors"));
    assert.ok(pageQuery);
    assert.match(pageQuery.sql, /updated_at < \$5::timestamptz/);
    assert.match(pageQuery.sql, /mirror_id > \$6/);
    assert.equal(pageQuery.params?.at(-1), 2);
  });

  it("summarizes source mirror health through indexed PostgreSQL aggregates", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const pool = {
      connect: async () => postgresClient((sql, params) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_data_connection_source_mirrors")) {
          return {
            rows: [{
              total_mirrors: 3,
              healthy_mirrors: 1,
              running_mirrors: 0,
              lagging_mirrors: 1,
              failed_mirrors: 1,
              paused_mirrors: 0,
              stale_mirrors: 2,
              max_lag_seconds: 3600,
              latest_successful_run_at: new Date("2026-06-21T00:30:00.000Z"),
              checkpoint_total: 3,
              checkpoint_ready: 1,
              checkpoint_running: 1,
              checkpoint_replay_required: 1,
              checkpoint_blocked: 0,
              checkpoint_paused: 0,
              checkpoint_due: 2,
              checkpoint_retry_due: 1,
              checkpoint_retry_waiting: 1,
              checkpoint_circuit_open: 0,
              checkpoint_active_leases: 1,
              checkpoint_expired_leases: 1,
              checkpoint_max_consecutive_failures: 3,
              checkpoint_latest_successful_run_at: new Date("2026-06-21T00:31:00.000Z"),
              pending_schema_reviews: 4,
              changed_schema_reviews: 5,
              latest_pending_schema_review_at: new Date("2026-06-21T00:32:00.000Z")
            }],
            rowCount: 1
          };
        }
        return { rows: [], rowCount: 0 };
      })
    };
    const audit = new PostgresDataConnectionAuditPersistence(pool as never, async () => undefined);

    const summary = await audit.summarizeSourceMirrorHealth("runtime-one", {
      ...TEST_TENANT, projectId: "demo-manufacturing-ops",
      resourceId: "postgres-source",
      mirrorId: "mirror-visible",
      sourceId: "source-postgresql",
      sourceInstanceId: "source-postgresql:demo",
      mode: "incremental",
      targetDatasetId: "dataset:postgres-source",
      targetObjectTypeId: "ontology:PostgresRecord",
      schemaDigest: "schema-digest-one",
      staleAfterSeconds: 3600
    });

    assert.equal(summary.totalMirrors, 3);
    assert.equal(summary.failedMirrors, 1);
    assert.equal(summary.staleMirrors, 2);
    assert.equal(summary.maxLagSeconds, 3600);
    assert.equal(summary.latestSuccessfulRunAt, "2026-06-21T00:30:00.000Z");
    assert.equal(summary.checkpoints.expiredLeases, 1);
    assert.equal(summary.checkpoints.retryDue, 1);
    assert.equal(summary.checkpoints.retryWaiting, 1);
    assert.equal(summary.checkpoints.activeLeases, 1);
    assert.equal(summary.checkpoints.maxConsecutiveFailures, 3);
    assert.equal(summary.checkpoints.latestSuccessfulRunAt, "2026-06-21T00:31:00.000Z");
    assert.equal(summary.schemaReviews.pending, 4);
    assert.equal(summary.schemaReviews.changed, 5);
    assert.equal(summary.schemaReviews.latestPendingRequestedAt, "2026-06-21T00:32:00.000Z");
    const aggregateQuery = queries.find((query) => query.sql.includes("platform_data_connection_source_mirror_checkpoints"));
    assert.ok(aggregateQuery);
    assert.match(aggregateQuery.sql, /status = 'ready'\s+and next_run_at is not null\s+and next_run_at <= now\(\)/);
    assert.match(aggregateQuery.sql, /status = 'replay_required'\s+and \(next_run_at is null or next_run_at <= now\(\)\)/);
    assert.match(aggregateQuery.sql, /status = 'running'\s+and lease_expires_at is not null\s+and lease_expires_at <= now\(\)/);
    assert.equal(queries.some((query) => query.sql.includes("platform_data_connection_mirror_schema_reviews")), true);
    assert.equal(queries.some((query) => query.sql.includes("source_instance_id =")), true);
    assert.equal(queries.some((query) => query.sql.includes("payload->'security'")), true);
    assert.equal(queries.some((query) => query.sql.includes("platform_records")), false);
  });

  it("rejects unbounded source mirror health and governance aggregates", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const pool = {
      connect: async () => postgresClient((sql, params) => {
        queries.push({ sql, params });
        return { rows: [], rowCount: 0 };
      })
    };
    const audit = new PostgresDataConnectionAuditPersistence(pool as never, async () => undefined);

    await assert.rejects(
      () => audit.summarizeSourceMirrorHealth("runtime-one", {
        organizationId: "org-one",
        spaceId: "space-one"
      }),
      /source mirror health summary requires bounded scope or global=true/
    );
    await assert.rejects(
      () => audit.summarizeSourceMirrorGovernance("runtime-one", {
        organizationId: "org-one",
        spaceId: "space-one"
      }),
      /source mirror governance summary requires bounded scope or global=true/
    );
    await assert.rejects(
      () => audit.summarizeSourceMirrorHealth("runtime-one", {
        ...TEST_TENANT, mode: "incremental"
      }),
      /source mirror health summary requires bounded scope or global=true/
    );
    await assert.rejects(
      () => audit.summarizeSourceMirrorHealth("runtime-one", {
        ...TEST_TENANT, sourceInstanceId: "source-one:instance"
      }),
      /source mirror health summary requires bounded scope or global=true/
    );
    await assert.rejects(
      () => audit.summarizeSourceMirrorGovernance("runtime-one", {
        ...TEST_TENANT, schemaDigest: "schema-one"
      }),
      /source mirror governance summary requires bounded scope or global=true/
    );
    assert.equal(queries.length, 0);

    const globalSummary = await audit.summarizeSourceMirrorHealth("runtime-one", {
      ...TEST_TENANT, global: true
    });
    assert.equal(globalSummary.totalMirrors, 0);
    assert.equal(queries.some((query) => query.sql.includes("from platform_data_connection_source_mirrors")), true);
  });

  it("summarizes source mirror governance through PostgreSQL aggregates", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const pool = {
      connect: async () => postgresClient((sql, params) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_data_connection_source_mirrors")) {
          return {
            rows: [{
              total_mirrors: 2,
              healthy_mirrors: 1,
              running_mirrors: 0,
              lagging_mirrors: 1,
              failed_mirrors: 0,
              paused_mirrors: 0,
              stale_mirrors: 1,
              max_lag_seconds: 900,
              latest_successful_run_at: new Date("2026-06-21T00:30:00.000Z"),
              checkpoint_total: 2,
              checkpoint_ready: 1,
              checkpoint_running: 0,
              checkpoint_replay_required: 0,
              checkpoint_blocked: 0,
              checkpoint_paused: 1,
              checkpoint_due: 1,
              checkpoint_expired_leases: 0,
              checkpoint_latest_successful_run_at: new Date("2026-06-21T00:31:00.000Z"),
              total_schema_reviews: 4,
              pending_schema_reviews: 1,
              approved_schema_reviews: 1,
              rejected_schema_reviews: 1,
              superseded_schema_reviews: 1,
              changed_schema_reviews: 3,
              latest_pending_schema_review_at: new Date("2026-06-21T00:32:00.000Z"),
              latest_decided_schema_review_at: new Date("2026-06-21T00:33:00.000Z"),
              total_schema_snapshots: 5,
              changed_schema_snapshots: 2,
              unchanged_schema_snapshots: 2,
              first_seen_schema_snapshots: 1,
              schema_snapshot_artifact_count: 7,
              schema_snapshot_field_count: 19,
              latest_schema_snapshot_recorded_at: new Date("2026-06-21T00:34:00.000Z")
            }],
            rowCount: 1
          };
        }
        return { rows: [], rowCount: 0 };
      })
    };
    const audit = new PostgresDataConnectionAuditPersistence(pool as never, async () => undefined);

    const summary = await audit.summarizeSourceMirrorGovernance("runtime-one", {
      ...TEST_TENANT, projectId: "demo-manufacturing-ops",
      resourceId: "postgres-source",
      mirrorId: "mirror-visible",
      sourceId: "source-postgresql",
      sourceInstanceId: "source-postgresql:demo",
      mode: "incremental",
      targetDatasetId: "dataset:postgres-source",
      targetObjectTypeId: "ontology:PostgresRecord",
      schemaDigest: "schema-digest-one",
      staleAfterSeconds: 3600
    });

    assert.equal(summary.mirrors.totalMirrors, 2);
    assert.equal(summary.mirrors.schemaReviews.pending, 1);
    assert.equal(summary.schemaReviews.total, 4);
    assert.equal(summary.schemaReviews.approved, 1);
    assert.equal(summary.schemaReviews.rejected, 1);
    assert.equal(summary.schemaReviews.superseded, 1);
    assert.equal(summary.schemaReviews.latestDecidedAt, "2026-06-21T00:33:00.000Z");
    assert.equal(summary.schemaSnapshots.total, 5);
    assert.equal(summary.schemaSnapshots.changed, 2);
    assert.equal(summary.schemaSnapshots.artifactCount, 7);
    assert.equal(summary.schemaSnapshots.fieldCount, 19);
    assert.equal(summary.schemaSnapshots.latestRecordedAt, "2026-06-21T00:34:00.000Z");
    assert.equal(queries.some((query) => query.sql.includes("platform_data_connection_mirror_schema_snapshots")), true);
    assert.equal(queries.some((query) => query.sql.includes("schema_digest =")), true);
    assert.equal(queries.some((query) => query.sql.includes("payload->'security'")), true);
    assert.equal(queries.some((query) => query.sql.includes("platform_records")), false);
  });

  it("upserts and pages source mirror run history through the Data Connection audit domain", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const visible = sourceMirrorRunRecord({
      runId: "mirror-run-visible",
      mirrorId: "mirror-visible",
      projectId: "demo-manufacturing-ops",
      resourceId: "postgres-source",
      checkpointBefore: "lsn:16/B0000000",
      checkpointAfter: "lsn:16/B374D848",
      rowsMirrored: 50_000,
      changesInserted: 40_000,
      changesUpdated: 9_500,
      changesDeleted: 500
    });
    const pool = {
      connect: async () => postgresClient((sql, params) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_execution_records")) {
          return { rows: [sourceMirrorRunRecordRow(visible)], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      })
    };

    await upsertPostgresDataConnectionSourceMirrorRun(postgresClient((sql, params) => {
      queries.push({ sql, params });
      if (sql.includes("select saved.* from saved")) {
        return { rows: [platformExecutionHeadRow(params ?? [])], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    }) as never, {
      kind: "data-connection.source-mirror-run.upsert",
      namespace: "runtime-one",
      ...TEST_TENANT, run: visible
    });
    const audit = new PostgresDataConnectionAuditPersistence(pool as never, async () => undefined);
    const page = await audit.listSourceMirrorRunsPage("runtime-one", {
      ...TEST_TENANT, limit: 10,
      projectId: "demo-manufacturing-ops",
      resourceId: "postgres-source",
      runId: "mirror-run-visible",
      mirrorId: "mirror-visible",
      sourceId: "source-postgresql",
      sourceInstanceId: "source-postgresql:demo",
      status: "completed",
      mode: "incremental",
      targetDatasetId: "dataset:postgres-source",
      targetObjectTypeId: "ontology:PostgresRecord",
      schemaDigest: "schema-digest-one",
      cursor: { startedAt: "2026-06-21T00:00:00.000Z", runId: "mirror-run-z" }
    });

    const upsert = queries.find((query) => query.sql.includes("insert into platform_executions"));
    assert.ok(upsert);
    assert.equal(upsert.params?.[3], "data-connection/source-mirror-run/mirror-run-visible");
    assert.equal(upsert.params?.[19], "mirror-visible");
    assert.equal(upsert.params?.[7], "completed");
    assert.equal((JSON.parse(String(upsert.params?.[15])) as DataConnectionSourceMirrorRunRecord).checkpointBefore, "lsn:16/B0000000");
    assert.equal((JSON.parse(String(upsert.params?.[15])) as DataConnectionSourceMirrorRunRecord).checkpointAfter, "lsn:16/B374D848");
    assert.equal((JSON.parse(String(upsert.params?.[15])) as DataConnectionSourceMirrorRunRecord).changesInserted, 40_000);
    assert.equal((JSON.parse(String(upsert.params?.[15])) as DataConnectionSourceMirrorRunRecord).changesDeleted, 500);
    assert.deepEqual(page.runs.map((run) => run.runId), ["mirror-run-visible"]);
    assert.equal(page.runs[0]?.checkpointAfter, "lsn:16/B374D848");
    assert.equal(queries.some((query) => query.sql.includes("project_id =")), true);
    assert.equal(queries.some((query) => query.sql.includes("execution_id =")), true);
    assert.equal(queries.some((query) => query.sql.includes("correlation_id =")), true);
    assert.equal(queries.some((query) => query.sql.includes("metadata @>")), true);
    assert.equal(queries.some((query) => query.sql.includes("status =")), true);
    const pageQuery = queries.find((query) => query.sql.includes("from platform_execution_records"));
    assert.ok(pageQuery);
    assert.deepEqual(JSON.parse(String(pageQuery.params?.[6])), {
      sourceId: "source-postgresql",
      sourceInstanceId: "source-postgresql:demo",
      mode: "incremental",
      targetDatasetId: "dataset:postgres-source",
      targetObjectTypeId: "ontology:PostgresRecord",
      schemaDigest: "schema-digest-one"
    });
    assert.match(pageQuery.sql, /started_at < \$\d+::timestamptz/);
    assert.match(pageQuery.sql, /execution_id < \$\d+/);
    assert.equal(pageQuery.params?.at(-1), 11);
    assert.equal(queries.some((query) => query.sql.includes("platform_records")), false);
  });

  it("upserts, pages, and reads source mirror checkpoints through the Data Connection audit domain", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const visible = sourceMirrorCheckpointRecord({
      checkpointId: "source-mirror-checkpoint:mirror-visible",
      mirrorId: "mirror-visible",
      projectId: "demo-manufacturing-ops",
      resourceId: "postgres-source",
      status: "replay_required",
      checkpoint: "lsn:16/B374D848",
      replayFromCheckpoint: "lsn:16/B0000000",
      replayReason: "Retry failed incremental batch.",
      consecutiveFailures: 2,
      nextRunAt: "2026-06-21T00:10:00.000Z"
    });
    const pool = {
      connect: async () => postgresClient((sql, params) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_data_connection_source_mirror_checkpoints")) {
          return { rows: [recordRow(visible)], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      })
    };

    await upsertPostgresDataConnectionSourceMirrorCheckpoint(postgresClient((sql, params) => {
      queries.push({ sql, params });
      return { rows: [], rowCount: 1 };
    }) as never, {
      kind: "data-connection.source-mirror-checkpoint.upsert",
      namespace: "runtime-one",
      ...TEST_TENANT, checkpoint: visible
    });
    const audit = new PostgresDataConnectionAuditPersistence(pool as never, async () => undefined);
    const listed = (await audit.listSourceMirrorCheckpointsPage("runtime-one", {
      ...TEST_TENANT, limit: 10,
      projectId: "demo-manufacturing-ops",
      resourceId: "postgres-source",
      checkpointId: "source-mirror-checkpoint:mirror-visible",
      mirrorId: "mirror-visible",
      sourceId: "source-postgresql",
      sourceInstanceId: "source-postgresql:demo",
      status: "replay_required",
      mode: "incremental",
      targetDatasetId: "dataset:postgres-source",
      targetObjectTypeId: "ontology:PostgresRecord",
      schemaDigest: "schema-digest-one"
    })).checkpoints;
    const exact = await audit.getSourceMirrorCheckpoint("runtime-one", "source-mirror-checkpoint:mirror-visible", {
      ...TEST_TENANT, projectId: "demo-manufacturing-ops",
      resourceId: "postgres-source",
      status: "replay_required"
    });

    const upsert = queries.find((query) => query.sql.includes("insert into platform_data_connection_source_mirror_checkpoints"));
    assert.ok(upsert);
    assert.equal(upsert.params?.[3], "source-mirror-checkpoint:mirror-visible");
    assert.equal(upsert.params?.[4], "mirror-visible");
    assert.equal(upsert.params?.[7], "replay_required");
    assert.equal(upsert.params?.[14], "lsn:16/B374D848");
    assert.equal(upsert.params?.[16], "lsn:16/B0000000");
    assert.equal(upsert.params?.[27], "2026-06-21T00:10:00.000Z");
    assert.equal(upsert.params?.[31], 2);
    assert.deepEqual(listed.map((checkpoint) => checkpoint.checkpointId), ["source-mirror-checkpoint:mirror-visible"]);
    assert.equal(exact?.checkpointId, "source-mirror-checkpoint:mirror-visible");
    assert.equal(listed[0]?.replayFromCheckpoint, "lsn:16/B0000000");
    assert.equal(queries.some((query) => query.sql.includes("checkpoint_id =")), true);
    assert.equal(queries.some((query) => query.sql.includes("project_id =")), true);
    assert.equal(queries.some((query) => query.sql.includes("source_id =")), true);
    assert.equal(queries.some((query) => query.sql.includes("source_instance_id =")), true);
    assert.equal(queries.some((query) => query.sql.includes("status =")), true);
    assert.equal(queries.some((query) => query.sql.includes("mode =")), true);
    assert.equal(queries.some((query) => query.sql.includes("target_dataset_id =")), true);
    assert.equal(queries.some((query) => query.sql.includes("target_object_type_id =")), true);
    assert.equal(queries.some((query) => query.sql.includes("schema_digest =")), true);
    assert.equal(queries.some((query) => query.sql.includes("platform_records")), false);
  });

  it("persists and tenant-filters source mirror alerts, subscriptions, events, and inbox notifications", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const alert: DataConnectionSourceMirrorAlertRecord = {
      alertId: "alert-one",
      projectId: "project-one",
      resourceId: "resource-one",
      resourceType: "data-connection-source",
      sourceId: "source-one",
      status: "active",
      severity: "critical",
      reasons: ["checkpoint_circuit_open"],
      openedAt: "2026-07-28T04:00:00.000Z",
      changedAt: "2026-07-28T04:01:00.000Z"
    };
    const event: DataConnectionSourceMirrorAlertEventRecord = {
      eventId: "event-one",
      alertId: alert.alertId,
      projectId: alert.projectId,
      resourceId: alert.resourceId,
      resourceType: alert.resourceType,
      sourceId: alert.sourceId,
      action: "opened",
      severity: alert.severity,
      reasons: alert.reasons,
      timestamp: alert.changedAt
    };
    const subscription: DataConnectionSourceMirrorAlertSubscriptionRecord = {
      subscriptionId: "subscription-one",
      projectId: alert.projectId,
      resourceId: alert.resourceId,
      resourceType: alert.resourceType,
      sourceId: alert.sourceId,
      userId: "user-one",
      enabled: true,
      minimumSeverity: "critical",
      notifyOn: ["opened", "resolved"],
      createdAt: alert.openedAt,
      updatedAt: alert.changedAt
    };
    const notification: DataConnectionSourceMirrorAlertNotificationRecord = {
      notificationId: "notification-one",
      subscriptionId: subscription.subscriptionId,
      alertId: alert.alertId,
      eventId: event.eventId,
      projectId: alert.projectId,
      resourceId: alert.resourceId,
      resourceType: alert.resourceType,
      sourceId: alert.sourceId,
      userId: subscription.userId,
      channel: "foundry_inbox",
      subject: "Critical Data Connection mirror health opened",
      body: "Source source-one: checkpoint_circuit_open.",
      severity: "critical",
      action: "opened",
      deliveredAt: event.timestamp
    };
    const writeClient = postgresClient((sql, params) => {
      queries.push({ sql, params });
      return { rows: [], rowCount: 1 };
    });
    await upsertPostgresDataConnectionSourceMirrorAlert(writeClient as never, {
      kind: "data-connection.source-mirror-alert.upsert",
      namespace: "runtime-one",
      ...TEST_TENANT,
      alert,
      event
    });
    await upsertPostgresDataConnectionSourceMirrorAlertSubscription(writeClient as never, {
      kind: "data-connection.source-mirror-alert-subscription.upsert",
      namespace: "runtime-one",
      ...TEST_TENANT,
      subscription
    });
    await upsertPostgresDataConnectionSourceMirrorAlertNotification(writeClient as never, {
      kind: "data-connection.source-mirror-alert-notification.upsert",
      namespace: "runtime-one",
      ...TEST_TENANT,
      notification
    });

    const pool = {
      connect: async () => postgresClient((sql, params) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_data_connection_source_mirror_alerts")) {
          return { rows: [recordRow(alert)], rowCount: 1 };
        }
        if (sql.includes("from platform_data_connection_source_mirror_alert_events")) {
          return { rows: [recordRow(event)], rowCount: 1 };
        }
        if (sql.includes("from platform_data_connection_source_mirror_alert_subscriptions")) {
          return { rows: [recordRow(subscription)], rowCount: 1 };
        }
        if (sql.includes("from platform_data_connection_source_mirror_alert_notifications")) {
          return { rows: [recordRow(notification)], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      })
    };
    const audit = new PostgresDataConnectionAuditPersistence(pool as never, async () => undefined);
    const filters = {
      ...TEST_TENANT, projectId: alert.projectId,
      resourceId: alert.resourceId,
      resourceType: alert.resourceType,
      sourceId: alert.sourceId
    };
    assert.deepEqual(await audit.listSourceMirrorAlerts("runtime-one", filters), [alert]);
    assert.deepEqual(await audit.listSourceMirrorAlertEvents("runtime-one", 50, filters), [event]);
    assert.deepEqual(
      await audit.listSourceMirrorAlertSubscriptions("runtime-one", { ...filters, userId: subscription.userId }),
      [subscription]
    );
    assert.deepEqual(
      await audit.listSourceMirrorAlertNotifications("runtime-one", 50, { ...filters, userId: subscription.userId }),
      [notification]
    );

    assert.equal(queries.some((query) => query.sql.includes("insert into platform_data_connection_source_mirror_alerts")), true);
    assert.equal(queries.some((query) => query.sql.includes("insert into platform_data_connection_source_mirror_alert_events")), true);
    assert.equal(queries.some((query) => query.sql.includes("insert into platform_data_connection_source_mirror_alert_subscriptions")), true);
    assert.equal(queries.some((query) => query.sql.includes("insert into platform_data_connection_source_mirror_alert_notifications")), true);
    assert.equal(queries.filter((query) => query.sql.includes("project_id =")).length >= 4, true);
    assert.equal(queries.filter((query) => query.sql.includes("source_id =")).length >= 4, true);
    assert.equal(queries.filter((query) =>
      query.sql.includes("select payload") && query.sql.includes("user_id =")
    ).length, 2);
  });

  it("supersedes stale pending schema reviews when a newer ready checkpoint is persisted", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const checkpoint = sourceMirrorCheckpointRecord({
      lastSuccessfulRunId: "run-current",
      updatedAt: "2026-07-12T06:00:00.000Z"
    });
    await upsertPostgresDataConnectionSourceMirrorCheckpoint(postgresClient((sql, params) => {
      queries.push({ sql, params });
      return { rows: [], rowCount: 1 };
    }) as never, {
      kind: "data-connection.source-mirror-checkpoint.upsert",
      namespace: "runtime-one",
      ...TEST_TENANT,
      checkpoint
    });

    const supersession = queries.find((query) => query.sql.includes("update platform_data_connection_mirror_schema_reviews"));
    assert.ok(supersession);
    assert.match(supersession.sql, /status = 'pending'/u);
    assert.match(supersession.sql, /run_id <> \$11/u);
    assert.equal(supersession.params?.[10], "run-current");
    assert.equal(supersession.params?.[11], "2026-07-12T06:00:00.000Z");
  });

  it("upserts and lists mirror schema snapshots through the Data Connection audit domain", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const visible = mirrorSchemaSnapshotRecord({
      snapshotId: "mirror-schema-snapshot:mirror-run-visible",
      mirrorId: "mirror-visible",
      runId: "mirror-run-visible",
      projectId: "demo-manufacturing-ops",
      resourceId: "postgres-source"
    });
    const pool = {
      connect: async () => postgresClient((sql, params) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_data_connection_mirror_schema_snapshots")) {
          return { rows: [recordRow(visible)], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      })
    };

    await upsertPostgresDataConnectionMirrorSchemaSnapshot(postgresClient((sql, params) => {
      queries.push({ sql, params });
      return { rows: [], rowCount: 1 };
    }) as never, {
      kind: "data-connection.mirror-schema-snapshot.upsert",
      namespace: "runtime-one",
      ...TEST_TENANT, snapshot: visible
    });
    const audit = new PostgresDataConnectionAuditPersistence(pool as never, async () => undefined);
    const listed = await audit.listMirrorSchemaSnapshots("runtime-one", 10, {
      ...TEST_TENANT, projectId: "demo-manufacturing-ops",
      resourceId: "postgres-source",
      snapshotId: "mirror-schema-snapshot:mirror-run-visible",
      runId: "mirror-run-visible",
      mirrorId: "mirror-visible",
      sourceId: "source-postgresql",
      sourceInstanceId: "source-postgresql:demo",
      mode: "incremental",
      targetDatasetId: "dataset:postgres-source",
      targetObjectTypeId: "ontology:PostgresRecord",
      schemaDigest: "schema-digest-two",
      fieldFingerprint: "field-fingerprint-two",
      changeStatus: "changed"
    });

    const upsert = queries.find((query) => query.sql.includes("insert into platform_data_connection_mirror_schema_snapshots"));
    assert.ok(upsert);
    assert.equal(upsert.params?.[3], "mirror-schema-snapshot:mirror-run-visible");
    assert.equal(upsert.params?.[4], "mirror-visible");
    assert.equal(upsert.params?.[5], "mirror-run-visible");
    assert.equal(upsert.params?.[17], "field-fingerprint-two");
    assert.equal(upsert.params?.[19], "changed");
    assert.deepEqual(listed.map((snapshot) => snapshot.snapshotId), ["mirror-schema-snapshot:mirror-run-visible"]);
    assert.equal(listed[0]?.fieldFingerprint, "field-fingerprint-two");
    assert.equal(queries.some((query) => query.sql.includes("snapshot_id =")), true);
    assert.equal(queries.some((query) => query.sql.includes("run_id =")), true);
    assert.equal(queries.some((query) => query.sql.includes("project_id =")), true);
    assert.equal(queries.some((query) => query.sql.includes("source_id =")), true);
    assert.equal(queries.some((query) => query.sql.includes("source_instance_id =")), true);
    assert.equal(queries.some((query) => query.sql.includes("mode =")), true);
    assert.equal(queries.some((query) => query.sql.includes("target_dataset_id =")), true);
    assert.equal(queries.some((query) => query.sql.includes("target_object_type_id =")), true);
    assert.equal(queries.some((query) => query.sql.includes("schema_digest =")), true);
    assert.equal(queries.some((query) => query.sql.includes("field_fingerprint =")), true);
    assert.equal(queries.some((query) => query.sql.includes("change_status =")), true);
    assert.equal(queries.some((query) => query.sql.includes("platform_records")), false);
  });

  it("pages mirror schema snapshots through keyset cursors", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const first = mirrorSchemaSnapshotRecord({
      snapshotId: "snapshot-b",
      recordedAt: "2026-06-21T00:32:00.000Z"
    });
    const second = mirrorSchemaSnapshotRecord({
      snapshotId: "snapshot-a",
      recordedAt: "2026-06-21T00:31:00.000Z"
    });
    const pool = {
      connect: async () => postgresClient((sql, params) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_data_connection_mirror_schema_snapshots")) {
          return {
            rows: [
              mirrorSchemaSnapshotPageRow(first),
              mirrorSchemaSnapshotPageRow(second)
            ],
            rowCount: 2
          };
        }
        return { rows: [], rowCount: 0 };
      })
    };
    const audit = new PostgresDataConnectionAuditPersistence(pool as never, async () => undefined);

    const page = await audit.listMirrorSchemaSnapshotsPage("runtime-one", {
      ...TEST_TENANT, projectId: "demo-manufacturing-ops",
      limit: 1,
      cursor: { recordedAt: "2026-06-21T00:33:00.000Z", snapshotId: "snapshot-c" }
    });

    assert.deepEqual(page.snapshots.map((snapshot) => snapshot.snapshotId), ["snapshot-b"]);
    assert.deepEqual(page.nextCursor, { recordedAt: "2026-06-21T00:32:00.000Z", snapshotId: "snapshot-b" });
    const pageQuery = queries.find((query) => query.sql.includes("from platform_data_connection_mirror_schema_snapshots"));
    assert.ok(pageQuery);
    assert.match(pageQuery.sql, /recorded_at < \$5::timestamptz/);
    assert.match(pageQuery.sql, /snapshot_id < \$6/);
    assert.equal(pageQuery.params?.at(-1), 2);
  });

  it("upserts, pages, and reads mirror schema reviews through the Data Connection audit domain", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const visible = mirrorSchemaReviewRecord({
      reviewId: "mirror-schema-review-visible",
      projectId: "demo-manufacturing-ops",
      resourceId: "postgres-source"
    });
    const pool = {
      connect: async () => postgresClient((sql, params) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_data_connection_mirror_schema_reviews")) {
          return { rows: [mirrorSchemaReviewRecordRow(visible)], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      })
    };

    await upsertPostgresDataConnectionMirrorSchemaReview(postgresClient((sql, params) => {
      queries.push({ sql, params });
      return { rows: [], rowCount: 1 };
    }) as never, {
      kind: "data-connection.mirror-schema-review.upsert",
      namespace: "runtime-one",
      ...TEST_TENANT, review: visible
    });
    const audit = new PostgresDataConnectionAuditPersistence(pool as never, async () => undefined);
    const listed = (await audit.listMirrorSchemaReviewsPage("runtime-one", {
      ...TEST_TENANT, limit: 10,
      projectId: "demo-manufacturing-ops",
      resourceId: "postgres-source",
      resourceType: "data-connection-source",
      status: "pending",
      changeStatus: "changed",
      mirrorId: "mirror-postgres-demo",
      sourceId: "source-postgresql",
      sourceInstanceId: "source-postgresql:demo",
      schemaDigest: "schema-digest-one",
      fieldFingerprint: "field-fingerprint-two"
    })).reviews;
    const exact = await audit.getMirrorSchemaReview("runtime-one", "mirror-schema-review-visible", {
      ...TEST_TENANT, projectId: "demo-manufacturing-ops",
      resourceId: "postgres-source",
      status: "pending"
    });

    const upsert = queries.find((query) => query.sql.includes("insert into platform_data_connection_mirror_schema_reviews"));
    assert.ok(upsert);
    assert.equal(upsert.params?.[3], "mirror-schema-review-visible");
    assert.equal(upsert.params?.[4], "mirror-postgres-demo");
    assert.equal(upsert.params?.[5], "mirror-run-postgres-demo");
    assert.equal(upsert.params?.[10], "source-postgresql:demo");
    assert.equal(upsert.params?.[11], "pending");
    assert.equal(upsert.params?.[12], "changed");
    assert.equal(upsert.params?.[13], "field-fingerprint-two");
    assert.deepEqual(listed.map((review) => review.reviewId), ["mirror-schema-review-visible"]);
    assert.equal(exact?.reviewId, "mirror-schema-review-visible");
    assert.equal(listed[0]?.change.addedFields.includes("artifact:support_requests.priority"), true);
    assert.equal(queries.some((query) => query.sql.includes("review_id = $4")), true);
    assert.equal(queries.some((query) => query.sql.includes("project_id =")), true);
    assert.equal(queries.some((query) => query.sql.includes("status =")), true);
    assert.equal(queries.some((query) => query.sql.includes("change_status =")), true);
    assert.equal(queries.some((query) => query.sql.includes("mirror_id =")), true);
    assert.equal(queries.some((query) => query.sql.includes("source_instance_id =")), true);
    assert.equal(queries.some((query) => query.sql.includes("schema_digest =")), true);
    assert.equal(queries.some((query) => query.sql.includes("field_fingerprint =")), true);
    assert.equal(queries.some((query) => query.params?.includes("schema-digest-one")), true);
    assert.equal(queries.some((query) => query.params?.includes("field-fingerprint-two")), true);
    assert.equal(queries.some((query) => query.sql.includes("platform_records")), false);
  });

  it("pages mirror schema reviews through keyset cursors", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const first = mirrorSchemaReviewRecord({
      reviewId: "review-b",
      requestedAt: "2026-06-21T00:32:00.000Z"
    });
    const second = mirrorSchemaReviewRecord({
      reviewId: "review-a",
      requestedAt: "2026-06-21T00:31:00.000Z"
    });
    const pool = {
      connect: async () => postgresClient((sql, params) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_data_connection_mirror_schema_reviews")) {
          return {
            rows: [
              mirrorSchemaReviewPageRow(first),
              mirrorSchemaReviewPageRow(second)
            ],
            rowCount: 2
          };
        }
        return { rows: [], rowCount: 0 };
      })
    };
    const audit = new PostgresDataConnectionAuditPersistence(pool as never, async () => undefined);

    const page = await audit.listMirrorSchemaReviewsPage("runtime-one", {
      ...TEST_TENANT, projectId: "demo-manufacturing-ops",
      limit: 1,
      cursor: { requestedAt: "2026-06-21T00:33:00.000Z", reviewId: "review-c" }
    });

    assert.deepEqual(page.reviews.map((review) => review.reviewId), ["review-b"]);
    assert.deepEqual(page.nextCursor, { requestedAt: "2026-06-21T00:32:00.000Z", reviewId: "review-b" });
    const pageQuery = queries.find((query) => query.sql.includes("from platform_data_connection_mirror_schema_reviews"));
    assert.ok(pageQuery);
    assert.match(pageQuery.sql, /requested_at < \$5::timestamptz/);
    assert.match(pageQuery.sql, /review_id < \$6/);
    assert.equal(pageQuery.params?.at(-1), 2);
  });

  it("summarizes schedules, mirror runs, and schema reviews with aggregate SQL and access filters", async () => {
    const queries: Array<{ sql: string; params?: unknown[] }> = [];
    const pool = {
      connect: async () => postgresClient((sql, params) => {
        queries.push({ sql, params });
        if (sql.includes("from platform_data_connection_sync_schedules")) {
          if (sql.includes("max_consecutive_failures")) {
            return {
              rows: [{
                total: "4", active: "2", paused: "1", blocked: "1", due: "1",
                max_consecutive_failures: "6", latest_run_at: "2026-08-21T01:30:00.000Z",
                latest_failure_at: "2026-08-21T01:45:00.000Z"
              }],
              rowCount: 1
            };
          }
          return {
            rows: [{ total: "9", active: "5", paused: "2", blocked: "2", due: "3", next_run_at: "2026-08-21T01:00:00.000Z" }],
            rowCount: 1
          };
        }
        if (sql.includes("from platform_execution_records")) {
          return {
            rows: [{
              total: "8", running: "1", completed: "5", failed: "1", canceled: "1",
              rows_mirrored: "1234", bytes_mirrored: "98765", latest_finished_at: "2026-08-21T02:00:00.000Z"
            }],
            rowCount: 1
          };
        }
        if (sql.includes("from platform_data_connection_mirror_schema_reviews")) {
          return {
            rows: [{ total: "7", pending: "2", approved: "2", rejected: "1", superseded: "2", changed: "4", first_seen: "2" }],
            rowCount: 1
          };
        }
        return { rows: [], rowCount: 0 };
      })
    };
    const audit = new PostgresDataConnectionAuditPersistence(pool as never, async () => undefined);
    const access = {
      ...TEST_TENANT,
      projectId: "demo-manufacturing-ops",
      actor: "operator-one",
      actorGroups: ["manufacturing-ops"],
      sourceAccessMode: "read" as const
    };

    const schedules = await audit.summarizeSyncSchedules("runtime-one", {
      ...access,
      dueAtOrBefore: "2026-08-21T03:00:00.000Z"
    });
    const scheduleHealth = await audit.summarizeSyncScheduleHealth("runtime-one", {
      ...access,
      sourceId: "source-one",
      authorizedSourceIds: ["source-one", "source-two"],
      dueAtOrBefore: "2026-08-21T03:00:00.000Z"
    });
    const runs = await audit.summarizeSourceMirrorRuns("runtime-one", access);
    const reviews = await audit.summarizeMirrorSchemaReviews("runtime-one", access);

    assert.deepEqual(schedules, {
      total: 9, active: 5, paused: 2, blocked: 2, due: 3, nextRunAt: "2026-08-21T01:00:00.000Z"
    });
    assert.deepEqual(scheduleHealth, {
      total: 4, active: 2, paused: 1, blocked: 1, due: 1, maxConsecutiveFailures: 6,
      latestRunAt: "2026-08-21T01:30:00.000Z", latestFailureAt: "2026-08-21T01:45:00.000Z"
    });
    assert.deepEqual(runs, {
      total: 8, running: 1, completed: 5, failed: 1, canceled: 1,
      rowsMirrored: 1234, bytesMirrored: 98765, latestFinishedAt: "2026-08-21T02:00:00.000Z"
    });
    assert.deepEqual(reviews, {
      total: 7, pending: 2, approved: 2, rejected: 1, superseded: 2, changed: 4, firstSeen: 2
    });
    const aggregateQueries = queries.filter((query) => query.sql.includes("count(*)::bigint as total"));
    assert.equal(aggregateQueries.length, 4);
    for (const query of aggregateQueries) {
      assert.match(query.sql, /->'security'/);
      assert.match(query.sql, /->'actors'/);
      assert.match(query.sql, /->'groups'/);
      assert.equal(query.params?.includes("operator-one"), true);
      assert.equal(query.params?.some((value) => Array.isArray(value) && value.includes("manufacturing-ops")), true);
      assert.doesNotMatch(query.sql, /order by|limit \$/i);
    }
  });

});

function postgresClient(
  query: (sql: string, params?: unknown[]) => { rows: unknown[]; rowCount: number }
) {
  return {
    query: async (sql: string, params?: unknown[]) => query(sql, params),
    release: () => undefined
  };
}

function recordRow<T>(payload: T) {
  return {
    payload
  };
}

function syncScheduleRecordRow(schedule: DataConnectionSyncScheduleRecord) {
  return {
    payload: schedule
  };
}

function syncRunPageRow(run: DataConnectionSyncRunRecord) {
  return {
    body: run,
    started_at: new Date(run.startedAt),
    execution_id: `data-connection/sync-run/${run.runId}`
  };
}

function syncSnapshotPageRow(snapshot: DataConnectionSyncSnapshot) {
  return {
    body: snapshot,
    finished_at: new Date(snapshot.finishedAt),
    execution_id: `data-connection/sync-snapshot/${snapshot.snapshotId}`
  };
}

function sourceMirrorRecordRow(mirror: DataConnectionSourceMirrorRecord) {
  return {
    payload: mirror
  };
}

function sourceMirrorPageRow(mirror: DataConnectionSourceMirrorRecord) {
  return {
    payload: mirror,
    updated_at: new Date(mirror.updatedAt),
    mirror_id: mirror.mirrorId
  };
}

function sourceMirrorRunRecordRow(run: DataConnectionSourceMirrorRunRecord) {
  return {
    body: run,
    started_at: new Date(run.startedAt),
    execution_id: `data-connection/source-mirror-run/${run.runId}`
  };
}

function platformExecutionHeadRow(params: unknown[]) {
  return {
    organization_id: String(params[0]),
    space_id: String(params[1]),
    namespace: String(params[2]),
    execution_id: String(params[3]),
    kind_id: String(params[4]),
    parent_execution_id: params[5] ?? null,
    project_id: params[6] ?? null,
    resource_id: params[8] ?? null,
    correlation_id: params[19] ?? null,
    status: String(params[7]),
    current_attempt: Number(params[9]),
    max_attempts: Number(params[10]),
    priority: Number(params[11]),
    queued_at: String(params[12]),
    started_at: String(params[13]),
    finished_at: params[14] ?? null,
    body: JSON.parse(String(params[15])),
    metadata: JSON.parse(String(params[16])),
    revision: 1,
    created_at: String(params[13]),
    created_by: params[18] ?? null,
    updated_at: String(params[17]),
    updated_by: params[18] ?? null
  };
}

function mirrorSchemaSnapshotPageRow(snapshot: DataConnectionMirrorSchemaSnapshotRecord) {
  return {
    payload: snapshot,
    recorded_at: new Date(snapshot.recordedAt),
    snapshot_id: snapshot.snapshotId
  };
}

function mirrorSchemaReviewRecordRow(review: DataConnectionMirrorSchemaReviewRecord) {
  return {
    payload: review
  };
}

function mirrorSchemaReviewPageRow(review: DataConnectionMirrorSchemaReviewRecord) {
  return {
    payload: review,
    requested_at: new Date(review.requestedAt),
    review_id: review.reviewId
  };
}

function syncScheduleRecord(
  overrides: Partial<DataConnectionSyncScheduleRecord> = {}
): DataConnectionSyncScheduleRecord {
  return {
    scheduleId: "schedule-sync-one",
    syncId: "sync-windchill-parts-bom",
    syncName: "Windchill parts and BOM",
    sourceId: "source-windchill-wrs-core",
    sourceName: "Windchill WRS/OData",
    status: "active",
    schedule: "Every 1 hour",
    intervalMs: 3_600_000,
    nextRunAt: "2026-06-14T10:00:00.000Z",
    dryRun: true,
    projectId: "demo-manufacturing-ops",
    resourceId: "windchill-source",
    resourceType: "data-connection-source",
    createdAt: "2026-06-14T09:00:00.000Z",
    updatedAt: "2026-06-14T09:00:00.000Z",
    diagnostics: [],
    ...overrides
  };
}

function syncRunRecord(
  overrides: Partial<DataConnectionSyncRunRecord> = {}
): DataConnectionSyncRunRecord {
  return {
    runId: "sync-run-postgres",
    syncId: "sync-windchill-parts-bom",
    syncName: "Windchill parts and BOM",
    sourceId: "source-windchill-wrs-core",
    sourceName: "Windchill WRS/OData",
    status: "completed",
    mode: "manual",
    target: "Windchill parts",
    dryRun: true,
    rows: 13,
    projectId: "demo-manufacturing-ops",
    resourceId: "windchill-source",
    resourceType: "data-connection-source",
    startedAt: "2026-06-14T09:00:00.000Z",
    finishedAt: "2026-06-14T09:01:00.000Z",
    detail: "Completed",
    blockers: [],
    toolNames: ["windchill.parts"],
    ...overrides
  };
}

function syncSnapshotRecord(
  overrides: Partial<DataConnectionSyncSnapshot> = {}
): DataConnectionSyncSnapshot {
  return {
    snapshotId: "sync-snapshot-postgres",
    runId: "sync-run-postgres",
    syncId: "sync-windchill-parts-bom",
    syncName: "Windchill parts and BOM",
    sourceId: "source-windchill-wrs-core",
    sourceInstanceId: "source-windchill-wrs-core",
    status: "completed",
    mode: "manual",
    target: "Windchill parts",
    dryRun: true,
    rows: 13,
    projectId: "demo-manufacturing-ops",
    resourceId: "windchill-source",
    resourceType: "data-connection-source",
    startedAt: "2026-06-14T09:00:00.000Z",
    finishedAt: "2026-06-14T09:01:00.000Z",
    ontologyDataSources: ["ontology/windchill"],
    toolNames: ["windchill.parts"],
    blockers: [],
    schemaDigest: "schema-digest",
    contentDigest: "content-digest",
    diagnostics: [],
    provenance: {
      provider: "sync_run",
      registryVersion: "test",
      sourceInstanceId: "source-windchill-wrs-core"
    },
    ...overrides,
    providerVersion: overrides.providerVersion ?? "test"
  };
}

function sourceMirrorRecord(
  overrides: Partial<DataConnectionSourceMirrorRecord> = {}
): DataConnectionSourceMirrorRecord {
  return {
    mirrorId: "mirror-postgres-demo",
    projectId: "demo-manufacturing-ops",
    resourceId: "postgres-source",
    resourceType: "data-connection-source",
    sourceId: "source-postgresql",
    sourceName: "PostgreSQL",
    sourceInstanceId: "source-postgresql:demo",
    mode: "incremental",
    status: "healthy",
    targetDatasetId: "dataset:postgres-source",
    targetObjectTypeId: "ontology:PostgresRecord",
    checkpoint: "lsn:16/B0000000",
    watermark: "2026-06-21T00:00:00.000Z",
    schemaVersion: "v1",
    schemaDigest: "schema-digest-one",
    lastRunId: "sync-run-one",
    lastSuccessfulRunId: "sync-run-one",
    lastSuccessfulRunAt: "2026-06-21T00:00:00.000Z",
    rowsMirrored: 10_000,
    bytesMirrored: 2_000_000,
    lagSeconds: 30,
    createdAt: "2026-06-21T00:00:00.000Z",
    updatedAt: "2026-06-21T00:01:00.000Z",
    diagnostics: [],
    provenance: {
      provider: "source_mirror",
      registryVersion: "registry-v1",
      sourceSystem: "postgresql"
    },
    ...overrides
  };
}

function sourceMirrorRunRecord(
  overrides: Partial<DataConnectionSourceMirrorRunRecord> = {}
): DataConnectionSourceMirrorRunRecord {
  return {
    runId: "mirror-run-postgres-demo",
    mirrorId: "mirror-postgres-demo",
    projectId: "demo-manufacturing-ops",
    resourceId: "postgres-source",
    resourceType: "data-connection-source",
    sourceId: "source-postgresql",
    sourceName: "PostgreSQL",
    sourceInstanceId: "source-postgresql:demo",
    mode: "incremental",
    status: "completed",
    targetDatasetId: "dataset:postgres-source",
    targetObjectTypeId: "ontology:PostgresRecord",
    checkpointBefore: "lsn:16/B0000000",
    checkpointAfter: "lsn:16/B374D848",
    watermark: "2026-06-21T00:30:00.000Z",
    schemaVersion: "v1",
    schemaDigest: "schema-digest-one",
    startedAt: "2026-06-21T00:00:00.000Z",
    finishedAt: "2026-06-21T00:05:00.000Z",
    rowsMirrored: 10_000,
    bytesMirrored: 2_000_000,
    changesInserted: 9_000,
    changesUpdated: 900,
    changesDeleted: 100,
    diagnostics: [],
    provenance: {
      provider: "source_mirror",
      registryVersion: "registry-v1",
      sourceSystem: "postgresql"
    },
    ...overrides
  };
}
