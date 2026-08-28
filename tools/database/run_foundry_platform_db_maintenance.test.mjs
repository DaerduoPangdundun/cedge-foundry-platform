import assert from "node:assert/strict";
import test from "node:test";

import {
  buildProjectionCompactionJobRows,
  buildProjectResourceFileBlobCleanupJobRows,
  buildProjectResourceFileCompactionJobRows,
  defaultDbMaintenanceOptions,
  enqueueProjectResourceFileBlobCleanupJobs,
  enqueueProjectionCompactionJobs,
  enqueueProjectResourceFileCompactionJobs,
  parseDbMaintenanceArgs,
  planProjectResourceFileBlobCleanupJobs,
  planProjectionCompactionJobs,
  planProjectResourceFileCompactionJobs,
  projectResourceFileBlobCleanupMaterializationId,
  projectResourceFileCompactionMaterializationId,
  summarizeDbMaintenanceRun
} from "./run_foundry_platform_db_maintenance.mjs";

const projectResourceFileCompactionCandidate = {
  organizationId: "org-a",
  spaceId: "space-a",
  namespace: "foundry",
  projectId: "project-a",
  resourceId: "resource-a",
  status: "candidate",
  reasons: ["many_transactions", "many_append_transactions"],
  transactionCount: 80,
  appendTransactionCount: 40,
  manifestFileRows: 800,
  activeFileRows: 100,
  manifestToActiveViewRatio: 8,
  latestCommittedAt: "2026-06-19T00:00:00.000Z"
};

const storageWithProjectionPressure = {
  tables: [
    {
      table: "platform_object_index_snapshots",
      present: true,
      status: "attention",
      reasons: ["large_total_bytes"],
      rowEstimate: 12,
      deadTuples: 1,
      totalBytes: 1000
    },
    {
      table: "platform_global_search_documents",
      present: true,
      status: "critical",
      reasons: ["critical_total_bytes"],
      rowEstimate: 400,
      deadTuples: 5,
      totalBytes: 9000
    },
    {
      table: "platform_resource_management_summary_snapshots",
      present: true,
      status: "ok",
      reasons: [],
      rowEstimate: 2,
      deadTuples: 0,
      totalBytes: 100
    }
  ]
};

test("parseDbMaintenanceArgs keeps scheduled maintenance dry-run by default", () => {
  const options = parseDbMaintenanceArgs([]);

  assert.equal(options.execute, false);
  assert.equal(options.strict, false);
  assert.equal(options.includeCoreLedgers, false);
  assert.equal(options.includeAllParentRebuildReviews, false);
  assert.equal(options.skipStorage, false);
  assert.equal(options.skipCapacity, false);
  assert.equal(options.skipRetention, false);
  assert.equal(options.skipExecutionPayloadBlobGc, false);
  assert.equal(options.skipArchivedProjectResourcePurge, false);
  assert.equal(options.skipPartitions, false);
  assert.equal(options.skipMaterializations, false);
  assert.equal(options.skipProjections, false);
  assert.equal(options.skipLocks, false);
  assert.equal(options.skipQueryPlans, false);
  assert.equal(options.allowQueryPlanSeqscan, false);
  assert.equal(options.organizationId, "platform");
  assert.equal(options.spaceId, "platform-default");
  assert.equal(options.namespace, "foundry");
  assert.equal(options.archiveManifestPath, undefined);
  assert.equal(options.enqueueProjectResourceCompactions, false);
  assert.equal(options.enqueueProjectionCompactions, false);
  assert.equal(options.maintainPhysicalStorage, false);
  assert.equal(options.candidateLimit, defaultDbMaintenanceOptions.candidateLimit);
  assert.equal(options.capacityIndexLimit, defaultDbMaintenanceOptions.capacityIndexLimit);
  assert.equal(options.capacitySlowQueryLimit, defaultDbMaintenanceOptions.capacitySlowQueryLimit);
  assert.equal(options.capacityRequirePgStatStatements, false);
  assert.equal(options.materializationLimit, defaultDbMaintenanceOptions.materializationLimit);
  assert.equal(options.projectionLimit, defaultDbMaintenanceOptions.projectionLimit);
  assert.equal(options.lockDetailLimit, defaultDbMaintenanceOptions.lockDetailLimit);
  assert.equal(options.projectResourceCompactionPriority, defaultDbMaintenanceOptions.projectResourceCompactionPriority);
  assert.equal(options.projectResourceBlobCleanupPriority, defaultDbMaintenanceOptions.projectResourceBlobCleanupPriority);
  assert.equal(options.projectionCompactionPriority, defaultDbMaintenanceOptions.projectionCompactionPriority);
  assert.equal(options.monthsBack, defaultDbMaintenanceOptions.monthsBack);
  assert.equal(options.monthsAhead, defaultDbMaintenanceOptions.monthsAhead);
  assert.equal(options.batchSize, defaultDbMaintenanceOptions.batchSize);
  assert.equal(options.maxBatches, defaultDbMaintenanceOptions.maxBatches);
  assert.equal(options.archivedProjectResourceRetentionDays, defaultDbMaintenanceOptions.archivedProjectResourceRetentionDays);
  assert.equal(options.archivedProjectResourcePurgeBatchSize, defaultDbMaintenanceOptions.archivedProjectResourcePurgeBatchSize);
  assert.equal(options.executionPayloadBlobGracePeriodHours, defaultDbMaintenanceOptions.executionPayloadBlobGracePeriodHours);
  assert.equal(options.executionPayloadBlobGcBatchSize, defaultDbMaintenanceOptions.executionPayloadBlobGcBatchSize);
  assert.equal(options.executionPayloadBlobGcMaxBatches, defaultDbMaintenanceOptions.executionPayloadBlobGcMaxBatches);
});

