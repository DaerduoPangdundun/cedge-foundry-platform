import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

import { resolveRepoRoot } from "../database/check_foundry_platform_db_schema.mjs";
import {
  foundryPlatformMaintenanceDatabaseUrlRequirement,
  resolveFoundryPlatformMaintenanceDatabaseUrl
} from "../database/foundry_platform_db_connection.mjs";

const { Pool } = pg;

export const defaultArchivedProjectResourcePurgeOptions = {
  retentionDays: 20,
  batchSize: 500,
  lockTimeoutMs: 5000,
  idleInTransactionSessionTimeoutMs: 30000,
  organizationId: "platform",
  spaceId: "platform-default",
  namespace: "foundry"
};

export const projectResourceDirectDependentTables = [
  "platform_data_connection_writeback_proposals",
  "platform_data_connection_sync_schedules",
  "platform_data_connection_source_mirrors",
  "platform_data_connection_source_mirror_checkpoints",
  "platform_data_connection_mirror_schema_snapshots",
  "platform_data_connection_mirror_schema_reviews",
  "platform_executions",
  "platform_project_resource_file_manifests",
  "platform_project_resource_file_branches",
  "platform_project_resource_file_transactions",
  "platform_project_resource_file_transaction_refs",
  "platform_project_resource_file_summary",
  "platform_project_resource_files"
];

function printHelp() {
  console.log([
    "Foundry archived project resource purge",
    "",
    "Usage:",
    "  npm run db:project-resources:purge-archived",
    "  npm run db:project-resources:purge-archived -- --yes",
    "  npm run db:project-resources:purge-archived -- --yes --retention-days 20 --batch-size 500",
    "  npm run db:project-resources:purge-archived -- --namespace foundry --organization-id platform --space-id platform-default",
    "",
    "Behavior:",
    "  Defaults to dry-run. With --yes, deletes archived project resources older than the retention cutoff.",
    "  Deletes scoped project-resource active state, file rows, Data Connection mirror state, schedules, rows, and run evidence.",
    "  Refreshes project resource summaries for affected projects after the purge.",
    "",
    "Prefers FOUNDRY_MIGRATION_DATABASE_URL; FOUNDRY_DATABASE_URL and DATABASE_URL are development fallbacks."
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
    return;
  }
}

function positiveIntegerArg(args, name, fallback, max = 100_000) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) && value >= 0 ? Math.min(Math.floor(value), max) : fallback;
}

