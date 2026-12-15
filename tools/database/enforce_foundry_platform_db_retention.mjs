import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import pg from "pg";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import {
  projectFileManifestArchiveDefinition,
  readPostgresRetentionStatus,
  retentionWatchFamilies,
  summarizeRetentionFamilies
} from "./check_foundry_platform_db_retention.mjs";
import {
  loadRetentionArchiveKeyColumns,
  readRetentionArchiveDatabaseIdentity,
  retentionArchiveManifestSchema,
  setRetentionArchiveCanonicalSettings
} from "./foundry_platform_db_retention_archive_contract.mjs";
import { agentSessionDetailRetentionId } from "./foundry_platform_db_retention_agent_sessions.mjs";
import { toolResultInPreviousCalls } from "./foundry_platform_db_retention_tool_results.mjs";
import { eventSummaryScopeColumns, lockEventSummaryScopes, refreshLockedEventSummaryScopes } from "./reconcile_foundry_platform_event_summary.mjs";
import {
  mcpResultBindingArchiveJoinSql,
  mcpResultBindingArchiveRowJsonSql,
  mcpResultBindingKeyMatchSql,
  mcpResultBindingRetentionId,
  resolveMcpResultBindingRetentionDefinition
} from "./foundry_platform_db_retention_mcp_result_bindings.mjs";
import {
  addRetentionMirrorDependentDigest,
  finishRetentionMirrorDependentDigests,
  isRetentionMirrorGenerationFamily,
  mirrorGenerationKeyColumns,
  releaseDiscardedMirrorStagingProofCtes,
  retentionMirrorDependents,
  retentionMirrorDependentSelectSql,
  retentionMirrorParentParameters,
  retentionMirrorParentRowJsonSql,
  retentionMirrorScopeLockSql,
  updateDatasetKernelSummaryAfterDelete
} from "./foundry_platform_db_retention_mirror.mjs";
import {
  projectFileManifestRetentionId,
  projectFileSharedContentArchive,
  projectFileSharedContentArchiveRow,
  projectFileSharedContentArchiveAvailable,
  projectFileSharedContentReference,
  projectFileSharedContentSignature,
  retentionProjectFileSharedContentGcSql
} from "./foundry_platform_db_retention_project_files.mjs";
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
const archiveUtf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const archiveKeyProbePageSize = 1000;

export const retentionArchiveRowEncoding = "postgres-jsonb-text-utf8";

export const defaultRetentionEnforcementOptions = {
  // Short transactions keep exact-key verification and deletion bounded on the heavier families.
  batchSize: 250,
  // Preserve the 100,000-row work budget for each family.
  maxBatches: 400,
  lockTimeoutMs: 5_000,
  idleInTransactionSessionTimeoutMs: 15_000
};

export const guardedRetentionFamilyIds = [
  "events-ledger",
  agentSessionDetailRetentionId,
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
    "  node tools/database/enforce_foundry_platform_db_retention.mjs",
    "  node tools/database/enforce_foundry_platform_db_retention.mjs --yes",
    "  node tools/database/enforce_foundry_platform_db_retention.mjs --yes --archive-manifest artifacts/db-retention-archive/<run>/manifest.json",
    "  node tools/database/enforce_foundry_platform_db_retention.mjs --yes --include-core-ledgers",
    "  node tools/database/enforce_foundry_platform_db_retention.mjs --yes --archive-manifest path/to/manifest.json --data-connection-policy-file path/to/policy.json",
    "  A scoped Data Connection policy must reference a real approved Control Panel record; file fields alone are not authority.",
    "  Active-head and cascade-ownership proof is rebuilt from the current PostgreSQL catalog; policy-file proof flags are ignored.",
    "  node tools/database/enforce_foundry_platform_db_retention.mjs --family agent-terminal-jobs --batch-size 5000 --max-batches 4",
    "  node tools/database/enforce_foundry_platform_db_retention.mjs --help",
    "  node --test tools/database/enforce_foundry_platform_db_retention.test.mjs",
    "",
    "Behavior:",
    "  Default mode is dry-run: it counts stale rows and prints the deletion plan without modifying data.",
    "  With --yes, requires a complete verified archive manifest and deletes only the exact archived row images.",
    "  Re-export older archives that lack database identity or primary-key evidence before applying retention.",
    "  Run the same verified archive again after an interruption. Already absent keys are reported and skipped.",
    "  Core append ledgers are skipped unless --include-core-ledgers is present.",
    "  Uses the same retention families, cutoffs, and predicates as db:retention:status.",
    "  Applies the archived cutoff and rechecks current holds and the exact row SHA after locking each key.",
    "",
    "Exit codes:",
    "  0  Enforcement dry-run or apply completed.",
    "  1  Enforcement failed.",
    "  2  Enforcement is blocked or archive rows remain. Inspect the report and reuse the archive.",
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
  if (typeof value !== "string" || !/^[a-z_][a-z0-9_]*$/i.test(value)) {
    throw new Error(`Unsafe SQL identifier in retention enforcement: ${value}`);
  }
  return `"${value.replaceAll("\"", "\"\"")}"`;
}

const mirrorProofFamily = "data-connection-dataset-kernel-superseded-primitives";
const marketplaceProofFamily = "marketplace-dataset-kernel-superseded-primitives";
const marketplaceLineageFamily = "marketplace-dataset-kernel-superseded-lineage";

const datasetProofFamilies = new Set([mirrorProofFamily, marketplaceProofFamily, marketplaceLineageFamily]);

function datasetProofTenant(alias) {
  return `(${alias}.organization_id, ${alias}.space_id, ${alias}.namespace) =
            (target.organization_id, target.space_id, target.namespace)`;
}