test("parseDbMaintenanceArgs accepts explicit apply and scoped family filters", () => {
  const options = parseDbMaintenanceArgs([
    "--yes",
    "--strict",
    "--include-core-ledgers",
    "--recommended-only",
    "--include-all-parent-rebuild-reviews",
    "--skip-storage",
    "--skip-capacity",
    "--skip-execution-payload-blob-gc",
    "--skip-archived-project-resource-purge",
    "--skip-materializations",
    "--skip-projections",
    "--skip-locks",
    "--skip-query-plans",
    "--allow-query-plan-seqscan",
    "--organization-id",
    "org-a",
    "--space-id",
    "space-a",
    "--namespace",
    "foundry-prod",
    "--archive-manifest",
    "artifacts/archive/manifest.json",
    "--family",
    "agent-terminal-jobs,execution-attempts",
    "--capacity-index-limit",
    "40",
    "--capacity-slow-query-limit",
    "6",
    "--require-pg-stat-statements",
    "--materialization-limit",
    "25",
    "--projection-limit",
    "15",
    "--lock-detail-limit",
    "35",
    "--months-ahead",
    "12",
    "--batch-size",
    "5000",
    "--max-batches",
    "4",
    "--archived-project-resource-retention-days",
    "30",
    "--archived-project-resource-purge-batch-size",
    "125",
    "--execution-payload-blob-grace-hours",
    "48",
    "--execution-payload-blob-gc-batch-size",
    "750",
    "--execution-payload-blob-gc-max-batches",
    "6",
    "--enqueue-project-resource-compactions",
    "--project-resource-compaction-priority",
    "12",
    "--enqueue-project-resource-blob-cleanups",
    "--project-resource-blob-cleanup-priority",
    "11",
    "--enqueue-projection-compactions",
    "--projection-compaction-priority",
    "7"
  ]);

  assert.equal(options.execute, true);
  assert.equal(options.archiveManifestPath, "artifacts/archive/manifest.json");
  assert.equal(options.strict, true);
  assert.equal(options.includeCoreLedgers, true);
  assert.equal(options.recommendedOnly, true);
  assert.equal(options.includeAllParentRebuildReviews, true);
  assert.equal(options.skipStorage, true);
  assert.equal(options.skipCapacity, true);
  assert.equal(options.skipExecutionPayloadBlobGc, true);
  assert.equal(options.skipArchivedProjectResourcePurge, true);
  assert.equal(options.skipMaterializations, true);
  assert.equal(options.skipProjections, true);
  assert.equal(options.skipLocks, true);
  assert.equal(options.skipQueryPlans, true);
  assert.equal(options.allowQueryPlanSeqscan, true);
  assert.equal(options.organizationId, "org-a");
  assert.equal(options.spaceId, "space-a");
  assert.equal(options.namespace, "foundry-prod");
  assert.equal(options.enqueueProjectResourceCompactions, true);
  assert.equal(options.enqueueProjectResourceBlobCleanups, true);
  assert.equal(options.enqueueProjectionCompactions, true);
  assert.deepEqual(options.familyIds, ["agent-terminal-jobs", "execution-attempts"]);
  assert.equal(options.capacityIndexLimit, 40);
  assert.equal(options.capacitySlowQueryLimit, 6);
  assert.equal(options.capacityRequirePgStatStatements, true);
  assert.equal(options.materializationLimit, 25);
  assert.equal(options.projectionLimit, 15);
  assert.equal(options.lockDetailLimit, 35);
  assert.equal(options.monthsAhead, 12);
  assert.equal(options.batchSize, 5000);
  assert.equal(options.maxBatches, 4);
  assert.equal(options.archivedProjectResourceRetentionDays, 30);
  assert.equal(options.archivedProjectResourcePurgeBatchSize, 125);
  assert.equal(options.executionPayloadBlobGracePeriodHours, 48);
  assert.equal(options.executionPayloadBlobGcBatchSize, 750);
  assert.equal(options.executionPayloadBlobGcMaxBatches, 6);
  assert.equal(options.projectResourceCompactionPriority, 12);
  assert.equal(options.projectResourceBlobCleanupPriority, 11);
  assert.equal(options.projectionCompactionPriority, 7);
});