function stringArg(args, name, fallback) {
  const index = args.indexOf(name);
  const value = index >= 0 ? args[index + 1] : undefined;
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

export function parseArchivedProjectResourcePurgeArgs(args) {
  return {
    execute: args.includes("--yes"),
    retentionDays: positiveIntegerArg(
      args,
      "--retention-days",
      defaultArchivedProjectResourcePurgeOptions.retentionDays,
      3650
    ),
    batchSize: positiveIntegerArg(
      args,
      "--batch-size",
      defaultArchivedProjectResourcePurgeOptions.batchSize,
      10000
    ),
    lockTimeoutMs: positiveIntegerArg(
      args,
      "--lock-timeout-ms",
      defaultArchivedProjectResourcePurgeOptions.lockTimeoutMs
    ),
    idleInTransactionSessionTimeoutMs: positiveIntegerArg(
      args,
      "--idle-in-transaction-timeout-ms",
      defaultArchivedProjectResourcePurgeOptions.idleInTransactionSessionTimeoutMs
    ),
    organizationId: stringArg(args, "--organization-id", defaultArchivedProjectResourcePurgeOptions.organizationId),
    spaceId: stringArg(args, "--space-id", defaultArchivedProjectResourcePurgeOptions.spaceId),
    namespace: stringArg(args, "--namespace", defaultArchivedProjectResourcePurgeOptions.namespace)
  };
}

export function archivedProjectResourcePurgeCutoff(now, retentionDays) {
  const date = now instanceof Date ? now : new Date(now);
  return new Date(date.getTime() - retentionDays * 24 * 60 * 60 * 1000);
}

function scopeFromOptions(options = {}) {
  return {
    organizationId: options.organizationId ?? defaultArchivedProjectResourcePurgeOptions.organizationId,
    spaceId: options.spaceId ?? defaultArchivedProjectResourcePurgeOptions.spaceId,
    namespace: options.namespace ?? defaultArchivedProjectResourcePurgeOptions.namespace
  };
}

function candidateScopeRows(candidates) {
  return candidates.map((candidate) => ({
    organization_id: candidate.organizationId,
    space_id: candidate.spaceId,
    namespace: candidate.namespace,
    project_id: candidate.projectId,
    resource_id: candidate.resourceId
  }));
}

function eligibleRowsCte() {
  return `eligible as materialized (
    select rows.organization_id,
           rows.space_id,
           rows.namespace,
           rows.project_id,
           rows.resource_id
    from jsonb_to_recordset($1::jsonb) as rows(
      organization_id text,
      space_id text,
      namespace text,
      project_id text,
      resource_id text
    )
  )`;
}

export function archivedProjectResourcePurgeCandidateSql({ lock = false } = {}) {
  return `select search.organization_id,
                 search.space_id,
                 search.namespace,
                 search.project_id,
                 search.resource_id,
                 resources.name,
                 search.resource_type,
                 resources.body->>'kind' as kind,
                 search.updated_at
          from platform_project_resource_search_projection search
          join platform_resources resources
            on resources.organization_id = search.organization_id
           and resources.space_id = search.space_id
           and resources.namespace = search.namespace
           and resources.resource_id = search.kernel_resource_id
           and resources.kind_id = 'platform.project-resource'
          where search.organization_id = $1
            and search.space_id = $2
            and search.namespace = $3
            and search.status = 'archived'
            and search.updated_at < $4::timestamptz
          order by search.updated_at asc, search.resource_id asc
          limit $5${lock ? "\n          for update of resources skip locked" : ""}`;
}

export function archivedProjectResourcePurgeCountSql() {
  return `select count(*)::bigint as eligible_rows,
                 min(updated_at) as oldest_archived_at,
                 max(updated_at) as newest_archived_at
          from platform_project_resource_search_projection
          where organization_id = $1
            and space_id = $2
            and namespace = $3
            and status = 'archived'
            and updated_at < $4::timestamptz`;
}

export function canonicalProjectResourceDeleteSql() {
  return `with ${eligibleRowsCte()}
          delete from platform_resources target
          using eligible
          where target.organization_id = eligible.organization_id
            and target.space_id = eligible.space_id
            and target.namespace = eligible.namespace
            and target.resource_id = 'project-resource/' || eligible.project_id || '/' || eligible.resource_id
            and target.kind_id = 'platform.project-resource'`;
}

export function directDependentDeleteSql(table) {
  return `with ${eligibleRowsCte()}
          delete from ${table} target
          using eligible
          where target.organization_id = eligible.organization_id
            and target.space_id = eligible.space_id
            and target.namespace = eligible.namespace
            and target.project_id = eligible.project_id
            and target.resource_id = eligible.resource_id`;
}

function affectedMirrorGenerationsCte() {
  return `affected_generations as materialized (
    select distinct events.organization_id,
                    events.space_id,
                    events.namespace,
                    events.mirror_id,
                    events.generation_id
    from platform_data_connection_mirror_generation_events events
    join eligible
      on events.organization_id = eligible.organization_id
     and events.space_id = eligible.space_id
     and events.namespace = eligible.namespace
     and events.project_id = eligible.project_id
     and events.resource_id = eligible.resource_id
  )`;
}

export function mirrorGenerationHeadDependentDeleteSql() {
  return `with ${eligibleRowsCte()},
          ${affectedMirrorGenerationsCte()}
          delete from platform_data_connection_mirror_heads heads
          using affected_generations
          where heads.organization_id = affected_generations.organization_id
            and heads.space_id = affected_generations.space_id
            and heads.namespace = affected_generations.namespace
            and heads.mirror_id = affected_generations.mirror_id
            and heads.active_generation_id = affected_generations.generation_id`;
}

export function mirrorGenerationDependentDeleteSql() {
  return `with ${eligibleRowsCte()},
          ${affectedMirrorGenerationsCte()}
          delete from platform_data_connection_mirror_generations generations
          using affected_generations
          where generations.organization_id = affected_generations.organization_id
            and generations.space_id = affected_generations.space_id
            and generations.namespace = affected_generations.namespace
            and generations.mirror_id = affected_generations.mirror_id
            and generations.generation_id = affected_generations.generation_id`;
}

export function datasetKernelDependentDeleteSql() {
  return `with ${eligibleRowsCte()},
          affected_datasets as materialized (
            select distinct transactions.organization_id,
                            transactions.space_id,
                            transactions.namespace,
                            transactions.payload_dataset_id
            from platform_dataset_kernel_primitives transactions
            join eligible
              on transactions.organization_id = eligible.organization_id
             and transactions.space_id = eligible.space_id
             and transactions.namespace = eligible.namespace
             and transactions.payload_dataset_project_id = eligible.project_id
             and transactions.payload->'source'->>'sourceId' = eligible.resource_id
            where transactions.primitive_type = 'platform_storage_kernel.primitive.dataset_transaction'
              and transactions.payload_source_provider = 'data_connection_mirror'
              and transactions.payload_dataset_id is not null
          )
          delete from platform_dataset_kernel_primitives target
          using affected_datasets
          where target.organization_id = affected_datasets.organization_id
            and target.space_id = affected_datasets.space_id
            and target.namespace = affected_datasets.namespace
            and target.payload_dataset_id = affected_datasets.payload_dataset_id`;
}

function refreshProjectResourceSummaryDeleteSql() {
  return `with ${eligibleRowsCte()}
          delete from platform_project_resource_summary summary
          using (
            select distinct organization_id, space_id, namespace, project_id
            from eligible
          ) affected
          where summary.organization_id = affected.organization_id
            and summary.space_id = affected.space_id
            and summary.namespace = affected.namespace
            and summary.project_id = affected.project_id`;
}

function refreshProjectResourceSummaryInsertSql() {
  return `with ${eligibleRowsCte()}
          insert into platform_project_resource_summary
            (organization_id, space_id, namespace, project_id, resource_type, status, resources, latest_updated_at)
          select resources.organization_id,
                 resources.space_id,
                 resources.namespace,
                 resources.project_id,
                 resources.resource_type,
                 resources.status,
                 count(*)::integer as resources,
                 max(resources.updated_at) as latest_updated_at
          from platform_project_resource_search_projection resources
          join (
            select distinct organization_id, space_id, namespace, project_id
            from eligible
          ) affected
            on resources.organization_id = affected.organization_id
           and resources.space_id = affected.space_id
           and resources.namespace = affected.namespace
           and resources.project_id = affected.project_id
          group by resources.organization_id,
                   resources.space_id,
                   resources.namespace,
                   resources.project_id,
                   resources.resource_type,
                   resources.status`;
}

async function readPurgeCandidates(client, options, { lock = false } = {}) {
  const scope = scopeFromOptions(options);
  const now = options.now instanceof Date ? options.now : new Date(options.now ?? Date.now());
  const retentionDays = options.retentionDays ?? defaultArchivedProjectResourcePurgeOptions.retentionDays;
  const cutoffAt = archivedProjectResourcePurgeCutoff(now, retentionDays);
  const batchSize = Math.max(1, Math.floor(options.batchSize ?? defaultArchivedProjectResourcePurgeOptions.batchSize));
  const countResult = await client.query(archivedProjectResourcePurgeCountSql(), [
    scope.organizationId,
    scope.spaceId,
    scope.namespace,
    cutoffAt.toISOString()
  ]);
  const candidateResult = await client.query(archivedProjectResourcePurgeCandidateSql({ lock }), [
    scope.organizationId,
    scope.spaceId,
    scope.namespace,
    cutoffAt.toISOString(),
    batchSize
  ]);
  const candidates = candidateResult.rows.map((row) => ({
    organizationId: row.organization_id,
    spaceId: row.space_id,
    namespace: row.namespace,
    projectId: row.project_id,
    resourceId: row.resource_id,
    name: row.name,
    resourceType: row.resource_type,
    kind: row.kind,
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at)
  }));
  return {
    scope,
    retentionDays,
    cutoffAt: cutoffAt.toISOString(),
    eligibleRows: Number(countResult.rows[0]?.eligible_rows ?? 0),
    oldestArchivedAt: countResult.rows[0]?.oldest_archived_at
      ? new Date(countResult.rows[0].oldest_archived_at).toISOString()
      : undefined,
    newestArchivedAt: countResult.rows[0]?.newest_archived_at
      ? new Date(countResult.rows[0].newest_archived_at).toISOString()
      : undefined,
    candidates
  };
}

