import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import pg from "pg";

import { readPlatformPostgresBackupInventory } from "../../apps/api/src/platform/governed-tasks/platform_postgres_backup_inventory.js";
import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import {
  foundryPlatformMaintenanceDatabaseUrlRequirement,
  resolveFoundryPlatformMaintenanceDatabaseUrl
} from "./foundry_platform_db_connection.mjs";
import {
  assertExecutionPayloadMigrationProtection,
  EXECUTION_PAYLOAD_MIGRATION_TABLES,
  executionPayloadDigest,
  executionPayloadInsertSql,
  executionPayloadMigrationBatchJson,
  executionPayloadSelectSql,
  executionPayloadUpdateSql,
  parseExecutionPayloadMigrationArgs
} from "./platform_execution_payload_migration.mjs";
import {
  transactionDuplicateIdempotencyKeySql,
  transactionProjectionHeadGapSql,
  transactionProjectionHeadReconcileSql,
  transactionPayloadDigest,
  transactionPayloadInsertSql,
  transactionPayloadMigrationBatchJson,
  transactionPayloadSelectSql,
  transactionPayloadUpdateSql,
  transactionReceiptGapSql,
  transactionReceiptReconcileSql
} from "./platform_transaction_payload_migration.mjs";

const { Pool } = pg;
const MIGRATION_LOCK_NAME = "foundry:content-addressed-payload-migration:v1";

type PayloadMigrationRow = {
  organization_id: string;
  space_id: string;
  namespace: string;
  execution_id: string;
  attempt?: number;
  started_at?: Date | string;
  payload_text: string;
  logical_bytes: string | number;
  payload_digest?: string;
};

type TransactionPayloadMigrationRow = {
  transaction_seq: string;
  organization_id: string;
  space_id: string;
  namespace: string;
  area: string;
  stream: string;
  transaction_id: string;
  transaction_type: string;
  subject_id: string | null;
  payload_text: string;
  logical_bytes: string | number;
  created_at: Date | string;
  created_by: string | null;
  payload_digest?: string;
};

async function loadDotEnv(path: string): Promise<void> {
  try {
    const source = await readFile(path, "utf8");
    for (const line of source.split(/\r?\n/u)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const separator = trimmed.indexOf("=");
      if (separator <= 0) continue;
      const key = trimmed.slice(0, separator).trim();
      if (!process.env[key]) process.env[key] = trimmed.slice(separator + 1).trim();
    }
  } catch {
    // Runtime environments may inject database configuration without a local .env file.
  }
}

function help(): void {
  console.log([
    "Foundry execution and transaction payload content-addressing migration (read-only by default)",
    "",
    "Usage:",
    "  npm run db:content-addressed-payloads:migrate",
    "  npm run db:content-addressed-payloads:migrate -- --apply --expect-backup-sha256 SHA256 --acknowledge-maintenance-window",
    "",
    "Options:",
    "  --batch-rows N          Maximum candidate rows inspected per transaction (default 64)",
    "  --batch-bytes N         Maximum logical payload bytes per transaction (default 8388608)",
    "  --max-payload-bytes N   Hard per-payload safety limit (default 67108864)",
    "  --policy PATH           Backup policy path relative to the repository root",
    "",
    "Apply requires FOUNDRY_MIGRATION_DATABASE_URL, a matching newest encrypted backup with",
    "isolated-restore and business-continuity verification, and an explicit maintenance-window acknowledgement.",
    "The migration is resumable, row-and-byte bounded, collision checked, and never deletes payload blobs."
  ].join("\n"));
}

function normalizedRow(row: PayloadMigrationRow): PayloadMigrationRow & { payload_digest: string; logical_bytes: number } {
  const logicalBytes = Number(row.logical_bytes);
  if (!Number.isSafeInteger(logicalBytes) || logicalBytes < 0) throw new Error("PostgreSQL returned an invalid execution payload size");
  return {
    ...row,
    ...(row.started_at === undefined ? {} : {
      started_at: row.started_at instanceof Date ? row.started_at.toISOString() : new Date(row.started_at).toISOString()
    }),
    logical_bytes: logicalBytes,
    payload_digest: executionPayloadDigest(row.payload_text)
  };
}

