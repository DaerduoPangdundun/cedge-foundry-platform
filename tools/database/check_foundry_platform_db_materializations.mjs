import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";

const { Pool } = pg;

const DEFAULT_ORGANIZATION_ID = "platform";
const DEFAULT_SPACE_ID = "platform-default";
const DEFAULT_NAMESPACE = "foundry";

export const defaultMaterializationQueueThresholds = {
  warnQueuedJobs: 50,
  criticalQueuedJobs: 500,
  warnExpiredRunningJobs: 1,
  criticalExpiredRunningJobs: 10,
  warnFailedJobs: 1,
  criticalFailedJobs: 25,
  warnOldestQueuedAgeMs: 15 * 60 * 1000,
  criticalOldestQueuedAgeMs: 60 * 60 * 1000
};

function printHelp() {
  console.log([
    "Foundry PostgreSQL materialization queue status check",
    "",
    "Usage:",
    "  npm run db:materializations:status",
    "  npm run db:materializations:status -- --strict",
    "  npm run db:materializations:status -- --namespace foundry --limit 25",
    "  npm run db:materializations:status -- --organization-id platform --space-id platform-default",
    "  npm run db:materializations:status:help",
    "  npm run db:materializations:status:test",
    "",
    "Behavior:",
    "  Runs read-only backlog, expired-lease, failure, and oldest-queued diagnostics for platform_materialization_jobs.",
    "  Uses tenant session settings before reading so FORCE RLS sees the requested organization and space.",
    "  Reports aggregate status, per-kind queue pressure, and bounded queued/running/failed job samples.",
    "  Does not claim jobs, mutate leases, retry failures, cancel jobs, or prune terminal records.",
    "  Without --strict, attention findings are reported as JSON but do not fail the command.",
    "",
    "Exit codes:",
    "  0  Diagnostics completed. With --strict, materialization queue status is ok.",
    "  1  With --strict, one or more materialization queue diagnostics need attention.",
    "",
    "Requires FOUNDRY_DATABASE_URL or DATABASE_URL."
  ].join("\n"));
}

async function loadDotEnv(path) {
  try {
    const raw = await readFile(path, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const index = trimmed.indexOf("=");
      if (index <= 0) continue;
      const key = trimmed.slice(0, index).trim();
      const value = trimmed.slice(index + 1).trim();
      if (!process.env[key]) {
        process.env[key] = value;
      }
    }
  } catch {
    return;
  }
}

function stringArg(args, name, fallback) {
  const index = args.indexOf(name);
  const value = index >= 0 ? args[index + 1] : undefined;
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function positiveIntegerArg(args, name, fallback, max = 100_000) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) && value > 0 ? Math.min(Math.floor(value), max) : fallback;
}

export function parseMaterializationQueueStatusArgs(args) {
  return {
    strict: args.includes("--strict"),
    organizationId: stringArg(args, "--organization-id", DEFAULT_ORGANIZATION_ID),
    spaceId: stringArg(args, "--space-id", DEFAULT_SPACE_ID),
    namespace: stringArg(args, "--namespace", DEFAULT_NAMESPACE),
    limit: positiveIntegerArg(args, "--limit", 50, 500)
  };
}

