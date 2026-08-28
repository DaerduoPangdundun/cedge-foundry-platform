import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import {
  defaultProductionReviewThresholds,
  readPostgresQueryPlanProductionReview
} from "./check_foundry_platform_db_query_plans.mjs";
import {
  analyzeProbeTables,
  buildQueryPlanProbeChecks,
  deleteQueryPlanProbeFixtures,
  insertQueryPlanProbeFixtures,
  queryPlanProbeFixtureRows,
  queryPlanProbeFixtureTables,
  queryPlanProbeTenant,
  readProbeResidualRows,
  setQueryPlanProbeTenantContext,
  vacuumAnalyzeProbeTables
} from "./run_foundry_platform_db_query_plan_probe.mjs";
import { resolveFoundryPlatformMaintenanceDatabaseUrl } from "./foundry_platform_db_connection.mjs";

const { Pool } = pg;

export const defaultQueryPlanProductionSeedOptions = {
  rows: 100_000,
  productionMinRows: defaultProductionReviewThresholds.minProductionRows,
  requiredProductionSizedQueries: 1
};

function printHelp() {
  console.log([
    "Foundry PostgreSQL production-sized query-plan seed",
    "",
    "Usage:",
    "  npm run db:query-plans:production-seed",
    "  npm run db:query-plans:production-seed -- --yes --isolated-database --strict",
    "  npm run db:query-plans:production-seed -- --yes --isolated-database --rows 100000 --production-min-rows 100000 --require-production-sized-queries 1",
    "  npm run db:query-plans:production-seed -- --yes --isolated-database --cleanup-after --rows 100000 --production-min-rows 100000 --require-production-sized-queries 1",
    "  npm run db:query-plans:production-seed -- --cleanup --yes",
    "  npm run db:query-plans:production-seed:help",
    "  npm run db:query-plans:production-seed:test",
    "",
    "Behavior:",
    "  Defaults to dry-run and prints the isolated seed plan without touching PostgreSQL.",
    "  With --yes, deletes any previous seed namespace rows, inserts the same high-cardinality hot-read fixtures used by db:query-plans:probe, analyzes the touched tables, then runs the real production-data query-plan review against current PostgreSQL statistics.",
    "  Seeding requires --isolated-database and is refused on a shared or production database; the fixture spans millions of rows and ordinary VACUUM does not return its relation files to the host filesystem.",
    "  Unlike db:query-plans:probe, this seed is intentionally persistent so production-review checks can see production-sized row estimates outside a rollback transaction.",
    "  --cleanup-after --yes keeps the production review real but deletes the seed namespace rows in the same run after review, even when strict review reports attention.",
    "  --cleanup --yes deletes only the seed tenant/namespace rows and runs VACUUM (ANALYZE) over the touched tables.",
    "  The seed tenant is organization_id=platform, space_id=platform-default, namespace=foundry-query-plan-probe.",
    "",
    "Exit codes:",
    "  0  Dry-run, seed, or cleanup completed. With --strict, the production review stayed ok and cleanup residual rows were zero.",
    "  1  Seed or cleanup failed, strict production review found attention, or cleanup residual rows remain.",
    "",
    "Requires FOUNDRY_DATABASE_URL or DATABASE_URL when --yes is supplied."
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
      let value = trimmed.slice(index + 1).trim();
      if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      if (!process.env[key]) {
        process.env[key] = value;
      }
    }
  } catch {
    return;
  }
}

function positiveIntegerArg(args, name, fallback, max = 1_000_000) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) && value > 0 ? Math.min(Math.floor(value), max) : fallback;
}

function nonNegativeIntegerArg(args, name, fallback, max = 1_000_000_000) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) && value >= 0 ? Math.min(Math.floor(value), max) : fallback;
}