async function runDelete(client, candidates) {
  if (!candidates.length) return { deletedRowsByTable: {}, deletedRows: 0 };
  const rowsJson = JSON.stringify(candidateScopeRows(candidates));
  const deletedRowsByTable = {};

  const generationHeads = await client.query(mirrorGenerationHeadDependentDeleteSql(), [rowsJson]);
  deletedRowsByTable.platform_data_connection_mirror_heads = generationHeads.rowCount ?? 0;
  const generations = await client.query(mirrorGenerationDependentDeleteSql(), [rowsJson]);
  deletedRowsByTable.platform_data_connection_mirror_generations = generations.rowCount ?? 0;
  const datasetKernelResult = await client.query(datasetKernelDependentDeleteSql(), [rowsJson]);
  deletedRowsByTable.platform_dataset_kernel_primitives = datasetKernelResult.rowCount ?? 0;
  for (const table of projectResourceDirectDependentTables) {
    const result = await client.query(directDependentDeleteSql(table), [rowsJson]);
    deletedRowsByTable[table] = result.rowCount ?? 0;
  }
  const canonicalResult = await client.query(canonicalProjectResourceDeleteSql(), [rowsJson]);
  deletedRowsByTable.platform_resources = canonicalResult.rowCount ?? 0;
  await client.query(refreshProjectResourceSummaryDeleteSql(), [rowsJson]);
  await client.query(refreshProjectResourceSummaryInsertSql(), [rowsJson]);

  return {
    deletedRowsByTable,
    deletedRows: Object.values(deletedRowsByTable).reduce((sum, value) => sum + value, 0)
  };
}

