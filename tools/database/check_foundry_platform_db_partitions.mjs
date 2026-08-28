import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import {
  readPostgresRetentionStatus,
  retentionWatchFamilies
} from "./check_foundry_platform_db_retention.mjs";
import {
  foundryPlatformMaintenanceDatabaseUrlRequirement,
  resolveFoundryPlatformMaintenanceDatabaseUrl
} from "./foundry_platform_db_connection.mjs";

const { Pool } = pg;

export const defaultPartitionPlanOptions = {
  monthsBack: 1,
  monthsAhead: 6
};

export const partitionPlanFamilyIds = retentionWatchFamilies.map((family) => family.id);
export const partitionPlanWatchTableSentinels = [
  "platform_events",
  "platform_project_resource_file_transactions",
  "platform_agent_job_terminal_history",
  "platform_agent_runtime_dynamic_node_terminal_history",
  "platform_workflow_lineage_relationship_tombstones",
  "platform_workflow_lineage_removed_edge_tombstones"
];

function printHelp() {
  console.log([
    "Foundry PostgreSQL partition review plan",
    "",
    "Usage:",
    "  npm run db:partition:plan",
    "  npm run db:partition:plan -- --all",
    "  npm run db:partition:plan -- --family events-ledger --months-back 2 --months-ahead 12",
    "  npm run db:partition:plan -- --strict",
    "  npm run db:partition:plan:help",
    "  npm run db:partition:plan:test",
    "",
    "Behavior:",
    "  Runs read-only partition readiness diagnostics for retention-watch families.",
    "  Uses retention row estimates and partition thresholds to select families by default.",
    "  Emits review-only range partition DDL for tables that are already partitioned parents.",
    "  Marks unpartitioned parents as requiring the next destructive base-schema rebuild.",
    "  Does not alter schema, attach partitions, detach partitions, or move data.",
    "",
    "Exit codes:",
    "  0  Plan completed. With --strict, recommended families have partitioned parents and covered child ranges.",
    "  1  With --strict, one or more recommended families need parent partitioning or child range creation.",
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

function numberValue(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function booleanValue(value) {
  return value === true || value === "t" || value === "true" || value === 1 || value === "1";
}

export function quotePartitionIdentifier(value) {
  if (!/^[a-z_][a-z0-9_]*$/i.test(value)) {
    throw new Error(`Unsafe SQL identifier in partition plan: ${value}`);
  }
  return `"${value.replaceAll("\"", "\"\"")}"`;
}

function monthStart(date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1, 0, 0, 0, 0));
}

function addMonths(date, months) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1, 0, 0, 0, 0));
}