async function schemaAndStorageState(client: pg.PoolClient) {
  const schema = await client.query<{
    payload_table: string | null;
    execution_view: string | null;
    attempt_view: string | null;
    digest_columns: string;
    transaction_payload_table: string | null;
    transaction_view: string | null;
    receipt_view: string | null;
    transaction_digest_columns: string;
  }>(`select to_regclass('platform_execution_payload_blobs')::text as payload_table,
            to_regclass('platform_execution_records')::text as execution_view,
            to_regclass('platform_execution_attempt_records')::text as attempt_view,
            (select count(*) from information_schema.columns
              where table_schema = current_schema()
                and table_name in ('platform_executions', 'platform_execution_attempts')
                and column_name = 'body_digest')::text as digest_columns,
            to_regclass('platform_transaction_payload_blobs')::text as transaction_payload_table,
            to_regclass('platform_transaction_records')::text as transaction_view,
            to_regclass('platform_transaction_receipts')::text as receipt_view,
            (select count(*) from information_schema.columns
              where table_schema = current_schema()
                and table_name in ('platform_transactions', 'platform_transaction_idempotency')
                and column_name = 'payload_digest')::text as transaction_digest_columns`);
  const schemaRow = schema.rows[0];
  const executionSchemaReady = Boolean(
    schemaRow?.payload_table && schemaRow.execution_view && schemaRow.attempt_view && Number(schemaRow.digest_columns) === 2
  );
  const transactionSchemaReady = Boolean(
    schemaRow?.transaction_payload_table && schemaRow.transaction_view && schemaRow.receipt_view
      && Number(schemaRow.transaction_digest_columns) === 2
  );
  const result = await client.query<{
    execution_inline: string;
    execution_addressed: string;
    attempt_inline: string;
    attempt_addressed: string;
    inline_stored_bytes: string;
    transaction_inline: string;
    transaction_addressed: string;
    receipt_addressed: string;
    transaction_inline_stored_bytes: string;
  }>(`select (select count(*) from platform_executions where body is not null)::text as execution_inline,
            ${executionSchemaReady ? "(select count(*) from platform_executions where body_digest is not null)" : "0"}::text as execution_addressed,
            (select count(*) from platform_execution_attempts where body is not null)::text as attempt_inline,
            ${executionSchemaReady ? "(select count(*) from platform_execution_attempts where body_digest is not null)" : "0"}::text as attempt_addressed,
            ((select coalesce(sum(pg_column_size(body)), 0) from platform_executions where body is not null)
             + (select coalesce(sum(pg_column_size(body)), 0) from platform_execution_attempts where body is not null))::text
              as inline_stored_bytes,
            (select count(*) from platform_transactions where payload is not null)::text as transaction_inline,
            ${transactionSchemaReady ? "(select count(*) from platform_transactions where payload_digest is not null)" : "0"}::text as transaction_addressed,
            ${transactionSchemaReady ? "(select count(*) from platform_transaction_idempotency where payload_digest is not null)" : "0"}::text as receipt_addressed,
            (select coalesce(sum(pg_column_size(payload)), 0) from platform_transactions where payload is not null)::text
              as transaction_inline_stored_bytes`);
  const row = result.rows[0];
  const transactionReceiptGaps = transactionSchemaReady ? await countTransactionReceiptGaps(client) : 0;
  const transactionDuplicateIdempotencyKeys = transactionSchemaReady
    ? await countTransactionDuplicateIdempotencyKeys(client)
    : { duplicateKeyGroups: 0, duplicateRows: 0 };
  return {
    schemaReady: executionSchemaReady && transactionSchemaReady,
    executionSchemaReady,
    transactionSchemaReady,
    executionHeads: { inline: Number(row?.execution_inline ?? 0), addressed: Number(row?.execution_addressed ?? 0) },
    executionAttempts: { inline: Number(row?.attempt_inline ?? 0), addressed: Number(row?.attempt_addressed ?? 0) },
    executionInlineStoredBytes: Number(row?.inline_stored_bytes ?? 0),
    transactionLedger: {
      inline: Number(row?.transaction_inline ?? 0),
      addressed: Number(row?.transaction_addressed ?? 0),
      addressedReceipts: Number(row?.receipt_addressed ?? 0),
      receiptGaps: transactionReceiptGaps,
      duplicateIdempotencyKeyGroups: transactionDuplicateIdempotencyKeys.duplicateKeyGroups,
      duplicateIdempotencyRows: transactionDuplicateIdempotencyKeys.duplicateRows,
      inlineStoredBytes: Number(row?.transaction_inline_stored_bytes ?? 0)
    }
  };
}