// A newer active view alone can be the last view of an archived project. Require
// the live projection head and its scoped proof chain to agree before pruning.
function marketplaceReadySuccessorSql(dataset) {
  return `exists (
    select 1 from platform_dataset_kernel_projection_heads successor
    join platform_transaction_records ledger
      on ${datasetProofTenant("ledger")}
     and (ledger.transaction_seq, ledger.transaction_id, ledger.created_at) =
         (successor.transaction_seq, successor.ledger_transaction_id, successor.created_at)
     and ledger.area = 'dataset-kernel' and ledger.stream = 'write-projections'
    join platform_dataset_kernel_primitives current_view
      on ${datasetProofTenant("current_view")}
     and current_view.primitive_type = 'platform_storage_kernel.primitive.active_view'
     and current_view.primitive_id = ledger.payload #>> '{activeView,recordId}'
     and current_view.payload_transaction_id = successor.dataset_transaction_id
     and current_view.payload -> 'dataset' = successor.dataset
     and current_view.payload @> (ledger.payload -> 'activeView')
     and current_view.updated_at > greatest(target.created_at, target.updated_at)
    join platform_dataset_kernel_primitives current_tx
      on ${datasetProofTenant("current_tx")}
     and current_tx.primitive_type = 'platform_storage_kernel.primitive.dataset_transaction'
     and current_tx.primitive_id = ledger.payload #>> '{transaction,recordId}'
     and current_tx.payload_transaction_id = successor.dataset_transaction_id
     and current_tx.payload_source_provider = successor.provider
     and current_tx.payload -> 'dataset' = successor.dataset
     and current_tx.payload @> (ledger.payload -> 'transaction')
    join platform_dataset_kernel_primitives current_lineage
      on ${datasetProofTenant("current_lineage")}
     and current_lineage.primitive_type = 'platform_storage_kernel.primitive.lineage_contract'
     and current_lineage.primitive_id = ledger.payload #>> '{lineage,recordId}'
     and current_lineage.payload @> (ledger.payload -> 'lineage')
     and current_lineage.payload -> 'downstream' @> jsonb_build_array(successor.dataset)
     and current_lineage.payload -> 'upstream' @> jsonb_build_array(
           jsonb_build_object('provider', successor.provider, 'runId', successor.dataset_transaction_id))
    where ${datasetProofTenant("successor")}
      and successor.dataset_id = ${dataset} ->> 'datasetId'
      and successor.dataset_scope = public.platform_dataset_kernel_dataset_scope(${dataset})
      and successor.dataset = ${dataset}
      and successor.provider = 'marketplace_installation'
      and successor.projection_status = 'ready'
      and successor.created_at > greatest(target.created_at, target.updated_at)
      and successor.ledger_transaction_id = 'dataset-kernel:marketplace_installation:' || successor.dataset_transaction_id
      and ledger.payload @> jsonb_build_object(
        'kind', 'platform_dataset_kernel_write_projection_ledger_entry', 'provider', successor.provider,
        'projectionStatus', 'ready', 'dataset', successor.dataset, 'rowEventCount', successor.row_event_count,
        'activeView', jsonb_build_object('transactionId', successor.dataset_transaction_id, 'dataset', successor.dataset),
        'transaction', jsonb_build_object('transactionId', successor.dataset_transaction_id,
          'status', 'committed', 'dataset', successor.dataset, 'source', jsonb_build_object(
            'provider', successor.provider, 'runId', successor.dataset_transaction_id)))
      and successor.row_event_count = (
        select count(*) from platform_dataset_kernel_primitives event_proof
        where ${datasetProofTenant("event_proof")}
          and event_proof.primitive_type = 'platform_storage_kernel.primitive.row_event'
          and event_proof.payload_dataset_id = successor.dataset_id
          and event_proof.payload_transaction_id = successor.dataset_transaction_id
          and event_proof.payload_source_provider = successor.provider
          and event_proof.payload -> 'dataset' = successor.dataset
      )
  )`;
}

// Ledger references are durable even when their head is no longer current.
// Keep capture/counting unchanged: the stronger guard belongs to enforcement.
function datasetProofExecutionGuardSql(id) {
  const provider = id === mirrorProofFamily ? "data_connection_mirror" : "marketplace_installation";
  const retainedLedger = (transactionId) => `exists (
    select 1 from platform_transactions retained
    where ${datasetProofTenant("retained")}
      and retained.area = 'dataset-kernel' and retained.stream = 'write-projections'
      and retained.transaction_id = 'dataset-kernel:${provider}:' || ${transactionId}
  )`;
  if (id === mirrorProofFamily) return `not ${retainedLedger("target.payload_transaction_id")}`;
  if (id === marketplaceProofFamily) {
    return `not ${retainedLedger("target.payload_transaction_id")}
      and ${marketplaceReadySuccessorSql("(target.payload -> 'dataset')")}`;
  }
  const array = (field) => `jsonb_array_elements(case when jsonb_typeof(target.payload -> '${field}') = 'array'
    then target.payload -> '${field}' else '[]'::jsonb end)`;
  return `not exists (
      select 1 from ${array("upstream")} source_ref(source)
      where ${retainedLedger("(source_ref.source ->> 'runId')")}
        or exists (
          select 1 from platform_dataset_kernel_projection_heads upstream_head
          where ${datasetProofTenant("upstream_head")}
            and upstream_head.dataset_transaction_id = source_ref.source ->> 'runId'
        )
    )
    and not exists (
      select 1 from ${array("downstream")} projection(dataset)
      where not ${marketplaceReadySuccessorSql("projection.dataset")}
    )`;
}

function retentionPredicateSql(definition, targetAlias = "target") {
  return definition.predicate
    ? `(${definition.predicate.replaceAll("{target}", targetAlias)})`
    : "true";
}

function retentionScopedPredicateSql(definition, options = {}, startParameter = 3) {
  let basePredicate = retentionPredicateSql(definition, "target");
  if (datasetProofFamilies.has(definition.id)) {
    basePredicate = `(${basePredicate} and ${datasetProofExecutionGuardSql(definition.id)})`;
  } else if (definition.id === "tool-results") {
    basePredicate = `(${basePredicate} and not ${toolResultInPreviousCalls.replaceAll("{target}", "target")})`;
  }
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
  if (isRetentionMirrorGenerationFamily(definition.id)) return retentionMirrorParentRowJsonSql(rowJson);
  if (definition.id === "resource-kernel-terminal-versions") return `(${rowJson} - 'foundry_config_draft_body_digest')`;
  if (definition.id === mcpResultBindingRetentionId) return mcpResultBindingArchiveRowJsonSql(rowJson, targetAlias);
  return definition.id === "transaction-ledger"
    ? `(${rowJson} || jsonb_build_object('payload', records.payload))`
    : rowJson;
}

function retentionArchivedRowJoinSql(definition, { targetAlias = "target", left = false } = {}) {
  if (definition.id === mcpResultBindingRetentionId) return mcpResultBindingArchiveJoinSql(targetAlias, left);
  return definition.id === "transaction-ledger"
    ? `${left ? "left join" : "join"} platform_transaction_records records
                 on records.transaction_seq = ${targetAlias}.transaction_seq
                and records.created_at = ${targetAlias}.created_at`
    : "";
}

function retentionArchiveKeySourceSql(definition, options, parameter) {
  if (!Array.isArray(options.keyColumns) || !options.keyColumns.length) {
    throw new Error(`Retention archive requires a primary key for '${definition.id}'.`);
  }
  const table = `${quoteRetentionIdentifier(options.schemaName)}.${quoteRetentionIdentifier(definition.table)}`;
  const keyColumns = options.keyColumns.map(quoteRetentionIdentifier);
  const keyAliases = keyColumns.map((_, index) => `key_part_${index + 1}`);
  return {
    table,
    source: `jsonb_to_recordset($${parameter}::jsonb) as archive(ordinal integer, row_key jsonb, row_sha256 text)
              cross join lateral (
                select ${keyColumns.map((column) => `typed_key.${column}`).join(", ")}
                from jsonb_populate_record(null::${table}, archive.row_key) as typed_key
              ) as archived_key(${keyAliases.join(", ")})`,
    keyMatch: keyColumns.map((column, index) => `target.${column} = archived_key.${keyAliases[index]}`).join(" and "),
    lockOrder: keyColumns.map((column) => `target.${column}`).join(", ")
  };
}

