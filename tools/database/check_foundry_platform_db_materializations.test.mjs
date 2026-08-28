import assert from "node:assert/strict";
import test from "node:test";

import {
  defaultMaterializationQueueThresholds,
  normalizeMaterializationJobSample,
  normalizeMaterializationKindQueueRow,
  normalizeMaterializationQueueSummary,
  parseMaterializationQueueStatusArgs,
  readPostgresMaterializationQueueStatus
} from "./check_foundry_platform_db_materializations.mjs";

const NOW = new Date("2026-06-19T01:00:00.000Z");

test("parseMaterializationQueueStatusArgs defaults to tenant-scoped foundry diagnostics", () => {
  const options = parseMaterializationQueueStatusArgs([]);

  assert.equal(options.strict, false);
  assert.equal(options.organizationId, "platform");
  assert.equal(options.spaceId, "platform-default");
  assert.equal(options.namespace, "foundry");
  assert.equal(options.limit, 50);
});

test("parseMaterializationQueueStatusArgs accepts explicit tenant and sample limits", () => {
  const options = parseMaterializationQueueStatusArgs([
    "--strict",
    "--organization-id",
    "org-a",
    "--space-id",
    "space-a",
    "--namespace",
    "foundry-prod",
    "--limit",
    "25"
  ]);

  assert.equal(options.strict, true);
  assert.equal(options.organizationId, "org-a");
  assert.equal(options.spaceId, "space-a");
  assert.equal(options.namespace, "foundry-prod");
  assert.equal(options.limit, 25);
});

test("normalizeMaterializationQueueSummary reports ok for an empty healthy queue", () => {
  const summary = normalizeMaterializationQueueSummary({
    present: true,
    organization_id: "platform",
    space_id: "platform-default",
    namespace: "foundry",
    jobs: 0,
    queued_jobs: 0,
    running_jobs: 0,
    expired_running_jobs: 0,
    failed_jobs: 0,
    succeeded_jobs: 0,
    canceled_jobs: 0
  }, NOW);

  assert.equal(summary.status, "ok");
  assert.deepEqual(summary.reasons, []);
  assert.equal(summary.present, true);
  assert.equal(summary.queuedJobs, 0);
  assert.equal(summary.thresholds, defaultMaterializationQueueThresholds);
});

test("normalizeMaterializationQueueSummary flags backlog, old queued jobs, expired leases, and failures", () => {
  const summary = normalizeMaterializationQueueSummary({
    present: true,
    organization_id: "org-a",
    space_id: "space-a",
    namespace: "foundry",
    jobs: 610,
    queued_jobs: 500,
    running_jobs: 30,
    expired_running_jobs: 10,
    failed_jobs: 25,
    succeeded_jobs: 50,
    canceled_jobs: 5,
    oldest_queued_at: "2026-06-18T23:30:00.000Z",
    earliest_lease_until: "2026-06-19T00:10:00.000Z",
    latest_updated_at: "2026-06-19T00:59:00.000Z"
  }, NOW);

  assert.equal(summary.status, "critical");
  assert.deepEqual(summary.reasons, [
    "critical_queue_backlog",
    "critical_expired_running_jobs",
    "critical_failed_jobs",
    "critical_oldest_queued_age"
  ]);
  assert.equal(summary.oldestQueuedAgeMs, 90 * 60 * 1000);
  assert.equal(summary.earliestLeaseUntil, "2026-06-19T00:10:00.000Z");
  assert.equal(summary.latestUpdatedAt, "2026-06-19T00:59:00.000Z");
});

test("normalizeMaterializationQueueSummary reports missing queue table as critical", () => {
  const summary = normalizeMaterializationQueueSummary({
    present: false,
    organization_id: "platform",
    space_id: "platform-default",
    namespace: "foundry"
  }, NOW);

  assert.equal(summary.status, "critical");
  assert.deepEqual(summary.reasons, ["missing_materialization_jobs_table"]);
  assert.equal(summary.present, false);
});

