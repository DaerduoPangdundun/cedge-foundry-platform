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

function printHelp() {
  console.log([
    "Foundry PostgreSQL storage status check",
    "",
    "Usage:",
    "  npm run db:storage:status",
    "  npm run db:storage:status -- --strict",
    "  npm run db:storage:status -- --strict --require-host-disk",
    "  npm run db:storage:status -- --skip-host-storage",
    "  npm run db:storage:status -- --limit 50",
    "  npm run db:storage:status:help",
    "  npm run db:storage:status:test",
    "",
    "Behavior:",
    "  Runs read-only table-size, index-size, dead-tuple, Object Index delta-chain, project-file compaction, Data Connection mirror-churn, and bounded Docker capacity diagnostics.",
    "  Reads pg_stat_user_tables plus pg_total_relation_size for high-growth persistence tables.",
    "  Reads pg_stat_io and resolves local PostgreSQL data filesystems directly or through bounded Docker inspection.",
    "  --skip-host-storage isolates PostgreSQL design evidence and skips host/Docker inspection.",
    "  Remote host free space remains unavailable unless external host metrics are supplied; use --require-host-disk to fail closed.",
    "  Reports project-resource file resources whose transaction or manifest history should be compacted.",
    "  Verifies Object Index locator integrity, latest totals, delta depth, physical amplification, and compaction backlog.",
    "  Projects retained Data Connection row-event and tombstone growth only after at least three real runs under an active governed schedule.",
    "  Resolves schedule payload target-dataset/source metadata and audits dataset/source-scoped retention policy coverage.",
    "  Retention policy findings are audit-only and fail closed: this command never prunes, archives, or changes retention.",
    "  Does not modify schema, vacuum tables, prune history, or compact resources.",
    "  Without --strict, attention findings are reported as JSON but do not fail the command.",
    "",
    "Exit codes:",
    "  0  Diagnostics completed. With --strict, storage status is ok.",
    "  1  With --strict, one or more storage diagnostics need attention.",
    "",
    "Prefers FOUNDRY_MIGRATION_DATABASE_URL; FOUNDRY_DATABASE_URL and DATABASE_URL are development fallbacks."
  ].join("\n"));
}

async function loadDotEnv(path) {
  try {
    const raw = await readFile(path, "utf8");
    for (const line of raw.split(/\r?\n/u)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const index = trimmed.indexOf("=");
      if (index <= 0) continue;
      const key = trimmed.slice(0, index).trim();
      const value = trimmed.slice(index + 1).trim();
      if (!process.env[key]) process.env[key] = value;
    }
  } catch {
    // The repository .env file is optional when the process environment is complete.
  }
}

function positiveIntegerArg(args, name, fallback) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

export function parseStorageStatusCliArgs(args) {
  return {
    help: args.includes("--help") || args.includes("-h"),
    strict: args.includes("--strict"),
    requireHostDisk: args.includes("--require-host-disk"),
    skipHostStorage: args.includes("--skip-host-storage"),
    candidateLimit: positiveIntegerArg(args, "--limit", 25)
  };
}

export function isStorageStatusMainModule(moduleUrl) {
  return Boolean(process.argv[1] && moduleUrl === pathToFileURL(process.argv[1]).href);
}

export async function runPostgresStorageStatusCli(readPostgresStorageStatus, args = process.argv.slice(2)) {
  const options = parseStorageStatusCliArgs(args);
  if (options.help) return printHelp();
  if (options.skipHostStorage && options.requireHostDisk) {
    throw new Error("--skip-host-storage and --require-host-disk are mutually exclusive");
  }

  const root = resolveRepoRoot(process.cwd());
  await loadDotEnv(join(root, ".env"));
  const databaseTarget = resolveFoundryPlatformMaintenanceDatabaseUrl();
  if (!databaseTarget) throw new Error(foundryPlatformMaintenanceDatabaseUrlRequirement);

  const pool = new Pool({ connectionString: databaseTarget.connectionString, max: 1 });
  const client = await pool.connect();
  let transactionStarted = false;
  try {
    await client.query("begin transaction read only");
    transactionStarted = true;
    const storage = await readPostgresStorageStatus(client, {
      candidateLimit: options.candidateLimit,
      connectionString: databaseTarget.connectionString,
      skipHostStorage: options.skipHostStorage,
      requireHostDisk: options.requireHostDisk,
      optionalQuerySavepoints: true
    });
    console.log(JSON.stringify({
      checkedAt: new Date().toISOString(),
      schema: "current_schema()",
      databaseSource: databaseTarget.source,
      strict: options.strict,
      hostStorageSkipped: options.skipHostStorage,
      ...storage
    }, null, 2));
    if (options.strict && storage.status !== "ok") process.exitCode = 1;
    await client.query("commit");
    transactionStarted = false;
  } catch (error) {
    if (transactionStarted) {
      try { await client.query("rollback"); } catch { /* Preserve the original error. */ }
    }
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}
