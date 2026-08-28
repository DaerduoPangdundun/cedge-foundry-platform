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

export const defaultEmptyStorageReclaimOptions = {
  minIndexBytes: 4 * 1024 * 1024,
  lockTimeoutMs: 5_000,
  limit: 50
};

function printHelp() {
  console.log([
    "Foundry PostgreSQL empty-storage reclaim",
    "",
    "Usage:",
    "  npm run db:storage:reclaim-empty",
    "  npm run db:storage:reclaim-empty -- --yes --strict",
    "",
    "Behavior:",
    "  Dry-run by default. Finds watched roots whose leaf indexes exceed the threshold.",
    "  Every leaf is checked for exact emptiness before it becomes eligible.",
    "  Mixed partition trees reclaim eligible empty leaves without touching non-empty siblings.",
    "  With --yes, VACUUM FULL ANALYZE rewrites only verified-empty ordinary leaf tables.",
    "  Partitioned parents are never vacuumed directly; their empty leaf partitions are reclaimed.",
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

function positiveIntegerArg(args, name, fallback) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

export function parseEmptyStorageReclaimArgs(args) {
  return {
    execute: args.includes("--yes"),
    strict: args.includes("--strict"),
    minIndexBytes: positiveIntegerArg(
      args,
      "--min-index-bytes",
      defaultEmptyStorageReclaimOptions.minIndexBytes
    ),
    lockTimeoutMs: positiveIntegerArg(
      args,
      "--lock-timeout-ms",
      defaultEmptyStorageReclaimOptions.lockTimeoutMs
    ),
    limit: positiveIntegerArg(args, "--limit", defaultEmptyStorageReclaimOptions.limit)
  };
}

export function quoteEmptyStorageIdentifier(value) {
  if (!/^[a-z_][a-z0-9_]*$/i.test(value)) {
    throw new Error(`Unsafe empty-storage relation identifier: ${value}`);
  }
  return `"${value.replaceAll("\"", "\"\"")}"`;
}

function numeric(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function groupEmptyStorageLeafRows(rows, minIndexBytes, limit = 50) {
  const roots = new Map();
  for (const row of rows) {
    const root = String(row.root_table);
    const group = roots.get(root) ?? {
      rootTable: root,
      indexBytes: 0,
      totalBytes: 0,
      leaves: []
    };
    const leaf = {
      relation: String(row.leaf_table),
      indexBytes: numeric(row.index_bytes),
      totalBytes: numeric(row.total_bytes)
    };
    group.indexBytes += leaf.indexBytes;
    group.totalBytes += leaf.totalBytes;
    group.leaves.push(leaf);
    roots.set(root, group);
  }
  return [...roots.values()]
    .filter((root) => root.indexBytes >= minIndexBytes)
    .sort((left, right) => right.indexBytes - left.indexBytes || left.rootTable.localeCompare(right.rootTable))
    .slice(0, limit);
}

export function selectEmptyStorageReclaimLeaves(root, minIndexBytes) {
  const ordered = [...root.leaves].sort((left, right) =>
    right.indexBytes - left.indexBytes || left.relation.localeCompare(right.relation)
  );
  const selected = [];
  let remainingIndexBytes = root.indexBytes;
  for (const leaf of ordered) {
    if (remainingIndexBytes < minIndexBytes) break;
    selected.push(leaf);
    remainingIndexBytes -= leaf.indexBytes;
  }
  return selected;
}

export function classifyEmptyStorageReclaimRoot(root, leaves, minIndexBytes) {
  const exactEmptyLeaves = leaves.filter((leaf) => leaf.exactEmpty);
  const exactEmptyIndexBytes = exactEmptyLeaves.reduce(
    (sum, leaf) => sum + numeric(leaf.indexBytes),
    0
  );
  const exactEmptyTotalBytes = exactEmptyLeaves.reduce(
    (sum, leaf) => sum + numeric(leaf.totalBytes),
    0
  );
  const candidate = {
    ...root,
    leaves,
    exactEmptyIndexBytes,
    exactEmptyTotalBytes
  };
  if (exactEmptyIndexBytes < minIndexBytes) {
    return {
      eligible: false,
      root: candidate
    };
  }
  return {
    eligible: true,
    root: {
      ...candidate,
      reclaimLeaves: selectEmptyStorageReclaimLeaves({
        indexBytes: exactEmptyIndexBytes,
        leaves: exactEmptyLeaves
      }, minIndexBytes)
    }
  };
}

async function loadEmptyStorageLeafRows(client) {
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
     )
     select root.relname as root_table,
            leaf.relname as leaf_table,
            pg_indexes_size(leaf.oid)::bigint as index_bytes,
            pg_total_relation_size(leaf.oid)::bigint as total_bytes
     from watched
     join pg_class root on root.oid = watched.root_oid
     join pg_class leaf on leaf.oid = watched.leaf_oid
     where leaf.relkind = 'r'
     order by root.relname asc, leaf.relname asc`,
    [storageWatchTables.map((item) => item.table)]
  );
  return result.rows;
}

async function relationHasRows(client, relation) {
  const result = await client.query(
    `select exists(select 1 from ${quoteEmptyStorageIdentifier(relation)} limit 1) as has_rows`
  );
  return result.rows[0]?.has_rows === true;
}

export async function buildEmptyStorageReclaimPlan(client, options = {}) {
  const minIndexBytes = numeric(options.minIndexBytes) || defaultEmptyStorageReclaimOptions.minIndexBytes;
  const limit = numeric(options.limit) || defaultEmptyStorageReclaimOptions.limit;
  const grouped = groupEmptyStorageLeafRows(await loadEmptyStorageLeafRows(client), minIndexBytes, limit);
  const eligibleRoots = [];
  const skippedRoots = [];
  for (const root of grouped) {
    const leaves = [];
    for (const leaf of root.leaves) {
      const nonempty = await relationHasRows(client, leaf.relation);
      leaves.push({ ...leaf, exactEmpty: !nonempty });
    }
    const classified = classifyEmptyStorageReclaimRoot(root, leaves, minIndexBytes);
    if (classified.eligible) {
      eligibleRoots.push(classified.root);
    } else {
      skippedRoots.push(classified.root);
    }
  }
  return {
    status: eligibleRoots.length ? "ready" : "noop",
    minIndexBytes,
    checkedRoots: grouped.length,
    eligibleRoots,
    skippedRoots,
    eligibleLeafTables: eligibleRoots.flatMap((root) => root.reclaimLeaves).length,
    reclaimableBytes: eligibleRoots.reduce(
      (sum, root) => sum + root.reclaimLeaves.reduce((leafSum, leaf) => leafSum + leaf.totalBytes, 0),
      0
    )
  };
}

async function relationTotalBytes(client, relation) {
  const result = await client.query(
    "select pg_total_relation_size($1::regclass)::bigint as total_bytes",
    [relation]
  );
  return numeric(result.rows[0]?.total_bytes);
}

export function summarizeEmptyStorageReclaim(plan, results) {
  const failed = results.filter((item) => item.status === "failed");
  const beforeBytes = results.reduce((sum, item) => sum + numeric(item.beforeBytes), 0);
  const afterBytes = results.reduce((sum, item) => sum + numeric(item.afterBytes), 0);
  return {
    status: failed.length ? "attention" : "ok",
    eligibleRoots: plan.eligibleRoots.length,
    eligibleLeafTables: plan.eligibleLeafTables,
    reclaimedLeafTables: results.filter((item) => item.status === "reclaimed").length,
    failedLeafTables: failed.length,
    beforeBytes,
    afterBytes,
    reclaimedBytes: Math.max(0, beforeBytes - afterBytes)
  };
}

export function resolveEmptyStorageReclaimPlanStatus(planStatus) {
  return planStatus === "noop" ? "noop" : "planned";
}

export async function reclaimPostgresEmptyStorage(client, options = {}) {
  const plan = await buildEmptyStorageReclaimPlan(client, options);
  if (!options.execute || plan.status === "noop") {
    return {
      mode: options.execute ? "apply" : "dry-run",
      status: resolveEmptyStorageReclaimPlanStatus(plan.status),
      plan,
      results: []
    };
  }

  await client.query("select set_config('lock_timeout', $1, false)", [
    `${numeric(options.lockTimeoutMs) || defaultEmptyStorageReclaimOptions.lockTimeoutMs}ms`
  ]);
  const results = [];
  for (const root of plan.eligibleRoots) {
    for (const leaf of root.reclaimLeaves) {
      const beforeBytes = await relationTotalBytes(client, leaf.relation);
      try {
        await client.query(`vacuum (full, analyze) ${quoteEmptyStorageIdentifier(leaf.relation)}`);
        const afterBytes = await relationTotalBytes(client, leaf.relation);
        results.push({
          rootTable: root.rootTable,
          relation: leaf.relation,
          status: "reclaimed",
          beforeBytes,
          afterBytes,
          reclaimedBytes: Math.max(0, beforeBytes - afterBytes)
        });
      } catch (error) {
        results.push({
          rootTable: root.rootTable,
          relation: leaf.relation,
          status: "failed",
          beforeBytes,
          error: error instanceof Error ? error.message : String(error)
        });
      }
    }
  }
  const summary = summarizeEmptyStorageReclaim(plan, results);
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
  const options = parseEmptyStorageReclaimArgs(args);
  const database = resolveFoundryPlatformMaintenanceDatabaseUrl();
  if (!database) throw new Error(foundryPlatformMaintenanceDatabaseUrlRequirement);
  const pool = new Pool({ connectionString: database.connectionString, max: 1 });
  const client = await pool.connect();
  try {
    const result = await reclaimPostgresEmptyStorage(client, options);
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