function yyyyMm(date) {
  return `${date.getUTCFullYear()}${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function sqlTimestamp(date) {
  return date.toISOString().replace(".000Z", "Z");
}

function sqlStringLiteral(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

export function partitionMonthRanges(now, options = {}) {
  const base = monthStart(now instanceof Date ? now : new Date(now));
  const monthsBack = Math.max(0, Math.floor(numberValue(options.monthsBack, defaultPartitionPlanOptions.monthsBack)));
  const monthsAhead = Math.max(0, Math.floor(numberValue(options.monthsAhead, defaultPartitionPlanOptions.monthsAhead)));
  const ranges = [];
  for (let offset = -monthsBack; offset <= monthsAhead; offset += 1) {
    const from = addMonths(base, offset);
    ranges.push({
      from,
      to: addMonths(from, 1)
    });
  }
  return ranges;
}

export function partitionChildTableName(table, from) {
  return `${table}_p_${yyyyMm(from)}`;
}

export function partitionChildCreateSql(definition, range) {
  const parent = quotePartitionIdentifier(definition.table);
  const child = quotePartitionIdentifier(partitionChildTableName(definition.partitionChildPrefix ?? definition.table, range.from));
  return `create table if not exists ${child} partition of ${parent} for values from ('${sqlTimestamp(range.from)}') to ('${sqlTimestamp(range.to)}');`;
}

export function partitionChildStorageOptions(definition) {
  if (definition.id === "events-ledger" || definition.id === "transaction-ledger") {
    return {
      fillfactor: 100,
      autovacuumVacuumScaleFactor: "0.05",
      autovacuumAnalyzeScaleFactor: "0.01"
    };
  }
  return {
    fillfactor: 90,
    autovacuumVacuumScaleFactor: "0.02",
    autovacuumAnalyzeScaleFactor: "0.01"
  };
}

export function partitionChildTenantPolicyName(definition, range) {
  return `${partitionChildTableName(definition.partitionChildPrefix ?? definition.table, range.from)}_tenant_isolation`;
}

export function partitionChildMaintenanceSql(definition, range) {
  const childName = partitionChildTableName(definition.partitionChildPrefix ?? definition.table, range.from);
  const child = quotePartitionIdentifier(childName);
  const policyName = partitionChildTenantPolicyName(definition, range);
  const policy = quotePartitionIdentifier(policyName);
  const storage = partitionChildStorageOptions(definition);
  const tenantPredicate = "organization_id = platform_current_organization_id() and space_id = platform_current_space_id()";
  const createPolicySql = `create policy ${policy} on ${child} using (${tenantPredicate}) with check (${tenantPredicate})`;
  return [
    partitionChildCreateSql(definition, range),
    `alter table ${child} set (fillfactor = ${storage.fillfactor}, autovacuum_vacuum_scale_factor = ${storage.autovacuumVacuumScaleFactor}, autovacuum_analyze_scale_factor = ${storage.autovacuumAnalyzeScaleFactor});`,
    `alter table ${child} enable row level security;`,
    `alter table ${child} force row level security;`,
    `do $$
begin
  if not exists (
    select 1
    from pg_policies
    where schemaname = current_schema()
      and tablename = ${sqlStringLiteral(childName)}
      and policyname = ${sqlStringLiteral(policyName)}
  ) then
    execute ${sqlStringLiteral(createPolicySql)};
  end if;
end;
$$;`
  ];
}

export function normalizePartitionStatusRow(row, definition) {
  const childTables = Array.isArray(row.child_tables)
    ? row.child_tables
    : Array.isArray(row.childTables)
      ? row.childTables
      : [];
  return {
    id: definition.id,
    table: definition.table,
    area: definition.area,
    timeColumn: definition.timeColumn,
    present: booleanValue(row.present),
    partitioned: booleanValue(row.partitioned),
    partitionKey: row.partition_key ?? undefined,
    partitionCount: Math.max(0, Math.floor(numberValue(row.partition_count))),
    existingChildPartitionTables: childTables
      .filter((value) => typeof value === "string" && value.trim())
      .map((value) => value.trim())
      .sort(),
    rowEstimate: Math.max(0, Math.floor(numberValue(row.row_estimate))),
    partitionRowEstimate: definition.partitionRowEstimate,
    partitionStrategy: definition.partitionStrategy
  };
}

export function buildPartitionReviewPlan(retentionStatus, partitionRows, options = {}) {
  const now = options.now instanceof Date ? options.now : new Date(options.now ?? Date.now());
  const includeAll = Boolean(options.includeAll);
  const selectedFamilyIds = new Set((options.familyIds ?? []).filter(Boolean));
  const hasFamilyFilter = selectedFamilyIds.size > 0;
  const definitionsById = new Map(retentionWatchFamilies.map((family) => [family.id, family]));
  const statusesById = new Map(partitionRows.map((row) => [row.id, row]));
  const ranges = partitionMonthRanges(now, options);
  const candidates = [];
  const skippedFamilies = [];

  for (const family of retentionStatus.families ?? []) {
    const definition = definitionsById.get(family.id);
    if (!definition) continue;
    const status = statusesById.get(family.id);
    if (!status?.present) continue;
    if (hasFamilyFilter && !selectedFamilyIds.has(family.id)) {
      skippedFamilies.push({
        id: family.id,
        table: family.table,
        reason: "not_selected"
      });
      continue;
    }
    const recommended = Boolean(family.partitionRecommended) || status.rowEstimate >= definition.partitionRowEstimate;
    if (!includeAll && !recommended) {
      skippedFamilies.push({
        id: family.id,
        table: family.table,
        reason: "below_partition_threshold",
        rowEstimate: status.rowEstimate,
        partitionRowEstimate: definition.partitionRowEstimate
      });
      continue;
    }

    const expectedChildPartitions = status.partitioned
      ? ranges.map((range) => {
          const childTable = partitionChildTableName(definition.partitionChildPrefix ?? definition.table, range.from);
          return {
            childTable,
            from: sqlTimestamp(range.from),
            to: sqlTimestamp(range.to),
            createSql: partitionChildCreateSql(definition, range)
          };
        })
      : [];
    const existingChildPartitionTables = new Set(status.existingChildPartitionTables ?? []);
    const missingChildPartitions = expectedChildPartitions.filter((partition) =>
      !existingChildPartitionTables.has(partition.childTable)
    );
    const candidateStatus = status.partitioned
      ? missingChildPartitions.length
        ? "needs_child_partitions"
        : "ready"
      : "requires_parent_rebuild";
    candidates.push({
      id: family.id,
      table: family.table,
      area: family.area,
      timeColumn: definition.timeColumn,
      rowEstimate: status.rowEstimate,
      partitionRowEstimate: definition.partitionRowEstimate,
      partitionRecommended: recommended,
      partitioned: status.partitioned,
      partitionKey: status.partitionKey,
      partitionCount: status.partitionCount,
      existingChildPartitionTables: status.existingChildPartitionTables ?? [],
      partitionStrategy: definition.partitionStrategy,
      status: candidateStatus,
      reviewSteps: status.partitioned
        ? missingChildPartitions.length
          ? ["review_child_partition_ranges", "create_missing_child_partitions", "verify_local_indexes"]
          : ["verify_child_partition_ranges", "verify_local_indexes"]
        : ["rebuild_parent_as_range_partitioned_table", "include_partition_key_in_unique_constraints", "recreate_local_indexes", "reload_or_rebuild_rows"],
      expectedChildPartitions,
      missingChildPartitions,
      childPartitionDdl: missingChildPartitions.map((partition) => partition.createSql),
      notes: status.partitioned
        ? missingChildPartitions.length
          ? [`Create ${missingChildPartitions.length} missing child partition(s) before the active write window reaches an uncovered range.`]
          : []
        : [
            `Next destructive baseline should define ${definition.table} as partitioned by range (${definition.timeColumn}).`,
            "PostgreSQL unique constraints on partitioned tables must include the partition key."
          ]
    });
  }

  const parentRebuilds = candidates.filter((candidate) => candidate.status === "requires_parent_rebuild");
  const missingChildPartitionCandidates = candidates.filter((candidate) => candidate.missingChildPartitions?.length);
  const ddlStatements = candidates.flatMap((candidate) => candidate.childPartitionDdl);

  return {
    status: parentRebuilds.length
      ? "needs_parent_rebuild"
      : missingChildPartitionCandidates.length
        ? "needs_child_partitions"
        : candidates.length
          ? "ready"
          : "noop",
    generatedAt: now.toISOString(),
    includeAll,
    familyFilter: [...selectedFamilyIds],
    range: {
      monthsBack: Math.max(0, Math.floor(numberValue(options.monthsBack, defaultPartitionPlanOptions.monthsBack))),
      monthsAhead: Math.max(0, Math.floor(numberValue(options.monthsAhead, defaultPartitionPlanOptions.monthsAhead))),
      partitions: ranges.map((range) => ({
        from: sqlTimestamp(range.from),
        to: sqlTimestamp(range.to)
      }))
    },
    candidates,
    skippedFamilies,
    candidateFamilies: candidates.length,
    parentRebuildFamilies: parentRebuilds.length,
    missingChildPartitionFamilies: missingChildPartitionCandidates.length,
    missingChildPartitions: missingChildPartitionCandidates.reduce(
      (total, candidate) => total + (candidate.missingChildPartitions?.length ?? 0),
      0
    ),
    childPartitionStatements: ddlStatements.length,
    childPartitionDdl: ddlStatements
  };
}

async function loadPartitionRows(client) {
  const result = await client.query(
    `with watched(table_name) as (
       select unnest($1::text[])
     )
     select watched.table_name,
            cls.oid is not null as present,
            partitioned.partrelid is not null as partitioned,
            case when partitioned.partrelid is not null then pg_get_partkeydef(cls.oid) else null end as partition_key,
            case when partitioned.partrelid is not null
              then coalesce(children.child_row_estimate, 0)::bigint
              else greatest(coalesce(stats.n_live_tup, 0)::numeric, greatest(coalesce(cls.reltuples, 0), 0))::bigint
            end as row_estimate,
            coalesce(children.partition_count, 0)::int as partition_count,
            coalesce(children.child_tables, array[]::text[]) as child_tables
     from watched
     left join pg_namespace namespace
       on namespace.nspname = current_schema()
     left join pg_class cls
       on cls.relname = watched.table_name
      and cls.relnamespace = namespace.oid
      and cls.relkind in ('r', 'p')
     left join pg_partitioned_table partitioned
       on partitioned.partrelid = cls.oid
     left join pg_stat_user_tables stats
       on stats.relid = cls.oid
     left join lateral (
       select count(*)::int as partition_count,
              coalesce(sum(
                greatest(
                  coalesce(child_stats.n_live_tup, 0)::numeric,
                  greatest(coalesce(child.reltuples, 0), 0)
                )
              ), 0)::bigint as child_row_estimate,
              coalesce(array_agg(child.relname::text order by child.relname), array[]::text[]) as child_tables
       from pg_inherits
       join pg_class child
         on child.oid = pg_inherits.inhrelid
       left join pg_stat_user_tables child_stats
         on child_stats.relid = child.oid
       where inhparent = cls.oid
     ) children on true
     order by watched.table_name asc`,
    [retentionWatchFamilies.map((family) => family.table)]
  );
  const rowsByTable = new Map(result.rows.map((row) => [row.table_name, row]));
  return retentionWatchFamilies.map((definition) =>
    normalizePartitionStatusRow(rowsByTable.get(definition.table) ?? { table_name: definition.table, present: false }, definition)
  );
}

export async function readPostgresPartitionReviewPlan(client, options = {}) {
  const retention = await readPostgresRetentionStatus(client, { exact: false, now: options.now });
  const partitionRows = await loadPartitionRows(client);
  const plan = buildPartitionReviewPlan(retention, partitionRows, options);
  return {
    status: plan.status,
    retentionSummary: retention.summary,
    partitionTables: partitionRows,
    plan
  };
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

  const root = resolveRepoRoot(process.cwd());
  await loadDotEnv(join(root, ".env"));

  const databaseTarget = resolveFoundryPlatformMaintenanceDatabaseUrl();
  if (!databaseTarget) {
    throw new Error(foundryPlatformMaintenanceDatabaseUrlRequirement);
  }

  const pool = new Pool({ connectionString: databaseTarget.connectionString, max: 1 });
  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query("begin transaction read only");
    transactionStarted = true;
    const plan = await readPostgresPartitionReviewPlan(client, {
      includeAll: args.includes("--all"),
      familyIds: stringListArgs(args, "--family"),
      monthsBack: positiveIntegerArg(args, "--months-back", defaultPartitionPlanOptions.monthsBack),
      monthsAhead: positiveIntegerArg(args, "--months-ahead", defaultPartitionPlanOptions.monthsAhead)
    });
    console.log(JSON.stringify({
      checkedAt: new Date().toISOString(),
      schema: "current_schema()",
      databaseSource: databaseTarget.source,
      strict,
      ...plan
    }, null, 2));
    if (strict && (plan.plan.parentRebuildFamilies > 0 || plan.plan.missingChildPartitions > 0)) {
      process.exitCode = 1;
    }
    await client.query("commit");
    transactionStarted = false;
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("rollback");
      } catch {
        // Preserve the original partition-plan error.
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
