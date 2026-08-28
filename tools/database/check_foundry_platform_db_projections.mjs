import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";

const { Pool } = pg;

const DEFAULT_ORGANIZATION_ID = "platform";
const DEFAULT_SPACE_ID = "platform-default";

export const defaultProjectionHealthThresholds = {
  warnPendingTransactions: 1,
  criticalPendingTransactions: 10_000,
  warnStaleLeaseCount: 1,
  criticalStaleLeaseCount: 10
};

function printHelp() {
  console.log([
    "Foundry PostgreSQL projection health status check",
    "",
    "Usage:",
    "  npm run db:projections:status",
    "  npm run db:projections:status -- --strict",
    "  npm run db:projections:status -- --namespace foundry --limit 25",
    "  npm run db:projections:status -- --organization-id platform --space-id platform-default",
    "  npm run db:projections:status:help",
    "  npm run db:projections:status:test",
    "",
    "Behavior:",
    "  Runs read-only projection checkpoint, stream-head, lease, and Dataset Kernel head diagnostics.",
    "  Reads checkpoints, leases, transaction records, and bounded current Dataset Kernel heads.",
    "  Reports lag, leases, and missing, mismatched, or ledger-orphaned Dataset Kernel heads.",
    "  Does not claim leases, rebuild projections, compact snapshots, or mutate materialization jobs.",
    "  Without --strict, attention findings are reported as JSON but do not fail the command.",
    "",
    "Exit codes:",
    "  0  Diagnostics completed. With --strict, projection health status is ok.",
    "  1  With --strict, one or more projection health diagnostics need attention.",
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

function optionalStringArg(args, name) {
  const index = args.indexOf(name);
  const value = index >= 0 ? args[index + 1] : undefined;
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function positiveIntegerArg(args, name, fallback, max = 100_000) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) && value > 0 ? Math.min(Math.floor(value), max) : fallback;
}

export function parseProjectionHealthStatusArgs(args) {
  return {
    strict: args.includes("--strict"),
    organizationId: stringArg(args, "--organization-id", DEFAULT_ORGANIZATION_ID),
    spaceId: stringArg(args, "--space-id", DEFAULT_SPACE_ID),
    namespace: optionalStringArg(args, "--namespace"),
    limit: positiveIntegerArg(args, "--limit", 50, 500),
    thresholds: {
      ...defaultProjectionHealthThresholds,
      warnPendingTransactions: positiveIntegerArg(
        args,
        "--warn-pending-transactions",
        defaultProjectionHealthThresholds.warnPendingTransactions
      ),
      criticalPendingTransactions: positiveIntegerArg(
        args,
        "--critical-pending-transactions",
        defaultProjectionHealthThresholds.criticalPendingTransactions,
        1_000_000_000
      ),
      warnStaleLeaseCount: positiveIntegerArg(
        args,
        "--warn-stale-leases",
        defaultProjectionHealthThresholds.warnStaleLeaseCount
      ),
      criticalStaleLeaseCount: positiveIntegerArg(
        args,
        "--critical-stale-leases",
        defaultProjectionHealthThresholds.criticalStaleLeaseCount
      )
    }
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

function projectionLeaseStatus(row, nowIso) {
  if (!row.worker_id || !row.lease_until) return undefined;
  const leaseUntil = nullableIso(row.lease_until);
  return leaseUntil && leaseUntil <= nowIso ? "expired" : "active";
}

export function normalizeProjectionHealthRow(row, nowIso) {
  const checkpointSeq = numberValue(row.checkpoint_seq);
  const latestTransactionSeq = numberValue(row.latest_transaction_seq);
  const pendingTransactions = Math.max(0, latestTransactionSeq - checkpointSeq);
  const leaseStatus = projectionLeaseStatus(row, nowIso);
  const status = leaseStatus === "expired"
    ? "stale_lease"
    : pendingTransactions > 0
      ? "lagging"
      : leaseStatus === "active"
        ? "leased"
        : "ready";
  const diagnostics = [];
  if (pendingTransactions > 0) {
    diagnostics.push(`projection is ${pendingTransactions} transaction(s) behind stream ${row.stream}`);
  }
  if (leaseStatus === "expired") {
    diagnostics.push(`projection lease for worker ${row.worker_id} expired at ${nullableIso(row.lease_until)}`);
  }

  return {
    organizationId: row.organization_id,
    spaceId: row.space_id,
    namespace: row.namespace,
    area: row.area,
    projectionId: row.projection_id,
    stream: row.stream,
    status,
    checkpointSeq,
    latestTransactionSeq,
    pendingTransactions,
    diagnostics,
    ...(row.checkpoint_updated_at ? { checkpointUpdatedAt: nullableIso(row.checkpoint_updated_at) } : {}),
    ...(row.snapshot_transaction_id ? { snapshotTransactionId: row.snapshot_transaction_id } : {}),
    ...(row.snapshot_at ? { snapshotAt: nullableIso(row.snapshot_at) } : {}),
    ...(row.latest_transaction_at ? { latestTransactionAt: nullableIso(row.latest_transaction_at) } : {}),
    ...(leaseStatus
      ? {
          lease: {
            workerId: row.worker_id,
            status: leaseStatus,
            claimedAt: nullableIso(row.claimed_at),
            leaseUntil: nullableIso(row.lease_until),
            ...(row.lease_updated_at ? { updatedAt: nullableIso(row.lease_updated_at) } : {})
          }
        }
      : {})
  };
}

function statusFromReasons(reasons) {
  if (reasons.some((reason) => reason.startsWith("critical_"))) return "critical";
  return reasons.length ? "attention" : "ok";
}

export function summarizeProjectionHealth(projections, options = {}) {
  const thresholds = options.thresholds ?? defaultProjectionHealthThresholds;
  const reasons = [];
  const staleLeases = projections.filter((projection) => projection.status === "stale_lease").length;
  const lagging = projections.filter((projection) => projection.status === "lagging").length;
  const leased = projections.filter((projection) => projection.status === "leased").length;
  const ready = projections.filter((projection) => projection.status === "ready").length;
  const activeLeases = projections.filter((projection) => projection.lease?.status === "active").length;
  const pendingTransactions = projections.reduce((total, projection) => total + projection.pendingTransactions, 0);
  const maxPendingTransactions = projections.reduce(
    (max, projection) => Math.max(max, projection.pendingTransactions),
    0
  );

  if (staleLeases >= thresholds.criticalStaleLeaseCount) reasons.push("critical_stale_projection_leases");
  else if (staleLeases >= thresholds.warnStaleLeaseCount) reasons.push("stale_projection_leases");

  if (maxPendingTransactions >= thresholds.criticalPendingTransactions) reasons.push("critical_projection_lag");
  else if (pendingTransactions >= thresholds.warnPendingTransactions) reasons.push("projection_lag");

  return {
    status: statusFromReasons(reasons),
    reasons,
    thresholds,
    projections: projections.length,
    ready,
    lagging,
    leased,
    staleLeases,
    activeLeases,
    pendingTransactions,
    maxPendingTransactions
  };
}

export function projectionHealthTablePresenceSummary(rows) {
  const missing = rows.filter((row) => !row.present).map((row) => row.table_name);
  return {
    status: missing.length ? "critical" : "ok",
    requiredTables: rows.length,
    presentTables: rows.length - missing.length,
    missingTables: missing,
    reasons: missing.length ? ["missing_projection_health_tables"] : []
  };
}

export function summarizeDatasetKernelProjectionIntegrity(row = {}) {
  const heads = numberValue(row.heads);
  const latestDatasets = numberValue(row.latest_datasets);
  const missingHeads = numberValue(row.missing_heads);
  const mismatchedHeads = numberValue(row.mismatched_heads);
  const orphanHeads = numberValue(row.orphan_heads);
  const headLedgerForeignKeyPresent = row.head_ledger_fk_present === true || row.head_ledger_fk_present === "true";
  const headLedgerForeignKeyValidated = row.head_ledger_fk_validated === true || row.head_ledger_fk_validated === "true";
  const reasons = [];
  if (!headLedgerForeignKeyPresent) reasons.push("critical_dataset_kernel_projection_head_ledger_fk_missing");
  else if (!headLedgerForeignKeyValidated) reasons.push("dataset_kernel_projection_head_ledger_fk_unvalidated");
  if (missingHeads > 0) reasons.push("critical_dataset_kernel_projection_heads_missing");
  if (mismatchedHeads > 0) reasons.push("critical_dataset_kernel_projection_heads_mismatched");
  if (orphanHeads > 0) reasons.push("dataset_kernel_projection_heads_orphaned");
  return {
    status: statusFromReasons(reasons),
    reasons,
    heads,
    latestDatasets,
    missingHeads,
    mismatchedHeads,
    orphanHeads,
    headLedgerForeignKeyPresent,
    headLedgerForeignKeyValidated
  };
}

async function setTenantContext(client, options) {
  await client.query(
    "select set_config('foundry.organization_id', $1, true), set_config('foundry.space_id', $2, true)",
    [options.organizationId, options.spaceId]
  );
}

async function projectionHealthRequiredTables(client) {
  const result = await client.query(
    `with required(table_name) as (
       values
         ('platform_projection_checkpoints'),
         ('platform_projection_leases'),
         ('platform_transactions'),
         ('platform_transaction_records'),
         ('platform_dataset_kernel_projection_heads')
     )
     select table_name,
            to_regclass(table_name) is not null as present
     from required
     order by table_name`
  );
  return projectionHealthTablePresenceSummary(result.rows);
}

async function loadDatasetKernelProjectionIntegrity(client, options) {
  const result = await client.query(
    `with projection_records as materialized (
       select transaction_seq, created_at, organization_id, space_id, namespace,
              transaction_id, payload
       from platform_transaction_records
       where organization_id = $1
         and space_id = $2
         and ($3::text is null or namespace = $3)
         and area = 'dataset-kernel'
         and stream = 'write-projections'
         and nullif(payload #>> '{dataset,datasetId}', '') is not null
         and nullif(payload #>> '{transaction,transactionId}', '') is not null
         and nullif(payload ->> 'provider', '') is not null
         and payload ->> 'rowEventCount' ~ '^[0-9]+$'
         and payload ->> 'projectionStatus' in ('ready', 'blocked')
         and jsonb_typeof(payload #> '{dataset}') = 'object'
     ), latest as materialized (
       select distinct on (organization_id, space_id, namespace, payload #>> '{dataset,datasetId}') *
       from projection_records
       order by organization_id, space_id, namespace,
                payload #>> '{dataset,datasetId}', transaction_seq desc
     ), scoped_heads as materialized (
       select *
       from platform_dataset_kernel_projection_heads
       where organization_id = $1
         and space_id = $2
         and ($3::text is null or namespace = $3)
     )
     select exists (
              select 1 from pg_constraint
              where conrelid = 'platform_dataset_kernel_projection_heads'::regclass
                and conname = 'platform_dataset_kernel_projection_heads_ledger_fk'
            ) as head_ledger_fk_present,
            coalesce((
              select convalidated from pg_constraint
              where conrelid = 'platform_dataset_kernel_projection_heads'::regclass
                and conname = 'platform_dataset_kernel_projection_heads_ledger_fk'
            ), false) as head_ledger_fk_validated,
            (select count(*)::bigint from scoped_heads) as heads,
            (select count(*)::bigint from latest) as latest_datasets,
            (select count(*)::bigint
               from latest records
               left join scoped_heads heads
                 on heads.organization_id = records.organization_id
                and heads.space_id = records.space_id
                and heads.namespace = records.namespace
                and heads.dataset_id = records.payload #>> '{dataset,datasetId}'
              where heads.transaction_seq is distinct from records.transaction_seq) as missing_heads,
            (select count(*)::bigint
               from scoped_heads heads
               join projection_records records
                 on records.organization_id = heads.organization_id
                and records.space_id = heads.space_id
                and records.namespace = heads.namespace
                and records.transaction_seq = heads.transaction_seq
                and records.created_at = heads.created_at
              where heads.ledger_transaction_id is distinct from records.transaction_id
                 or heads.dataset is distinct from records.payload #> '{dataset}'
                 or heads.provider is distinct from records.payload ->> 'provider'
                 or heads.dataset_transaction_id is distinct from records.payload #>> '{transaction,transactionId}'
                 or heads.row_event_count is distinct from (records.payload ->> 'rowEventCount')::bigint
                 or heads.projection_status is distinct from records.payload ->> 'projectionStatus') as mismatched_heads,
            (select count(*)::bigint
               from scoped_heads heads
              where not exists (
                select 1
                from projection_records records
                where records.organization_id = heads.organization_id
                  and records.space_id = heads.space_id
                  and records.namespace = heads.namespace
                  and records.transaction_seq = heads.transaction_seq
                  and records.created_at = heads.created_at
                  and records.transaction_id = heads.ledger_transaction_id
              )) as orphan_heads`,
    [options.organizationId, options.spaceId, options.namespace ?? null]
  );
  return summarizeDatasetKernelProjectionIntegrity(result.rows[0]);
}

async function loadProjectionHealthRows(client, options) {
  const result = await client.query(
    `with projection_keys as (
       select organization_id, space_id, namespace, area, projection_id, stream
       from platform_projection_checkpoints
       where organization_id = $1
         and space_id = $2
         and ($3::text is null or namespace = $3)
       union
       select organization_id, space_id, namespace, area, projection_id, stream
       from platform_projection_leases
       where organization_id = $1
         and space_id = $2
         and ($3::text is null or namespace = $3)
     )
     select keys.organization_id,
            keys.space_id,
            keys.namespace,
            keys.area,
            keys.projection_id,
            keys.stream,
            checkpoint.checkpoint_seq,
            checkpoint.snapshot_transaction_id,
            checkpoint.snapshot_at,
            checkpoint.updated_at as checkpoint_updated_at,
            lease.worker_id,
            lease.claimed_at,
            lease.lease_until,
            lease.updated_at as lease_updated_at,
            latest.transaction_seq as latest_transaction_seq,
            latest.created_at as latest_transaction_at
     from projection_keys keys
     left join platform_projection_checkpoints checkpoint
       on checkpoint.organization_id = keys.organization_id
      and checkpoint.space_id = keys.space_id
      and checkpoint.namespace = keys.namespace
      and checkpoint.area = keys.area
      and checkpoint.projection_id = keys.projection_id
      and checkpoint.stream = keys.stream
     left join platform_projection_leases lease
       on lease.organization_id = keys.organization_id
      and lease.space_id = keys.space_id
      and lease.namespace = keys.namespace
      and lease.area = keys.area
      and lease.projection_id = keys.projection_id
      and lease.stream = keys.stream
     left join lateral (
       select transaction_seq, created_at
       from platform_transactions transactions
       where transactions.organization_id = keys.organization_id
         and transactions.space_id = keys.space_id
         and transactions.namespace = keys.namespace
         and transactions.area = keys.area
         and transactions.stream = keys.stream
       order by transaction_seq desc
       limit 1
     ) latest on true
     order by keys.namespace, keys.area, keys.stream, keys.projection_id
     limit $4`,
    [options.organizationId, options.spaceId, options.namespace ?? null, options.limit]
  );
  return result.rows;
}

export async function readPostgresProjectionHealthStatus(client, options = {}) {
  const resolved = {
    organizationId: options.organizationId ?? DEFAULT_ORGANIZATION_ID,
    spaceId: options.spaceId ?? DEFAULT_SPACE_ID,
    namespace: options.namespace,
    limit: Math.max(1, Math.min(Number(options.limit ?? 50), 500)),
    thresholds: options.thresholds ?? defaultProjectionHealthThresholds,
    now: options.now instanceof Date ? options.now : new Date(options.now ?? Date.now())
  };
  const nowIso = resolved.now.toISOString();
  const tablePresence = await projectionHealthRequiredTables(client);
  if (tablePresence.status !== "ok") {
    return {
      status: "critical",
      tablePresence,
      summary: {
        status: "critical",
        reasons: tablePresence.reasons,
        thresholds: resolved.thresholds,
        projections: 0,
        ready: 0,
        lagging: 0,
        leased: 0,
        staleLeases: 0,
        activeLeases: 0,
        pendingTransactions: 0,
        maxPendingTransactions: 0
      },
      datasetKernel: {
        status: "critical",
        reasons: tablePresence.reasons,
        heads: 0,
        latestDatasets: 0,
        missingHeads: 0,
        mismatchedHeads: 0,
        orphanHeads: 0,
        headLedgerForeignKeyPresent: false,
        headLedgerForeignKeyValidated: false
      },
      projections: []
    };
  }

  await setTenantContext(client, resolved);
  const rows = await loadProjectionHealthRows(client, resolved);
  const projections = rows.map((row) => normalizeProjectionHealthRow(row, nowIso));
  const datasetKernel = await loadDatasetKernelProjectionIntegrity(client, resolved);
  const checkpointSummary = summarizeProjectionHealth(projections, { thresholds: resolved.thresholds });
  const summary = {
    ...checkpointSummary,
    status: statusFromReasons([...checkpointSummary.reasons, ...datasetKernel.reasons]),
    reasons: [...checkpointSummary.reasons, ...datasetKernel.reasons]
  };
  return {
    status: summary.status,
    tablePresence,
    summary,
    datasetKernel,
    projections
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
  const options = parseProjectionHealthStatusArgs(args);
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
      readPostgresProjectionHealthStatus(client, options)
    );
    console.log(JSON.stringify({
      checkedAt: new Date().toISOString(),
      strict: options.strict,
      organizationId: options.organizationId,
      spaceId: options.spaceId,
      ...(options.namespace ? { namespace: options.namespace } : {}),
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