function numberValue(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function nullableIso(value) {
  if (!value) return undefined;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function ageMs(value, now) {
  const iso = nullableIso(value);
  if (!iso) return undefined;
  return Math.max(0, now.getTime() - Date.parse(iso));
}

function statusFromReasons(reasons) {
  if (reasons.some((reason) => reason.startsWith("critical_"))) return "critical";
  return reasons.length ? "attention" : "ok";
}

export function normalizeMaterializationQueueSummary(
  row,
  now = new Date(),
  thresholds = defaultMaterializationQueueThresholds
) {
  if (!row?.present) {
    return {
      status: "critical",
      reasons: ["missing_materialization_jobs_table"],
      thresholds,
      organizationId: row?.organization_id,
      spaceId: row?.space_id,
      namespace: row?.namespace,
      present: false,
      jobs: 0,
      queuedJobs: 0,
      runningJobs: 0,
      expiredRunningJobs: 0,
      failedJobs: 0,
      succeededJobs: 0,
      canceledJobs: 0
    };
  }

  const queuedJobs = numberValue(row.queued_jobs);
  const runningJobs = numberValue(row.running_jobs);
  const expiredRunningJobs = numberValue(row.expired_running_jobs);
  const failedJobs = numberValue(row.failed_jobs);
  const oldestQueuedAgeMs = ageMs(row.oldest_queued_at, now);
  const reasons = [];

  if (queuedJobs >= thresholds.criticalQueuedJobs) reasons.push("critical_queue_backlog");
  else if (queuedJobs >= thresholds.warnQueuedJobs) reasons.push("queue_backlog");

  if (expiredRunningJobs >= thresholds.criticalExpiredRunningJobs) reasons.push("critical_expired_running_jobs");
  else if (expiredRunningJobs >= thresholds.warnExpiredRunningJobs) reasons.push("expired_running_jobs");

  if (failedJobs >= thresholds.criticalFailedJobs) reasons.push("critical_failed_jobs");
  else if (failedJobs >= thresholds.warnFailedJobs) reasons.push("failed_jobs");

  if (oldestQueuedAgeMs !== undefined && oldestQueuedAgeMs >= thresholds.criticalOldestQueuedAgeMs) {
    reasons.push("critical_oldest_queued_age");
  } else if (oldestQueuedAgeMs !== undefined && oldestQueuedAgeMs >= thresholds.warnOldestQueuedAgeMs) {
    reasons.push("oldest_queued_age");
  }

  return {
    status: statusFromReasons(reasons),
    reasons,
    thresholds,
    organizationId: row.organization_id,
    spaceId: row.space_id,
    namespace: row.namespace,
    present: true,
    jobs: numberValue(row.jobs),
    queuedJobs,
    runningJobs,
    expiredRunningJobs,
    failedJobs,
    totalFailedJobs: numberValue(row.total_failed_jobs, failedJobs),
    resolvedFailedJobs: numberValue(row.resolved_failed_jobs),
    succeededJobs: numberValue(row.succeeded_jobs),
    canceledJobs: numberValue(row.canceled_jobs),
    oldestQueuedAt: nullableIso(row.oldest_queued_at),
    oldestQueuedAgeMs,
    earliestLeaseUntil: nullableIso(row.earliest_lease_until),
    latestUpdatedAt: nullableIso(row.latest_updated_at)
  };
}

export function normalizeMaterializationKindQueueRow(row, now = new Date()) {
  return {
    kind: row.kind,
    jobs: numberValue(row.jobs),
    queuedJobs: numberValue(row.queued_jobs),
    runningJobs: numberValue(row.running_jobs),
    expiredRunningJobs: numberValue(row.expired_running_jobs),
    failedJobs: numberValue(row.failed_jobs),
    totalFailedJobs: numberValue(row.total_failed_jobs, numberValue(row.failed_jobs)),
    resolvedFailedJobs: numberValue(row.resolved_failed_jobs),
    succeededJobs: numberValue(row.succeeded_jobs),
    canceledJobs: numberValue(row.canceled_jobs),
    oldestQueuedAt: nullableIso(row.oldest_queued_at),
    oldestQueuedAgeMs: ageMs(row.oldest_queued_at, now),
    latestUpdatedAt: nullableIso(row.latest_updated_at)
  };
}

export function normalizeMaterializationJobSample(row) {
  return {
    jobId: row.job_id,
    materializationId: row.materialization_id,
    kind: row.kind,
    status: row.status,
    targetKind: row.target_kind,
    ...(row.project_id ? { projectId: row.project_id } : {}),
    ...(row.resource_id ? { resourceId: row.resource_id } : {}),
    ...(row.object_type_id ? { objectTypeId: row.object_type_id } : {}),
    ...(row.object_set_id ? { objectSetId: row.object_set_id } : {}),
    ...(row.projection_id ? { projectionId: row.projection_id } : {}),
    ...(row.stream ? { stream: row.stream } : {}),
    ...(row.runtime_id ? { runtimeId: row.runtime_id } : {}),
    priority: numberValue(row.priority),
    queuedAt: nullableIso(row.queued_at),
    updatedAt: nullableIso(row.updated_at),
    leaseUntil: nullableIso(row.lease_until),
    ...(row.worker_id ? { workerId: row.worker_id } : {}),
    diagnostics: Array.isArray(row.diagnostics) ? row.diagnostics : [],
    ...(row.failure_review_status ? { failureReviewStatus: row.failure_review_status } : {})
  };
}

async function setTenantContext(client, options) {
  await client.query(
    "select set_config('foundry.organization_id', $1, true), set_config('foundry.space_id', $2, true)",
    [options.organizationId, options.spaceId]
  );
}

async function materializationJobsTablePresent(client) {
  const result = await client.query("select to_regclass('platform_materialization_jobs') is not null as present");
  return Boolean(result.rows[0]?.present);
}

async function loadMaterializationQueueSummaryRow(client, options, nowIso) {
  const result = await client.query(
    `select $1::text as organization_id,
            $2::text as space_id,
            $3::text as namespace,
            count(*)::integer as jobs,
            count(*) filter (where jobs.status = 'queued')::integer as queued_jobs,
            count(*) filter (where jobs.status = 'running')::integer as running_jobs,
            count(*) filter (where jobs.status = 'running' and jobs.lease_until <= $4::timestamptz)::integer as expired_running_jobs,
            count(*) filter (where jobs.status = 'failed' and coalesce(reviews.body->>'status', 'open') <> 'resolved')::integer as failed_jobs,
            count(*) filter (where jobs.status = 'failed')::integer as total_failed_jobs,
            count(*) filter (where jobs.status = 'failed' and reviews.body->>'status' = 'resolved')::integer as resolved_failed_jobs,
            count(*) filter (where jobs.status = 'succeeded')::integer as succeeded_jobs,
            count(*) filter (where jobs.status = 'canceled')::integer as canceled_jobs,
            min(jobs.queued_at) filter (where jobs.status = 'queued') as oldest_queued_at,
            min(jobs.lease_until) filter (where jobs.status = 'running') as earliest_lease_until,
            max(jobs.updated_at) as latest_updated_at
     from platform_materialization_jobs jobs
     left join platform_resources reviews
       on reviews.organization_id = jobs.organization_id
      and reviews.space_id = jobs.space_id
      and reviews.namespace = jobs.namespace
      and reviews.kind_id = 'platform.materialization.failure-review'
      and reviews.resource_id = 'materialization-failure-review/' || jobs.job_id
     where jobs.organization_id = $1
       and jobs.space_id = $2
       and jobs.namespace = $3`,
    [options.organizationId, options.spaceId, options.namespace, nowIso]
  );
  return {
    present: true,
    ...result.rows[0]
  };
}

async function loadMaterializationKindQueueRows(client, options, nowIso) {
  const result = await client.query(
    `select jobs.kind,
            count(*)::integer as jobs,
            count(*) filter (where jobs.status = 'queued')::integer as queued_jobs,
            count(*) filter (where jobs.status = 'running')::integer as running_jobs,
            count(*) filter (where jobs.status = 'running' and jobs.lease_until <= $4::timestamptz)::integer as expired_running_jobs,
            count(*) filter (where jobs.status = 'failed' and coalesce(reviews.body->>'status', 'open') <> 'resolved')::integer as failed_jobs,
            count(*) filter (where jobs.status = 'failed')::integer as total_failed_jobs,
            count(*) filter (where jobs.status = 'failed' and reviews.body->>'status' = 'resolved')::integer as resolved_failed_jobs,
            count(*) filter (where jobs.status = 'succeeded')::integer as succeeded_jobs,
            count(*) filter (where jobs.status = 'canceled')::integer as canceled_jobs,
            min(jobs.queued_at) filter (where jobs.status = 'queued') as oldest_queued_at,
            max(jobs.updated_at) as latest_updated_at
     from platform_materialization_jobs jobs
     left join platform_resources reviews
       on reviews.organization_id = jobs.organization_id
      and reviews.space_id = jobs.space_id
      and reviews.namespace = jobs.namespace
      and reviews.kind_id = 'platform.materialization.failure-review'
      and reviews.resource_id = 'materialization-failure-review/' || jobs.job_id
     where jobs.organization_id = $1
       and jobs.space_id = $2
       and jobs.namespace = $3
     group by jobs.kind
     order by queued_jobs desc, running_jobs desc, failed_jobs desc, kind asc`,
    [options.organizationId, options.spaceId, options.namespace, nowIso]
  );
  return result.rows;
}

async function loadMaterializationJobSamples(client, options, nowIso) {
  const result = await client.query(
    `select jobs.job_id,
            jobs.materialization_id,
            jobs.kind,
            jobs.status,
            jobs.target_kind,
            jobs.project_id,
            jobs.resource_id,
            jobs.object_type_id,
            jobs.object_set_id,
            jobs.projection_id,
            jobs.stream,
            jobs.runtime_id,
            jobs.priority,
            jobs.queued_at,
            jobs.updated_at,
            jobs.lease_until,
            jobs.worker_id,
            jobs.diagnostics,
            reviews.body->>'status' as failure_review_status
     from platform_materialization_jobs jobs
     left join platform_resources reviews
       on reviews.organization_id = jobs.organization_id
      and reviews.space_id = jobs.space_id
      and reviews.namespace = jobs.namespace
      and reviews.kind_id = 'platform.materialization.failure-review'
      and reviews.resource_id = 'materialization-failure-review/' || jobs.job_id
     where jobs.organization_id = $1
       and jobs.space_id = $2
       and jobs.namespace = $3
       and (
         jobs.status in ('queued', 'running')
         or (jobs.status = 'failed' and coalesce(reviews.body->>'status', 'open') <> 'resolved')
       )
     order by case
                when jobs.status = 'running' and jobs.lease_until <= $4::timestamptz then 0
                when jobs.status = 'queued' then 1
                when jobs.status = 'failed' then 2
                else 3
              end,
              jobs.priority desc,
              jobs.queued_at asc,
              jobs.job_id asc
     limit $5`,
    [options.organizationId, options.spaceId, options.namespace, nowIso, options.limit]
  );
  return result.rows;
}

export async function readPostgresMaterializationQueueStatus(client, options = {}) {
  const resolved = {
    organizationId: options.organizationId ?? DEFAULT_ORGANIZATION_ID,
    spaceId: options.spaceId ?? DEFAULT_SPACE_ID,
    namespace: options.namespace ?? DEFAULT_NAMESPACE,
    limit: Math.max(1, Math.min(Number(options.limit ?? 50), 500))
  };
  const now = options.now instanceof Date ? options.now : new Date(options.now ?? Date.now());
  const nowIso = now.toISOString();

  const present = await materializationJobsTablePresent(client);
  if (!present) {
    const summary = normalizeMaterializationQueueSummary({
      present: false,
      organization_id: resolved.organizationId,
      space_id: resolved.spaceId,
      namespace: resolved.namespace
    }, now);
    return {
      status: summary.status,
      summary,
      kinds: [],
      samples: []
    };
  }

  await setTenantContext(client, resolved);
  const summaryRow = await loadMaterializationQueueSummaryRow(client, resolved, nowIso);
  const kindRows = await loadMaterializationKindQueueRows(client, resolved, nowIso);
  const sampleRows = await loadMaterializationJobSamples(client, resolved, nowIso);
  const summary = normalizeMaterializationQueueSummary(summaryRow, now, options.thresholds);
  return {
    status: summary.status,
    summary,
    kinds: kindRows.map((row) => normalizeMaterializationKindQueueRow(row, now)),
    samples: sampleRows.map(normalizeMaterializationJobSample)
  };
}

async function withReadOnlyTransaction(client, callback) {
  let transactionStarted = false;
  try {
    await client.query("begin transaction read only");
    transactionStarted = true;
    const result = await callback();
    await client.query("commit");
    transactionStarted = false;
    return result;
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("rollback");
      } catch {
        // Preserve the original diagnostic error.
      }
    }
    throw error;
  }
}

function isMainModule() {
  return process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) {
    printHelp();
    return;
  }
  const options = parseMaterializationQueueStatusArgs(args);
  const root = resolveRepoRoot(process.cwd());
  await loadDotEnv(join(root, ".env"));

  const connectionString = process.env.FOUNDRY_DATABASE_URL || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("FOUNDRY_DATABASE_URL or DATABASE_URL is required.");
  }

  const pool = new Pool({ connectionString, max: 1 });
  const client = await pool.connect();
  try {
    const status = await withReadOnlyTransaction(client, () =>
      readPostgresMaterializationQueueStatus(client, options)
    );
    console.log(JSON.stringify({
      checkedAt: new Date().toISOString(),
      strict: options.strict,
      ...status
    }, null, 2));
    if (options.strict && status.status !== "ok") {
      process.exitCode = 1;
    }
  } finally {
    client.release();
    await pool.end();
  }
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