export function parseQueryPlanProductionSeedArgs(args) {
  return {
    execute: args.includes("--yes"),
    cleanup: args.includes("--cleanup"),
    cleanupAfter: args.includes("--cleanup-after"),
    isolatedDatabase: args.includes("--isolated-database"),
    strict: args.includes("--strict"),
    allowSeqscan: args.includes("--allow-seqscan"),
    rows: positiveIntegerArg(args, "--rows", defaultQueryPlanProductionSeedOptions.rows),
    productionMinRows: positiveIntegerArg(
      args,
      "--production-min-rows",
      defaultQueryPlanProductionSeedOptions.productionMinRows,
      1_000_000_000
    ),
    requiredProductionSizedQueries: nonNegativeIntegerArg(
      args,
      "--require-production-sized-queries",
      defaultQueryPlanProductionSeedOptions.requiredProductionSizedQueries
    )
  };
}

export function estimateQueryPlanProductionSeedRows(table, rows) {
  if (table === "platform_object_index_snapshots" || table === "platform_global_search_snapshots") return 1;
  if (table === "platform_project_resource_file_branches") return 2;
  if (table === "platform_execution_kinds") return 8;
  if (table === "platform_object_links") return rows * 2;
  return rows;
}

export function buildQueryPlanProductionSeedPlan(options = {}) {
  const rows = Math.max(1, Math.floor(Number(options.rows) || defaultQueryPlanProductionSeedOptions.rows));
  const fixtureTables = queryPlanProbeFixtureTables.map((table) => ({
    table,
    targetRows: queryPlanProbeFixtureRows(table, rows),
    estimatedRows: estimateQueryPlanProductionSeedRows(table, queryPlanProbeFixtureRows(table, rows))
  }));
  const totalPlannedRows = fixtureTables.reduce((total, table) => total + table.estimatedRows, 0);
  return {
    mode: options.cleanup ? "cleanup" : "seed",
    execute: Boolean(options.execute),
    strict: Boolean(options.strict),
    cleanupAfter: Boolean(options.cleanupAfter),
    isolatedDatabase: Boolean(options.isolatedDatabase),
    allowSeqscan: Boolean(options.allowSeqscan),
    tenant: queryPlanProbeTenant,
    rows,
    fixtureTables,
    totalPlannedRows,
    productionReview: {
      minProductionRows: Math.max(
        1,
        Math.floor(Number(options.productionMinRows) || defaultQueryPlanProductionSeedOptions.productionMinRows)
      ),
      requiredProductionSizedQueries: Math.max(0, Math.floor(Number(options.requiredProductionSizedQueries) || 0))
    }
  };
}

function summarizeDeletedRows(deletedRows) {
  return deletedRows.reduce((total, row) => total + Number(row.rows ?? 0), 0);
}

function summarizeResidualRows(residualRows) {
  return residualRows.reduce((total, row) => total + Number(row.rows ?? 0), 0);
}

function seedReviewStatus(review, strict) {
  if (review?.summary?.productionSizedCoverageSatisfied === false) return "attention";
  if (Number(review?.summary?.criticalQueries ?? 0) > 0) return "critical";
  if (!strict) return "ok";
  return review?.status === "ok" ? "ok" : "attention";
}

async function runFixtureMutationTransaction(client, action) {
  await client.query("begin");
  try {
    const result = await action();
    await client.query("commit");
    return result;
  } catch (error) {
    try {
      await client.query("rollback");
    } catch {
      // Preserve the original fixture mutation error.
    }
    throw error;
  }
}

async function cleanupQueryPlanProductionSeed(client, maintenanceClient = client) {
  const deletedRows = await runFixtureMutationTransaction(
    client,
    () => deleteQueryPlanProbeFixtures(client)
  );
  const vacuumedTables = await vacuumAnalyzeProbeTables(maintenanceClient);
  const residualRows = await readProbeResidualRows(client);
  const residualTotal = summarizeResidualRows(residualRows);
  const status = residualTotal > 0 ? "critical" : "ok";
  return {
    status,
    deletedRows,
    vacuumedTables,
    residualRows,
    summary: {
      status,
      deletedRows: summarizeDeletedRows(deletedRows),
      residualRows: residualTotal
    }
  };
}