async function assertMigrationRole(client: pg.PoolClient): Promise<void> {
  const result = await client.query<{ rolsuper: boolean; rolbypassrls: boolean }>(
    `select roles.rolsuper, roles.rolbypassrls from pg_roles roles where roles.rolname = current_user`
  );
  if (!result.rows[0]?.rolsuper && !result.rows[0]?.rolbypassrls) {
    throw new Error("Content-addressed payload migration apply requires a PostgreSQL role with BYPASSRLS or superuser scope");
  }
}

function cursorValues(config: (typeof EXECUTION_PAYLOAD_MIGRATION_TABLES)[number], row?: PayloadMigrationRow): unknown[] {
  if (!row) return config.keyColumns.map(() => null);
  return config.keyColumns.map((column) => row[column as keyof PayloadMigrationRow] ?? null);
}

async function migrateTable(
  client: pg.PoolClient,
  config: (typeof EXECUTION_PAYLOAD_MIGRATION_TABLES)[number],
  options: ReturnType<typeof parseExecutionPayloadMigrationArgs>
) {
  let cursor: PayloadMigrationRow | undefined;
  let migratedRows = 0;
  let migratedLogicalBytes = 0;
  let batches = 0;
  for (;;) {
    await client.query("begin");
    try {
      await client.query("set local lock_timeout = '5s'");
      await client.query("set local statement_timeout = '120s'");
      const selected = await client.query<PayloadMigrationRow>(executionPayloadSelectSql(config), [
        ...cursorValues(config, cursor), options.batchRows, options.batchBytes
      ]);
      if (!selected.rows.length) {
        await client.query("commit");
        break;
      }
      const rows = selected.rows.map(normalizedRow);
      const batchBytes = rows.reduce((total, row) => total + row.logical_bytes, 0);
      const largest = Math.max(...rows.map((row) => row.logical_bytes));
      if (largest > options.maxPayloadBytes) {
        throw new Error(`${config.table} contains a ${largest}-byte payload above --max-payload-bytes`);
      }
      if (rows.length > 1 && batchBytes > options.batchBytes) {
        throw new Error(`${config.table} selected an execution payload batch above --batch-bytes`);
      }
      const batchJson = executionPayloadMigrationBatchJson(rows);
      await client.query(executionPayloadInsertSql(config.rowDefinition), [batchJson]);
      const updated = await client.query<{ updated_count: number }>(executionPayloadUpdateSql(config), [batchJson]);
      if (Number(updated.rows[0]?.updated_count ?? 0) !== rows.length) {
        throw new Error(`${config.table} changed concurrently or failed payload collision verification`);
      }
      await client.query("commit");
      cursor = rows.at(-1);
      migratedRows += rows.length;
      migratedLogicalBytes += batchBytes;
      batches += 1;
    } catch (error) {
      await client.query("rollback").catch(() => undefined);
      throw error;
    }
  }
  return { id: config.id, table: config.table, batches, migratedRows, migratedLogicalBytes };
}

function normalizedTransactionRow(row: TransactionPayloadMigrationRow): TransactionPayloadMigrationRow & {
  payload_digest: string;
  logical_bytes: number;
  created_at: string;
} {
  const logicalBytes = Number(row.logical_bytes);
  if (!Number.isSafeInteger(logicalBytes) || logicalBytes < 0) throw new Error("PostgreSQL returned an invalid transaction payload size");
  return {
    ...row,
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : new Date(row.created_at).toISOString(),
    logical_bytes: logicalBytes,
    payload_digest: transactionPayloadDigest(row.payload_text)
  };
}

