import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import { storageWatchTables } from "./check_foundry_platform_db_storage.mjs";
import {
  foundryPlatformMaintenanceDatabaseUrlRequirement,
  resolveFoundryPlatformMaintenanceDatabaseUrl
} from "./foundry_platform_db_connection.mjs";

const { Pool } = pg;

export const defaultStorageCompactionOptions = {
  minTotalBytes: 8 * 1024 * 1024,
  minFreeBytes: 4 * 1024 * 1024,
  minFreePercent: 80,
  lockTimeoutMs: 5_000,
  statementTimeoutMs: 15 * 60_000,
  limit: 10
};

function printHelp() {
  console.log([
    "Foundry PostgreSQL bounded non-empty storage compaction",
    "",
    "Usage:",
    "  npm run db:storage:compact",
    "  npm run db:storage:compact -- --yes --strict",
    "",
    "Behavior:",
    "  Dry-run by default. Scans only watched ordinary tables and partition leaves.",
    "  Proves heap free-space pressure with pgstattuple_approx inside a rolled-back transaction.",
    "  Never compacts empty relations; use db:storage:reclaim-empty for those.",
    "  With --yes, VACUUM FULL ANALYZE rewrites only bounded proven candidates.",
    "  VACUUM FULL requires an exclusive relation lock; lock and statement timeouts are enforced.",
    "  Prefers FOUNDRY_MIGRATION_DATABASE_URL and never deletes rows or resets telemetry."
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
      if (!process.env[key]) process.env[key] = value;
    }
  } catch {
    // A repository .env file is optional.
  }
}

function positiveNumberArg(args, name, fallback) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export function parseStorageCompactionArgs(args) {
  return {
    execute: args.includes("--yes"),
    strict: args.includes("--strict"),
    minTotalBytes: Math.floor(positiveNumberArg(
      args,
      "--min-total-bytes",
      defaultStorageCompactionOptions.minTotalBytes
    )),
    minFreeBytes: Math.floor(positiveNumberArg(
      args,
      "--min-free-bytes",
      defaultStorageCompactionOptions.minFreeBytes
    )),
    minFreePercent: positiveNumberArg(
      args,
      "--min-free-percent",
      defaultStorageCompactionOptions.minFreePercent
    ),
    lockTimeoutMs: Math.floor(positiveNumberArg(
      args,
      "--lock-timeout-ms",
      defaultStorageCompactionOptions.lockTimeoutMs
    )),
    statementTimeoutMs: Math.floor(positiveNumberArg(
      args,
      "--statement-timeout-ms",
      defaultStorageCompactionOptions.statementTimeoutMs
    )),
    limit: Math.floor(positiveNumberArg(args, "--limit", defaultStorageCompactionOptions.limit))
  };
}

export function quoteStorageCompactionIdentifier(value) {
  if (!/^[a-z_][a-z0-9_]*$/i.test(value)) {
    throw new Error(`Unsafe storage-compaction relation identifier: ${value}`);
  }
  return `"${value.replaceAll("\"", "\"\"")}"`;
}

