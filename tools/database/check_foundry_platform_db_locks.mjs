import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import { storageWatchTables } from "./check_foundry_platform_db_storage.mjs";

const { Pool } = pg;

export const lockStatusWatchTableSentinels = [
  "platform_indexed_objects",
  "platform_project_resource_file_transactions",
  "platform_agent_runtime_dynamic_nodes"
];

export const lockWatchTables = storageWatchTables.map((table) => ({
  table: table.table,
  area: table.area,
  purpose: table.purpose
}));

export const defaultLockStatusThresholds = {
  warnWaitingLocks: 1,
  criticalWaitingLocks: 5,
  warnLongTransactionMs: 30_000,
  criticalLongTransactionMs: 300_000,
  warnIdleInTransactionMs: 15_000,
  criticalIdleInTransactionMs: 120_000
};

export const writeBatchLockGuards = {
  lockTimeoutMs: 5_000,
  idleInTransactionSessionTimeoutMs: 15_000
};

const SETTING_NAMES = [
  "deadlock_timeout",
  "idle_in_transaction_session_timeout",
  "lock_timeout",
  "max_locks_per_transaction",
  "statement_timeout"
];

function printHelp() {
  console.log([
    "Foundry PostgreSQL lock status check",
    "",
    "Usage:",
    "  npm run db:locks:status",
    "  npm run db:locks:status -- --strict",
    "  npm run db:locks:status -- --limit 50",
    "  npm run db:locks:status:help",
    "  npm run db:locks:status:test",
    "",
    "Behavior:",
    "  Runs read-only lock, long-transaction, idle-in-transaction, and timeout diagnostics.",
    "  Watches high-growth persistence tables and reports pg_locks plus pg_stat_activity evidence.",
    "  Reports current database timeout settings and the writeBatch transaction-local lock guards.",
    "  Does not modify schema, cancel sessions, terminate sessions, or acquire application locks.",
    "  Without --strict, attention findings are reported as JSON but do not fail the command.",
    "",
    "Exit codes:",
    "  0  Diagnostics completed. With --strict, lock status is ok.",
    "  1  With --strict, one or more lock diagnostics need attention.",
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

function numberValue(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function nullableIso(value) {
  if (!value) return undefined;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

export function postgresSettingMs(row) {
  const setting = numberValue(row.setting);
  const unit = row.unit ?? "";
  if (unit === "ms") return setting;
  if (unit === "s") return setting * 1000;
  if (unit === "min") return setting * 60_000;
  if (unit === "h") return setting * 3_600_000;
  return undefined;
}

export function normalizePostgresSetting(row) {
  return {
    name: row.name,
    setting: row.setting,
    unit: row.unit,
    source: row.source,
    bootValue: row.boot_val,
    resetValue: row.reset_val,
    valueMs: postgresSettingMs(row)
  };
}

export function normalizeLockRow(row) {
  return {
    table: row.table_name,
    lockType: row.locktype,
    mode: row.mode,
    granted: row.granted === true || row.granted === "t",
    pid: numberValue(row.pid),
    blockingPids: Array.isArray(row.blocking_pids) ? row.blocking_pids.map((pid) => numberValue(pid)) : [],
    applicationName: row.application_name,
    state: row.state,
    waitEventType: row.wait_event_type,
    waitEvent: row.wait_event,
    xactAgeMs: row.xact_age_ms === null || row.xact_age_ms === undefined ? undefined : numberValue(row.xact_age_ms),
    queryAgeMs: row.query_age_ms === null || row.query_age_ms === undefined ? undefined : numberValue(row.query_age_ms),
    queryPreview: row.query_preview
  };
}

export function normalizeTransactionRow(row) {
  return {
    pid: numberValue(row.pid),
    applicationName: row.application_name,
    state: row.state,
    waitEventType: row.wait_event_type,
    waitEvent: row.wait_event,
    xactStart: nullableIso(row.xact_start),
    queryStart: nullableIso(row.query_start),
    stateChange: nullableIso(row.state_change),
    xactAgeMs: numberValue(row.xact_age_ms),
    queryAgeMs: numberValue(row.query_age_ms),
    stateAgeMs: numberValue(row.state_age_ms),
    queryPreview: row.query_preview
  };
}

export function normalizeAdvisoryLockRow(row) {
  return {
    lockType: row.locktype,
    mode: row.mode,
    granted: row.granted === true || row.granted === "t",
    pid: numberValue(row.pid),
    applicationName: row.application_name,
    state: row.state,
    waitEventType: row.wait_event_type,
    waitEvent: row.wait_event,
    blockingPids: Array.isArray(row.blocking_pids) ? row.blocking_pids.map((pid) => numberValue(pid)) : [],
    classId: row.classid === null || row.classid === undefined ? undefined : numberValue(row.classid),
    objectId: row.objid === null || row.objid === undefined ? undefined : numberValue(row.objid),
    objSubId: row.objsubid === null || row.objsubid === undefined ? undefined : numberValue(row.objsubid),
    virtualTransaction: row.virtualtransaction
  };
}

export function summarizeLockStatus(
  locks,
  transactions,
  advisoryLocks,
  thresholds = defaultLockStatusThresholds
) {
  const waitingLocks = locks.filter((lock) => !lock.granted);
  const waitingAdvisoryLocks = advisoryLocks.filter((lock) => !lock.granted);
  const longTransactions = transactions.filter((transaction) =>
    transaction.xactAgeMs >= thresholds.warnLongTransactionMs
  );
  const criticalLongTransactions = transactions.filter((transaction) =>
    transaction.xactAgeMs >= thresholds.criticalLongTransactionMs
  );
  const idleTransactions = transactions.filter((transaction) =>
    transaction.state === "idle in transaction" &&
    transaction.stateAgeMs >= thresholds.warnIdleInTransactionMs
  );
  const criticalIdleTransactions = transactions.filter((transaction) =>
    transaction.state === "idle in transaction" &&
    transaction.stateAgeMs >= thresholds.criticalIdleInTransactionMs
  );
  const waitingLockCount = waitingLocks.length + waitingAdvisoryLocks.length;
  const reasons = [];

  if (waitingLockCount >= thresholds.criticalWaitingLocks) {
    reasons.push("critical_waiting_locks");
  } else if (waitingLockCount >= thresholds.warnWaitingLocks) {
    reasons.push("waiting_locks");
  }
  if (criticalLongTransactions.length) {
    reasons.push("critical_long_transactions");
  } else if (longTransactions.length) {
    reasons.push("long_transactions");
  }
  if (criticalIdleTransactions.length) {
    reasons.push("critical_idle_in_transaction");
  } else if (idleTransactions.length) {
    reasons.push("idle_in_transaction");
  }

  return {
    status: reasons.some((reason) => reason.startsWith("critical_"))
      ? "critical"
      : reasons.length
        ? "attention"
        : "ok",
    reasons,
    thresholds,
    watchedTables: lockWatchTables.length,
    watchedRelationLocks: locks.length,
    waitingRelationLocks: waitingLocks.length,
    advisoryLocks: advisoryLocks.length,
    waitingAdvisoryLocks: waitingAdvisoryLocks.length,
    waitingLocks: waitingLockCount,
    activeTransactions: transactions.length,
    longTransactions: longTransactions.length,
    criticalLongTransactions: criticalLongTransactions.length,
    idleInTransaction: idleTransactions.length,
    criticalIdleInTransaction: criticalIdleTransactions.length
  };
}

async function loadPostgresSettings(client) {
  const result = await client.query(
    `select name, setting, unit, source, boot_val, reset_val
     from pg_settings
     where name = any($1::text[])
     order by name asc`,
    [SETTING_NAMES]
  );
  return result.rows.map((row) => normalizePostgresSetting(row));
}

async function loadWatchedRelationLocks(client, limit) {
  const result = await client.query(
    `with watched(table_name) as (
       select unnest($1::text[])
     ),
     watched_relations as (
       select watched.table_name,
              cls.oid
       from watched
       left join pg_namespace namespace
         on namespace.nspname = current_schema()
       left join pg_class cls
         on cls.relname = watched.table_name
        and cls.relnamespace = namespace.oid
        and cls.relkind in ('r', 'p')
       where cls.oid is not null
     )
     select watched_relations.table_name,
            locks.locktype,
            locks.mode,
            locks.granted,
            locks.pid,
            pg_blocking_pids(locks.pid) as blocking_pids,
            activity.application_name,
            activity.state,
            activity.wait_event_type,
            activity.wait_event,
            extract(epoch from (now() - activity.xact_start)) * 1000 as xact_age_ms,
            extract(epoch from (now() - activity.query_start)) * 1000 as query_age_ms,
            left(activity.query, 300) as query_preview
     from watched_relations
     join pg_locks locks
       on locks.relation = watched_relations.oid
     left join pg_stat_activity activity
       on activity.pid = locks.pid
     order by locks.granted asc, watched_relations.table_name asc, locks.mode asc, locks.pid asc
     limit $2`,
    [lockWatchTables.map((table) => table.table), limit]
  );
  return result.rows.map((row) => normalizeLockRow(row));
}

async function loadLongTransactions(client, limit) {
  const result = await client.query(
    `select pid,
            application_name,
            state,
            wait_event_type,
            wait_event,
            xact_start,
            query_start,
            state_change,
            extract(epoch from (now() - xact_start)) * 1000 as xact_age_ms,
            extract(epoch from (now() - query_start)) * 1000 as query_age_ms,
            extract(epoch from (now() - state_change)) * 1000 as state_age_ms,
            left(query, 300) as query_preview
     from pg_stat_activity
     where pid <> pg_backend_pid()
       and xact_start is not null
     order by xact_start asc
     limit $1`,
    [limit]
  );
  return result.rows.map((row) => normalizeTransactionRow(row));
}

async function loadAdvisoryLocks(client, limit) {
  const result = await client.query(
    `select locks.locktype,
            locks.mode,
            locks.granted,
            locks.pid,
            locks.classid,
            locks.objid,
            locks.objsubid,
            locks.virtualtransaction,
            pg_blocking_pids(locks.pid) as blocking_pids,
            activity.application_name,
            activity.state,
            activity.wait_event_type,
            activity.wait_event
     from pg_locks locks
     left join pg_stat_activity activity
       on activity.pid = locks.pid
     where locks.locktype = 'advisory'
     order by locks.granted asc, locks.pid asc, locks.classid asc, locks.objid asc
     limit $1`,
    [limit]
  );
  return result.rows.map((row) => normalizeAdvisoryLockRow(row));
}

export async function readPostgresLockStatus(client, options = {}) {
  const detailLimit = Math.max(1, Math.min(Number(options.detailLimit ?? 50), 500));
  const settings = await loadPostgresSettings(client);
  const locks = await loadWatchedRelationLocks(client, detailLimit);
  const transactions = await loadLongTransactions(client, detailLimit);
  const advisoryLocks = await loadAdvisoryLocks(client, detailLimit);
  const summary = summarizeLockStatus(locks, transactions, advisoryLocks);
  return {
    status: summary.status,
    summary: {
      ...summary,
      writeBatchGuards: writeBatchLockGuards
    },
    settings,
    relationLocks: locks,
    transactions,
    advisoryLocks
  };
}

function positiveIntegerArg(args, name, fallback) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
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
  const strict = args.includes("--strict");
  const detailLimit = positiveIntegerArg(args, "--limit", 50);

  const root = resolveRepoRoot(process.cwd());
  await loadDotEnv(join(root, ".env"));

  const connectionString = process.env.FOUNDRY_DATABASE_URL || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("FOUNDRY_DATABASE_URL or DATABASE_URL is required.");
  }

  const pool = new Pool({ connectionString, max: 1 });
  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query("begin transaction read only");
    transactionStarted = true;
    const locks = await readPostgresLockStatus(client, { detailLimit });
    console.log(JSON.stringify({
      checkedAt: new Date().toISOString(),
      schema: "current_schema()",
      strict,
      ...locks
    }, null, 2));
    if (strict && locks.status !== "ok") {
      process.exitCode = 1;
    }
    await client.query("commit");
    transactionStarted = false;
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("rollback");
      } catch {
        // Preserve the original diagnostic error.
      }
    }
    throw error;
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