export function retentionArchiveLockSql(definition, options = {}) {
  const { table, source, keyMatch, lockOrder } = retentionArchiveKeySourceSql(definition, options, 1);
  const mcpBinding = definition.id === mcpResultBindingRetentionId;
  const schema = quoteRetentionIdentifier(options.schemaName);
  // Hold every matching head until the guarded delete commits. A lineage record
  // can span several datasets, so a busy head must never be silently skipped.
  if (definition.id === marketplaceProofFamily || definition.id === marketplaceLineageFamily) {
    const datasets = definition.id === marketplaceProofFamily
      ? "jsonb_build_array(target.payload -> 'dataset')"
      : `case when jsonb_typeof(target.payload -> 'downstream') = 'array'
              then target.payload -> 'downstream' else '[]'::jsonb end`;
    return `select archive.ordinal
          from ${source}
          join ${table} target on ${keyMatch}
          cross join lateral jsonb_array_elements(${datasets}) scope(dataset)
          join ${schema}."platform_dataset_kernel_projection_heads" locked_head
            on ${datasetProofTenant("locked_head")}
           and locked_head.dataset_id = scope.dataset ->> 'datasetId'
           and locked_head.dataset_scope = public.platform_dataset_kernel_dataset_scope(scope.dataset)
          order by ${lockOrder}, locked_head.dataset_id, locked_head.dataset_scope
          for update of target skip locked
          for share of locked_head`;
  }
  const attempts = mcpBinding ? `
          join ${schema}."platform_execution_attempt_refs" binding_ref
            on ${mcpResultBindingKeyMatchSql("binding_ref", "target")}
          join ${schema}."platform_execution_attempts" binding_attempt
            on ${mcpResultBindingKeyMatchSql("binding_attempt", "binding_ref")}
           and (binding_attempt.attempt, binding_attempt.started_at) = (binding_ref.attempt, binding_ref.attempt_started_at)` : "";
  const lock = mcpBinding ? "for update of target, binding_ref, binding_attempt skip locked" : "for update of target skip locked";
  return `select archive.ordinal
          from ${source}
          join ${table} target on ${keyMatch}${attempts}
          order by ${lockOrder}
          ${lock}`;
}

export function retentionArchiveResourceParentLockSql(definition, options = {}) {
  const { source } = retentionArchiveKeySourceSql(definition, options, 1);
  const parentTable = `${quoteRetentionIdentifier(options.schemaName)}."platform_resources"`;
  const parentColumns = ["organization_id", "space_id", "namespace", "resource_id"];
  const matches = parentColumns.map((column) => {
    const index = options.keyColumns.indexOf(column);
    if (index < 0) throw new Error(`Resource version archive key lacks '${column}'.`);
    return `parent.${column} = archived_key.key_part_${index + 1}`;
  });
  return `select archive.ordinal
          from ${source}
          join ${parentTable} parent on ${matches.join(" and ")}
          order by ${parentColumns.map((column) => `parent.${column}`).join(", ")}
          for share of parent skip locked`;
}

export function retentionArchiveProjectFileLockSql() {
  // Match both the file transaction writer and the Resource Kernel metadata writer.
  return `with scopes as materialized (
            select ordinal,
                   row_key ->> 'organization_id' as organization_id,
                   row_key ->> 'space_id' as space_id,
                   row_key ->> 'namespace' as namespace,
                   row_key ->> 'project_id' as project_id,
                   row_key ->> 'resource_id' as resource_id
            from jsonb_to_recordset($1::jsonb) as archive(ordinal integer, row_key jsonb)
          ), lock_keys as materialized (
            select distinct organization_id, space_id, namespace, project_id, resource_id,
              hashtext(organization_id) as tenant_lock,
              hashtext(space_id || ':' || namespace || ':' || project_id || ':' || resource_id || ':project-resource-files') as resource_lock,
              hashtextextended(concat_ws(chr(31), organization_id, space_id, namespace, project_id,
                'project-resource/' || project_id || '/' || resource_id), 0) as metadata_lock
            from scopes
          ), locked_scopes as materialized (
            select organization_id, space_id, namespace, project_id, resource_id,
                   case when pg_try_advisory_xact_lock(tenant_lock, resource_lock)
                        then pg_try_advisory_xact_lock(metadata_lock) else false end as acquired
            from lock_keys
            order by tenant_lock, resource_lock
          )
          select scopes.ordinal
          from scopes join locked_scopes using (organization_id, space_id, namespace, project_id, resource_id)
          where locked_scopes.acquired`;
}

export function retentionEnforcementCutoff(now, retentionDays) {
  const date = now instanceof Date ? now : new Date(now);
  return new Date(date.getTime() - retentionDays * 24 * 60 * 60 * 1000);
}

export function retentionDeleteSql(definition, options = {}) {
  const table = quoteRetentionIdentifier(definition.table);
  const timeColumn = quoteRetentionIdentifier(definition.timeColumn);
  const { predicate } = retentionScopedPredicateSql(definition, options, 3);
  const candidates = `with stale_rows as (
            select target.tableoid, target.ctid
            from ${table} target
            where ${predicate}
              and target.${timeColumn} < $1::timestamptz
            order by target.${timeColumn} asc
            limit $2
          )`;
  const deleteTarget = retentionDeleteTargetSql(table);
  return datasetProofFamilies.has(definition.id)
    ? retentionDeleteProofsSql(candidates, deleteTarget)
    : `${candidates}
          ${deleteTarget}`;
}

function retentionDeleteTargetSql(table) {
  return `delete from ${table} target
          using stale_rows
          where target.tableoid = stale_rows.tableoid
            and target.ctid = stale_rows.ctid`;
}

function retentionDeleteProofsSql(candidates, deleteTarget) {
  return `${candidates}, deleted_proofs as (
      ${deleteTarget}
      returning target.organization_id, target.space_id, target.namespace, target.primitive_type, target.primitive_id
    )${updateDatasetKernelSummaryAfterDelete}
    select primitive_id from deleted_proofs`;
}

