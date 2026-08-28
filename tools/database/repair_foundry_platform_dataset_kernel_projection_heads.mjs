import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import {
  foundryPlatformMaintenanceDatabaseUrlRequirement,
  resolveFoundryPlatformMaintenanceDatabaseUrl
} from "./foundry_platform_db_connection.mjs";

const { Pool } = pg;
const HEAD_LEDGER_FK = "platform_dataset_kernel_projection_heads_ledger_fk";

export const defaultProjectionHeadRepairOptions = {
  organizationId: "platform",
  spaceId: "platform-default",
  batchSize: 100,
  maxBatches: 10,
  lockTimeoutMs: 5_000,
  statementTimeoutMs: 60_000
};

function printHelp() {
  console.log([
    "Foundry Dataset Kernel orphan projection-head repair",
    "",
    "Usage:",
    "  npm run db:projections:repair-heads",
    "  npm run db:projections:repair-heads -- --namespace foundry",
    "  npm run db:projections:repair-heads -- --yes --namespace foundry",
    "  npm run db:projections:repair-heads:help",
    "  npm run db:projections:repair-heads:test",
    "",
    "Behavior:",
    "  Default mode is read-only and returns bounded orphan candidates.",
    "  --yes deletes only projection heads whose exact ledger row is absent.",
    "  Apply requires the NOT VALID head-to-ledger FK baseline module first.",
    "  Repair and FK validation share one transaction; validation failure rolls back every deletion.",
    "  It never deletes transactions, receipts, primitives, active views, or project records.",
    "",
    "Prefers FOUNDRY_MIGRATION_DATABASE_URL; FOUNDRY_DATABASE_URL and DATABASE_URL are development fallbacks."
  ].join("\n"));
}

function stringArg(args, name, fallback) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = args[index + 1];
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function optionalStringArg(args, name) {
  return stringArg(args, name, undefined);
}

function positiveIntegerArg(args, name, fallback, max = 100_000) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) && value > 0
    ? Math.min(Math.floor(value), max)
    : fallback;
}

export function parseProjectionHeadRepairArgs(args) {
  return {
    apply: args.includes("--yes"),
    organizationId: stringArg(args, "--organization-id", defaultProjectionHeadRepairOptions.organizationId),
    spaceId: stringArg(args, "--space-id", defaultProjectionHeadRepairOptions.spaceId),
    namespace: optionalStringArg(args, "--namespace"),
    batchSize: positiveIntegerArg(args, "--batch-size", defaultProjectionHeadRepairOptions.batchSize, 1_000),
    maxBatches: positiveIntegerArg(args, "--max-batches", defaultProjectionHeadRepairOptions.maxBatches, 1_000),
    lockTimeoutMs: positiveIntegerArg(args, "--lock-timeout-ms", defaultProjectionHeadRepairOptions.lockTimeoutMs),
    statementTimeoutMs: positiveIntegerArg(
      args,
      "--statement-timeout-ms",
      defaultProjectionHeadRepairOptions.statementTimeoutMs,
      600_000
    )
  };
}

export function projectionHeadRepairPrerequisiteSql() {
  return `select to_regclass('platform_dataset_kernel_projection_heads') is not null as heads_present,
                to_regclass('platform_transactions') is not null as transactions_present,
                exists (
                  select 1
                  from pg_constraint
                  where conrelid = to_regclass('platform_dataset_kernel_projection_heads')
                    and conname = '${HEAD_LEDGER_FK}'
                    and contype = 'f'
                ) as head_ledger_fk_present,
                coalesce((
                  select convalidated
                  from pg_constraint
                  where conrelid = to_regclass('platform_dataset_kernel_projection_heads')
                    and conname = '${HEAD_LEDGER_FK}'
                    and contype = 'f'
                  limit 1
                ), false) as head_ledger_fk_validated`;
}

function orphanPredicate(headAlias = "heads") {
  return `${headAlias}.organization_id = $1
      and ${headAlias}.space_id = $2
      and ($3::text is null or ${headAlias}.namespace = $3)
      and not exists (
        select 1
        from platform_transactions transactions
        where transactions.transaction_seq = ${headAlias}.transaction_seq
          and transactions.created_at = ${headAlias}.created_at
      )`;
}

export function projectionHeadOrphanCandidatesSql() {
  return `select heads.organization_id,
                heads.space_id,
                heads.namespace,
                heads.dataset_id,
                heads.transaction_seq::text as transaction_seq,
                heads.ledger_transaction_id,
                heads.created_at
         from platform_dataset_kernel_projection_heads heads
         where ${orphanPredicate()}
         order by heads.transaction_seq asc, heads.namespace asc, heads.dataset_id asc
         limit $4`;
}

export function projectionHeadOrphanDeleteSql() {
  return `with candidates as (
            select heads.ctid
            from platform_dataset_kernel_projection_heads heads
            where ${orphanPredicate()}
            order by heads.transaction_seq asc, heads.namespace asc, heads.dataset_id asc
            for update of heads skip locked
            limit $4
          )
          delete from platform_dataset_kernel_projection_heads heads
          using candidates
          where heads.ctid = candidates.ctid
            and not exists (
              select 1
              from platform_transactions transactions
              where transactions.transaction_seq = heads.transaction_seq
                and transactions.created_at = heads.created_at
            )
          returning heads.organization_id,
                    heads.space_id,
                    heads.namespace,
                    heads.dataset_id,
                    heads.transaction_seq::text as transaction_seq,
                    heads.ledger_transaction_id,
                    heads.created_at`;
}

