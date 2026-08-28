import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import {
  readPostgresRetentionStatus,
  retentionWatchFamilies,
  summarizeRetentionFamilies
} from "./check_foundry_platform_db_retention.mjs";
import {
  guardedRetentionFamilyIds,
  quoteRetentionIdentifier,
  retentionEnforcementCutoff
} from "./enforce_foundry_platform_db_retention.mjs";
import { retentionArchiveManifestSchema } from "./foundry_platform_db_retention_archive_contract.mjs";
import {
  foundryPlatformMaintenanceDatabaseUrlRequirement,
  resolveFoundryPlatformMaintenanceDatabaseUrl
} from "./foundry_platform_db_connection.mjs";
import {
  dataConnectionRetentionFamilyIds,
  dataConnectionRetentionDaysForFamily,
  dataConnectionRetentionScopeSql,
  dataConnectionRetentionScopeSummary,
  normalizeDataConnectionRetentionPolicy,
  resolveDataConnectionRetentionPolicy,
  verifyDataConnectionRetentionApproval,
  verifyDataConnectionRetentionDatabaseProof
} from "../storage/data_connection_retention_policy.mjs";

const { Pool } = pg;

export const defaultRetentionArchiveOptions = {
  limitRows: 10_000,
  outputDir: "artifacts/db-retention-archive"
};

export { retentionArchiveManifestSchema } from "./foundry_platform_db_retention_archive_contract.mjs";

export const retentionArchiveWatchTableSentinels = [
  "platform_agent_job_terminal_history",
  "platform_workflow_lineage_relationship_tombstones"
];