async function migrateTransactionPayloads(
  client: pg.PoolClient,
  options: ReturnType<typeof parseExecutionPayloadMigrationArgs>
) {
  let cursor: TransactionPayloadMigrationRow | undefined;
  let migratedRows = 0;
  let migratedLogicalBytes = 0;
  let batches = 0;
  for (;;) {
    await client.query("begin");
    try {
      await client.query("set local lock_timeout = '5s'");
      await client.query("set local statement_timeout = '120s'");
      const selected = await client.query<TransactionPayloadMigrationRow>(transactionPayloadSelectSql(), [
        cursor?.transaction_seq ?? null,
        cursor?.created_at ?? null,
        options.batchRows,
        options.batchBytes
      ]);
      if (!selected.rows.length) {
        await client.query("commit");
        break;
      }
      const rows = selected.rows.map(normalizedTransactionRow);
      const batchBytes = rows.reduce((total, row) => total + row.logical_bytes, 0);
      const largest = Math.max(...rows.map((row) => row.logical_bytes));
      if (largest > options.maxPayloadBytes) {
        throw new Error(`platform_transactions contains a ${largest}-byte payload above --max-payload-bytes`);
      }
      if (rows.length > 1 && batchBytes > options.batchBytes) {
        throw new Error("platform_transactions selected a payload batch above --batch-bytes");
      }
      const batchJson = transactionPayloadMigrationBatchJson(rows);
      await client.query(transactionPayloadInsertSql(), [batchJson]);
      const updated = await client.query<{ updated_transactions: number; updated_receipts: number }>(
        transactionPayloadUpdateSql(),
        [batchJson]
      );
      if (Number(updated.rows[0]?.updated_transactions ?? 0) !== rows.length
        || Number(updated.rows[0]?.updated_receipts ?? 0) !== rows.length) {
        throw new Error("Transaction payload rows or idempotency receipts changed concurrently, are missing, or failed collision verification");
      }
      await client.query("commit");
      cursor = rows.at(-1);
      migratedRows += rows.length;
      migratedLogicalBytes += batchBytes;
      batches += 1;
    } catch (error) {
      await client.query("rollback").catch(() => undefined);
      throw error;
    }
  }
  return { id: "transaction_ledger", table: "platform_transactions", batches, migratedRows, migratedLogicalBytes };
}

async function transactionProjectionHeadGaps(client: pg.PoolClient): Promise<number> {
  const result = await client.query<{ uncovered_rows: string }>(transactionProjectionHeadGapSql());
  return Number(result.rows[0]?.uncovered_rows ?? 0);
}

async function countTransactionReceiptGaps(client: pg.PoolClient): Promise<number> {
  const result = await client.query<{ receipt_gaps: string }>(transactionReceiptGapSql());
  return Number(result.rows[0]?.receipt_gaps ?? 0);
}

async function countTransactionDuplicateIdempotencyKeys(client: pg.PoolClient): Promise<{
  duplicateKeyGroups: number;
  duplicateRows: number;
}> {
  const result = await client.query<{ duplicate_key_groups: string; duplicate_rows: string }>(
    transactionDuplicateIdempotencyKeySql()
  );
  return {
    duplicateKeyGroups: Number(result.rows[0]?.duplicate_key_groups ?? 0),
    duplicateRows: Number(result.rows[0]?.duplicate_rows ?? 0)
  };
}

