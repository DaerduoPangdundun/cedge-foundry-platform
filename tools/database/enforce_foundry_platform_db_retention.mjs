import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import {
  readPostgresRetentionStatus,
  retentionWatchFamilies
} from "./check_foundry_platform_db_retention.mjs";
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

export const defaultRetentionEnforcementOptions = {
  batchSize: 10_000,
  maxBatches: 10,
  lockTimeoutMs: 5_000,
  idleInTransactionSessionTimeoutMs: 15_000
};

export const guardedRetentionFamilyIds = [
  "events-ledger",
  "transaction-ledger"
];

export const retentionEnforcementWatchTableSentinels = [
  "platform_agent_job_terminal_history",
  "platform_workflow_lineage_relationship_tombstones"
];

function printHelp() {
  console.log([
    "Foundry PostgreSQL retention enforcement",
    "",
    "Usage:",
    "  npm run db:retention:enforce",
    "  npm run db:retention:enforce -- --yes",
    "  npm run db:retention:enforce -- --yes --archive-manifest artifacts/db-retention-archive/<run>/manifest.json",
    "  npm run db:retention:enforce -- --yes --include-core-ledgers",
    "  npm run db:retention:enforce -- --yes --archive-manifest path/to/manifest.json --data-connection-policy-file path/to/policy.json",
    "  A scoped Data Connection policy must reference a real approved Control Panel record; file fields alone are not authority.",
    "  Active-head and cascade-ownership proof is rebuilt from the current PostgreSQL catalog; policy-file proof flags are ignored.",
    "  npm run db:retention:enforce -- --family agent-terminal-jobs --batch-size 5000 --max-batches 4",
    "  npm run db:retention:enforce:help",
    "  npm run db:retention:enforce:test",
    "",
    "Behavior:",
    "  Default mode is dry-run: it counts stale rows and prints the deletion plan without modifying data.",
    "  With --yes, requires a complete verified archive manifest and deletes only the exact archived row images.",
    "  Core append ledgers are skipped unless --include-core-ledgers is present.",
    "  Uses the same retention families, cutoffs, and predicates as db:retention:status.",
    "  Deletes only rows older than the configured family cutoff; it does not drop schema or partitions.",
    "",
    "Exit codes:",
    "  0  Enforcement dry-run or apply completed.",
    "  1  Enforcement failed.",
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

function positiveIntegerArg(args, name, fallback, max = 100_000) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) && value > 0
    ? Math.min(Math.floor(value), max)
    : fallback;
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

function stringArg(args, name) {
  const index = args.indexOf(name);
  if (index < 0) return undefined;
  const value = args[index + 1];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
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

export function quoteRetentionIdentifier(value) {
  if (!/^[a-z_][a-z0-9_]*$/i.test(value)) {
    throw new Error(`Unsafe SQL identifier in retention enforcement: ${value}`);
  }
  return `"${value.replaceAll("\"", "\"\"")}"`;
}

function retentionPredicateSql(definition, targetAlias = "target") {
  return definition.predicate
    ? `(${definition.predicate.replaceAll("{target}", targetAlias)})`
    : "true";
}

function retentionScopedPredicateSql(definition, options = {}, startParameter = 3) {
  const basePredicate = retentionPredicateSql(definition, "target");
  const scopePolicy = options.dataConnectionScopePolicy;
  if (!scopePolicy) return { predicate: basePredicate, values: [] };
  const scope = dataConnectionRetentionScopeSql(definition.id, scopePolicy, startParameter);
  return {
    predicate: `(${basePredicate}) and (${scope.predicate})`,
    values: scope.values
  };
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

function retentionArchivedRowJsonSql(definition, targetAlias = "target") {
  // A watched table can itself have a column named `target` (writeback does).
  // `to_jsonb(target)` then resolves to that scalar column instead of the row
  // alias and produces hashes that can never match the archived row image.
  // Materialize the qualified row shape under an unambiguous record alias.
  const rowJson = `(select to_jsonb(retention_archive_record)
                         from (select ${targetAlias}.*) retention_archive_record)`;
  return definition.id === "transaction-ledger"
    ? `(${rowJson} || jsonb_build_object('payload', records.payload))`
    : rowJson;
}

function retentionArchivedRowJoinSql(definition, targetAlias = "target") {
  return definition.id === "transaction-ledger"
    ? `join platform_transaction_records records
                 on records.transaction_seq = ${targetAlias}.transaction_seq
                and records.created_at = ${targetAlias}.created_at`
    : "";
}

export function retentionEnforcementCutoff(now, retentionDays) {
  const date = now instanceof Date ? now : new Date(now);
  return new Date(date.getTime() - retentionDays * 24 * 60 * 60 * 1000);
}

export function retentionDeleteSql(definition, options = {}) {
  const table = quoteRetentionIdentifier(definition.table);
  const timeColumn = quoteRetentionIdentifier(definition.timeColumn);
  const { predicate } = retentionScopedPredicateSql(definition, options, 3);
  return `with stale_rows as (
            select target.tableoid, target.ctid
            from ${table} target
            where ${predicate}
              and target.${timeColumn} < $1::timestamptz
            order by target.${timeColumn} asc
            limit $2
          )
          delete from ${table} target
          using stale_rows
          where target.tableoid = stale_rows.tableoid
            and target.ctid = stale_rows.ctid`;
}

export function retentionArchivedRowsDeleteSql(definition, options = {}) {
  const table = quoteRetentionIdentifier(definition.table);
  const timeColumn = quoteRetentionIdentifier(definition.timeColumn);
  const { predicate } = retentionScopedPredicateSql(definition, options, 4);
  const rowJson = retentionArchivedRowJsonSql(definition);
  const rowJoin = retentionArchivedRowJoinSql(definition);
  return `with archived_rows as materialized (
            select unnest($2::text[]) as row_sha256
          ), candidate_rows as materialized (
            select target.tableoid, target.ctid,
                   encode(sha256(convert_to(${rowJson}::text, 'UTF8')), 'hex') as row_sha256
            from ${table} target
            ${rowJoin}
            where ${predicate}
              and target.${timeColumn} < $1::timestamptz
            order by target.${timeColumn} asc
            limit $3
          ), stale_rows as materialized (
            select candidate.tableoid, candidate.ctid
            from candidate_rows candidate
            join archived_rows archive
              on archive.row_sha256 = candidate.row_sha256
          )
          delete from ${table} target
          using stale_rows
          where target.tableoid = stale_rows.tableoid
            and target.ctid = stale_rows.ctid${definition.id === "transaction-ledger"
              ? " returning target.organization_id, target.space_id, target.namespace, target.payload_digest"
              : ""}`;
}

export function transactionPayloadBlobGcSql() {
  return `with deleted_keys as (
            select rows.*
            from jsonb_to_recordset($1::jsonb) as rows(
              organization_id text,
              space_id text,
              namespace text,
              payload_digest text
            )
          ), unique_keys as (
            select distinct organization_id, space_id, namespace, payload_digest
            from deleted_keys
            where payload_digest is not null
          )
          delete from platform_transaction_payload_blobs payloads
          using unique_keys keys
          where payloads.organization_id = keys.organization_id
            and payloads.space_id = keys.space_id
            and payloads.namespace = keys.namespace
            and payloads.payload_digest = keys.payload_digest
            and not exists (
              select 1
              from platform_transactions transactions
              where transactions.organization_id = payloads.organization_id
                and transactions.space_id = payloads.space_id
                and transactions.namespace = payloads.namespace
                and transactions.payload_digest = payloads.payload_digest
            )`;
}

export function retentionArchivePreflightSql(definition, options = {}) {
  const table = quoteRetentionIdentifier(definition.table);
  const timeColumn = quoteRetentionIdentifier(definition.timeColumn);
  const { predicate } = retentionScopedPredicateSql(definition, options, 3);
  const rowJson = retentionArchivedRowJsonSql(definition);
  const rowJoin = retentionArchivedRowJoinSql(definition);
  return `with archived_rows as materialized (
            select unnest($2::text[]) as row_sha256
          ), stale_rows as materialized (
            select encode(sha256(convert_to(${rowJson}::text, 'UTF8')), 'hex') as row_sha256
            from ${table} target
            ${rowJoin}
            where ${predicate}
              and target.${timeColumn} < $1::timestamptz
          )
          select (select count(*)::bigint from stale_rows) as stale_rows,
                 (
                   select count(*)::bigint
                   from stale_rows stale
                   join archived_rows archive
                     on archive.row_sha256 = stale.row_sha256
                 ) as archived_matches`;
}

function archiveExportFilePath(manifestPath, manifest, entry) {
  const configured = entry.file || (entry.fileName
    ? join(manifest.archiveRoot || dirname(manifestPath), entry.fileName)
    : undefined);
  if (!configured) {
    throw new Error(`Retention archive family '${entry.id}' has no archive file.`);
  }
  return isAbsolute(configured) ? configured : resolve(dirname(manifestPath), configured);
}

function parseArchiveRows(content, entry) {
  const lines = content.split(/\r?\n/).filter((line) => line.trim());
  const rows = lines.map((line, index) => {
    let record;
    try {
      record = JSON.parse(line);
    } catch (error) {
      throw new Error(`Retention archive '${entry.id}' has invalid JSONL at line ${index + 1}: ${error instanceof Error ? error.message : error}`);
    }
    if (record.familyId !== entry.id || record.table !== entry.table || record.cutoffAt !== entry.cutoffAt) {
      throw new Error(`Retention archive '${entry.id}' line ${index + 1} does not match its manifest authority.`);
    }
    if (!record.row || typeof record.row !== "object" || Array.isArray(record.row)) {
      throw new Error(`Retention archive '${entry.id}' line ${index + 1} has no row image.`);
    }
    if (typeof record.rowSha256 !== "string" || !/^[a-f0-9]{64}$/u.test(record.rowSha256)) {
      throw new Error(`Retention archive '${entry.id}' line ${index + 1} has no PostgreSQL row SHA-256.`);
    }
    return { row: record.row, rowSha256: record.rowSha256 };
  });
  return rows;
}

export async function loadRetentionArchiveAuthority(manifestPath, options = {}) {
  if (!manifestPath) {
    throw new Error("--archive-manifest is required for retention enforcement apply mode.");
  }
  const resolvedManifestPath = resolve(manifestPath);
  const raw = await readFile(resolvedManifestPath, "utf8");
  const manifest = JSON.parse(raw);
  if (manifest.schema !== retentionArchiveManifestSchema) {
    throw new Error(`Retention archive manifest must use schema '${retentionArchiveManifestSchema}'.`);
  }
  if (manifest.dryRun !== false || !["ok", "noop"].includes(manifest.status)) {
    throw new Error("Retention archive manifest is not a completed export.");
  }
  const selectedFamilyIds = new Set((options.familyIds ?? []).filter(Boolean));
  const familyArchives = [];
  for (const entry of manifest.exports ?? []) {
    if (selectedFamilyIds.size && !selectedFamilyIds.has(entry.id)) continue;
    if (entry.truncated || entry.complete !== true || entry.exportedRows !== entry.requestedStaleRows) {
      throw new Error(`Retention archive family '${entry.id}' is partial and cannot authorize deletion.`);
    }
    const filePath = archiveExportFilePath(resolvedManifestPath, manifest, entry);
    const [content, fileStats] = await Promise.all([readFile(filePath, "utf8"), stat(filePath)]);
    const sha256 = createHash("sha256").update(content, "utf8").digest("hex");
    if (Number(entry.bytes) !== fileStats.size || entry.sha256 !== sha256) {
      throw new Error(`Retention archive family '${entry.id}' failed file size or SHA-256 verification.`);
    }
    const records = parseArchiveRows(content, entry);
    if (records.length !== Number(entry.exportedRows)) {
      throw new Error(`Retention archive family '${entry.id}' row count does not match its manifest.`);
    }
    const rowSha256s = records.map((record) => record.rowSha256);
    if (new Set(rowSha256s).size !== rowSha256s.length) {
      throw new Error(`Retention archive family '${entry.id}' contains duplicate row SHA-256 values.`);
    }
    familyArchives.push({
      id: entry.id,
      table: entry.table,
      cutoffAt: entry.cutoffAt,
      exportedRows: Number(entry.exportedRows),
      filePath,
      sha256,
      rows: records.map((record) => record.row),
      rowSha256s
    });
  }
  if (selectedFamilyIds.size) {
    const loadedIds = new Set(familyArchives.map((family) => family.id));
    const missing = [...selectedFamilyIds].filter((id) => !loadedIds.has(id));
    if (missing.length) {
      throw new Error(`Retention archive manifest does not authorize requested families: ${missing.join(", ")}.`);
    }
  }
  return {
    manifestPath: resolvedManifestPath,
    checkedAt: manifest.checkedAt,
    includeCoreLedgers: Boolean(manifest.plan?.includeCoreLedgers),
    familyArchives,
    dataConnectionScope: manifest.dataConnectionScope
  };
}

function normalizeFamilyFilters(familyIds = []) {
  return new Set(familyIds.filter(Boolean));
}

export function buildRetentionEnforcementPlan(retentionStatus, options = {}) {
  const batchSize = Math.max(1, Math.floor(numberValue(
    options.batchSize,
    defaultRetentionEnforcementOptions.batchSize
  )));
  const maxBatches = Math.max(1, Math.floor(numberValue(
    options.maxBatches,
    defaultRetentionEnforcementOptions.maxBatches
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
      batchSize,
      maxBatches,
      guardedFamilyIds: guardedRetentionFamilyIds,
      eligibleFamilies: [],
      skippedFamilies: blockedFamilies,
      estimatedTargetRows: 0,
      estimatedSkippedRows: blockedFamilies.reduce((sum, family) => sum + family.staleRows, 0),
      estimatedMaxRowsThisRun: 0,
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
      estimatedBatches: Math.ceil(staleRows / batchSize),
      maxRowsThisRun: batchSize * maxBatches
    });
  }

  const estimatedTargetRows = eligibleFamilies.reduce((sum, family) => sum + family.staleRows, 0);
  const estimatedSkippedRows = skippedFamilies.reduce((sum, family) => sum + family.staleRows, 0);

  return {
    status: eligibleFamilies.length ? "ready" : "noop",
    includeCoreLedgers,
    familyFilter: [...selectedFamilyIds],
    batchSize,
    maxBatches,
    guardedFamilyIds: guardedRetentionFamilyIds,
    eligibleFamilies,
    skippedFamilies,
    estimatedTargetRows,
    estimatedSkippedRows,
    estimatedMaxRowsThisRun: eligibleFamilies.reduce((sum, family) =>
      sum + Math.min(family.staleRows, family.maxRowsThisRun), 0),
    ...(scopedDataConnection
      ? { dataConnectionScope: dataConnectionRetentionScopeSummary(dataConnectionScopeResolution) }
      : {})
  };
}

async function runDeleteBatch(client, definition, cutoffAt, archivedRowSha256s, options) {
  let transactionStarted = false;
  try {
    if (options.manageTransactions) {
      await client.query("begin");
      transactionStarted = true;
    }
    await client.query(`set local lock_timeout = '${options.lockTimeoutMs}ms'`);
    await client.query(`set local idle_in_transaction_session_timeout = '${options.idleInTransactionSessionTimeoutMs}ms'`);
    const scope = retentionScopedPredicateSql(definition, options, 4);
    const result = await client.query(retentionArchivedRowsDeleteSql(definition, options), [
      cutoffAt.toISOString(),
      archivedRowSha256s,
      options.batchSize,
      ...scope.values
    ]);
    const deletedRows = result.rowCount ?? 0;
    const deletedPayloadBlobs = definition.id === "transaction-ledger" && result.rows.length
      ? (await client.query(transactionPayloadBlobGcSql(), [JSON.stringify(result.rows)])).rowCount ?? 0
      : 0;
    if (transactionStarted) {
      await client.query("commit");
      transactionStarted = false;
    }
    return { deletedRows, deletedPayloadBlobs };
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("rollback");
      } catch {
        // Preserve the original retention enforcement error.
      }
    }
    throw error;
  }
}

export async function enforcePostgresRetention(client, options = {}) {
  const dryRun = options.dryRun !== false;
  const archiveAuthority = dryRun
    ? undefined
    : await loadRetentionArchiveAuthority(options.archiveManifestPath, {
      familyIds: options.familyIds
    });
  const dataConnectionScopeResolution = resolveScopedPolicy(options);
  if (archiveAuthority?.dataConnectionScope && !dataConnectionScopeResolution) {
    throw new Error("A Data Connection scoped archive manifest requires --data-connection-policy-file for enforcement.");
  }
  if (archiveAuthority?.dataConnectionScope && dataConnectionScopeResolution) {
    const expected = dataConnectionRetentionScopeSummary(dataConnectionScopeResolution);
    const actual = archiveAuthority.dataConnectionScope;
    if (expected.policyId !== actual.policyId || expected.targetDatasetId !== actual.targetDatasetId) {
      throw new Error("Data Connection scoped policy does not match the archive manifest authority.");
    }
  }
  const now = archiveAuthority
    ? new Date(archiveAuthority.checkedAt)
    : options.now instanceof Date ? options.now : new Date(options.now ?? Date.now());
  if (Number.isNaN(now.getTime())) {
    throw new Error("Retention archive manifest has an invalid checkedAt timestamp.");
  }
  if (archiveAuthority && options.includeCoreLedgers && !archiveAuthority.includeCoreLedgers) {
    throw new Error("Retention archive manifest does not authorize core-ledger deletion.");
  }
  const normalizedOptions = {
    batchSize: Math.max(1, Math.floor(numberValue(
      options.batchSize,
      defaultRetentionEnforcementOptions.batchSize
    ))),
    maxBatches: Math.max(1, Math.floor(numberValue(
      options.maxBatches,
      defaultRetentionEnforcementOptions.maxBatches
    ))),
    lockTimeoutMs: Math.max(1, Math.floor(numberValue(
      options.lockTimeoutMs,
      defaultRetentionEnforcementOptions.lockTimeoutMs
    ))),
    idleInTransactionSessionTimeoutMs: Math.max(1, Math.floor(numberValue(
      options.idleInTransactionSessionTimeoutMs,
      defaultRetentionEnforcementOptions.idleInTransactionSessionTimeoutMs
    ))),
    manageTransactions: options.manageTransactions !== false
  };
  let before = await readPostgresRetentionStatus(client, {
    now,
    exact: true,
    manageTransaction: normalizedOptions.manageTransactions
  });
  if (dataConnectionScopeResolution?.archiveEligible && archiveAuthority?.familyArchives?.length) {
    const authorizedById = new Map(archiveAuthority.familyArchives.map((family) => [family.id, family]));
    before = {
      ...before,
      families: before.families.map((family) => {
        const authority = authorizedById.get(family.id);
        if (!authority || !dataConnectionRetentionFamilyIds.includes(family.id)) return family;
        const retentionDays = dataConnectionRetentionDaysForFamily(family.id, dataConnectionScopeResolution.policy);
        return {
          ...family,
          staleRows: authority.exportedRows,
          staleExists: authority.exportedRows > 0,
          retentionDays,
          cutoffAt: authority.cutoffAt,
          reasons: authority.exportedRows > 0
            ? [...new Set([...(family.reasons ?? []).filter((reason) => reason !== "retention_window_exceeded"), "retention_window_exceeded"])]
            : family.reasons
        };
      })
    };
  }
  const plan = buildRetentionEnforcementPlan(before, {
    ...options,
    now,
    dataConnectionScopeResolution,
    familyIds: options.familyIds?.length
      ? options.familyIds
      : archiveAuthority?.familyArchives.map((family) => family.id),
    batchSize: normalizedOptions.batchSize,
    maxBatches: normalizedOptions.maxBatches
  });

  if (dryRun || !plan.eligibleFamilies.length) {
    return {
      mode: dryRun ? "dry-run" : "apply",
      status: plan.eligibleFamilies.length ? "planned" : "noop",
      dryRun,
      checkedAt: now.toISOString(),
      lockGuards: {
        lockTimeoutMs: normalizedOptions.lockTimeoutMs,
        idleInTransactionSessionTimeoutMs: normalizedOptions.idleInTransactionSessionTimeoutMs
      },
      before: before.summary,
      plan,
      archiveAuthority: archiveAuthority ? {
        manifestPath: archiveAuthority.manifestPath,
        checkedAt: archiveAuthority.checkedAt,
        authorizedFamilies: archiveAuthority.familyArchives.map((family) => family.id)
      } : undefined,
      deletions: []
    };
  }

  const definitionsById = new Map(retentionWatchFamilies.map((family) => [family.id, family]));
  const archivesById = new Map(archiveAuthority.familyArchives.map((family) => [family.id, family]));
  const preflight = [];
  for (const family of plan.eligibleFamilies) {
    const definition = definitionsById.get(family.id);
    const archive = archivesById.get(family.id);
    if (!definition || !archive || archive.table !== family.table) {
      throw new Error(`Retention archive manifest does not authorize family '${family.id}'.`);
    }
    const cutoffAt = retentionEnforcementCutoff(now, family.retentionDays ?? definition.retentionDays);
    if (cutoffAt.toISOString() !== archive.cutoffAt) {
      throw new Error(`Retention archive cutoff for '${family.id}' does not match the enforcement cutoff.`);
    }
    const scope = retentionScopedPredicateSql(definition, options, 3);
    const result = await client.query(retentionArchivePreflightSql(definition, options), [
      cutoffAt.toISOString(),
      archive.rowSha256s,
      ...scope.values
    ]);
    const staleRows = Number(result.rows[0]?.stale_rows ?? 0);
    const archivedMatches = Number(result.rows[0]?.archived_matches ?? 0);
    if (staleRows !== archive.exportedRows || archivedMatches !== archive.exportedRows) {
      throw new Error(
        `Retention archive preflight for '${family.id}' expected ${archive.exportedRows} exact rows, ` +
        `found ${staleRows} stale rows and ${archivedMatches} archived matches.`
      );
    }
    preflight.push({
      id: family.id,
      table: family.table,
      cutoffAt: archive.cutoffAt,
      exportedRows: archive.exportedRows,
      staleRows,
      archivedMatches,
      sha256: archive.sha256
    });
  }
  const deletions = [];
  for (const family of plan.eligibleFamilies) {
    const definition = definitionsById.get(family.id);
    if (!definition) continue;
    const archive = archivesById.get(family.id);
    if (!archive) continue;
    const cutoffAt = new Date(archive.cutoffAt);
    let deletedRows = 0;
    let deletedPayloadBlobs = 0;
    const batchResults = [];
    let batchLimitReached = false;

    for (let batch = 1; batch <= normalizedOptions.maxBatches; batch += 1) {
      const batchResult = await runDeleteBatch(client, definition, cutoffAt, archive.rowSha256s, {
        ...normalizedOptions,
        ...(dataConnectionScopeResolution?.archiveEligible
          ? { dataConnectionScopePolicy: dataConnectionScopeResolution.policy }
          : {})
      });
      deletedRows += batchResult.deletedRows;
      deletedPayloadBlobs += batchResult.deletedPayloadBlobs;
      batchResults.push({ batch, ...batchResult });
      if (batchResult.deletedRows < normalizedOptions.batchSize) {
        break;
      }
    }
    batchLimitReached = deletedRows < archive.exportedRows;

    deletions.push({
      id: family.id,
      table: family.table,
      cutoffAt: cutoffAt.toISOString(),
      requestedStaleRows: family.staleRows,
      deletedRows,
      deletedPayloadBlobs,
      batches: batchResults.length,
      batchLimitReached,
      batchResults
    });
  }

  const after = await readPostgresRetentionStatus(client, {
    now: new Date(),
    exact: true,
    manageTransaction: normalizedOptions.manageTransactions
  });
  return {
    mode: "apply",
    status: deletions.some((deletion) => deletion.batchLimitReached) ? "partial" : "ok",
    dryRun,
    checkedAt: now.toISOString(),
    lockGuards: {
      lockTimeoutMs: normalizedOptions.lockTimeoutMs,
      idleInTransactionSessionTimeoutMs: normalizedOptions.idleInTransactionSessionTimeoutMs
    },
    before: before.summary,
    plan,
    archiveAuthority: {
      manifestPath: archiveAuthority.manifestPath,
      checkedAt: archiveAuthority.checkedAt,
      authorizedFamilies: archiveAuthority.familyArchives.map((family) => family.id),
      preflight
    },
    deletions,
    deletedRows: deletions.reduce((sum, deletion) => sum + deletion.deletedRows, 0),
    after: after.summary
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

  const pool = new Pool({ connectionString: databaseTarget.connectionString, max: 1 });
  const client = await pool.connect();
  try {
    const dryRun = !args.includes("--yes");
    const dataConnectionScopePolicy = await loadDataConnectionScopePolicy(
      stringArg(args, "--data-connection-policy-file")
    );
    const dataConnectionScopeApprovalVerification = dataConnectionScopePolicy
      ? await verifyDataConnectionRetentionApproval(client, dataConnectionScopePolicy)
      : undefined;
    const dataConnectionScopeProof = dataConnectionScopePolicy
      ? await verifyDataConnectionRetentionDatabaseProof(client, dataConnectionScopePolicy)
      : undefined;
    const result = await enforcePostgresRetention(client, {
      dryRun,
      archiveManifestPath: stringArg(args, "--archive-manifest"),
      includeCoreLedgers: args.includes("--include-core-ledgers"),
      familyIds: stringListArgs(args, "--family"),
      batchSize: positiveIntegerArg(args, "--batch-size", defaultRetentionEnforcementOptions.batchSize),
      maxBatches: positiveIntegerArg(args, "--max-batches", defaultRetentionEnforcementOptions.maxBatches, 1_000),
      lockTimeoutMs: positiveIntegerArg(args, "--lock-timeout-ms", defaultRetentionEnforcementOptions.lockTimeoutMs),
      idleInTransactionSessionTimeoutMs: positiveIntegerArg(
        args,
        "--idle-in-transaction-timeout-ms",
        defaultRetentionEnforcementOptions.idleInTransactionSessionTimeoutMs
      ),
      ...(dataConnectionScopePolicy ? {
        dataConnectionScopePolicy,
        dataConnectionScopeProof,
        requireDataConnectionApprovalRecord: true,
        dataConnectionScopeApprovalVerification
      } : {})
    });
    console.log(JSON.stringify({
      schema: "current_schema()",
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