function normalizePrerequisites(row = {}) {
  return {
    headsPresent: row.heads_present === true,
    transactionsPresent: row.transactions_present === true,
    headLedgerForeignKeyPresent: row.head_ledger_fk_present === true,
    headLedgerForeignKeyValidated: row.head_ledger_fk_validated === true
  };
}

async function setTenantContext(client, options) {
  await client.query(
    "select set_config('foundry.organization_id', $1, true), set_config('foundry.space_id', $2, true)",
    [options.organizationId, options.spaceId]
  );
}

async function beginRepairTransaction(client, options, readOnly) {
  await client.query(readOnly ? "begin transaction read only" : "begin");
  await client.query(`set local lock_timeout = '${options.lockTimeoutMs}ms'`);
  await client.query(`set local statement_timeout = '${options.statementTimeoutMs}ms'`);
  await setTenantContext(client, options);
}

async function readCandidates(client, options, limit = options.batchSize + 1) {
  return client.query(projectionHeadOrphanCandidatesSql(), [
    options.organizationId,
    options.spaceId,
    options.namespace ?? null,
    limit
  ]);
}

export async function repairPostgresDatasetKernelProjectionHeads(client, options = {}) {
  const resolved = { ...defaultProjectionHeadRepairOptions, ...options };
  const mode = resolved.apply ? "apply" : "read_only";
  let transactionStarted = false;
  try {
    await beginRepairTransaction(client, resolved, !resolved.apply);
    transactionStarted = true;
    const prerequisiteResult = await client.query(projectionHeadRepairPrerequisiteSql());
    const prerequisites = normalizePrerequisites(prerequisiteResult.rows[0]);
    if (!prerequisites.headsPresent || !prerequisites.transactionsPresent) {
      throw new Error("Dataset Kernel projection-head repair requires both head and transaction tables.");
    }

    const before = await readCandidates(client, resolved);
    const candidates = before.rows.slice(0, resolved.batchSize);
    const candidateLimitReached = before.rows.length > resolved.batchSize;
    if (!resolved.apply) {
      await client.query("commit");
      transactionStarted = false;
      return {
        kind: "platform_dataset_kernel_projection_head_repair",
        mode,
        prerequisites,
        scope: {
          organizationId: resolved.organizationId,
          spaceId: resolved.spaceId,
          ...(resolved.namespace ? { namespace: resolved.namespace } : {})
        },
        candidates,
        candidateLimitReached,
        applyReady: prerequisites.headLedgerForeignKeyPresent
      };
    }

    if (!prerequisites.headLedgerForeignKeyPresent) {
      throw new Error(`Apply requires ${HEAD_LEDGER_FK}; apply the projection-head integrity baseline module first.`);
    }

    const deleted = [];
    for (let batch = 0; batch < resolved.maxBatches; batch += 1) {
      const result = await client.query(projectionHeadOrphanDeleteSql(), [
        resolved.organizationId,
        resolved.spaceId,
        resolved.namespace ?? null,
        resolved.batchSize
      ]);
      deleted.push(...result.rows);
      if (result.rowCount < resolved.batchSize) break;
    }

    const remaining = await readCandidates(client, resolved, 1);
    if (remaining.rowCount > 0) {
      throw new Error("Projection-head repair batch limit was reached; transaction rolled back before FK validation.");
    }
    await client.query(
      `alter table platform_dataset_kernel_projection_heads
         validate constraint ${HEAD_LEDGER_FK}`
    );
    await client.query("commit");
    transactionStarted = false;
    return {
      kind: "platform_dataset_kernel_projection_head_repair",
      mode,
      status: "ok",
      prerequisites,
      deleted,
      deletedRows: deleted.length,
      headLedgerForeignKeyValidated: true
    };
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("rollback");
      } catch {
        // Preserve the original repair failure.
      }
    }
    throw error;
  }
}

async function loadDotEnv(path) {
  try {
    const source = await readFile(path, "utf8");
    for (const line of source.split(/\r?\n/u)) {
      const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/u.exec(line);
      if (!match || process.env[match[1]] !== undefined) continue;
      let value = match[2] ?? "";
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      process.env[match[1]] = value;
    }
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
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
  const root = resolveRepoRoot(process.cwd());
  await loadDotEnv(join(root, ".env"));
  const target = resolveFoundryPlatformMaintenanceDatabaseUrl();
  if (!target) throw new Error(foundryPlatformMaintenanceDatabaseUrlRequirement);
  const options = parseProjectionHeadRepairArgs(args);
  const pool = new Pool({
    connectionString: target.connectionString,
    max: 1,
    application_name: "foundry-platform-projection-head-repair"
  });
  const client = await pool.connect();
  try {
    const result = await repairPostgresDatasetKernelProjectionHeads(client, options);
    console.log(JSON.stringify({ databaseUrlSource: target.source, ...result }, null, 2));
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