test("normalizes materialization kind rows and sample jobs", () => {
  assert.deepEqual(normalizeMaterializationKindQueueRow({
    kind: "project_resource_compaction",
    jobs: "3",
    queued_jobs: "2",
    running_jobs: "1",
    expired_running_jobs: "1",
    failed_jobs: "0",
    succeeded_jobs: "0",
    canceled_jobs: "0",
    oldest_queued_at: "2026-06-19T00:45:00.000Z",
    latest_updated_at: "2026-06-19T00:50:00.000Z"
  }, NOW), {
    kind: "project_resource_compaction",
    jobs: 3,
    queuedJobs: 2,
    runningJobs: 1,
    expiredRunningJobs: 1,
    failedJobs: 0,
    totalFailedJobs: 0,
    resolvedFailedJobs: 0,
    succeededJobs: 0,
    canceledJobs: 0,
    oldestQueuedAt: "2026-06-19T00:45:00.000Z",
    oldestQueuedAgeMs: 15 * 60 * 1000,
    latestUpdatedAt: "2026-06-19T00:50:00.000Z"
  });

  assert.deepEqual(normalizeMaterializationJobSample({
    job_id: "job-a",
    materialization_id: "project-resource-files:project:p:resource:r",
    kind: "project_resource_compaction",
    status: "running",
    target_kind: "project_resource",
    project_id: "p",
    resource_id: "r",
    object_type_id: null,
    object_set_id: null,
    projection_id: null,
    stream: "project-resource-files",
    runtime_id: null,
    priority: "8",
    queued_at: "2026-06-19T00:45:00.000Z",
    updated_at: "2026-06-19T00:46:00.000Z",
    lease_until: "2026-06-19T00:50:00.000Z",
    worker_id: "worker-a",
    diagnostics: ["lease expired"]
  }), {
    jobId: "job-a",
    materializationId: "project-resource-files:project:p:resource:r",
    kind: "project_resource_compaction",
    status: "running",
    targetKind: "project_resource",
    projectId: "p",
    resourceId: "r",
    priority: 8,
    queuedAt: "2026-06-19T00:45:00.000Z",
    updatedAt: "2026-06-19T00:46:00.000Z",
    leaseUntil: "2026-06-19T00:50:00.000Z",
    workerId: "worker-a",
    stream: "project-resource-files",
    diagnostics: ["lease expired"]
  });
});

test("readPostgresMaterializationQueueStatus sets tenant context and reads queue diagnostics", async () => {
  const queries = [];
  const client = {
    async query(sql, params = []) {
      queries.push({ sql, params });
      if (sql.includes("to_regclass('platform_materialization_jobs')")) {
        return { rows: [{ present: true }] };
      }
      if (sql.includes("set_config('foundry.organization_id'")) {
        return { rows: [] };
      }
      if (sql.includes("group by jobs.kind")) {
        assert.deepEqual(params.slice(0, 3), ["org-a", "space-a", "foundry"]);
        return {
          rows: [{
            kind: "project_resource_compaction",
            jobs: 2,
            queued_jobs: 1,
            running_jobs: 1,
            expired_running_jobs: 1,
            failed_jobs: 0,
            succeeded_jobs: 0,
            canceled_jobs: 0,
            oldest_queued_at: "2026-06-19T00:30:00.000Z",
            latest_updated_at: "2026-06-19T00:40:00.000Z"
          }]
        };
      }
      if (sql.includes("failure_review_status")) {
        assert.equal(params[4], 5);
        assert.match(sql, /platform\.materialization\.failure-review/);
        assert.match(sql, /left join platform_resources reviews/);
        return {
          rows: [{
            job_id: "job-a",
            materialization_id: "project-resource-files:project:p:resource:r",
            kind: "project_resource_compaction",
            status: "running",
            target_kind: "project_resource",
            project_id: "p",
            resource_id: "r",
            priority: 0,
            queued_at: "2026-06-19T00:30:00.000Z",
            updated_at: "2026-06-19T00:40:00.000Z",
            lease_until: "2026-06-19T00:45:00.000Z",
            worker_id: "worker-a",
            diagnostics: ["expired"]
          }]
        };
      }
      if (sql.includes("count(*)::integer as jobs")) {
        assert.deepEqual(params.slice(0, 3), ["org-a", "space-a", "foundry"]);
        return {
          rows: [{
            organization_id: "org-a",
            space_id: "space-a",
            namespace: "foundry",
            jobs: 2,
            queued_jobs: 1,
            running_jobs: 1,
            expired_running_jobs: 1,
            failed_jobs: 0,
            succeeded_jobs: 0,
            canceled_jobs: 0,
            oldest_queued_at: "2026-06-19T00:30:00.000Z",
            earliest_lease_until: "2026-06-19T00:45:00.000Z",
            latest_updated_at: "2026-06-19T00:40:00.000Z"
          }]
        };
      }
      throw new Error(`unexpected SQL: ${sql}`);
    }
  };

  const status = await readPostgresMaterializationQueueStatus(client, {
    organizationId: "org-a",
    spaceId: "space-a",
    namespace: "foundry",
    limit: 5,
    now: NOW
  });

  assert.match(queries[1]?.sql, /set_config\('foundry\.organization_id'/);
  assert.deepEqual(queries[1]?.params, ["org-a", "space-a"]);
  assert.equal(status.status, "attention");
  assert.deepEqual(status.summary.reasons, [
    "expired_running_jobs",
    "oldest_queued_age"
  ]);
  assert.equal(status.kinds[0]?.kind, "project_resource_compaction");
  assert.equal(status.samples[0]?.jobId, "job-a");
});