test("buildProjectResourceFileCompactionJobRows mirrors route queue jobs for storage candidates", () => {
  const [row] = buildProjectResourceFileCompactionJobRows([projectResourceFileCompactionCandidate], {
    now: "2026-06-19T01:02:03.000Z",
    priority: 9,
    createdBy: "test-maintenance",
    jobIdSuffix: () => "stable"
  });

  assert.equal(projectResourceFileCompactionMaterializationId(projectResourceFileCompactionCandidate), "project-resource-files:project:project-a:resource:resource-a");
  assert.equal(row.organization_id, "org-a");
  assert.equal(row.space_id, "space-a");
  assert.equal(row.namespace, "foundry");
  assert.equal(row.job_id, "project-resource-files:project:project-a:resource:resource-a:compact:2026-06-19T01:02:03.000Z:stable");
  assert.equal(row.materialization_id, "project-resource-files:project:project-a:resource:resource-a");
  assert.equal(row.kind, "project_resource_compaction");
  assert.equal(row.target_kind, "project_resource");
  assert.equal(row.stream, "project-resource-files");
  assert.equal(row.trigger, "scheduled");
  assert.equal(row.priority, 9);
  assert.equal(row.created_by, "test-maintenance");
  assert.equal(row.output_kind, "project_resource");
  assert.equal(row.output_project_id, "project-a");
  assert.equal(row.output_resource_id, "resource-a");
  assert.equal(row.payload.kind, "project_resource_compaction");
  assert.equal(row.payload.target.projectId, "project-a");
  assert.equal(row.payload.target.resourceId, "resource-a");
  assert.match(row.diagnostics.join("\n"), /many_transactions/);
});