export function retentionArchivedRowsDeleteSql(definition, options = {}) {
  const { table, source, keyMatch } = retentionArchiveKeySourceSql(definition, options, 2);
  const timeColumn = quoteRetentionIdentifier(definition.timeColumn);
  const { predicate } = retentionScopedPredicateSql(definition, options, 4);
  const rowJson = retentionArchivedRowJsonSql(definition);
  const rowJoin = retentionArchivedRowJoinSql(definition);
  const candidates = `with stale_rows as materialized (
            select target.tableoid, target.ctid
            from ${source}
            join ${table} target on ${keyMatch}
            ${rowJoin}
            where ${predicate}
              and target.${timeColumn} < $1::timestamptz
              and archive.row_sha256 = encode(sha256(convert_to(${rowJson}::text, 'UTF8')), 'hex')
            order by archive.ordinal
            limit $3
          )`;
  const deleteTarget = retentionDeleteTargetSql(table);
  if (datasetProofFamilies.has(definition.id)) {
    return retentionDeleteProofsSql(candidates, deleteTarget);
  }
  if (definition.id === "data-connection-mirror-incomplete-generations") {
    return `${candidates}, deleted_generations as (
      ${deleteTarget}
      returning ${mirrorGenerationKeyColumns.map(column => `target.${column}`).join(", ")}, target.status
    )${releaseDiscardedMirrorStagingProofCtes(options.schemaName)}${updateDatasetKernelSummaryAfterDelete}
    select generation_id from deleted_generations`;
  }
  if (definition.id === projectFileManifestRetentionId && options.sharedFileContentProof) {
    return `${candidates}
          ${deleteTarget}
          returning target.organization_id, target.space_id, target.namespace, target.project_id, target.resource_id,
                    target.shared_content_sha256 as sha256`;
  }
  return `${candidates}
          ${deleteTarget}${definition.id === "transaction-ledger"
              ? " returning target.organization_id, target.space_id, target.namespace, target.payload_digest"
              : ""}`;
}