function printHelp() {
  console.log([
    "Foundry PostgreSQL retention archive export",
    "",
    "Usage:",
    "  npm run db:retention:archive",
    "  npm run db:retention:archive -- --yes",
    "  npm run db:retention:archive -- --yes --family agent-terminal-jobs --limit 5000",
    "  npm run db:retention:archive -- --yes --include-core-ledgers",
    "  npm run db:retention:archive -- --data-connection-policy-file path/to/policy.json",
    "  A scoped Data Connection policy must reference a real approved Control Panel record; file fields alone are not authority.",
    "  Active-head and cascade-ownership proof is rebuilt from the current PostgreSQL catalog; policy-file proof flags are ignored.",
    "  npm run db:retention:archive -- --output-dir artifacts/db-retention-archive",
    "  npm run db:retention:archive:help",
    "  npm run db:retention:archive:test",
    "",
    "Behavior:",
    "  Defaults to dry-run. It counts stale rows and prints the bounded archive plan without writing files.",
    "  With --yes, exports stale rows to JSONL files plus manifest.json under the output directory.",
    "  Uses a read-only database transaction. Does not delete rows, drop partitions, or alter schema.",
    "  Core append ledgers are skipped unless --include-core-ledgers is present.",
    "  Use the manifest as the review artifact before db:retention:enforce pruning.",
    "",
    "Exit codes:",
    "  0  Archive dry-run or export completed.",
    "  1  Archive failed.",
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

function positiveIntegerArg(args, name, fallback, max = 1_000_000) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) && value > 0
    ? Math.min(Math.floor(value), max)
    : fallback;
}

function stringArg(args, name, fallback) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = args[index + 1];
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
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

async function loadDataConnectionScopePolicy(path) {
  if (!path) return undefined;
  const raw = await readFile(resolve(path), "utf8");
  const parsed = JSON.parse(raw);
  if (parsed?.policy && typeof parsed.policy === "object") {
    return {
      ...parsed.policy,
      ...(parsed.proof && typeof parsed.proof === "object" ? { proof: parsed.proof } : {})
    };
  }
  return parsed;
}

function retentionPredicateSql(definition, targetAlias = "target") {
  return definition.predicate
    ? `(${definition.predicate.replaceAll("{target}", targetAlias)})`
    : "true";
}

function retentionScopedPredicateSql(definition, options = "") {
  const basePredicate = retentionPredicateSql(definition, "target");
  const scopePolicy = options && typeof options === "object"
    ? options.dataConnectionScopePolicy
    : undefined;
  if (!scopePolicy) return { predicate: basePredicate, values: [] };
  const scope = dataConnectionRetentionScopeSql(definition.id, scopePolicy, 3);
  return {
    predicate: `(${basePredicate}) and (${scope.predicate})`,
    values: scope.values
  };
}

function normalizeFamilyFilters(familyIds = []) {
  return new Set(familyIds.filter(Boolean));
}

function safeArchiveFileStem(value) {
  return value.replace(/[^a-z0-9_-]/gi, "_");
}

export function retentionArchiveRunDirectory(outputDir, now) {
  const date = now instanceof Date ? now : new Date(now);
  const suffix = date.toISOString().replace(/[:.]/g, "-");
  return join(outputDir || defaultRetentionArchiveOptions.outputDir, suffix);
}

export function retentionArchiveSelectSql(definition, options = {}) {
  const table = quoteRetentionIdentifier(definition.table);
  const timeColumn = quoteRetentionIdentifier(definition.timeColumn);
  const { predicate } = retentionScopedPredicateSql(definition, options);
  if (definition.id === "transaction-ledger") {
    return `select archived.row_json,
                   encode(sha256(convert_to(archived.row_json::text, 'UTF8')), 'hex') as row_sha256
            from (
              select to_jsonb(target) || jsonb_build_object('payload', records.payload) as row_json
              from ${table} target
              join platform_transaction_records records
                on records.transaction_seq = target.transaction_seq
               and records.created_at = target.created_at
              where ${predicate}
                and target.${timeColumn} < $1::timestamptz
              order by target.${timeColumn} asc
              limit $2
            ) archived`;
  }
  return `select archived.row_json,
                 encode(sha256(convert_to(archived.row_json::text, 'UTF8')), 'hex') as row_sha256
          from (
            select to_jsonb(retention_archive_record) as row_json
            from (
            select *
            from ${table} target
            where ${predicate}
              and target.${timeColumn} < $1::timestamptz
            order by target.${timeColumn} asc
            limit $2
            ) retention_archive_record
          ) archived`;
}

export function retentionArchiveCountSql(definition, options = {}) {
  const table = quoteRetentionIdentifier(definition.table);
  const timeColumn = quoteRetentionIdentifier(definition.timeColumn);
  const { predicate } = retentionScopedPredicateSql(definition, options);
  return `select count(*)::bigint as stale_rows
          from ${table} target
          where ${predicate}
            and target.${timeColumn} < $1::timestamptz`;
}

function resolveScopedPolicy(options = {}) {
  if (!options.dataConnectionScopePolicy) return undefined;
  const policy = normalizeDataConnectionRetentionPolicy(options.dataConnectionScopePolicy);
  const proof = options.dataConnectionScopeProof;
  return resolveDataConnectionRetentionPolicy([policy], policy, {
    proof,
    ...(options.requireDataConnectionApprovalRecord ? { requireApprovalRecord: true } : {}),
    ...(options.dataConnectionScopeApprovalVerification
      ? { approvalVerification: options.dataConnectionScopeApprovalVerification }
      : {})
  });
}

export function buildRetentionArchivePlan(retentionStatus, options = {}) {
  const limitRows = Math.max(1, Math.floor(numberValue(
    options.limitRows,
    defaultRetentionArchiveOptions.limitRows
  )));
  const includeCoreLedgers = Boolean(options.includeCoreLedgers);
  const selectedFamilyIds = normalizeFamilyFilters(options.familyIds);
  const hasFamilyFilter = selectedFamilyIds.size > 0;
  const definitionsById = new Map(retentionWatchFamilies.map((family) => [family.id, family]));
  const guardedIds = new Set(guardedRetentionFamilyIds);
  const dataConnectionScopeResolution = options.dataConnectionScopeResolution ?? resolveScopedPolicy(options);
  const scopedDataConnection = Boolean(options.dataConnectionScopePolicy);
  if (scopedDataConnection && !dataConnectionScopeResolution?.archiveEligible) {
    const blockedFamilies = (retentionStatus.families ?? [])
      .filter((family) => dataConnectionRetentionFamilyIds.includes(family.id))
      .map((family) => ({
        id: family.id,
        table: family.table,
        reason: "data_connection_scope_blocked",
        staleRows: family.staleRows === undefined
          ? family.staleExists ? 1 : 0
          : Math.max(0, Math.floor(numberValue(family.staleRows)))
      }));
    return {
      status: "blocked",
      includeCoreLedgers,
      familyFilter: [...selectedFamilyIds],
      guardedFamilyIds: guardedRetentionFamilyIds,
      outputDir: options.outputDir ?? defaultRetentionArchiveOptions.outputDir,
      limitRows,
      eligibleFamilies: [],
      skippedFamilies: blockedFamilies,
      estimatedArchiveRows: 0,
      estimatedSkippedRows: blockedFamilies.reduce((sum, family) => sum + family.staleRows, 0),
      estimatedMaxRowsThisRun: 0,
      truncatedFamilies: 0,
      dataConnectionScope: dataConnectionRetentionScopeSummary(dataConnectionScopeResolution)
    };
  }
  const eligibleFamilies = [];
  const skippedFamilies = [];

  for (const family of retentionStatus.families ?? []) {
    const definition = definitionsById.get(family.id);
    if (!definition || !family.present) continue;
    const staleRows = family.staleRows === undefined
      ? family.staleExists ? 1 : 0
      : Math.max(0, Math.floor(numberValue(family.staleRows)));
    if (staleRows <= 0) continue;

    if (scopedDataConnection && !dataConnectionRetentionFamilyIds.includes(family.id)) {
      skippedFamilies.push({
        id: family.id,
        table: family.table,
        reason: "outside_data_connection_scope",
        staleRows
      });
      continue;
    }

    if (hasFamilyFilter && !selectedFamilyIds.has(family.id)) {
      skippedFamilies.push({
        id: family.id,
        table: family.table,
        reason: "not_selected",
        staleRows
      });
      continue;
    }
    if (guardedIds.has(family.id) && !includeCoreLedgers) {
      skippedFamilies.push({
        id: family.id,
        table: family.table,
        reason: "core_ledger_requires_include_core_ledgers",
        staleRows
      });
      continue;
    }

    const scopedRetentionDays = scopedDataConnection
      ? dataConnectionRetentionDaysForFamily(family.id, dataConnectionScopeResolution.policy)
      : undefined;
    eligibleFamilies.push({
      id: family.id,
      table: family.table,
      area: family.area,
      timeColumn: family.timeColumn,
      predicate: family.predicate,
      retentionDays: scopedRetentionDays ?? family.retentionDays,
      cutoffAt: scopedRetentionDays
        ? new Date((options.now instanceof Date ? options.now : new Date(options.now ?? Date.now())).getTime()
          - scopedRetentionDays * 24 * 60 * 60 * 1000).toISOString()
        : family.cutoffAt,
      staleRows,
      maxRowsThisRun: Math.min(staleRows, limitRows),
      truncated: staleRows > limitRows,
      archiveFile: `${safeArchiveFileStem(family.id)}.jsonl`
    });
  }

  const estimatedArchiveRows = eligibleFamilies.reduce((sum, family) => sum + family.staleRows, 0);
  const estimatedSkippedRows = skippedFamilies.reduce((sum, family) => sum + family.staleRows, 0);
  const estimatedMaxRowsThisRun = eligibleFamilies.reduce((sum, family) => sum + family.maxRowsThisRun, 0);

  return {
    status: eligibleFamilies.length ? "ready" : "noop",
    includeCoreLedgers,
    familyFilter: [...selectedFamilyIds],
    guardedFamilyIds: guardedRetentionFamilyIds,
    outputDir: options.outputDir ?? defaultRetentionArchiveOptions.outputDir,
    limitRows,
    eligibleFamilies,
    skippedFamilies,
    estimatedArchiveRows,
    estimatedSkippedRows,
    estimatedMaxRowsThisRun,
    truncatedFamilies: eligibleFamilies.filter((family) => family.truncated).length,
    ...(scopedDataConnection
      ? { dataConnectionScope: dataConnectionRetentionScopeSummary(dataConnectionScopeResolution) }
      : {})
  };
}

async function withReadOnlyTransaction(client, callback) {
  let transactionStarted = false;
  try {
    await client.query("begin isolation level repeatable read, read only");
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
        // Preserve the original archive error.
      }
    }
    throw error;
  }
}