async function reconcileTransactionReceipts(
  client: pg.PoolClient,
  options: ReturnType<typeof parseExecutionPayloadMigrationArgs>
) {
  const duplicates = await countTransactionDuplicateIdempotencyKeys(client);
  if (duplicates.duplicateKeyGroups !== 0 || duplicates.duplicateRows !== 0) {
    throw new Error(
      `Transaction receipt reconciliation found ${duplicates.duplicateKeyGroups} duplicate idempotency key group(s) containing ${duplicates.duplicateRows} excess row(s)`
    );
  }
  let cursorTransactionSeq: string | null = null;
  let cursorCreatedAt: string | null = null;
  let reconciledRows = 0;
  let batches = 0;
  for (;;) {
    await client.query("begin");
    try {
      await client.query("set local lock_timeout = '5s'");
      await client.query("set local statement_timeout = '120s'");
      const result = await client.query<{
        candidate_rows: number;
        reconciled_rows: number;
        cursor_transaction_seq: string | null;
        cursor_created_at: Date | string | null;
      }>(transactionReceiptReconcileSql(), [
        cursorTransactionSeq,
        cursorCreatedAt,
        options.batchRows
      ]);
      const row = result.rows[0];
      const candidateRows = Number(row?.candidate_rows ?? 0);
      if (candidateRows === 0) {
        await client.query("commit");
        break;
      }
      const updatedRows = Number(row?.reconciled_rows ?? 0);
      if (updatedRows !== candidateRows) {
        throw new Error(
          `Transaction receipt reconciliation updated ${updatedRows} of ${candidateRows} candidate row(s); an existing receipt conflicts with its ledger transaction`
        );
      }
      const nextCursor = row?.cursor_transaction_seq;
      const nextCreatedAt = row?.cursor_created_at;
      if (!nextCursor || !nextCreatedAt) throw new Error("Transaction receipt reconciliation did not advance its cursor");
      await client.query("commit");
      cursorTransactionSeq = nextCursor;
      cursorCreatedAt = nextCreatedAt instanceof Date ? nextCreatedAt.toISOString() : new Date(nextCreatedAt).toISOString();
      reconciledRows += updatedRows;
      batches += 1;
    } catch (error) {
      await client.query("rollback").catch(() => undefined);
      throw error;
    }
  }
  const receiptGaps = await countTransactionReceiptGaps(client);
  if (receiptGaps !== 0) {
    throw new Error(`Transaction receipt reconciliation left ${receiptGaps} ledger row(s) without exact idempotency receipts`);
  }
  return {
    id: "transaction_receipts",
    table: "platform_transaction_idempotency",
    batches,
    reconciledRows,
    receiptGaps,
    ...duplicates
  };
}