test("planProjectResourceFileCompactionJobs is disabled unless enqueue is explicit", () => {
  const plan = planProjectResourceFileCompactionJobs({
    projectResourceFileCompaction: {
      candidates: [projectResourceFileCompactionCandidate]
    }
  }, {
    enabled: false,
    execute: false,
    now: "2026-06-19T01:02:03.000Z",
    priority: 3,
    createdBy: "test-maintenance"
  });

  assert.equal(plan.enabled, false);
  assert.equal(plan.mode, "disabled");
  assert.equal(plan.status, "planned");
  assert.equal(plan.candidateCount, 1);
  assert.equal(plan.plannedJobs, 1);
  assert.equal(plan.queuedJobs, 0);
  assert.equal(plan.jobs[0]?.projectId, "project-a");
});

test("buildProjectResourceFileBlobCleanupJobRows queues orphan cleanup worker jobs for storage candidates", () => {
  const [row] = buildProjectResourceFileBlobCleanupJobRows([projectResourceFileCompactionCandidate], {
    now: "2026-06-19T01:02:03.000Z",
    priority: 6,
    createdBy: "test-maintenance",
    jobIdSuffix: () => "stable"
  });

  assert.equal(projectResourceFileBlobCleanupMaterializationId(projectResourceFileCompactionCandidate), "project-resource-files:project:project-a:resource:resource-a:blob-cleanup");
  assert.equal(row.organization_id, "org-a");
  assert.equal(row.space_id, "space-a");
  assert.equal(row.namespace, "foundry");
  assert.equal(row.job_id, "project-resource-files:project:project-a:resource:resource-a:blob-cleanup:cleanup:2026-06-19T01:02:03.000Z:stable");
  assert.equal(row.materialization_id, "project-resource-files:project:project-a:resource:resource-a:blob-cleanup");
  assert.equal(row.kind, "project_resource_blob_cleanup");
  assert.equal(row.target_kind, "project_resource");
  assert.equal(row.stream, "project-resource-files");
  assert.equal(row.trigger, "scheduled");
  assert.equal(row.priority, 6);
  assert.equal(row.created_by, "test-maintenance");
  assert.equal(row.output_kind, "project_resource");
  assert.equal(row.output_project_id, "project-a");
  assert.equal(row.output_resource_id, "resource-a");
  assert.equal(row.payload.kind, "project_resource_blob_cleanup");
  assert.equal(row.payload.target.projectId, "project-a");
  assert.equal(row.payload.target.resourceId, "resource-a");
  assert.match(row.diagnostics.join("\n"), /source=project_resource_file_compaction_candidate/);
});

test("planProjectResourceFileBlobCleanupJobs is disabled unless enqueue is explicit", () => {
  const plan = planProjectResourceFileBlobCleanupJobs({
    projectResourceFileCompaction: {
      candidates: [projectResourceFileCompactionCandidate]
    }
  }, {
    enabled: false,
    execute: false,
    now: "2026-06-19T01:02:03.000Z",
    priority: 3,
    createdBy: "test-maintenance"
  });

  assert.equal(plan.enabled, false);
  assert.equal(plan.mode, "disabled");
  assert.equal(plan.status, "planned");
  assert.equal(plan.candidateCount, 1);
  assert.equal(plan.plannedJobs, 1);
  assert.equal(plan.queuedJobs, 0);
  assert.equal(plan.jobs[0]?.projectId, "project-a");
});

test("buildProjectionCompactionJobRows mirrors route queue jobs for pressured projection tables", () => {
  const rows = buildProjectionCompactionJobRows(storageWithProjectionPressure, {
    organizationId: "org-a",
    spaceId: "space-a",
    namespace: "foundry-prod",
    now: "2026-06-19T01:02:03.000Z",
    priority: 7,
    createdBy: "test-maintenance",
    jobIdSuffix: (candidate) => `${candidate.projectionId}-stable`
  });

  assert.equal(rows.length, 2);
  assert.deepEqual(rows.map((row) => row.kind), [
    "object_index_compaction",
    "global_search_compaction"
  ]);
  assert.deepEqual(rows.map((row) => row.materialization_id), [
    "object-index:snapshots",
    "global-search:documents"
  ]);
  assert.equal(rows[0].organization_id, "org-a");
  assert.equal(rows[0].space_id, "space-a");
  assert.equal(rows[0].namespace, "foundry-prod");
  assert.equal(rows[0].target_kind, "projection");
  assert.equal(rows[0].projection_id, "object-index");
  assert.equal(rows[0].stream, "objects");
  assert.equal(rows[0].trigger, "scheduled");
  assert.equal(rows[0].priority, 7);
  assert.equal(rows[0].created_by, "test-maintenance");
  assert.equal(rows[0].output_kind, "projection");
  assert.equal(rows[0].payload.kind, "object_index_compaction");
  assert.equal(rows[0].payload.target.projectionId, "object-index");
  assert.match(rows[0].diagnostics.join("\n"), /platform_object_index_snapshots/);
  assert.match(rows[1].diagnostics.join("\n"), /platform_global_search_documents/);
});