async function exportRetentionFamily(client, definition, familyPlan, now, options = {}) {
  const cutoffAt = retentionEnforcementCutoff(now, familyPlan.retentionDays ?? definition.retentionDays);
  const scope = retentionScopedPredicateSql(definition, options);
  const result = await client.query(retentionArchiveSelectSql(definition, options), [
    cutoffAt.toISOString(),
    familyPlan.maxRowsThisRun,
    ...scope.values
  ]);
  const archivedAt = now.toISOString();
  const rows = result.rows.map((row) => ({
    familyId: familyPlan.id,
    table: familyPlan.table,
    cutoffAt: cutoffAt.toISOString(),
    archivedAt,
    rowSha256: String(row.row_sha256),
    row: row.row_json
  }));
  const content = rows.length
    ? `${rows.map((row) => JSON.stringify(row)).join("\n")}\n`
    : "";
  return {
    rows,
    content,
    exportedRows: rows.length,
    bytes: Buffer.byteLength(content, "utf8"),
    sha256: createHash("sha256").update(content, "utf8").digest("hex")
  };
}

export async function archivePostgresRetention(client, options = {}) {
  const now = options.now instanceof Date ? options.now : new Date(options.now ?? Date.now());
  const dryRun = options.dryRun !== false;
  const outputDir = options.outputDir ?? defaultRetentionArchiveOptions.outputDir;
  const archiveRoot = resolve(options.archiveRoot ?? retentionArchiveRunDirectory(outputDir, now));
  const manifestPath = join(archiveRoot, "manifest.json");
  const dataConnectionScopeResolution = resolveScopedPolicy(options);
  const runArchive = async () => {
    let before = await readPostgresRetentionStatus(client, { now, exact: true });
    if (dataConnectionScopeResolution?.archiveEligible) {
      before = await readScopedDataConnectionRetentionStatus(client, before, dataConnectionScopeResolution.policy, now);
    }
    const plan = buildRetentionArchivePlan(before, {
      ...options,
      now,
      dataConnectionScopeResolution,
      outputDir,
      limitRows: options.limitRows
    });

    if (dryRun) {
      return {
        mode: "dry-run",
        status: plan.eligibleFamilies.length ? "planned" : "noop",
        dryRun,
        checkedAt: now.toISOString(),
        archiveRoot,
        manifestPath: undefined,
        before: before.summary,
        plan,
        exports: []
      };
    }

    await mkdir(archiveRoot, { recursive: true });
    const definitionsById = new Map(retentionWatchFamilies.map((family) => [family.id, family]));
    const exports = [];

    for (const family of plan.eligibleFamilies) {
      const definition = definitionsById.get(family.id);
      if (!definition) continue;
      const exported = await exportRetentionFamily(client, definition, family, now, options);
      const filePath = join(archiveRoot, family.archiveFile);
      if (exported.content) {
        await writeFile(filePath, exported.content, "utf8");
      }
      exports.push({
        id: family.id,
        table: family.table,
        file: exported.content ? filePath : undefined,
        fileName: family.archiveFile,
        cutoffAt: retentionEnforcementCutoff(now, family.retentionDays ?? definition.retentionDays).toISOString(),
        requestedStaleRows: family.staleRows,
        exportedRows: exported.exportedRows,
        bytes: exported.bytes,
        sha256: exported.sha256,
        truncated: family.truncated,
        complete: !family.truncated && exported.exportedRows === family.staleRows
      });
    }

    const manifest = {
      schema: retentionArchiveManifestSchema,
      mode: "export",
      status: exports.some((item) => item.truncated) ? "partial" : plan.eligibleFamilies.length ? "ok" : "noop",
      dryRun,
      checkedAt: now.toISOString(),
      archiveRoot,
      before: before.summary,
      plan,
      ...(plan.dataConnectionScope ? { dataConnectionScope: plan.dataConnectionScope } : {}),
      exports,
      exportedRows: exports.reduce((sum, item) => sum + item.exportedRows, 0),
      exportedBytes: exports.reduce((sum, item) => sum + item.bytes, 0)
    };
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

    return {
      ...manifest,
      manifestPath
    };
  };
  return options.readOnlyTransaction === false
    ? runArchive()
    : withReadOnlyTransaction(client, runArchive);
}