export async function runPostgresQueryPlanProductionSeed(client, options = {}) {
  const plan = buildQueryPlanProductionSeedPlan(options);
  if (!options.execute) {
    return {
      mode: plan.mode,
      status: "planned",
      checkedAt: new Date().toISOString(),
      plan,
      summary: {
        status: "planned",
        totalPlannedRows: plan.totalPlannedRows
      }
    };
  }

  if (plan.mode === "seed" && !plan.isolatedDatabase) {
    throw new Error("production-sized query-plan seeding requires --isolated-database and must never run on a shared or production database");
  }

  await setQueryPlanProbeTenantContext(client);

  if (plan.mode === "cleanup") {
    const cleanup = await cleanupQueryPlanProductionSeed(client, options.cleanupClient ?? client);
    return {
      mode: "cleanup",
      status: cleanup.status,
      checkedAt: new Date().toISOString(),
      plan,
      deletedRows: cleanup.deletedRows,
      vacuumedTables: cleanup.vacuumedTables,
      residualRows: cleanup.residualRows,
      summary: cleanup.summary
    };
  }

  let fixturesCommitted = false;
  let cleanupAfterSeed;
  try {
    const cleanupBeforeSeed = await runFixtureMutationTransaction(
      client,
      () => deleteQueryPlanProbeFixtures(client)
    );
    const fixtureInserts = await runFixtureMutationTransaction(
      client,
      () => insertQueryPlanProbeFixtures(client, plan.rows)
    );
    fixturesCommitted = true;
    const analyzedTables = await analyzeProbeTables(options.cleanupClient ?? client);
    const probeChecks = buildQueryPlanProbeChecks({ useProductionExpectedIndexes: true });
    let reviewTransactionStarted = false;
    let productionReview;
    try {
      await client.query("begin transaction read only");
      reviewTransactionStarted = true;
      productionReview = await readPostgresQueryPlanProductionReview(client, {
        allowSeqscan: options.allowSeqscan,
        checks: probeChecks,
        // This isolated seed proves current plans against its own rows. Historical
        // table counters belong to the separate live production baseline and may
        // include earlier probes or unrelated workloads.
        ignoreHistoricalUsageTelemetry: true,
        thresholds: {
          ...defaultProductionReviewThresholds,
          minProductionRows: plan.productionReview.minProductionRows
        },
        requiredProductionSizedQueries: plan.productionReview.requiredProductionSizedQueries
      });
      await client.query("commit");
      reviewTransactionStarted = false;
    } catch (error) {
      if (reviewTransactionStarted) {
        try {
          await client.query("rollback");
        } catch {
          // Preserve the production-review error.
        }
      }
      throw error;
    }
    const residualRows = await readProbeResidualRows(client);
    const residualRowsBeforeCleanup = summarizeResidualRows(residualRows);
    cleanupAfterSeed = options.cleanupAfter
      ? await cleanupQueryPlanProductionSeed(client, options.cleanupClient ?? client)
      : undefined;
    const cleanupAfterResidualRows = cleanupAfterSeed?.summary?.residualRows;
    const status = cleanupAfterResidualRows > 0
      ? "critical"
      : seedReviewStatus(productionReview, options.strict);
    return {
      mode: "seed",
      status,
      checkedAt: new Date().toISOString(),
      plan,
      cleanupBeforeSeed,
      fixtureInserts,
      analyzedTables,
      productionReview,
      residualRows,
      cleanupAfterSeed,
      summary: {
        status,
        insertedRows: summarizeDeletedRows(fixtureInserts),
        cleanupBeforeSeedRows: summarizeDeletedRows(cleanupBeforeSeed),
        residualRowsBeforeCleanup,
        cleanupAfterSeedRows: cleanupAfterSeed?.summary?.deletedRows,
        cleanupAfterSeedResidualRows: cleanupAfterResidualRows,
        residualRows: cleanupAfterSeed ? cleanupAfterResidualRows : residualRowsBeforeCleanup,
        productionReviewStatus: productionReview.status,
        productionReviewProductionSizedQueries: productionReview.summary?.productionSizedQueries ?? 0,
        productionReviewRequiredProductionSizedQueries: productionReview.summary?.requiredProductionSizedQueries ?? 0,
        productionReviewCoverageSatisfied: productionReview.summary?.productionSizedCoverageSatisfied !== false,
        productionReviewAttentionQueries: productionReview.summary?.attentionQueries ?? 0,
        productionReviewCriticalQueries: productionReview.summary?.criticalQueries ?? 0,
        productionReviewPlanAttentionQueries: productionReview.summary?.planAttentionQueries ?? 0,
        productionReviewMissingExpectedIndexes: productionReview.summary?.missingExpectedIndexes ?? 0,
        productionReviewUnusedExpectedIndexesOnProductionTables:
          productionReview.summary?.unusedExpectedIndexesOnProductionTables ?? 0,
        productionReviewStaleProductionTableStatistics: productionReview.summary?.staleProductionTableStatistics ?? 0,
        productionReviewSequentialScanPressureTables: productionReview.summary?.sequentialScanPressureTables ?? 0
      }
    };
  } catch (error) {
    // A failed evidence run must never strand committed fixture data. This is
    // independent of --cleanup-after: persistent seed mode is valid only after
    // the seed and its review complete successfully.
    if (fixturesCommitted && !cleanupAfterSeed) {
      try {
        cleanupAfterSeed = await cleanupQueryPlanProductionSeed(client, options.cleanupClient ?? client);
      } catch (cleanupError) {
        const originalMessage = error instanceof Error ? error.message : String(error);
        const cleanupMessage = cleanupError instanceof Error ? cleanupError.message : String(cleanupError);
        const combinedError = new Error(
          `${originalMessage}; automatic production-seed cleanup also failed: ${cleanupMessage}`,
          { cause: error }
        );
        combinedError.cleanupError = cleanupError;
        throw combinedError;
      }
    }
    if (error && typeof error === "object") {
      error.cleanupAfterSeed = cleanupAfterSeed;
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
  const repoRoot = resolveRepoRoot(process.cwd());
  await loadDotEnv(join(repoRoot, ".env"));
  await loadDotEnv(join(repoRoot, "apps", "api", ".env"));
  const options = parseQueryPlanProductionSeedArgs(args);
  const connectionString = process.env.FOUNDRY_DATABASE_URL || process.env.DATABASE_URL;
  if (options.execute && !connectionString) {
    throw new Error("FOUNDRY_DATABASE_URL or DATABASE_URL is required when --yes is supplied");
  }
  if (!options.execute) {
    const plan = buildQueryPlanProductionSeedPlan(options);
    console.log(JSON.stringify({
      checkedAt: new Date().toISOString(),
      status: "planned",
      plan,
      summary: {
        status: "planned",
        totalPlannedRows: plan.totalPlannedRows
      }
    }, null, 2));
    return;
  }
  const pool = new Pool({ connectionString });
  const maintenanceTarget = resolveFoundryPlatformMaintenanceDatabaseUrl();
  const maintenancePool = maintenanceTarget
    ? new Pool({ connectionString: maintenanceTarget.connectionString, max: 1 })
    : null;
  try {
    const client = await pool.connect();
    let cleanupClient;
    try {
      cleanupClient = maintenancePool ? await maintenancePool.connect() : null;
      const result = await runPostgresQueryPlanProductionSeed(client, {
        ...options,
        ...(cleanupClient ? { cleanupClient } : {})
      });
      console.log(JSON.stringify(result, null, 2));
      if (options.strict && result.status !== "ok") {
        process.exitCode = 1;
      }
    } finally {
      client.release();
      cleanupClient?.release();
    }
  } finally {
    await pool.end();
    await maintenancePool?.end();
  }
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