test("buildProjectionCompactionJobRows queues object index compaction before primitive history grows unbounded", () => {
  const rows = buildProjectionCompactionJobRows({
    tables: [{
      table: "platform_dataset_kernel_primitives",
      present: true,
      status: "ok",
      reasons: [],
      rowEstimate: 150_000,
      deadTuples: 0,
      totalBytes: 800_000_000
    }]
  }, {
    now: "2026-07-22T00:00:00.000Z",
    jobIdSuffix: () => "history-guard"
  });

  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.kind, "object_index_compaction");
  assert.match(rows[0]?.diagnostics.join("\n") ?? "", /object_index_history_row_guard/);
  assert.match(rows[0]?.diagnostics.join("\n") ?? "", /platform_dataset_kernel_primitives/);
});

test("planProjectionCompactionJobs is disabled unless enqueue is explicit", () => {
  const plan = planProjectionCompactionJobs(storageWithProjectionPressure, {
    enabled: false,
    execute: false,
    organizationId: "org-a",
    spaceId: "space-a",
    namespace: "foundry-prod",
    now: "2026-06-19T01:02:03.000Z",
    priority: 3,
    createdBy: "test-maintenance"
  });

  assert.equal(plan.enabled, false);
  assert.equal(plan.mode, "disabled");
  assert.equal(plan.status, "planned");
  assert.equal(plan.candidateCount, 2);
  assert.equal(plan.plannedJobs, 2);
  assert.equal(plan.queuedJobs, 0);
  assert.deepEqual(plan.jobs.map((job) => job.projectionId), ["object-index", "global-search"]);
});