async function readScopedDataConnectionRetentionStatus(client, retentionStatus, policy, now) {
  const families = [];
  const definitionsById = new Map(retentionWatchFamilies.map((family) => [family.id, family]));
  for (const family of retentionStatus.families ?? []) {
    const definition = definitionsById.get(family.id);
    if (!definition || !dataConnectionRetentionFamilyIds.includes(family.id)) {
      families.push(family);
      continue;
    }
    const retentionDays = dataConnectionRetentionDaysForFamily(family.id, policy);
    const cutoffAt = retentionEnforcementCutoff(now, retentionDays);
    const scope = retentionScopedPredicateSql(definition, { dataConnectionScopePolicy: policy });
    const result = await client.query(retentionArchiveCountSql(definition, {
      dataConnectionScopePolicy: policy
    }), [cutoffAt.toISOString(), ...scope.values]);
    const staleRows = Number(result.rows[0]?.stale_rows ?? 0);
    families.push({
      ...family,
      retentionDays,
      cutoffAt: cutoffAt.toISOString(),
      staleRows,
      staleExists: staleRows > 0,
      reasons: staleRows > 0
        ? [...new Set([...(family.reasons ?? []).filter((reason) => reason !== "retention_window_exceeded"), "retention_window_exceeded"])]
        : (family.reasons ?? []).filter((reason) => reason !== "retention_window_exceeded")
    });
  }
  return {
    ...retentionStatus,
    summary: summarizeRetentionFamilies(families),
    families
  };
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

  const databaseTarget = resolveFoundryPlatformMaintenanceDatabaseUrl();
  if (!databaseTarget) {
    throw new Error(foundryPlatformMaintenanceDatabaseUrlRequirement);
  }

  const outputDir = stringArg(args, "--output-dir", join(root, defaultRetentionArchiveOptions.outputDir));
  const dataConnectionScopePolicy = await loadDataConnectionScopePolicy(
    stringArg(args, "--data-connection-policy-file")
  );
  const pool = new Pool({ connectionString: databaseTarget.connectionString, max: 1 });
  const client = await pool.connect();
  try {
    const dataConnectionScopeApprovalVerification = dataConnectionScopePolicy
      ? await verifyDataConnectionRetentionApproval(client, dataConnectionScopePolicy)
      : undefined;
    const dataConnectionScopeProof = dataConnectionScopePolicy
      ? await verifyDataConnectionRetentionDatabaseProof(client, dataConnectionScopePolicy)
      : undefined;
    const result = await archivePostgresRetention(client, {
      dryRun: !args.includes("--yes"),
      includeCoreLedgers: args.includes("--include-core-ledgers"),
      familyIds: stringListArgs(args, "--family"),
      limitRows: positiveIntegerArg(args, "--limit", defaultRetentionArchiveOptions.limitRows),
      outputDir: resolve(outputDir),
      ...(dataConnectionScopePolicy ? {
        dataConnectionScopePolicy,
        dataConnectionScopeProof,
        requireDataConnectionApprovalRecord: true,
        dataConnectionScopeApprovalVerification
      } : {})
    });
    console.log(JSON.stringify({
      databaseSchema: "current_schema()",
      ...result
    }, null, 2));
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
