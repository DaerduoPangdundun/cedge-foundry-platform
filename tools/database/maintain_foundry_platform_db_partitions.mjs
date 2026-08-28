import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import {
  foundryPlatformMaintenanceDatabaseUrlRequirement,
  resolveFoundryPlatformMaintenanceDatabaseUrl
} from "./foundry_platform_db_connection.mjs";
import {
  defaultPartitionPlanOptions,
  partitionChildMaintenanceSql,
  partitionChildTableName,
  partitionMonthRanges,
  readPostgresPartitionReviewPlan
} from "./check_foundry_platform_db_partitions.mjs";
import { retentionWatchFamilies } from "./check_foundry_platform_db_retention.mjs";

const { Pool } = pg;

export const defaultPartitionMaintenanceOptions = {
  monthsBack: 0,
  monthsAhead: defaultPartitionPlanOptions.monthsAhead
};

function printHelp() {
  console.log([
    "Foundry PostgreSQL partition maintenance",
    "",
    "Usage:",
    "  npm run db:partition:maintain",
    "  npm run db:partition:maintain -- --yes",
    "  npm run db:partition:maintain -- --family events-ledger --months-ahead 12",
    "  npm run db:partition:maintain -- --recommended-only",
    "  npm run db:partition:maintain -- --include-all-parent-rebuild-reviews",
    "  npm run db:partition:maintain:help",
    "  npm run db:partition:maintain:test",
    "",
    "Behavior:",
    "  Defaults to dry-run. Use --yes to execute the reviewed maintenance SQL.",
    "  Creates missing monthly child partitions for already partitioned watched parents.",
    "  Defers unpartitioned parents below their row threshold unless --include-all-parent-rebuild-reviews is supplied.",
    "  Applies child storage settings, row-level security, force RLS, and tenant policies.",
    "  Does not rebuild parent tables, detach partitions, drop partitions, or delete data.",
    "",
    "Exit codes:",
    "  0  Maintenance plan built, and executed successfully when --yes is supplied.",
    "  1  With --strict, one or more watched families still need parent-table rebuild review.",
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
      if (!process.env[key]) {
        process.env[key] = value;
      }
    }
  } catch {
    return;
  }
}

function positiveIntegerArg(args, name, fallback, max = 120) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) && value >= 0 ? Math.min(Math.floor(value), max) : fallback;
}

function stringListArgs(args, name) {
  const values = [];
  for (let index = 0; index < args.length; index += 1) {
    if (args[index] !== name) continue;
    const raw = args[index + 1] ?? "";
    for (const value of raw.split(",")) {
      const trimmed = value.trim();
      if (trimmed) values.push(trimmed);
    }
  }
  return values;
}

function planRanges(plan) {
  if (plan.range?.partitions?.length) {
    return plan.range.partitions.map((range) => ({
      from: new Date(range.from),
      to: new Date(range.to)
    }));
  }
  return partitionMonthRanges(new Date(plan.generatedAt ?? Date.now()), {
    monthsBack: defaultPartitionMaintenanceOptions.monthsBack,
    monthsAhead: defaultPartitionMaintenanceOptions.monthsAhead
  });
}

export function buildPartitionMaintenancePlan(review, options = {}) {
  const reviewPlan = review.plan ?? review;
  const definitionsById = new Map(retentionWatchFamilies.map((family) => [family.id, family]));
  const ranges = planRanges(reviewPlan);
  const parentRebuilds = [];
  const deferredParentRebuilds = [];
  const childPartitions = [];

  for (const candidate of reviewPlan.candidates ?? []) {
    const definition = definitionsById.get(candidate.id);
    if (!definition) continue;
    if (candidate.status === "requires_parent_rebuild") {
      const rebuild = {
        id: candidate.id,
        table: candidate.table,
        status: candidate.status,
        rowEstimate: candidate.rowEstimate ?? 0,
        partitionRowEstimate: candidate.partitionRowEstimate ?? definition.partitionRowEstimate,
        reviewSteps: candidate.reviewSteps ?? []
      };
      if (candidate.partitionRecommended || options.includeAllParentRebuildReviews === true) {
        parentRebuilds.push(rebuild);
      } else {
        deferredParentRebuilds.push({
          ...rebuild,
          reason: "below_partition_threshold"
        });
      }
      continue;
    }
    const missingChildPartitions = Array.isArray(candidate.missingChildPartitions) && candidate.missingChildPartitions.length
      ? candidate.missingChildPartitions.map((partition) => ({
          childTable: partition.childTable,
          from: new Date(partition.from),
          to: new Date(partition.to)
        }))
      : candidate.status === "ready_for_child_partitions"
        ? ranges.map((range) => ({
            childTable: partitionChildTableName(definition.partitionChildPrefix ?? definition.table, range.from),
            from: range.from,
            to: range.to
          }))
        : [];
    for (const partition of missingChildPartitions) {
      childPartitions.push({
        id: candidate.id,
        table: candidate.table,
        childTable: partition.childTable,
        from: partition.from.toISOString().replace(".000Z", "Z"),
        to: partition.to.toISOString().replace(".000Z", "Z"),
        statements: partitionChildMaintenanceSql(definition, partition)
      });
    }
  }

  const statementCount = childPartitions.reduce((total, partition) => total + partition.statements.length, 0);
  return {
    status: parentRebuilds.length ? "needs_parent_rebuild" : childPartitions.length ? "ready" : "noop",
    generatedAt: reviewPlan.generatedAt ?? new Date().toISOString(),
    dryRun: options.dryRun !== false,
    parentRebuildFamilies: parentRebuilds.length,
    parentRebuilds,
    deferredParentRebuildFamilies: deferredParentRebuilds.length,
    deferredParentRebuilds,
    childPartitionCount: childPartitions.length,
    statementCount,
    childPartitions
  };
}

