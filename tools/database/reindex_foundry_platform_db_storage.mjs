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

export const defaultIndexStorageRebuildOptions = {
  minIndexBytes: 1024 * 1024,
  minDeletedBytes: 1024 * 1024,
  minDeletedPageRatio: 0.2,
  diagnosticLimit: 100,
  limit: 20,
  lockTimeoutMs: 5_000,
  statementTimeoutMs: 15 * 60_000
};

function printHelp() {
  console.log([
    "Foundry PostgreSQL bounded index-storage rebuild",
    "",
    "Usage:",
    "  npm run db:storage:reindex",
    "  npm run db:storage:reindex -- --yes --strict",
    "",
    "Behavior:",
    "  Dry-run by default. Scans only B-tree and GIN indexes on watched ordinary tables and partition leaves.",
    "  Proves deleted-page pressure with pgstatindex/pageinspect inside a rolled-back transaction.",
    "  With --yes, rebuilds only bounded proven candidates using REINDEX INDEX CONCURRENTLY.",
    "  Constraint-backed indexes remain attached; no index is dropped by this tool.",
    "  Lock and statement timeouts are enforced and each result reports physical bytes.",
    "  Prefers FOUNDRY_MIGRATION_DATABASE_URL and never deletes rows or resets database telemetry."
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

export function parseIndexStorageRebuildArgs(args) {
  return {
    execute: args.includes("--yes"),
    strict: args.includes("--strict"),
    minIndexBytes: Math.floor(positiveNumberArg(
      args,
      "--min-index-bytes",
      defaultIndexStorageRebuildOptions.minIndexBytes
    )),
    minDeletedBytes: Math.floor(positiveNumberArg(
      args,
      "--min-deleted-bytes",
      defaultIndexStorageRebuildOptions.minDeletedBytes
    )),
    minDeletedPageRatio: positiveNumberArg(
      args,
      "--min-deleted-page-ratio",
      defaultIndexStorageRebuildOptions.minDeletedPageRatio
    ),
    diagnosticLimit: Math.floor(positiveNumberArg(
      args,
      "--diagnostic-limit",
      defaultIndexStorageRebuildOptions.diagnosticLimit
    )),
    limit: Math.floor(positiveNumberArg(args, "--limit", defaultIndexStorageRebuildOptions.limit)),
    lockTimeoutMs: Math.floor(positiveNumberArg(
      args,
      "--lock-timeout-ms",
      defaultIndexStorageRebuildOptions.lockTimeoutMs
    )),
    statementTimeoutMs: Math.floor(positiveNumberArg(
      args,
      "--statement-timeout-ms",
      defaultIndexStorageRebuildOptions.statementTimeoutMs
    ))
  };
}

export function quoteIndexStorageIdentifier(value) {
  if (!/^[a-z_][a-z0-9_]*$/i.test(value)) {
    throw new Error(`Unsafe index-storage identifier: ${value}`);
  }
  return `"${value.replaceAll("\"", "\"\"")}"`;
}

function numeric(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function normalizeIndexStorageCandidate(row) {
  const indexBytes = numeric(row.index_bytes);
  const blockSize = numeric(row.block_size);
  const deletedPages = numeric(row.deleted_pages);
  const deletedBytes = deletedPages * blockSize;
  return {
    schema: String(row.schema_name),
    rootTable: String(row.root_table),
    table: String(row.table_name),
    index: String(row.index_name),
    method: String(row.index_method),
    indexBytes,
    indexScans: numeric(row.index_scans),
    primary: row.is_primary === true,
    unique: row.is_unique === true,
    constraintBacked: row.constraint_backed === true,
    treeLevel: numeric(row.tree_level),
    internalPages: numeric(row.internal_pages),
    leafPages: numeric(row.leaf_pages),
    emptyPages: numeric(row.empty_pages),
    deletedPages,
    deletedBytes,
    deletedPageRatio: indexBytes > 0 ? deletedBytes / indexBytes : 0,
    averageLeafDensity: numeric(row.avg_leaf_density),
    leafFragmentation: numeric(row.leaf_fragmentation)
  };
}

export function buildIndexStorageRebuildPlan(rows, options = {}) {
  const minIndexBytes = numeric(options.minIndexBytes) || defaultIndexStorageRebuildOptions.minIndexBytes;
  const minDeletedBytes = numeric(options.minDeletedBytes) || defaultIndexStorageRebuildOptions.minDeletedBytes;
  const minDeletedPageRatio = numeric(options.minDeletedPageRatio)
    || defaultIndexStorageRebuildOptions.minDeletedPageRatio;
  const limit = numeric(options.limit) || defaultIndexStorageRebuildOptions.limit;
  const assessed = rows.map(normalizeIndexStorageCandidate);
  const candidates = assessed
    .filter((item) => item.indexBytes >= minIndexBytes)
    .filter((item) => item.deletedBytes >= minDeletedBytes)
    .filter((item) => item.deletedPageRatio >= minDeletedPageRatio)
    .sort((left, right) => right.deletedBytes - left.deletedBytes || left.index.localeCompare(right.index))
    .slice(0, limit);
  return {
    status: candidates.length ? "ready" : "noop",
    minIndexBytes,
    minDeletedBytes,
    minDeletedPageRatio,
    checkedIndexes: assessed.length,
    candidates,
    candidateBytes: candidates.reduce((sum, item) => sum + item.indexBytes, 0),
    provenDeletedPageBytes: candidates.reduce((sum, item) => sum + item.deletedBytes, 0)
  };
}

export function resolveIndexStoragePlanStatus(planStatus) {
  return planStatus === "noop" ? "noop" : "planned";
}

async function loadIndexStorageRows(client, options) {
  await client.query("begin");
  try {
    await client.query("create extension if not exists pgstattuple");
    await client.query("create extension if not exists pageinspect");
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
       ), candidate_indexes as materialized (
         select distinct namespace.nspname as schema_name,
                root.relname as root_table,
                leaf.relname as table_name,
                index_class.oid as index_oid,
                index_class.relname as index_name,
                access_method.amname as index_method,
                format('%I.%I', namespace.nspname, index_class.relname) as qualified_name,
                pg_relation_size(index_class.oid)::bigint as index_bytes,
                (pg_relation_size(index_class.oid)
                  / current_setting('block_size')::bigint)::integer as physical_pages,
                coalesce(index_stats.idx_scan, 0)::bigint as index_scans,
                index_meta.indisprimary as is_primary,
                index_meta.indisunique as is_unique,
                exists(select 1 from pg_constraint constraint_row
                       where constraint_row.conindid = index_class.oid) as constraint_backed
         from watched
         join pg_class root on root.oid = watched.root_oid
         join pg_class leaf on leaf.oid = watched.leaf_oid
         join pg_namespace namespace on namespace.oid = leaf.relnamespace
         join pg_index index_meta on index_meta.indrelid = leaf.oid
         join pg_class index_class on index_class.oid = index_meta.indexrelid
         join pg_am access_method on access_method.oid = index_class.relam
         left join pg_stat_user_indexes index_stats on index_stats.indexrelid = index_class.oid
         where leaf.relkind = 'r'
           and access_method.amname in ('btree', 'gin')
           and index_meta.indisvalid
           and index_meta.indisready
           and not index_meta.indisexclusion
           and pg_relation_size(index_class.oid) >= $2::bigint
         order by index_bytes desc, index_class.relname asc
         limit $3::integer
       ), btree_rows as (
         select candidate.schema_name,
                candidate.root_table,
                candidate.table_name,
                candidate.index_name,
                candidate.index_method,
                candidate.index_bytes,
                candidate.index_scans,
                candidate.is_primary,
                candidate.is_unique,
                candidate.constraint_backed,
                current_setting('block_size')::bigint as block_size,
                index_stats.tree_level,
                index_stats.internal_pages,
                index_stats.leaf_pages,
                index_stats.empty_pages,
                index_stats.deleted_pages,
                index_stats.avg_leaf_density,
                index_stats.leaf_fragmentation
         from candidate_indexes candidate
         cross join lateral pgstatindex(candidate.index_oid::regclass) index_stats
         where candidate.index_method = 'btree'
       ), gin_page_rows as (
         select candidate.*,
                current_setting('block_size')::bigint as block_size,
                page_info.flags
         from candidate_indexes candidate
         cross join lateral generate_series(
           1,
           candidate.physical_pages - 1
         ) page(block_number)
         cross join lateral gin_page_opaque_info(
           get_raw_page(candidate.qualified_name, page.block_number)
         ) page_info
         where candidate.index_method = 'gin'
       ), gin_rows as (
         select schema_name,
                root_table,
                table_name,
                index_name,
                index_method,
                index_bytes,
                index_scans,
                is_primary,
                is_unique,
                constraint_backed,
                max(block_size)::bigint as block_size,
                0::integer as tree_level,
                0::bigint as internal_pages,
                count(*) filter (where 'leaf' = any(flags))::bigint as leaf_pages,
                0::bigint as empty_pages,
                count(*) filter (where 'deleted' = any(flags))::bigint as deleted_pages,
                0::double precision as avg_leaf_density,
                0::double precision as leaf_fragmentation
         from gin_page_rows
         group by schema_name,
                  root_table,
                  table_name,
                  index_name,
                  index_method,
                  index_bytes,
                  index_scans,
                  is_primary,
                  is_unique,
                  constraint_backed
       )
       select * from btree_rows
       union all
       select * from gin_rows
       order by index_bytes desc, index_name asc`,
      [
        storageWatchTables.map((item) => item.table),
        options.minIndexBytes,
        options.diagnosticLimit
      ]
    );
    return result.rows;
  } finally {
    await client.query("rollback");
  }
}

async function indexBytes(client, schema, index) {
  const qualified = `${quoteIndexStorageIdentifier(schema)}.${quoteIndexStorageIdentifier(index)}`;
  const result = await client.query(
    "select pg_relation_size($1::regclass)::bigint as index_bytes",
    [qualified]
  );
  return numeric(result.rows[0]?.index_bytes);
}

export function summarizeIndexStorageRebuild(plan, results) {
  const failed = results.filter((item) => item.status === "failed");
  const beforeBytes = results.reduce((sum, item) => sum + numeric(item.beforeBytes), 0);
  const afterBytes = results.reduce((sum, item) => sum + numeric(item.afterBytes), 0);
  return {
    status: failed.length ? "attention" : "ok",
    candidateIndexes: plan.candidates.length,
    rebuiltIndexes: results.filter((item) => item.status === "rebuilt").length,
    failedIndexes: failed.length,
    beforeBytes,
    afterBytes,
    reclaimedBytes: Math.max(0, beforeBytes - afterBytes)
  };
}

export async function rebuildPostgresIndexStorage(client, options = {}) {
  const resolved = {
    ...defaultIndexStorageRebuildOptions,
    ...options
  };
  const rows = await loadIndexStorageRows(client, resolved);
  const plan = buildIndexStorageRebuildPlan(rows, resolved);
  if (!resolved.execute || plan.status === "noop") {
    return {
      mode: resolved.execute ? "apply" : "dry-run",
      status: resolveIndexStoragePlanStatus(plan.status),
      plan,
      results: []
    };
  }

  await client.query("select set_config('lock_timeout', $1, false)", [`${resolved.lockTimeoutMs}ms`]);
  await client.query("select set_config('statement_timeout', $1, false)", [
    `${resolved.statementTimeoutMs}ms`
  ]);
  const results = [];
  for (const candidate of plan.candidates) {
    const beforeBytes = await indexBytes(client, candidate.schema, candidate.index);
    try {
      const qualified = `${quoteIndexStorageIdentifier(candidate.schema)}.${quoteIndexStorageIdentifier(candidate.index)}`;
      await client.query(`reindex index concurrently ${qualified}`);
      const afterBytes = await indexBytes(client, candidate.schema, candidate.index);
      results.push({
        rootTable: candidate.rootTable,
        table: candidate.table,
        index: candidate.index,
        status: "rebuilt",
        beforeBytes,
        afterBytes,
        reclaimedBytes: Math.max(0, beforeBytes - afterBytes),
        previousIndexScans: candidate.indexScans
      });
    } catch (error) {
      results.push({
        rootTable: candidate.rootTable,
        table: candidate.table,
        index: candidate.index,
        status: "failed",
        beforeBytes,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }
  const summary = summarizeIndexStorageRebuild(plan, results);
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
  const options = parseIndexStorageRebuildArgs(args);
  const database = resolveFoundryPlatformMaintenanceDatabaseUrl();
  if (!database) throw new Error(foundryPlatformMaintenanceDatabaseUrlRequirement);
  const pool = new Pool({ connectionString: database.connectionString, max: 1 });
  const client = await pool.connect();
  try {
    const result = await rebuildPostgresIndexStorage(client, options);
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
