import { createHash } from "node:crypto";
import { mkdir, mkdtemp, open, readFile, rename, rm, rmdir, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import {
  projectFileManifestArchiveDefinition,
  readPostgresRetentionStatus,
  retentionWatchFamilies
} from "./check_foundry_platform_db_retention.mjs";
import {
  guardedRetentionFamilyIds,
  quoteRetentionIdentifier,
  retentionArchiveRowEncoding,
  retentionEnforcementCutoff
} from "./enforce_foundry_platform_db_retention.mjs";
import {
  loadRetentionArchiveKeyColumns,
  readRetentionArchiveDatabaseIdentity,
  retentionArchiveManifestSchema,
  setRetentionArchiveCanonicalSettings
} from "./foundry_platform_db_retention_archive_contract.mjs";
import {
  foundryPlatformMaintenanceDatabaseUrlRequirement,
  resolveFoundryPlatformMaintenanceDatabaseUrl
} from "./foundry_platform_db_connection.mjs";
import {
  mcpResultBindingArchiveJoinSql,
  mcpResultBindingArchiveRowJsonSql,
  mcpResultBindingRetentionId,
  resolveMcpResultBindingRetentionDefinition
} from "./foundry_platform_db_retention_mcp_result_bindings.mjs";
import {
  isRetentionMirrorGenerationFamily,
  mirrorGenerationKeyColumns,
  retentionMirrorDependents,
  retentionMirrorDependentSelectSql,
  retentionMirrorParentParameters,
  retentionMirrorParentRowJsonSql
} from "./foundry_platform_db_retention_mirror.mjs";
import {
  projectFileManifestRetentionId,
  projectFileSharedContentArchive,
  projectFileSharedContentArchiveRow,
  projectFileSharedContentReference,
  projectFileSharedContentSignature,
  retentionProjectFileSharedContentSelectSql
} from "./foundry_platform_db_retention_project_files.mjs";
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
const retentionArchiveFetchRows = 16;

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
    "  node tools/database/archive_foundry_platform_db_retention.mjs",
    "  node tools/database/archive_foundry_platform_db_retention.mjs --yes",
    "  node tools/database/archive_foundry_platform_db_retention.mjs --yes --family agent-terminal-jobs --limit 5000",
    "  node tools/database/archive_foundry_platform_db_retention.mjs --yes --include-core-ledgers",
    "  node tools/database/archive_foundry_platform_db_retention.mjs --data-connection-policy-file path/to/policy.json",
    "  A scoped Data Connection policy must reference a real approved Control Panel record; file fields alone are not authority.",
    "  Active-head and cascade-ownership proof is rebuilt from the current PostgreSQL catalog; policy-file proof flags are ignored.",
    "  node tools/database/archive_foundry_platform_db_retention.mjs --output-dir artifacts/db-retention-archive",
    "  node tools/database/archive_foundry_platform_db_retention.mjs --help",
    "  node --test tools/database/archive_foundry_platform_db_retention.test.mjs tools/database/foundry_platform_db_retention_project_files.test.mjs",
    "",
    "Behavior:",
    "  Defaults to dry-run. It counts stale rows and prints the bounded archive plan without writing files.",
    "  With --yes, exports exact PostgreSQL row JSON to JSONL files plus manifest.json under the output directory.",
    "  Export requires PostgreSQL database identity access, valid primary keys, and full visibility of the selected rows.",
    "  Uses a read-only database transaction. Does not delete rows, drop partitions, or alter schema.",
    "  Core append ledgers are skipped unless --include-core-ledgers is present.",
    "  Use the manifest as the review artifact before db:retention:enforce pruning.",
    "",
    "Exit codes:",
    "  0  Archive dry-run or export completed.",
    "  1  Archive failed.",
    "  2  Archive planning is blocked or the package is incomplete.",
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

function retentionScopedPredicateSql(definition, options = "", startParameter = 3) {
  const basePredicate = retentionPredicateSql(definition, "target");
  const scopePolicy = options && typeof options === "object"
    ? options.dataConnectionScopePolicy
    : undefined;
  if (!scopePolicy) return { predicate: basePredicate, values: [] };
  const scope = dataConnectionRetentionScopeSql(definition.id, scopePolicy, startParameter);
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
  if (definition.id === "transaction-ledger" || definition.id === mcpResultBindingRetentionId) {
    const mcpBinding = definition.id === mcpResultBindingRetentionId;
    const rowJson = mcpBinding
      ? mcpResultBindingArchiveRowJsonSql("to_jsonb(target)")
      : "to_jsonb(target) || jsonb_build_object('payload', records.payload)";
    const rowJoin = mcpBinding ? mcpResultBindingArchiveJoinSql() : `join platform_transaction_records records
                on records.transaction_seq = target.transaction_seq
               and records.created_at = target.created_at`;
    return `select archived.row_json::text as row_json,
                   encode(sha256(convert_to(archived.row_json::text, 'UTF8')), 'hex') as row_sha256
            from (
              select ${rowJson} as row_json
              from ${table} target
              ${rowJoin}
              where ${predicate}
                and target.${timeColumn} < $1::timestamptz
              order by target.${timeColumn} asc
              limit $2
            ) archived`;
  }
  const mirrorFamily = isRetentionMirrorGenerationFamily(definition.id);
  const rowJson = definition.id === "resource-kernel-terminal-versions"
    ? "to_jsonb(retention_archive_record) - 'foundry_config_draft_body_digest'"
    : "to_jsonb(retention_archive_record)";
  const mirrorRowKey = mirrorFamily
    ? `,\n                 jsonb_build_object(${mirrorGenerationKeyColumns
      .map((column) => `'${column}', archived.row_json ->> '${column}'`).join(", ")}) as row_key`
    : "";
  const sharedContent = definition.id === projectFileManifestRetentionId && options?.archiveProjectFileSharedContents
    ? ", (archived.row_json ->> 'shared_content_sha256') is not null as has_shared_file_content"
    : "";
  return `select archived.row_json::text as row_json,
                 encode(sha256(convert_to(archived.row_json::text, 'UTF8')), 'hex') as row_sha256${mirrorRowKey}${sharedContent}
          from (
            select ${mirrorFamily ? retentionMirrorParentRowJsonSql(rowJson) : rowJson} as row_json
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
  let coverageIncomplete = false;

  for (const family of retentionStatus.families ?? []) {
    const definition = definitionsById.get(family.id);
    if (!definition) continue;
    const selected = !hasFamilyFilter || selectedFamilyIds.has(family.id);
    const withinScope = !scopedDataConnection || dataConnectionRetentionFamilyIds.includes(family.id);
    const authorized = includeCoreLedgers || !guardedIds.has(family.id);
    const reason = family.missingRequiredTable ? "missing_required_table"
      : family.missingRequiredMigration ? "missing_required_migration"
        : family.probeStatus === "timed_out" ? "retention_probe_timed_out"
          : !family.present && hasFamilyFilter ? "missing_table" : undefined;
    if (selected && withinScope && authorized && reason) {
      skippedFamilies.push({ id: family.id, table: family.table, reason, staleRows: 0,
        ...(family.missingRequiredTable ? { missingRequiredTable: family.missingRequiredTable } : {}),
        ...(family.missingRequiredMigration ? { missingRequiredMigration: family.missingRequiredMigration } : {}) });
      coverageIncomplete = true;
      continue;
    }
    if (!family.present) continue;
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
    status: coverageIncomplete ? "blocked" : eligibleFamilies.length ? "ready" : "noop",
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

async function streamArchiveCursor(client, cursor, sql, params, consume, limitRows = Infinity) {
  await client.query(`declare ${cursor} no scroll cursor for ${sql}`, params);
  try {
    let remaining = limitRows;
    while (remaining > 0) {
      const fetchRows = Math.min(retentionArchiveFetchRows, remaining);
      const { rows } = await client.query(`fetch forward ${fetchRows} from ${cursor}`);
      if (rows.length) await consume(rows);
      if (rows.length < fetchRows) break;
      remaining -= rows.length;
    }
  } catch (error) {
    await client.query(`close ${cursor}`).catch(() => {});
    throw error;
  }
  await client.query(`close ${cursor}`);
}

async function openArchiveWriter(stagingRoot, fileName, envelope) {
  const file = await open(join(stagingRoot, fileName), "wx");
  return { file, fileName, envelope, fileHash: createHash("sha256"), bytes: 0, exportedRows: 0 };
}

async function writeArchiveRow(writer, { row_json: rowJson, row_sha256: rowSha256 }) {
  const location = `Retention archive '${writer.fileName}' row ${writer.exportedRows + 1}`;
  if (typeof rowJson !== "string" || !rowJson.startsWith("{") || !rowJson.endsWith("}") || /[\r\n]/u.test(rowJson)) {
    throw new Error(`${location} did not return PostgreSQL JSON object text.`);
  }
  if (createHash("sha256").update(rowJson, "utf8").digest("hex") !== rowSha256) {
    throw new Error(`${location} PostgreSQL row SHA-256 mismatch.`);
  }
  const envelope = JSON.stringify({ ...writer.envelope, rowSha256 });
  // Keep row last so the reader can verify the original JSON text in place.
  const line = Buffer.from(`${envelope.slice(0, -1)},"row":${rowJson}}\n`, "utf8");
  await writer.file.writeFile(line);
  writer.fileHash.update(line);
  writer.bytes += line.length;
  writer.exportedRows += 1;
}

function archiveWriterEvidence(writer) {
  return { bytes: writer.bytes, sha256: writer.fileHash.digest("hex"), exportedRows: writer.exportedRows };
}

async function exportProjectFileSharedContent(client, writer, schemaName, references, exportedSizes) {
  const pending = new Map();
  for (const reference of references) {
    const signature = projectFileSharedContentSignature(reference.rowKey);
    const knownSize = exportedSizes.get(signature) ?? pending.get(signature)?.sizeBytes;
    if (knownSize !== undefined && knownSize !== reference.sizeBytes) {
      throw new Error("Retention archive file manifests disagree on a shared file content size.");
    }
    if (knownSize === undefined) pending.set(signature, reference);
  }
  if (!pending.size) return;

  const sql = retentionProjectFileSharedContentSelectSql(schemaName);
  const params = [JSON.stringify([...pending.values()].map(({ rowKey }) => rowKey))];
  await streamArchiveCursor(client, "foundry_retention_archive_shared_files", sql, params, async (rows) => {
    for (const row of rows) {
      const { rowKey, sizeBytes } = projectFileSharedContentArchiveRow(JSON.parse(row.row_json));
      const signature = projectFileSharedContentSignature(rowKey);
      if (pending.get(signature)?.sizeBytes !== sizeBytes) {
        throw new Error("Retention archive shared file content differs from the scoped manifest reference.");
      }
      pending.delete(signature);
      exportedSizes.set(signature, sizeBytes);
      await writeArchiveRow(writer, row);
    }
  });
  if (pending.size) throw new Error("Retention archive snapshot lacks referenced shared file content.");
}

async function exportRetentionFamily(client, definition, familyPlan, now, destination, options) {
  const { stagingRoot, schemaName, keyColumnsByTable } = destination;
  const cutoffAt = retentionEnforcementCutoff(now, familyPlan.retentionDays ?? definition.retentionDays).toISOString();
  const scope = retentionScopedPredicateSql(definition, options);
  const envelope = { familyId: familyPlan.id, table: familyPlan.table, cutoffAt, archivedAt: now.toISOString() };
  const parent = await openArchiveWriter(stagingRoot, familyPlan.archiveFile, envelope);
  const dependentWriters = [];
  const files = [parent.file];
  const mirrorFamily = isRetentionMirrorGenerationFamily(familyPlan.id);
  const sharedContentFamily = familyPlan.id === projectFileManifestRetentionId && options.archiveProjectFileSharedContents;
  const exportedContentSizes = new Map();
  let sharedContentWriter;
  try {
    if (mirrorFamily) {
      for (const dependent of retentionMirrorDependents) {
        const writer = await openArchiveWriter(stagingRoot, `${familyPlan.id}.${dependent.kind}.jsonl`, {
          ...envelope, table: dependent.table
        });
        dependentWriters.push({ dependent, writer });
        files.push(writer.file);
      }
    }
    const sql = retentionArchiveSelectSql(definition, options);
    const params = [cutoffAt, familyPlan.maxRowsThisRun, ...scope.values];
    await streamArchiveCursor(client, "foundry_retention_archive_rows", sql, params, async (rows) => {
      const firstOrdinal = parent.exportedRows;
      for (const row of rows) await writeArchiveRow(parent, row);
      if (sharedContentFamily) {
        const references = rows.filter((row) => row.has_shared_file_content)
          .map((row) => projectFileSharedContentReference(JSON.parse(row.row_json)));
        if (references.length) {
          if (!sharedContentWriter) {
            const { kind, table } = projectFileSharedContentArchive;
            sharedContentWriter = await openArchiveWriter(stagingRoot, `${familyPlan.id}.${kind}.jsonl`, { ...envelope, table });
            dependentWriters.push({ dependent: projectFileSharedContentArchive, writer: sharedContentWriter });
            files.push(sharedContentWriter.file);
          }
          await exportProjectFileSharedContent(client, sharedContentWriter, schemaName, references, exportedContentSizes);
        }
      }
      if (!mirrorFamily) return;

      // Bind only the parents just written, keeping both the key input and child fetches bounded.
      const keys = rows.map(({ row_key }, index) => {
        if (mirrorGenerationKeyColumns.some((column) => typeof row_key?.[column] !== "string")) {
          throw new Error(`Retention archive '${familyPlan.id}' did not return a complete Mirror parent key.`);
        }
        return { ordinal: firstOrdinal + index, row_key };
      });
      const parentParams = [retentionMirrorParentParameters(keys)];
      for (const { dependent, writer } of dependentWriters) {
        const dependentSql = retentionMirrorDependentSelectSql(dependent, schemaName, { includeRowJson: true });
        await streamArchiveCursor(client, "foundry_retention_archive_dependents", dependentSql, parentParams, async (batch) => {
          for (const row of batch) {
            const ordinal = row.parent_ordinal;
            if (!Number.isInteger(ordinal) || ordinal < firstOrdinal || ordinal >= parent.exportedRows) {
              throw new Error(`Retention archive '${writer.fileName}' returned a dependent outside the exported parent batch.`);
            }
            await writeArchiveRow(writer, row);
          }
        });
      }
    }, familyPlan.maxRowsThisRun);
    for (const file of files) await file.sync();
  } catch (error) {
    await Promise.allSettled(files.map((file) => file.close()));
    throw error;
  }
  await Promise.all(files.map((file) => file.close()));
  if (!parent.exportedRows) await rm(join(stagingRoot, parent.fileName));

  return {
    cutoffAt,
    ...archiveWriterEvidence(parent),
    ...(dependentWriters.length ? {
      dependentExports: dependentWriters.map(({ dependent, writer }) => ({
        kind: dependent.kind,
        table: dependent.table,
        fileName: writer.fileName,
        keyColumns: keyColumnsByTable.get(dependent.table),
        ...archiveWriterEvidence(writer)
      }))
    } : {})
  };
}

export async function archivePostgresRetention(client, options = {}) {
  const now = options.now instanceof Date ? options.now : new Date(options.now ?? Date.now());
  const dryRun = options.dryRun !== false;
  const outputDir = options.outputDir ?? defaultRetentionArchiveOptions.outputDir;
  const archiveRoot = resolve(options.archiveRoot ?? retentionArchiveRunDirectory(outputDir, now));
  const manifestPath = join(archiveRoot, "manifest.json");
  const dataConnectionScopeResolution = resolveScopedPolicy(options);
  let stagingRoot;
  const runArchive = async () => {
    if (!dryRun) {
      if (options.readOnlyTransaction === false) {
        const { rows } = await client.query("show transaction_isolation");
        if (!["repeatable read", "serializable"].includes(rows[0]?.transaction_isolation)) {
          throw new Error("Retention archive export requires a caller-managed REPEATABLE READ or SERIALIZABLE transaction.");
        }
      }
      await setRetentionArchiveCanonicalSettings(client);
    }
    const before = await readPostgresRetentionStatus(client, {
      now,
      exact: true,
      familyIds: options.familyIds,
      archiveProjectFileSharedContents: true,
      dataConnectionScopePolicy: dataConnectionScopeResolution?.archiveEligible
        ? dataConnectionScopeResolution.policy : undefined
    });
    const plan = buildRetentionArchivePlan(before, {
      ...options,
      now,
      dataConnectionScopeResolution,
      outputDir,
      limitRows: options.limitRows
    });

    if (dryRun || plan.status === "blocked") {
      return {
        mode: dryRun ? "dry-run" : "export",
        status: plan.status === "blocked" ? "blocked" : plan.eligibleFamilies.length ? "planned" : "noop",
        dryRun,
        checkedAt: now.toISOString(),
        archiveRoot,
        manifestPath: undefined,
        before: before.summary,
        plan,
        exports: []
      };
    }

    const databaseIdentity = await readRetentionArchiveDatabaseIdentity(client);
    const tables = plan.eligibleFamilies.map((family) => family.table);
    const archiveProjectFileSharedContents = plan.eligibleFamilies.some(({ id }) => id === projectFileManifestRetentionId)
      && before.families.some((family) => family.id === projectFileManifestRetentionId && family.sharedFileContentArchive);
    if (archiveProjectFileSharedContents) tables.push(projectFileSharedContentArchive.table);
    if (plan.eligibleFamilies.some((family) => isRetentionMirrorGenerationFamily(family.id))) {
      tables.push(...retentionMirrorDependents.map((dependent) => dependent.table));
    }
    const keyColumnsByTable = await loadRetentionArchiveKeyColumns(client, tables);
    const parent = dirname(archiveRoot);
    await mkdir(parent, { recursive: true });
    stagingRoot = await mkdtemp(join(parent, ".retention-archive-"));
    const destination = { stagingRoot, schemaName: databaseIdentity.schemaName, keyColumnsByTable };
    const definitionsById = new Map(retentionWatchFamilies.map((family) => [family.id, family]));
    const exports = [];

    for (const family of plan.eligibleFamilies) {
      const baseDefinition = definitionsById.get(family.id);
      if (!baseDefinition) continue;
      const definition = await resolveMcpResultBindingRetentionDefinition(client,
        archiveProjectFileSharedContents ? projectFileManifestArchiveDefinition(baseDefinition) : baseDefinition);
      const exported = await exportRetentionFamily(
        client, definition, family, now, destination, { ...options, archiveProjectFileSharedContents }
      );
      exports.push({
        id: family.id,
        table: family.table,
        keyColumns: keyColumnsByTable.get(family.table),
        file: exported.exportedRows ? join(archiveRoot, family.archiveFile) : undefined,
        fileName: family.archiveFile,
        cutoffAt: exported.cutoffAt,
        requestedStaleRows: family.staleRows,
        exportedRows: exported.exportedRows,
        bytes: exported.bytes,
        sha256: exported.sha256,
        ...(exported.dependentExports ? { dependentExports: exported.dependentExports } : {}),
        truncated: family.truncated,
        complete: !family.truncated && exported.exportedRows === family.staleRows
      });
    }

    const scopePolicy = dataConnectionScopeResolution?.policy;
    return {
      schema: retentionArchiveManifestSchema,
      rowEncoding: retentionArchiveRowEncoding,
      databaseIdentity,
      mode: "export",
      status: exports.some((item) => !item.complete) ? "partial" : plan.eligibleFamilies.length ? "ok" : "noop",
      dryRun,
      checkedAt: now.toISOString(),
      archiveRoot,
      before: before.summary,
      plan,
      ...(plan.dataConnectionScope ? {
        dataConnectionScope: {
          ...plan.dataConnectionScope,
          organizationId: scopePolicy?.organizationId,
          spaceId: scopePolicy?.spaceId,
          namespace: scopePolicy?.namespace,
          projectId: scopePolicy?.projectId ?? null,
          approvalId: scopePolicy?.approval?.approvalId
        }
      } : {}),
      exports,
      exportedRows: exports.reduce((sum, item) => sum + item.exportedRows, 0),
      exportedBytes: exports.reduce((sum, item) =>
        sum + item.bytes + (item.dependentExports ?? []).reduce((bytes, dependent) => bytes + dependent.bytes, 0), 0)
    };
  };
  try {
    const result = await (options.readOnlyTransaction === false
      ? runArchive()
      : withReadOnlyTransaction(client, runArchive));
    if (!stagingRoot) return result;

    // Publish the package together after the managed snapshot commits. A prior
    // nonempty archive is left intact, even if two exports choose the same path.
    await rmdir(archiveRoot).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
    await writeFile(join(stagingRoot, "manifest.json"), `${JSON.stringify(result, null, 2)}\n`, { encoding: "utf8", flush: true });
    await rename(stagingRoot, archiveRoot);
    return { ...result, manifestPath };
  } catch (error) {
    if (stagingRoot) await rm(stagingRoot, { recursive: true, force: true }).catch(() => {});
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
    if (["blocked", "partial"].includes(result.status)) process.exitCode = 2;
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