export function transactionPayloadBlobGcSql({ sharedDraftVersionBodies = false } = {}) {
  const draftVersions = sharedDraftVersionBodies ? `
            and not exists (
              select 1
              from platform_resource_versions versions
              where (versions.organization_id, versions.space_id, versions.namespace, versions.foundry_config_draft_body_digest) =
                    (payloads.organization_id, payloads.space_id, payloads.namespace, payloads.payload_digest)
            )` : "";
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
            )${draftVersions}`;
}

export function retentionArchivePreflightSql(definition, options = {}) {
  const { table, source, keyMatch } = retentionArchiveKeySourceSql(definition, options, 2);
  const timeColumn = quoteRetentionIdentifier(definition.timeColumn);
  const { predicate } = retentionScopedPredicateSql(definition, options, 3);
  const rowJson = retentionArchivedRowJsonSql(definition);
  const rowJoin = retentionArchivedRowJoinSql(definition, { left: true });
  const resolvedPayload = definition.id === "transaction-ledger" ? " and records.transaction_seq is not null" : "";
  return `select archive.ordinal,
            case when target.tableoid is null then 'absent'
                 when (${predicate} and target.${timeColumn} < $1::timestamptz${resolvedPayload}) is not true then 'protected'
                 when archive.row_sha256 <> encode(sha256(convert_to(${rowJson}::text, 'UTF8')), 'hex') then 'changed'
                 else 'eligible' end as state
          from ${source}
          left join ${table} target on ${keyMatch}
          ${rowJoin}`;
}

function archiveExportFilePath(manifestPath, entry) {
  if (typeof entry.fileName !== "string" || !/^[a-z0-9][a-z0-9._-]*\.jsonl$/u.test(entry.fileName)) {
    throw new Error(`Retention archive family '${entry.id}' has no valid archive file name.`);
  }
  return resolve(dirname(manifestPath), entry.fileName);
}

function parseArchiveRowKey(line, entry, lineNumber, keyColumnSet) {
  const rowField = ',"row":';
  const location = `Retention archive '${entry.id}' line ${lineNumber}`;
  const rowFieldOffset = line.indexOf(rowField);
  if (rowFieldOffset < 0 || !line.endsWith("}")) {
    throw new Error(`${location} has no final row image.`);
  }
  const rowJson = line.slice(rowFieldOffset + rowField.length, -1);
  let record;
  let row;
  try {
    record = JSON.parse(`${line.slice(0, rowFieldOffset)}}`);
    // PostgreSQL bigint values can exceed JavaScript's exact integer range.
    row = JSON.parse(rowJson, (key, value, context) =>
      keyColumnSet.has(key) && typeof value === "number" ? context.source : value);
  } catch (error) {
    throw new Error(`${location} has invalid JSONL: ${error instanceof Error ? error.message : error}`);
  }
  if (Object.hasOwn(record, "row")) {
    throw new Error(`${location} contains more than one row image.`);
  }
  if (record.familyId !== entry.id || record.table !== entry.table || record.cutoffAt !== entry.cutoffAt) {
    throw new Error(`${location} does not match its manifest authority.`);
  }
  if (!row || typeof row !== "object" || Array.isArray(row)) {
    throw new Error(`${location} has no row image.`);
  }
  if (typeof record.rowSha256 !== "string" || !/^[a-f0-9]{64}$/u.test(record.rowSha256)) {
    throw new Error(`${location} has no PostgreSQL row SHA-256.`);
  }
  // Strict UTF-8 decoding preserves exactly the bytes re-encoded for this digest.
  if (createHash("sha256").update(rowJson, "utf8").digest("hex") !== record.rowSha256) {
    throw new Error(`${location} PostgreSQL row SHA-256 mismatch.`);
  }
  const keyParts = entry.keyColumns.map((column) => {
    const value = row[column];
    if (!Object.hasOwn(row, column) || !["string", "boolean"].includes(typeof value)) {
      throw new Error(`${location} has no scalar primary key value for '${column}'.`);
    }
    return [column, value];
  });
  return { key: { row_key: Object.fromEntries(keyParts), row_sha256: record.rowSha256 }, row };
}

async function verifyRetentionArchiveFile(filePath, entry, onVerifiedKey) {
  const fileHash = createHash("sha256");
  const rowSha256s = new Set();
  const keySignatures = new Set();
  const keyColumnSet = new Set(entry.keyColumns);
  const archivedKeys = [];
  const pendingLine = [];
  let bytes = 0;
  let lineNumber = 0;
  let verifiedRows = 0;

  function verifyLine(lineBytes) {
    lineNumber += 1;
    const line = archiveUtf8.decode(lineBytes);
    if (!line.trim()) return;
    const { key, row } = parseArchiveRowKey(line.endsWith("\r") ? line.slice(0, -1) : line, entry, lineNumber, keyColumnSet);
    verifiedRows++;
    if (onVerifiedKey) {
      onVerifiedKey(key, row);
      return;
    }
    if (rowSha256s.has(key.row_sha256)) {
      throw new Error(`Retention archive family '${entry.id}' contains duplicate row SHA-256 values.`);
    }
    const signature = JSON.stringify(key.row_key);
    if (keySignatures.has(signature)) {
      throw new Error(`Retention archive family '${entry.id}' contains a duplicate primary key.`);
    }
    keySignatures.add(signature);
    rowSha256s.add(key.row_sha256);
    const sharedFileContent = entry.id === projectFileManifestRetentionId ? projectFileSharedContentReference(row) : undefined;
    archivedKeys.push({ ...key, ordinal: archivedKeys.length, ...(sharedFileContent ? { sharedFileContent } : {}) });
  }

  for await (const chunk of createReadStream(filePath)) {
    bytes += chunk.length;
    fileHash.update(chunk);
    let start = 0;
    for (let end = chunk.indexOf(0x0a); end !== -1; end = chunk.indexOf(0x0a, start)) {
      const part = chunk.subarray(start, end);
      if (pendingLine.length) {
        pendingLine.push(part);
        verifyLine(Buffer.concat(pendingLine));
        pendingLine.length = 0;
      } else {
        verifyLine(part);
      }
      start = end + 1;
    }
    if (start < chunk.length) pendingLine.push(chunk.subarray(start));
  }
  const sha256 = fileHash.digest("hex");
  if (Number(entry.bytes) !== bytes || entry.sha256 !== sha256) {
    throw new Error(`Retention archive family '${entry.id}' failed file size or SHA-256 verification.`);
  }
  if (pendingLine.length) verifyLine(Buffer.concat(pendingLine));
  if (verifiedRows !== entry.exportedRows) {
    throw new Error(`Retention archive family '${entry.id}' row count does not match its manifest.`);
  }
  return { sha256, rowSha256s: [...rowSha256s], archivedKeys };
}

function mirrorArchiveParentSignature(rowKey) {
  return JSON.stringify(mirrorGenerationKeyColumns.map(column => rowKey[column]));
}

async function verifyProjectFileArchiveContents(manifestPath, entry, archivedKeys) {
  const expected = new Map();
  for (const { sharedFileContent } of archivedKeys) {
    if (!sharedFileContent) continue;
    const { rowKey, sizeBytes } = sharedFileContent;
    const signature = projectFileSharedContentSignature(rowKey);
    if (expected.has(signature) && expected.get(signature) !== sizeBytes) {
      throw new Error("Retention archive file manifests disagree on a shared file content size.");
    }
    expected.set(signature, sizeBytes);
  }
  if (!expected.size && entry.dependentExports === undefined) return false;

  const { kind, table, keyColumns } = projectFileSharedContentArchive;
  const dependent = Array.isArray(entry.dependentExports) && entry.dependentExports.length === 1
    ? entry.dependentExports[0] : undefined;
  if (!expected.size || dependent?.kind !== kind || dependent.table !== table
    || dependent.fileName !== `${entry.id}.${kind}.jsonl` || dependent.exportedRows !== expected.size
    || !isDeepStrictEqual(dependent.keyColumns, keyColumns)) {
    throw new Error("Retention archive lacks complete scoped shared file content evidence. Re-export with db:retention:archive.");
  }
  const fileEntry = { ...dependent, id: entry.id, cutoffAt: entry.cutoffAt };
  const filePath = archiveExportFilePath(manifestPath, fileEntry);
  await verifyRetentionArchiveFile(filePath, fileEntry, (_key, row) => {
    const { rowKey, sizeBytes } = projectFileSharedContentArchiveRow(row);
    const signature = projectFileSharedContentSignature(rowKey);
    if (expected.get(signature) !== sizeBytes) {
      throw new Error("Retention archive shared file content differs from the scoped manifest reference.");
    }
    expected.delete(signature);
  });
  if (expected.size) throw new Error("Retention archive lacks referenced shared file content.");
  return true;
}

async function verifyMirrorArchiveDependents(manifestPath, entry, archivedKeys) {
  if (!isDeepStrictEqual(entry.keyColumns, mirrorGenerationKeyColumns)
    || !Array.isArray(entry.dependentExports) || entry.dependentExports.length !== retentionMirrorDependents.length) {
    throw new Error(`Retention archive family '${entry.id}' lacks its complete Mirror dependent exports. Re-export with db:retention:archive.`);
  }
  const parentOrdinals = new Map(archivedKeys.map(({ row_key, ordinal }) => [mirrorArchiveParentSignature(row_key), ordinal]));
  const verified = new Map();
  for (const dependent of retentionMirrorDependents) {
    const exported = entry.dependentExports.find(item => item?.kind === dependent.kind);
    const keyColumns = [...mirrorGenerationKeyColumns, dependent.idColumn];
    if (exported?.table !== dependent.table || exported.fileName !== `${entry.id}.${dependent.kind}.jsonl`
      || !isDeepStrictEqual(exported.keyColumns, keyColumns) || !Number.isSafeInteger(exported.exportedRows)
      || exported.exportedRows < 0) {
      throw new Error(`Retention archive family '${entry.id}' has an invalid Mirror ${dependent.kind} export.`);
    }
    const sidecar = { ...exported, id: entry.id, cutoffAt: entry.cutoffAt };
    const digests = new Map();
    let previousOrdinal = -1;
    let previousChildId;
    await verifyRetentionArchiveFile(archiveExportFilePath(manifestPath, sidecar), sidecar, ({ row_key, row_sha256 }) => {
      const ordinal = parentOrdinals.get(mirrorArchiveParentSignature(row_key));
      if (ordinal === undefined) {
        throw new Error(`Retention archive family '${entry.id}' contains Mirror ${dependent.kind} outside the archived parent keys.`);
      }
      const childKey = row_key[dependent.idColumn];
      if (typeof childKey !== "string") {
        throw new Error(`Retention archive family '${entry.id}' has an invalid Mirror ${dependent.idColumn}.`);
      }
      const childId = Buffer.from(childKey, "utf8");
      if (ordinal < previousOrdinal || (ordinal === previousOrdinal && Buffer.compare(childId, previousChildId) <= 0)) {
        throw new Error(`Retention archive family '${entry.id}' has unordered or duplicate Mirror ${dependent.kind} keys.`);
      }
      previousOrdinal = ordinal;
      previousChildId = childId;
      addRetentionMirrorDependentDigest(digests, ordinal, row_sha256);
    });
    verified.set(dependent.kind, finishRetentionMirrorDependentDigests(digests));
  }
  return verified;
}

function normalizeArchiveDatabaseIdentity(identity) {
  const { systemIdentifier, databaseOid, databaseName, schemaName } = identity ?? {};
  if (typeof systemIdentifier !== "string" || !/^\d{1,20}$/u.test(systemIdentifier)
    || !/^\d{1,10}$/u.test(String(databaseOid)) || Number(databaseOid) < 1 || Number(databaseOid) > 4294967295
    || typeof databaseName !== "string" || !databaseName.length || !schemaName) {
    throw new Error("Retention archive lacks a valid PostgreSQL database identity. Re-export with db:retention:archive.");
  }
  quoteRetentionIdentifier(schemaName);
  return { systemIdentifier, databaseOid: String(databaseOid), databaseName, schemaName };
}

export async function loadRetentionArchiveAuthority(manifestPath, options = {}) {
  if (!manifestPath) {
    throw new Error("--archive-manifest is required for retention enforcement apply mode.");
  }
  const resolvedManifestPath = resolve(manifestPath);
  const raw = await readFile(resolvedManifestPath, "utf8");
  const manifest = JSON.parse(raw);
  if (manifest.schema !== retentionArchiveManifestSchema) {
    throw new Error(`Retention archive manifest must use schema '${retentionArchiveManifestSchema}'. Re-export with db:retention:archive.`);
  }
  if (manifest.rowEncoding !== retentionArchiveRowEncoding) {
    throw new Error("Retention archive manifest lacks PostgreSQL row-byte evidence. Re-export with db:retention:archive.");
  }
  if (manifest.dryRun !== false || !["ok", "noop"].includes(manifest.status)) {
    throw new Error("Retention archive manifest is not a completed export.");
  }
  if (manifest.dataConnectionScope && !Object.hasOwn(manifest.dataConnectionScope, "projectId")) {
    throw new Error("Data Connection retention archive lacks explicit projectId authority. Re-export with db:retention:archive.");
  }
  const databaseIdentity = normalizeArchiveDatabaseIdentity(manifest.databaseIdentity);
  if (!Array.isArray(manifest.exports)) throw new Error("Retention archive manifest has no export list.");
  const selectedFamilyIds = new Set((options.familyIds ?? []).filter(Boolean));
  const definitionsById = new Map(retentionWatchFamilies.map((family) => [family.id, family]));
  const seen = new Set();
  const familyArchives = [];
  for (const entry of manifest.exports) {
    if (selectedFamilyIds.size && !selectedFamilyIds.has(entry.id)) continue;
    if (definitionsById.get(entry.id)?.table !== entry.table || seen.has(entry.id)) {
      throw new Error(`Retention archive manifest contains an invalid or duplicate family '${entry.id}'.`);
    }
    seen.add(entry.id);
    if (entry.truncated || entry.complete !== true || entry.exportedRows !== entry.requestedStaleRows
      || !Number.isSafeInteger(entry.exportedRows) || entry.exportedRows <= 0) {
      throw new Error(`Retention archive family '${entry.id}' is partial and cannot authorize deletion.`);
    }
    if (!Array.isArray(entry.keyColumns) || !entry.keyColumns.length || new Set(entry.keyColumns).size !== entry.keyColumns.length) {
      throw new Error(`Retention archive family '${entry.id}' has no valid primary key columns. Re-export with db:retention:archive.`);
    }
    for (const column of entry.keyColumns) quoteRetentionIdentifier(column);
    const filePath = archiveExportFilePath(resolvedManifestPath, entry);
    const { sha256, rowSha256s, archivedKeys } = await verifyRetentionArchiveFile(filePath, entry);
    const mirrorDependents = isRetentionMirrorGenerationFamily(entry.id)
      ? await verifyMirrorArchiveDependents(resolvedManifestPath, entry, archivedKeys)
      : undefined;
    const sharedFileContentProof = entry.id === projectFileManifestRetentionId
      && await verifyProjectFileArchiveContents(resolvedManifestPath, entry, archivedKeys);
    familyArchives.push({
      id: entry.id,
      table: entry.table,
      cutoffAt: entry.cutoffAt,
      exportedRows: Number(entry.exportedRows),
      filePath,
      sha256,
      keyColumns: entry.keyColumns,
      rowSha256s,
      archivedKeys,
      mirrorDependents,
      sharedFileContentProof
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
    databaseIdentity,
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
  let coverageIncomplete = false;

  for (const family of retentionStatus.families ?? []) {
    const definition = definitionsById.get(family.id);
    if (!definition) continue;
    const selected = !hasFamilyFilter || selectedFamilyIds.has(family.id);
    const withinScope = !scopedDataConnection || dataConnectionRetentionFamilyIds.includes(family.id);
    const authorized = includeCoreLedgers || !guardedIds.has(family.id);
    const reason = family.missingRequiredTable ? "missing_required_table"
      : family.missingRequiredMigration ? "missing_required_migration"
        : family.probeStatus === "timed_out" && !family.archiveVerified ? "retention_probe_timed_out"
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
      estimatedBatches: Math.ceil(staleRows / batchSize),
      maxRowsThisRun: batchSize * maxBatches
    });
  }

  const estimatedTargetRows = eligibleFamilies.reduce((sum, family) => sum + family.staleRows, 0);
  const estimatedSkippedRows = skippedFamilies.reduce((sum, family) => sum + family.staleRows, 0);

  return {
    status: coverageIncomplete ? "blocked" : eligibleFamilies.length ? "ready" : "noop",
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

async function withRetentionTransaction(client, managed, begin, callback) {
  if (!managed) return callback();
  await client.query(begin);
  try {
    const result = await callback();
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  }
}

async function classifyArchiveRows(client, definition, archive, options, changedMirrorOrdinals) {
  const scope = retentionScopedPredicateSql(definition, options, 3);
  const sql = retentionArchivePreflightSql(definition, options);
  const counts = { eligible: 0, absent: 0, changed: 0, protected: 0 };
  const eligibleKeys = [];
  let changedDependentGenerations = 0;
  for (let start = 0; start < archive.archivedKeys.length; start += archiveKeyProbePageSize) {
    const page = archive.archivedKeys.slice(start, start + archiveKeyProbePageSize);
    const { rows } = await client.query(sql, [archive.cutoffAt, JSON.stringify(page), ...scope.values]);
    const statesByOrdinal = new Map(rows.map((row) => [row.ordinal, row.state]));
    if (rows.length !== page.length || statesByOrdinal.size !== page.length) {
      throw new Error(`Retention archive key classification for '${definition.id}' returned ambiguous rows.`);
    }
    for (const key of page) {
      const state = statesByOrdinal.get(key.ordinal);
      if (!Object.hasOwn(counts, state)) throw new Error(`Retention archive key '${key.ordinal}' has an unknown state.`);
      if (state === "eligible" && changedMirrorOrdinals?.has(key.ordinal)) {
        counts.changed++;
        changedDependentGenerations++;
        continue;
      }
      counts[state] += 1;
      if (state === "eligible") eligibleKeys.push(key);
    }
  }
  return { counts, eligibleKeys, changedDependentGenerations };
}

async function lockArchiveRows(client, sql, keys) {
  if (!keys.length) return [];
  const locked = await client.query(sql, [JSON.stringify(keys)]);
  const ordinals = new Set(locked.rows.map((row) => row.ordinal));
  return keys.filter((key) => ordinals.has(key.ordinal));
}

function retentionProtectionLockSql(definition, options) {
  if (isRetentionMirrorGenerationFamily(definition.id)) return retentionMirrorScopeLockSql();
  if (definition.id === "resource-kernel-terminal-versions") return retentionArchiveResourceParentLockSql(definition, options);
  if (definition.id === "project-file-transactions" || definition.id === projectFileManifestRetentionId) {
    return retentionArchiveProjectFileLockSql();
  }
  return undefined;
}

async function readMirrorDependentChanges(client, lockedKeys, { schemaName, mirrorDependents }) {
  const changed = new Set();
  const parameters = retentionMirrorParentParameters(lockedKeys);
  for (const dependent of retentionMirrorDependents) {
    const cursor = `foundry_retention_verify_mirror_${dependent.kind}`;
    const sql = retentionMirrorDependentSelectSql(dependent, schemaName);
    await client.query(`declare ${cursor} no scroll cursor for ${sql}`, [parameters]);
    const digests = new Map();
    while (true) {
      const { rows } = await client.query(`fetch forward 1024 from ${cursor}`);
      if (!rows.length) break;
      for (const row of rows) {
        addRetentionMirrorDependentDigest(digests, row.parent_ordinal, row.row_sha256);
      }
    }
    await client.query(`close ${cursor}`);
    const actual = finishRetentionMirrorDependentDigests(digests);
    const expected = mirrorDependents.get(dependent.kind);
    for (const { ordinal } of lockedKeys) {
      if (actual.get(ordinal) !== expected.get(ordinal)) changed.add(ordinal);
    }
  }
  return changed;
}

async function runDeleteBatch(client, definition, cutoffAt, archivedKeys, options) {
  return withRetentionTransaction(client, options.manageTransactions, "begin isolation level read committed", async () => {
    await client.query(`set local lock_timeout = '${options.lockTimeoutMs}ms'`);
    await client.query(`set local idle_in_transaction_session_timeout = '${options.idleInTransactionSessionTimeoutMs}ms'`);
    await setRetentionArchiveCanonicalSettings(client);
    // Take the writer's scope lock before the generation or resource rows.
    const protection = retentionProtectionLockSql(definition, options);
    const available = protection ? await lockArchiveRows(client, protection, archivedKeys) : archivedKeys;
    const lockedKeys = await lockArchiveRows(client, retentionArchiveLockSql(definition, options), available);
    const batch = { requestedRows: archivedKeys.length, lockedRows: lockedKeys.length, deletedRows: 0, deletedPayloadBlobs: 0 };
    if (!lockedKeys.length) return batch;

    let deleteKeys = lockedKeys;
    if (options.mirrorDependents) {
      // Child mutations take a parent row share lock, so the cascade set is stable until commit.
      batch.changedMirrorOrdinals = await readMirrorDependentChanges(client, lockedKeys, options);
      deleteKeys = lockedKeys.filter(({ ordinal }) => !batch.changedMirrorOrdinals.has(ordinal));
      if (!deleteKeys.length) return batch;
    }

    let eventScopes = [];
    if (definition.table === "platform_events") {
      const { source, table, keyMatch } = retentionArchiveKeySourceSql(definition, options, 1);
      const scopes = await client.query(`select distinct ${eventSummaryScopeColumns.map(column => `target.${column}`).join(", ")}
        from ${source} join ${table} target on ${keyMatch}`, [JSON.stringify(deleteKeys)]);
      eventScopes = scopes.rows;
      await lockEventSummaryScopes(client, eventScopes);
    }

    // Recheck policy and references after acquiring locks, including changes committed before they were acquired.
    const scope = retentionScopedPredicateSql(definition, options, 4);
    const result = await client.query(retentionArchivedRowsDeleteSql(definition, options), [
      cutoffAt,
      JSON.stringify(deleteKeys),
      deleteKeys.length,
      ...scope.values
    ]);
    batch.deletedRows = result.rowCount ?? 0;
    await refreshLockedEventSummaryScopes(client, eventScopes);
    batch.deletedPayloadBlobs = definition.id === "transaction-ledger" && result.rows.length
      ? (await client.query(transactionPayloadBlobGcSql(options), [JSON.stringify(result.rows)])).rowCount ?? 0
      : 0;
    if (definition.id === projectFileManifestRetentionId && options.sharedFileContentProof) {
      const sharedContents = result.rows.filter((row) => row.sha256 !== null);
      if (sharedContents.length) {
        const gc = await client.query(retentionProjectFileSharedContentGcSql(options.schemaName), [JSON.stringify(sharedContents)]);
        batch.deletedPayloadBlobs = gc.rowCount ?? 0;
      }
    }
    return batch;
  });
}

function assertArchiveScope(archiveAuthority, resolution) {
  const actual = archiveAuthority.dataConnectionScope;
  if (!actual && !resolution) return;
  if (!actual || !resolution?.archiveEligible) {
    throw new Error("Retention archive and current enforcement must use the same approved Data Connection scope.");
  }
  const { policy } = resolution;
  const expected = {
    policyId: policy.policyId,
    organizationId: policy.organizationId,
    spaceId: policy.spaceId,
    namespace: policy.namespace,
    projectId: policy.projectId ?? null,
    targetDatasetId: policy.targetDatasetId,
    sourceId: policy.sourceId,
    transactionId: policy.transactionId,
    generationRetentionDays: policy.generationRetentionDays,
    governanceRetentionDays: policy.governanceRetentionDays,
    approvalId: policy.approval?.approvalId
  };
  if (Object.entries(expected).some(([key, value]) => value !== actual[key])) {
    throw new Error("Data Connection scoped policy does not match the archive manifest authority.");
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
  if (archiveAuthority) assertArchiveScope(archiveAuthority, dataConnectionScopeResolution);
  const dataConnectionScopePolicy = dataConnectionScopeResolution?.archiveEligible
    ? dataConnectionScopeResolution.policy : undefined;
  const now = archiveAuthority
    ? new Date(archiveAuthority.checkedAt)
    : options.now instanceof Date ? options.now : new Date(options.now ?? Date.now());
  if (Number.isNaN(now.getTime())) {
    throw new Error("Retention archive manifest has an invalid checkedAt timestamp.");
  }
  if (archiveAuthority && options.includeCoreLedgers && !archiveAuthority.includeCoreLedgers) {
    throw new Error("Retention archive manifest does not authorize core-ledger deletion.");
  }
  if (archiveAuthority) {
    const identity = normalizeArchiveDatabaseIdentity(await readRetentionArchiveDatabaseIdentity(client));
    if (!isDeepStrictEqual(archiveAuthority.databaseIdentity, identity)) {
      throw new Error("Retention archive belongs to a different PostgreSQL database or schema.");
    }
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
  let before = archiveAuthority?.familyArchives.length === 0 ? { families: [], summary: summarizeRetentionFamilies([]) }
    : await readPostgresRetentionStatus(client, {
        now,
        exact: true,
        familyIds: archiveAuthority?.familyArchives.map((family) => family.id) ?? options.familyIds,
        manageTransaction: normalizedOptions.manageTransactions,
        archiveProjectFileSharedContents: dryRun || archiveAuthority?.familyArchives.some((family) => family.sharedFileContentProof),
        dataConnectionScopePolicy
      });
  if (archiveAuthority?.familyArchives.length) {
    const authorizedById = new Map(archiveAuthority.familyArchives.map((family) => [family.id, family]));
    before = {
      ...before,
      families: before.families.map((family) => {
        const authority = authorizedById.get(family.id);
        if (!authority) return family;
        return {
          ...family,
          archiveVerified: true,
          staleRows: authority.exportedRows,
          staleExists: authority.exportedRows > 0,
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

  if (dryRun || plan.status === "blocked" || !plan.eligibleFamilies.length) {
    return {
      mode: dryRun ? "dry-run" : "apply",
      status: plan.status === "blocked" || archiveAuthority?.familyArchives.length ? "blocked"
        : plan.eligibleFamilies.length ? "planned" : "noop",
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
  const readSnapshot = (callback) => withRetentionTransaction(client, normalizedOptions.manageTransactions,
    "begin isolation level repeatable read, read only", async () => {
      await setRetentionArchiveCanonicalSettings(client);
      return callback();
    });
  const work = await readSnapshot(async () => {
    const tables = plan.eligibleFamilies.map((family) => family.table);
    const sharedDraftVersionBodies = plan.eligibleFamilies.some(({ id }) => id === "transaction-ledger")
      && (await client.query(`select exists (
        select 1 from pg_attribute
        where attrelid = to_regclass('public.platform_resource_versions')
          and attname = 'foundry_config_draft_body_digest' and not attisdropped
      ) as available`)).rows[0]?.available === true;
    const sharedFileContentProof = plan.eligibleFamilies.some(({ id }) => archivesById.get(id)?.sharedFileContentProof);
    if (sharedFileContentProof) {
      if (!await projectFileSharedContentArchiveAvailable(client)) {
        throw new Error("Retention archive requires the current project's scoped shared file content schema.");
      }
      tables.push(projectFileSharedContentArchive.table);
    }
    const keyColumns = await loadRetentionArchiveKeyColumns(client, tables);
    if (sharedFileContentProof && !isDeepStrictEqual(keyColumns.get(projectFileSharedContentArchive.table), projectFileSharedContentArchive.keyColumns)) {
      throw new Error("Retention archive shared file content primary key differs from the current table.");
    }
    const items = [];
    for (const family of plan.eligibleFamilies) {
      const baseDefinition = definitionsById.get(family.id);
      const archive = archivesById.get(family.id);
      if (!baseDefinition || !archive || archive.table !== family.table) {
        throw new Error(`Retention archive manifest does not authorize family '${family.id}'.`);
      }
      const definition = await resolveMcpResultBindingRetentionDefinition(client,
        archive.sharedFileContentProof ? projectFileManifestArchiveDefinition(baseDefinition) : baseDefinition);
      const cutoffAt = retentionEnforcementCutoff(now, family.retentionDays ?? definition.retentionDays);
      if (cutoffAt.toISOString() !== archive.cutoffAt) {
        throw new Error(`Retention archive cutoff for '${family.id}' does not match the enforcement cutoff.`);
      }
      if (!isDeepStrictEqual(keyColumns.get(family.table), archive.keyColumns)) {
        throw new Error(`Retention archive primary key for '${family.id}' differs from the current table.`);
      }
      const sqlOptions = {
        ...normalizedOptions,
        keyColumns: archive.keyColumns,
        schemaName: archiveAuthority.databaseIdentity.schemaName,
        dataConnectionScopePolicy,
        sharedDraftVersionBodies,
        mirrorDependents: archive.mirrorDependents,
        sharedFileContentProof: archive.sharedFileContentProof
      };
      const initial = await classifyArchiveRows(client, definition, archive, sqlOptions);
      items.push({ family, definition, archive, sqlOptions, initial });
    }
    return items;
  });
  const deletions = [];
  for (const { family, definition, archive, sqlOptions, initial } of work) {
    let deletedRows = 0;
    let deletedPayloadBlobs = 0;
    const batchResults = [];
    const changedMirrorOrdinals = new Set();
    let offset = 0;
    while (offset < initial.eligibleKeys.length && batchResults.length < normalizedOptions.maxBatches) {
      const batchKeys = initial.eligibleKeys.slice(offset, offset + normalizedOptions.batchSize);
      const { changedMirrorOrdinals: batchChanges, ...batchResult } = await runDeleteBatch(client, definition, archive.cutoffAt, batchKeys, sqlOptions);
      if (batchChanges) {
        for (const ordinal of batchChanges) changedMirrorOrdinals.add(ordinal);
        batchResult.changedDependentGenerations = batchChanges.size;
      }
      deletedRows += batchResult.deletedRows;
      deletedPayloadBlobs += batchResult.deletedPayloadBlobs;
      batchResults.push({ batch: batchResults.length + 1, ...batchResult });
      offset += batchKeys.length;
    }
    const final = await readSnapshot(() => classifyArchiveRows(client, definition, archive, sqlOptions, changedMirrorOrdinals));

    deletions.push({
      id: family.id,
      table: family.table,
      cutoffAt: archive.cutoffAt,
      requestedStaleRows: family.staleRows,
      absentBefore: initial.counts.absent,
      absentAfter: final.counts.absent,
      remainingEligibleRows: final.counts.eligible,
      changedRows: final.counts.changed,
      ...(archive.mirrorDependents ? { changedDependentGenerations: final.changedDependentGenerations } : {}),
      protectedRows: final.counts.protected,
      deletedRows,
      deletedPayloadBlobs,
      batches: batchResults.length,
      batchLimitReached: final.counts.eligible > 0 && offset < initial.eligibleKeys.length,
      batchResults
    });
  }

  const after = await readPostgresRetentionStatus(client, {
    now: new Date(),
    exact: true,
    familyIds: archiveAuthority.familyArchives.map((family) => family.id),
    manageTransaction: normalizedOptions.manageTransactions,
    archiveProjectFileSharedContents: archiveAuthority.familyArchives.some((family) => family.sharedFileContentProof),
    dataConnectionScopePolicy
  });
  return {
    mode: "apply",
    status: deletions.some((deletion) => deletion.remainingEligibleRows + deletion.changedRows + deletion.protectedRows > 0)
      || plan.eligibleFamilies.length < archiveAuthority.familyArchives.length
      ? "partial" : deletions.some((deletion) => deletion.deletedRows > 0) ? "ok" : "noop",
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
      preflight: work.map(({ family, archive, initial }) => ({
        id: family.id,
        table: family.table,
        cutoffAt: archive.cutoffAt,
        exportedRows: archive.exportedRows,
        archivedMatches: initial.counts.eligible,
        absentRows: initial.counts.absent,
        changedRows: initial.counts.changed,
        protectedRows: initial.counts.protected,
        sha256: archive.sha256
      }))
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