export async function purgeArchivedProjectResources(client, options = {}) {
  const dryRun = options.dryRun !== false;
  if (dryRun) {
    const plan = await readPurgeCandidates(client, options);
    return {
      status: plan.candidates.length ? "ready" : "noop",
      mode: "dry-run",
      ...plan,
      purgedResources: 0,
      deletedRows: 0,
      deletedRowsByTable: {}
    };
  }

  let transactionStarted = false;
  try {
    await client.query("begin");
    transactionStarted = true;
    await client.query(`set local lock_timeout = '${options.lockTimeoutMs ?? defaultArchivedProjectResourcePurgeOptions.lockTimeoutMs}ms'`);
    await client.query(`set local idle_in_transaction_session_timeout = '${options.idleInTransactionSessionTimeoutMs ?? defaultArchivedProjectResourcePurgeOptions.idleInTransactionSessionTimeoutMs}ms'`);
    const plan = await readPurgeCandidates(client, options, { lock: true });
    const deletion = await runDelete(client, plan.candidates);
    await client.query("commit");
    transactionStarted = false;
    return {
      status: plan.candidates.length ? "applied" : "noop",
      mode: "apply",
      ...plan,
      purgedResources: plan.candidates.length,
      ...deletion
    };
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("rollback");
      } catch {
        // Preserve the original purge error.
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
  const options = parseArchivedProjectResourcePurgeArgs(args);
  const root = resolveRepoRoot(process.cwd());
  await loadDotEnv(join(root, ".env"));

  const databaseTarget = resolveFoundryPlatformMaintenanceDatabaseUrl();
  if (!databaseTarget) {
    throw new Error(foundryPlatformMaintenanceDatabaseUrlRequirement);
  }

  const pool = new Pool({ connectionString: databaseTarget.connectionString, max: 1 });
  const client = await pool.connect();
  try {
    const run = await purgeArchivedProjectResources(client, {
      ...options,
      dryRun: !options.execute
    });
    console.log(JSON.stringify({
      checkedAt: new Date().toISOString(),
      execute: options.execute,
      ...run
    }, null, 2));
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