function numeric(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function normalizeStorageCompactionCandidate(row) {
  return {
    rootTable: String(row.root_table),
    relation: String(row.relation),
    totalBytes: numeric(row.total_bytes),
    tableBytes: numeric(row.table_bytes),
    indexBytes: numeric(row.index_bytes),
    estimatedLiveRows: numeric(row.estimated_live_rows),
    approximateTupleCount: numeric(row.approx_tuple_count),
    approximateTuplePercent: numeric(row.approx_tuple_percent),
    deadTupleCount: numeric(row.dead_tuple_count),
    deadTuplePercent: numeric(row.dead_tuple_percent),
    freeBytes: numeric(row.approx_free_space),
    freePercent: numeric(row.approx_free_percent),
    toastTotalBytes: numeric(row.toast_total_bytes),
    toastTupleCount: numeric(row.toast_tuple_count),
    toastDeadTupleCount: numeric(row.toast_dead_tuple_count),
    toastDeadTuplePercent: numeric(row.toast_dead_tuple_percent),
    toastFreeBytes: numeric(row.toast_free_space),
    toastFreePercent: numeric(row.toast_free_percent)
  };
}

export function buildStorageCompactionPlan(rows, options = {}) {
  const minTotalBytes = numeric(options.minTotalBytes) || defaultStorageCompactionOptions.minTotalBytes;
  const minFreeBytes = numeric(options.minFreeBytes) || defaultStorageCompactionOptions.minFreeBytes;
  const minFreePercent = numeric(options.minFreePercent) || defaultStorageCompactionOptions.minFreePercent;
  const limit = numeric(options.limit) || defaultStorageCompactionOptions.limit;
  const assessed = rows.map(normalizeStorageCompactionCandidate);
  const candidates = assessed
    .filter((item) => item.approximateTupleCount > 0)
    .filter((item) => item.totalBytes >= minTotalBytes)
    .filter((item) => (
      (item.freeBytes >= minFreeBytes && item.freePercent >= minFreePercent)
      || (item.toastFreeBytes >= minFreeBytes && item.toastFreePercent >= minFreePercent)
    ))
    .sort((left, right) => right.totalBytes - left.totalBytes || left.relation.localeCompare(right.relation))
    .slice(0, limit);
  return {
    status: candidates.length ? "ready" : "noop",
    minTotalBytes,
    minFreeBytes,
    minFreePercent,
    checkedRelations: assessed.length,
    candidates,
    candidateBytes: candidates.reduce((sum, item) => sum + item.totalBytes, 0),
    provenHeapFreeBytes: candidates.reduce((sum, item) => sum + item.freeBytes, 0),
    provenToastFreeBytes: candidates.reduce((sum, item) => sum + item.toastFreeBytes, 0)
  };
}

export function resolveStorageCompactionPlanStatus(planStatus) {
  return planStatus === "noop" ? "noop" : "planned";
}

async function loadStorageCompactionRows(client, minTotalBytes) {
  await client.query("begin");
  try {
    await client.query("create extension if not exists pgstattuple");
    const result = await client.query(
      `with recursive watched(root_oid, leaf_oid) as (
         select cls.oid, cls.oid
         from pg_class cls
         join pg_namespace namespace
           on namespace.oid = cls.relnamespace
          and namespace.nspname = current_schema()
         where cls.relname = any($1::text[])
           and cls.relkind in ('r', 'p')
         union all
         select watched.root_oid, inheritance.inhrelid
         from watched
         join pg_inherits inheritance on inheritance.inhparent = watched.leaf_oid
       ), candidate_relations as materialized (
         select distinct root.relname as root_table,
                leaf.oid,
                leaf.reltoastrelid as toast_oid,
                leaf.relname as relation,
                pg_total_relation_size(leaf.oid)::bigint as total_bytes,
                pg_relation_size(leaf.oid)::bigint as table_bytes,
                pg_indexes_size(leaf.oid)::bigint as index_bytes,
                case when leaf.reltoastrelid = 0 then 0
                     else pg_total_relation_size(leaf.reltoastrelid)
                end::bigint as toast_total_bytes,
                coalesce(stats.n_live_tup, 0)::bigint as estimated_live_rows
         from watched
         join pg_class root on root.oid = watched.root_oid
         join pg_class leaf on leaf.oid = watched.leaf_oid
         left join pg_stat_user_tables stats on stats.relid = leaf.oid
         where leaf.relkind = 'r'
           and pg_total_relation_size(leaf.oid) >= $2::bigint
       )
       select candidate.root_table,
              candidate.relation,
              candidate.total_bytes,
              candidate.table_bytes,
              candidate.index_bytes,
              candidate.estimated_live_rows,
              tuple_stats.approx_tuple_count,
              tuple_stats.approx_tuple_percent,
              tuple_stats.dead_tuple_count,
              tuple_stats.dead_tuple_percent,
              tuple_stats.approx_free_space,
              tuple_stats.approx_free_percent,
              candidate.toast_total_bytes,
              coalesce(toast_stats.approx_tuple_count, 0) as toast_tuple_count,
              coalesce(toast_stats.dead_tuple_count, 0) as toast_dead_tuple_count,
              coalesce(toast_stats.dead_tuple_percent, 0) as toast_dead_tuple_percent,
              coalesce(toast_stats.approx_free_space, 0) as toast_free_space,
              coalesce(toast_stats.approx_free_percent, 0) as toast_free_percent
       from candidate_relations candidate
       cross join lateral pgstattuple_approx(candidate.oid::regclass) tuple_stats
       left join lateral pgstattuple_approx(
         nullif(candidate.toast_oid, 0)::regclass
       ) toast_stats on candidate.toast_oid <> 0
       order by candidate.total_bytes desc, candidate.relation asc`,
      [storageWatchTables.map((item) => item.table), minTotalBytes]
    );
    return result.rows;
  } finally {
    await client.query("rollback");
  }
}

async function relationTotalBytes(client, relation) {
  const result = await client.query(
    "select pg_total_relation_size($1::regclass)::bigint as total_bytes",
    [relation]
  );
  return numeric(result.rows[0]?.total_bytes);
}

export function summarizeStorageCompaction(plan, results) {
  const failed = results.filter((item) => item.status === "failed");
  const beforeBytes = results.reduce((sum, item) => sum + numeric(item.beforeBytes), 0);
  const afterBytes = results.reduce((sum, item) => sum + numeric(item.afterBytes), 0);
  return {
    status: failed.length ? "attention" : "ok",
    candidateRelations: plan.candidates.length,
    compactedRelations: results.filter((item) => item.status === "compacted").length,
    failedRelations: failed.length,
    beforeBytes,
    afterBytes,
    reclaimedBytes: Math.max(0, beforeBytes - afterBytes)
  };
}

export async function compactPostgresStorage(client, options = {}) {
  const rows = await loadStorageCompactionRows(
    client,
    numeric(options.minTotalBytes) || defaultStorageCompactionOptions.minTotalBytes
  );
  const plan = buildStorageCompactionPlan(rows, options);
  if (!options.execute || plan.status === "noop") {
    return {
      mode: options.execute ? "apply" : "dry-run",
      status: resolveStorageCompactionPlanStatus(plan.status),
      plan,
      results: []
    };
  }

  await client.query("select set_config('lock_timeout', $1, false)", [
    `${numeric(options.lockTimeoutMs) || defaultStorageCompactionOptions.lockTimeoutMs}ms`
  ]);
  await client.query("select set_config('statement_timeout', $1, false)", [
    `${numeric(options.statementTimeoutMs) || defaultStorageCompactionOptions.statementTimeoutMs}ms`
  ]);
  const results = [];
  for (const candidate of plan.candidates) {
    const beforeBytes = await relationTotalBytes(client, candidate.relation);
    try {
      await client.query(
        `vacuum (full, analyze) ${quoteStorageCompactionIdentifier(candidate.relation)}`
      );
      const afterBytes = await relationTotalBytes(client, candidate.relation);
      results.push({
        rootTable: candidate.rootTable,
        relation: candidate.relation,
        status: "compacted",
        beforeBytes,
        afterBytes,
        reclaimedBytes: Math.max(0, beforeBytes - afterBytes)
      });
    } catch (error) {
      results.push({
        rootTable: candidate.rootTable,
        relation: candidate.relation,
        status: "failed",
        beforeBytes,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }
  const summary = summarizeStorageCompaction(plan, results);
  return { mode: "apply", status: summary.status, plan, results, summary };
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
  const root = resolveRepoRoot(process.cwd());
  await loadDotEnv(resolve(join(root, ".env")));
  const options = parseStorageCompactionArgs(args);
  const database = resolveFoundryPlatformMaintenanceDatabaseUrl();
  if (!database) throw new Error(foundryPlatformMaintenanceDatabaseUrlRequirement);
  const pool = new Pool({ connectionString: database.connectionString, max: 1 });
  const client = await pool.connect();
  try {
    const result = await compactPostgresStorage(client, options);
    console.log(JSON.stringify({
      checkedAt: new Date().toISOString(),
      databaseUrlSource: database.source,
      strict: options.strict,
      ...result
    }, null, 2));
    if (options.strict && !["ok", "noop"].includes(result.status)) process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
