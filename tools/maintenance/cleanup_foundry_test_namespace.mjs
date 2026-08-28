import { existsSync, readFileSync } from "node:fs";
import pg from "pg";

const DEFAULT_NAMESPACE = "foundry-platform-smoke";
const ALLOWED_NAMESPACE_RE = /^foundry-platform-(?:smoke|e2e)(?:[._-][A-Za-z0-9_.-]+)?$/;

const { Pool } = pg;

function loadDotEnv() {
  if (!existsSync(".env")) return;
  const raw = readFileSync(".env", "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator === -1) continue;
    const key = trimmed.slice(0, separator).trim();
    let value = trimmed.slice(separator + 1).trim();
    if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[key] ??= value;
  }
}

function parseArgs(argv) {
  const options = {
    namespace: process.env.PLATFORM_FOUNDRY_TEST_NAMESPACE || DEFAULT_NAMESPACE,
    dryRun: false,
    logicOnly: false,
    yes: false
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--namespace") {
      options.namespace = argv[index + 1] ?? "";
      index += 1;
    } else if (arg.startsWith("--namespace=")) {
      options.namespace = arg.slice("--namespace=".length);
    } else if (arg === "--dry-run") {
      options.dryRun = true;
    } else if (arg === "--logic-only") {
      options.logicOnly = true;
    } else if (arg === "--yes" || arg === "-y") {
      options.yes = true;
    } else if (arg === "--help" || arg === "-h") {
      printHelp();
      process.exit(0);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return options;
}

function printHelp() {
  console.log(`Usage: node tools/maintenance/cleanup_foundry_test_namespace.mjs [options]

Options:
  --namespace <id>  Test namespace to clean. Default: ${DEFAULT_NAMESPACE}
  --logic-only      Clean only Logic events (Logic state uses governed tables).
  --dry-run         Print counts without deleting anything.
  --yes, -y         Required for destructive cleanup.

Safety:
  Only namespaces matching ${ALLOWED_NAMESPACE_RE} can be cleaned.`);
}

function assertSafeNamespace(namespace) {
  if (!ALLOWED_NAMESPACE_RE.test(namespace)) {
    throw new Error(
      `Refusing to clean namespace "${namespace}". Use a test namespace such as foundry-platform-smoke or foundry-platform-e2e-<id>.`
    );
  }
}

async function countRows(client, namespace, logicOnly) {
  const rows = {};
  rows.datasetPrimitives = logicOnly ? 0 : Number((await client.query("select count(*)::int as count from platform_dataset_kernel_primitives where namespace = $1", [namespace])).rows[0].count);
  rows.events = Number((await client.query(`select count(*)::int as count from platform_events where namespace = $1 ${logicOnly ? "and area = 'logic'" : ""}`, [namespace])).rows[0].count);
  if (logicOnly) {
    rows.assetGraphSnapshots = 0;
    rows.assetGraphNodes = 0;
    rows.assetGraphEdges = 0;
  } else {
    rows.assetGraphSnapshots = Number((await client.query("select count(*)::int as count from platform_asset_graph_snapshots where namespace = $1", [namespace])).rows[0].count);
    rows.assetGraphNodes = Number((await client.query("select count(*)::int as count from platform_asset_nodes where namespace = $1", [namespace])).rows[0].count);
    rows.assetGraphEdges = Number((await client.query("select count(*)::int as count from platform_asset_edges where namespace = $1", [namespace])).rows[0].count);
  }
  return rows;
}

async function deleteNamespace(client, namespace, logicOnly) {
  if (logicOnly) {
    await client.query("delete from platform_events where namespace = $1 and area = 'logic'", [namespace]);
    return;
  }
  await client.query("delete from platform_asset_graph_latest where namespace = $1", [namespace]);
  await client.query("delete from platform_asset_graph_snapshots where namespace = $1", [namespace]);
  await client.query("delete from platform_dataset_kernel_primitives where namespace = $1", [namespace]);
  await client.query("delete from platform_events where namespace = $1", [namespace]);
}

async function main() {
  loadDotEnv();
  const options = parseArgs(process.argv.slice(2));
  assertSafeNamespace(options.namespace);
  if (!options.dryRun && !options.yes) {
    throw new Error("Destructive cleanup requires --yes. Use --dry-run to inspect counts.");
  }
  const connectionString = process.env.FOUNDRY_DATABASE_URL || process.env.DATABASE_URL;
  if (!connectionString) {
    console.log(JSON.stringify({
      ok: true,
      skipped: true,
      reason: "FOUNDRY_DATABASE_URL or DATABASE_URL is not configured.",
      namespace: options.namespace
    }, null, 2));
    return;
  }
  const pool = new Pool({ connectionString, max: 1 });
  const client = await pool.connect();
  try {
    const before = await countRows(client, options.namespace, options.logicOnly);
    if (!options.dryRun) {
      await client.query("begin");
      await deleteNamespace(client, options.namespace, options.logicOnly);
      await client.query("commit");
    }
    const after = options.dryRun ? before : await countRows(client, options.namespace, options.logicOnly);
    console.log(JSON.stringify({
      ok: true,
      dryRun: options.dryRun,
      logicOnly: options.logicOnly,
      namespace: options.namespace,
      before,
      after
    }, null, 2));
  } catch (error) {
    try {
      await client.query("rollback");
    } catch {
      // Ignore rollback failures when no transaction was active.
    }
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