test("enqueueProjectResourceFileCompactionJobs inserts tenant-scoped deduplicated materialization jobs", async () => {
  const queries = [];
  const client = {
    async query(sql, params = []) {
      queries.push({ sql, params });
      if (sql.includes("insert into platform_materialization_jobs")) {
        assert.match(sql, /jsonb_to_recordset/);
        assert.match(sql, /not exists/);
        assert.match(sql, /project_resource_compaction/);
        const rows = JSON.parse(params[0]);
        assert.equal(rows[0].organization_id, "org-a");
        assert.equal(rows[0].space_id, "space-a");
        assert.equal(rows[0].payload.kind, "project_resource_compaction");
        return {
          rows: [{
            job_id: rows[0].job_id,
            materialization_id: rows[0].materialization_id,
            project_id: rows[0].project_id,
            resource_id: rows[0].resource_id
          }]
        };
      }
      return { rows: [] };
    }
  };

  const result = await enqueueProjectResourceFileCompactionJobs(client, [projectResourceFileCompactionCandidate], {
    now: "2026-06-19T01:02:03.000Z",
    priority: 5,
    createdBy: "test-maintenance"
  });

  assert.equal(queries[0]?.sql, "begin");
  assert.match(queries[1]?.sql, /set_config\('foundry\.organization_id'/);
  assert.deepEqual(queries[1]?.params, ["org-a", "space-a"]);
  assert.equal(queries.at(-1)?.sql, "commit");
  assert.equal(result.status, "queued");
  assert.equal(result.mode, "apply");
  assert.equal(result.plannedJobs, 1);
  assert.equal(result.queuedJobs, 1);
  assert.equal(result.skippedJobs, 0);
  assert.equal(result.jobs[0]?.materializationId, "project-resource-files:project:project-a:resource:resource-a");
});

test("enqueueProjectResourceFileBlobCleanupJobs inserts tenant-scoped deduplicated materialization jobs", async () => {
  const queries = [];
  const client = {
    async query(sql, params = []) {
      queries.push({ sql, params });
      if (sql.includes("insert into platform_materialization_jobs")) {
        assert.match(sql, /jsonb_to_recordset/);
        assert.match(sql, /not exists/);
        assert.match(sql, /project_resource_blob_cleanup/);
        const rows = JSON.parse(params[0]);
        assert.equal(rows[0].organization_id, "org-a");
        assert.equal(rows[0].space_id, "space-a");
        assert.equal(rows[0].payload.kind, "project_resource_blob_cleanup");
        return {
          rows: [{
            job_id: rows[0].job_id,
            materialization_id: rows[0].materialization_id,
            project_id: rows[0].project_id,
            resource_id: rows[0].resource_id
          }]
        };
      }
      return { rows: [] };
    }
  };

  const result = await enqueueProjectResourceFileBlobCleanupJobs(client, [projectResourceFileCompactionCandidate], {
    now: "2026-06-19T01:02:03.000Z",
    priority: 5,
    createdBy: "test-maintenance"
  });

  assert.equal(queries[0]?.sql, "begin");
  assert.match(queries[1]?.sql, /set_config\('foundry\.organization_id'/);
  assert.deepEqual(queries[1]?.params, ["org-a", "space-a"]);
  assert.equal(queries.at(-1)?.sql, "commit");
  assert.equal(result.status, "queued");
  assert.equal(result.mode, "apply");
  assert.equal(result.plannedJobs, 1);
  assert.equal(result.queuedJobs, 1);
  assert.equal(result.skippedJobs, 0);
  assert.equal(result.jobs[0]?.materializationId, "project-resource-files:project:project-a:resource:resource-a:blob-cleanup");
});

test("enqueueProjectionCompactionJobs inserts tenant-scoped deduplicated materialization jobs", async () => {
  const queries = [];
  const client = {
    async query(sql, params = []) {
      queries.push({ sql, params });
      if (sql.includes("insert into platform_materialization_jobs")) {
        assert.match(sql, /jsonb_to_recordset/);
        assert.match(sql, /not exists/);
        assert.match(sql, /object_index_compaction/);
        assert.match(sql, /global_search_compaction/);
        const rows = JSON.parse(params[0]);
        assert.equal(rows.length, 2);
        assert.equal(rows[0].organization_id, "org-a");
        assert.equal(rows[0].space_id, "space-a");
        assert.equal(rows[0].payload.kind, "object_index_compaction");
        assert.equal(rows[1].payload.kind, "global_search_compaction");
        return {
          rows: rows.map((row) => ({
            job_id: row.job_id,
            materialization_id: row.materialization_id,
            kind: row.kind,
            projection_id: row.projection_id
          }))
        };
      }
      return { rows: [] };
    }
  };

  const result = await enqueueProjectionCompactionJobs(client, storageWithProjectionPressure, {
    organizationId: "org-a",
    spaceId: "space-a",
    namespace: "foundry-prod",
    now: "2026-06-19T01:02:03.000Z",
    priority: 5,
    createdBy: "test-maintenance"
  });

  assert.equal(queries[0]?.sql, "begin");
  assert.match(queries[1]?.sql, /set_config\('foundry\.organization_id'/);
  assert.deepEqual(queries[1]?.params, ["org-a", "space-a"]);
  assert.equal(queries.at(-1)?.sql, "commit");
  assert.equal(result.status, "queued");
  assert.equal(result.mode, "apply");
  assert.equal(result.plannedJobs, 2);
  assert.equal(result.queuedJobs, 2);
  assert.equal(result.skippedJobs, 0);
  assert.deepEqual(result.jobs.map((job) => job.materializationId), [
    "object-index:snapshots",
    "global-search:documents"
  ]);
});
