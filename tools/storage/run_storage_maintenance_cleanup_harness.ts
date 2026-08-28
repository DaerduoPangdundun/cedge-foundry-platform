import assert from "node:assert/strict";

import {
  enqueueProjectResourceFileBlobCleanupJobs,
  planProjectResourceFileBlobCleanupJobs,
  summarizeDbMaintenanceRun
} from "../database/run_foundry_platform_db_maintenance.mjs";

const candidate = {
  organizationId: "org-harness",
  spaceId: "space-harness",
  namespace: "foundry-platform",
  projectId: "project-maintenance-cleanup-harness",
  resourceId: "resource-maintenance-cleanup-harness",
  status: "candidate",
  reasons: ["many_transactions", "orphan_cleanup_probe"],
  transactionCount: 84,
  appendTransactionCount: 42,
  manifestFileRows: 168,
  activeFileRows: 0,
  manifestToActiveViewRatio: 168,
  latestCommittedAt: "2026-06-27T00:00:00.000Z"
};

function createHarnessClient({ deduplicate = false } = {}) {
  const queries: Array<{ sql: string; params: unknown[] }> = [];
  return {
    queries,
    async query(sql: string, params: unknown[] = []) {
      queries.push({ sql, params });
      if (!sql.includes("insert into platform_materialization_jobs")) {
        return { rows: [] };
      }
      assert.match(sql, /jsonb_to_recordset/);
      assert.match(sql, /project_resource_blob_cleanup/);
      assert.match(sql, /not exists/);
      const rows = JSON.parse(String(params[0]));
      assert.equal(rows.length, 1);
      assert.equal(rows[0].organization_id, candidate.organizationId);
      assert.equal(rows[0].space_id, candidate.spaceId);
      assert.equal(rows[0].namespace, candidate.namespace);
      assert.equal(rows[0].kind, "project_resource_blob_cleanup");
      assert.equal(rows[0].target_kind, "project_resource");
      assert.equal(rows[0].stream, "project-resource-files");
      assert.equal(rows[0].payload.kind, "project_resource_blob_cleanup");
      assert.equal(rows[0].payload.target.projectId, candidate.projectId);
      assert.equal(rows[0].payload.target.resourceId, candidate.resourceId);
      if (deduplicate) {
        return { rows: [] };
      }
      return {
        rows: [{
          job_id: rows[0].job_id,
          materialization_id: rows[0].materialization_id,
          project_id: rows[0].project_id,
          resource_id: rows[0].resource_id
        }]
      };
    }
  };
}

async function main() {
  const storageDiagnostics = {
    status: "attention",
    projectResourceFileCompaction: {
      candidates: [candidate]
    }
  };

  const disabledPlan = planProjectResourceFileBlobCleanupJobs(storageDiagnostics, {
    enabled: false,
    execute: false,
    now: "2026-06-27T01:00:00.000Z",
    priority: 5,
    createdBy: "storage-maintenance-cleanup-harness"
  });
  assert.equal(disabledPlan.enabled, false);
  assert.equal(disabledPlan.mode, "disabled");
  assert.equal(disabledPlan.plannedJobs, 1);
  assert.deepEqual(
    summarizeDbMaintenanceRun({
      execute: false,
      storage: { status: "attention" },
      projectResourceFileBlobCleanups: disabledPlan
    }).findings.map((finding: { code: string }) => finding.code),
    ["storage_status", "project_resource_blob_cleanup_enqueue_available"]
  );

  const dryRunPlan = planProjectResourceFileBlobCleanupJobs(storageDiagnostics, {
    enabled: true,
    execute: false,
    now: "2026-06-27T01:00:00.000Z",
    priority: 5,
    createdBy: "storage-maintenance-cleanup-harness"
  });
  assert.equal(dryRunPlan.mode, "dry-run");
  assert.deepEqual(
    summarizeDbMaintenanceRun({
      execute: false,
      storage: { status: "attention" },
      projectResourceFileBlobCleanups: dryRunPlan
    }).findings.map((finding: { code: string }) => finding.code),
    ["storage_status", "project_resource_blob_cleanup_enqueue_dry_run"]
  );

  const client = createHarnessClient();
  const queued = await enqueueProjectResourceFileBlobCleanupJobs(client, [candidate], {
    now: "2026-06-27T01:00:00.000Z",
    priority: 5,
    createdBy: "storage-maintenance-cleanup-harness"
  });
  assert.equal(client.queries[0]?.sql, "begin");
  assert.match(client.queries[1]?.sql, /set_config\('foundry\.organization_id'/);
  assert.deepEqual(client.queries[1]?.params, [candidate.organizationId, candidate.spaceId]);
  assert.equal(client.queries.at(-1)?.sql, "commit");
  assert.equal(queued.status, "queued");
  assert.equal(queued.mode, "apply");
  assert.equal(queued.plannedJobs, 1);
  assert.equal(queued.queuedJobs, 1);
  assert.equal(queued.skippedJobs, 0);
  assert.equal(queued.jobs[0]?.materializationId, "project-resource-files:project:project-maintenance-cleanup-harness:resource:resource-maintenance-cleanup-harness:blob-cleanup");

  const dedupClient = createHarnessClient({ deduplicate: true });
  const deduplicated = await enqueueProjectResourceFileBlobCleanupJobs(dedupClient, [candidate], {
    now: "2026-06-27T01:05:00.000Z",
    priority: 5,
    createdBy: "storage-maintenance-cleanup-harness"
  });
  assert.equal(deduplicated.status, "deduplicated");
  assert.equal(deduplicated.plannedJobs, 1);
  assert.equal(deduplicated.queuedJobs, 0);
  assert.equal(deduplicated.skippedJobs, 1);

  console.log(JSON.stringify({
    ok: true,
    kind: "storage_maintenance_cleanup_harness",
    dryRun: {
      disabledFinding: "project_resource_blob_cleanup_enqueue_available",
      enabledFinding: "project_resource_blob_cleanup_enqueue_dry_run",
      plannedJobs: dryRunPlan.plannedJobs
    },
    enqueue: {
      status: queued.status,
      mode: queued.mode,
      plannedJobs: queued.plannedJobs,
      queuedJobs: queued.queuedJobs,
      skippedJobs: queued.skippedJobs,
      materializationId: queued.jobs[0]?.materializationId,
      tenantContext: {
        organizationId: candidate.organizationId,
        spaceId: candidate.spaceId,
        namespace: candidate.namespace
      }
    },
    deduplicated: {
      status: deduplicated.status,
      plannedJobs: deduplicated.plannedJobs,
      queuedJobs: deduplicated.queuedJobs,
      skippedJobs: deduplicated.skippedJobs
    }
  }, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