async function reconcileTransactionProjectionHeads(
  client: pg.PoolClient,
  options: ReturnType<typeof parseExecutionPayloadMigrationArgs>
) {
  let cursorTransactionSeq: string | null = null;
  let cursorCreatedAt: string | null = null;
  let processedRows = 0;
  let processedLogicalBytes = 0;
  let advancedHeads = 0;
  let batches = 0;
  for (;;) {
    await client.query("begin");
    try {
      await client.query("set local lock_timeout = '5s'");
      await client.query("set local statement_timeout = '120s'");
      const result = await client.query<{
        processed_rows: number;
        processed_logical_bytes: string;
        cursor_transaction_seq: string | null;
        cursor_created_at: Date | string | null;
        advanced_heads: number;
      }>(transactionProjectionHeadReconcileSql(), [
        cursorTransactionSeq,
        cursorCreatedAt,
        options.batchRows,
        options.batchBytes
      ]);
      const row = result.rows[0];
      const batchRows = Number(row?.processed_rows ?? 0);
      if (batchRows === 0) {
        await client.query("commit");
        break;
      }
      const batchBytes = Number(row?.processed_logical_bytes ?? 0);
      if (!Number.isSafeInteger(batchBytes) || batchBytes < 0
        || (batchRows === 1 && batchBytes > options.maxPayloadBytes)
        || (batchRows > 1 && batchBytes > options.batchBytes)) {
        throw new Error(`Dataset Kernel projection reconciliation selected an invalid or oversized ${batchBytes}-byte batch`);
      }
      const nextCursor = row?.cursor_transaction_seq;
      const nextCreatedAt = row?.cursor_created_at;
      if (!nextCursor || !nextCreatedAt) throw new Error("Dataset Kernel projection reconciliation did not advance its cursor");
      await client.query("commit");
      cursorTransactionSeq = nextCursor;
      cursorCreatedAt = nextCreatedAt instanceof Date ? nextCreatedAt.toISOString() : new Date(nextCreatedAt).toISOString();
      processedRows += batchRows;
      processedLogicalBytes += batchBytes;
      advancedHeads += Number(row?.advanced_heads ?? 0);
      batches += 1;
    } catch (error) {
      await client.query("rollback").catch(() => undefined);
      throw error;
    }
  }
  const uncoveredRows = await transactionProjectionHeadGaps(client);
  if (uncoveredRows !== 0) {
    throw new Error(`Dataset Kernel projection reconciliation left ${uncoveredRows} transaction rows beyond their projection heads`);
  }
  return {
    id: "dataset_kernel_projection_heads",
    table: "platform_dataset_kernel_projection_heads",
    batches,
    processedRows,
    processedLogicalBytes,
    advancedHeads,
    uncoveredRows
  };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) return help();
  const options = parseExecutionPayloadMigrationArgs(args);
  const root = resolveRepoRoot(process.cwd());
  await loadDotEnv(join(root, ".env"));
  const target = resolveFoundryPlatformMaintenanceDatabaseUrl();
  if (!target) throw new Error(foundryPlatformMaintenanceDatabaseUrlRequirement);
  if (options.apply && target.source !== "FOUNDRY_MIGRATION_DATABASE_URL") {
    throw new Error("Content-addressed payload migration apply requires FOUNDRY_MIGRATION_DATABASE_URL; runtime URL fallbacks are read-only");
  }
  const protection = options.apply
    ? assertExecutionPayloadMigrationProtection(
        await readPlatformPostgresBackupInventory(root, options.policyPath),
        options.expectedBackupSha256
      )
    : null;
  const pool = new Pool({ connectionString: target.connectionString, max: 1 });
  const client = await pool.connect();
  let locked = false;
  try {
    const before = await schemaAndStorageState(client);
    console.log(JSON.stringify({
      kind: "platform_content_addressed_payload_migration_plan",
      mode: options.apply ? "apply" : "read_only",
      databaseUrlSource: target.source,
      options: { batchRows: options.batchRows, batchBytes: options.batchBytes, maxPayloadBytes: options.maxPayloadBytes },
      protection,
      before
    }, null, 2));
    if (!options.apply) return;
    if (!before.schemaReady) throw new Error("Execution and transaction payload content-addressing schema migrations are not both applied");
    await assertMigrationRole(client);
    const lock = await client.query<{ locked: boolean }>("select pg_try_advisory_lock(hashtext($1)) as locked", [MIGRATION_LOCK_NAME]);
    locked = lock.rows[0]?.locked === true;
    if (!locked) throw new Error("Another content-addressed payload migration is already running");
    const tables = [];
    for (const config of EXECUTION_PAYLOAD_MIGRATION_TABLES) tables.push(await migrateTable(client, config, options));
    tables.push(await reconcileTransactionProjectionHeads(client, options));
    tables.push(await migrateTransactionPayloads(client, options));
    tables.push(await reconcileTransactionReceipts(client, options));
    const after = await schemaAndStorageState(client);
    if (after.executionHeads.inline !== 0 || after.executionAttempts.inline !== 0 || after.transactionLedger.inline !== 0) {
      throw new Error("Content-addressed payload migration verification found remaining inline payloads");
    }
    const projectionHeadGaps = await transactionProjectionHeadGaps(client);
    if (projectionHeadGaps !== 0) {
      throw new Error(`Content-addressed payload migration left ${projectionHeadGaps} Dataset Kernel transactions beyond their projection heads`);
    }
    const transactionReceiptGaps = await countTransactionReceiptGaps(client);
    if (transactionReceiptGaps !== 0) {
      throw new Error(`Content-addressed payload migration left ${transactionReceiptGaps} transaction receipt gap(s)`);
    }
    console.log(JSON.stringify({
      kind: "platform_content_addressed_payload_migration_result",
      status: "migrated",
      tables,
      after: {
        ...after,
        transactionProjectionHeadGaps: projectionHeadGaps,
        transactionReceiptGaps
      }
    }, null, 2));
  } finally {
    if (locked) await client.query("select pg_advisory_unlock(hashtext($1))", [MIGRATION_LOCK_NAME]).catch(() => undefined);
    client.release();
    await pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