export async function readPostgresPartitionMaintenancePlan(client, options = {}) {
  const review = await readPostgresPartitionReviewPlan(client, {
    includeAll: options.recommendedOnly ? false : true,
    familyIds: options.familyIds,
    monthsBack: options.monthsBack ?? defaultPartitionMaintenanceOptions.monthsBack,
    monthsAhead: options.monthsAhead ?? defaultPartitionMaintenanceOptions.monthsAhead
  });
  return {
    reviewStatus: review.status,
    retentionSummary: review.retentionSummary,
    partitionTables: review.partitionTables,
    maintenance: buildPartitionMaintenancePlan(review, {
      dryRun: options.dryRun !== false,
      includeAllParentRebuildReviews: options.includeAllParentRebuildReviews === true
    })
  };
}

export async function applyPostgresPartitionMaintenance(client, maintenance) {
  let executedStatements = 0;
  await client.query("begin");
  try {
    await client.query("set local lock_timeout = '5s'");
    await client.query("set local idle_in_transaction_session_timeout = '60s'");
    for (const partition of maintenance.childPartitions) {
      for (const statement of partition.statements) {
        await client.query(statement);
        executedStatements += 1;
      }
    }
    await client.query("commit");
    return executedStatements;
  } catch (error) {
    try {
      await client.query("rollback");
    } catch {
      // Preserve the partition maintenance error.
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
  const execute = args.includes("--yes");
  const strict = args.includes("--strict");
  const root = resolveRepoRoot(process.cwd());
  await loadDotEnv(join(root, ".env"));

  const databaseTarget = resolveFoundryPlatformMaintenanceDatabaseUrl();
  if (!databaseTarget) {
    throw new Error(foundryPlatformMaintenanceDatabaseUrlRequirement);
  }

  const pool = new Pool({ connectionString: databaseTarget.connectionString, max: 1 });
  const client = await pool.connect();
  let readOnlyStarted = false;
  let result;

  try {
    await client.query("begin transaction read only");
    readOnlyStarted = true;
    result = await readPostgresPartitionMaintenancePlan(client, {
      recommendedOnly: args.includes("--recommended-only"),
      includeAllParentRebuildReviews: args.includes("--include-all-parent-rebuild-reviews"),
      familyIds: stringListArgs(args, "--family"),
      monthsBack: positiveIntegerArg(args, "--months-back", defaultPartitionMaintenanceOptions.monthsBack),
      monthsAhead: positiveIntegerArg(args, "--months-ahead", defaultPartitionMaintenanceOptions.monthsAhead),
      dryRun: !execute
    });
    await client.query("commit");
    readOnlyStarted = false;

    let executedStatements = 0;
    if (execute && result.maintenance.statementCount > 0) {
      executedStatements = await applyPostgresPartitionMaintenance(client, result.maintenance);
    }

    console.log(JSON.stringify({
      checkedAt: new Date().toISOString(),
      execute,
      strict,
      executedStatements,
      ...result
    }, null, 2));
    if (strict && result.maintenance.parentRebuildFamilies > 0) {
      process.exitCode = 1;
    }
  } catch (error) {
    if (readOnlyStarted) {
      try {
        await client.query("rollback");
      } catch {
        // Preserve the partition maintenance error.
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
