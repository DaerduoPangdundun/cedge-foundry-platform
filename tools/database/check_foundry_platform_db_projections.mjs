import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";
import { verifyHistoricalMirrorReplay } from "./check_foundry_platform_db_mirror_history.mjs";

import { mirrorJournalProofMatchSql } from "./foundry_platform_db_mirror_journal.mjs";
import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";

const { Pool } = pg;

const DEFAULT_ORGANIZATION_ID = "platform";
const DEFAULT_SPACE_ID = "platform-default";

export const defaultProjectionHealthThresholds = {
  warnPendingTransactions: 1,
  criticalPendingTransactions: 10_000,
  warnStaleLeaseCount: 1,
  criticalStaleLeaseCount: 10
};

function printHelp() {
  console.log([
    "Foundry PostgreSQL projection health status check",
    "",
    "Usage:",
    "  npm run db:projections:status",
    "  npm run db:projections:status -- --strict",
    "  npm run db:projections:status -- --namespace foundry --limit 25",
    "  npm run db:projections:status -- --verify-mirror-replay",
    "  npm run db:projections:status -- --organization-id platform --space-id platform-default",
    "  npm run db:projections:status:help",
    "  npm run db:projections:status:test",
    "",
    "Behavior:",
    "  Runs read-only projection checkpoint, stream-head, lease, and Dataset Kernel head diagnostics.",
    "  Reads checkpoints, leases, transaction records, and bounded current Dataset Kernel heads.",
    "  Compares each Mirror head's event count with inline and journal-backed proofs before checking journal references.",
    "  --verify-mirror-replay checks the compiled API reader, including legacy recovery, and reports ready, blocked and superseded references separately.",
    "  Does not claim leases, rebuild projections, compact snapshots, or mutate materialization jobs.",
    "  Without --strict, attention findings are reported as JSON but do not fail the command.",
    "",
    "Exit codes:",
    "  0  Diagnostics completed. With --strict, projection health status is ok.",
    "  1  With --strict, one or more projection health diagnostics need attention.",
    "",
    "Requires FOUNDRY_DATABASE_URL or DATABASE_URL."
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

function stringArg(args, name, fallback) {
  const index = args.indexOf(name);
  const value = index >= 0 ? args[index + 1] : undefined;
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function optionalStringArg(args, name) {
  const index = args.indexOf(name);
  const value = index >= 0 ? args[index + 1] : undefined;
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function positiveIntegerArg(args, name, fallback, max = 100_000) {
  const index = args.indexOf(name);
  if (index < 0) return fallback;
  const value = Number(args[index + 1]);
  return Number.isFinite(value) && value > 0 ? Math.min(Math.floor(value), max) : fallback;
}

export function parseProjectionHealthStatusArgs(args) {
  return {
    strict: args.includes("--strict"),
    verifyMirrorReplay: args.includes("--verify-mirror-replay"),
    organizationId: stringArg(args, "--organization-id", DEFAULT_ORGANIZATION_ID),
    spaceId: stringArg(args, "--space-id", DEFAULT_SPACE_ID),
    namespace: optionalStringArg(args, "--namespace"),
    limit: positiveIntegerArg(args, "--limit", 50, 500),
    thresholds: {
      ...defaultProjectionHealthThresholds,
      warnPendingTransactions: positiveIntegerArg(
        args,
        "--warn-pending-transactions",
        defaultProjectionHealthThresholds.warnPendingTransactions
      ),
      criticalPendingTransactions: positiveIntegerArg(
        args,
        "--critical-pending-transactions",
        defaultProjectionHealthThresholds.criticalPendingTransactions,
        1_000_000_000
      ),
      warnStaleLeaseCount: positiveIntegerArg(
        args,
        "--warn-stale-leases",
        defaultProjectionHealthThresholds.warnStaleLeaseCount
      ),
      criticalStaleLeaseCount: positiveIntegerArg(
        args,
        "--critical-stale-leases",
        defaultProjectionHealthThresholds.criticalStaleLeaseCount
      )
    }
  };
}

function numberValue(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function nullableIso(value) {
  if (!value) return undefined;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function projectionLeaseStatus(row, nowIso) {
  if (!row.worker_id || !row.lease_until) return undefined;
  const leaseUntil = nullableIso(row.lease_until);
  return leaseUntil && leaseUntil <= nowIso ? "expired" : "active";
}

export function normalizeProjectionHealthRow(row, nowIso) {
  const checkpointSeq = numberValue(row.checkpoint_seq);
  const latestTransactionSeq = numberValue(row.latest_transaction_seq);
  const pendingTransactions = Math.max(0, latestTransactionSeq - checkpointSeq);
  const leaseStatus = projectionLeaseStatus(row, nowIso);
  const status = leaseStatus === "expired"
    ? "stale_lease"
    : pendingTransactions > 0
      ? "lagging"
      : leaseStatus === "active"
        ? "leased"
        : "ready";
  const diagnostics = [];
  if (pendingTransactions > 0) {
    diagnostics.push(`projection is ${pendingTransactions} transaction(s) behind stream ${row.stream}`);
  }
  if (leaseStatus === "expired") {
    diagnostics.push(`projection lease for worker ${row.worker_id} expired at ${nullableIso(row.lease_until)}`);
  }

  return {
    organizationId: row.organization_id,
    spaceId: row.space_id,
    namespace: row.namespace,
    area: row.area,
    projectionId: row.projection_id,
    stream: row.stream,
    status,
    checkpointSeq,
    latestTransactionSeq,
    pendingTransactions,
    diagnostics,
    ...(row.checkpoint_updated_at ? { checkpointUpdatedAt: nullableIso(row.checkpoint_updated_at) } : {}),
    ...(row.snapshot_transaction_id ? { snapshotTransactionId: row.snapshot_transaction_id } : {}),
    ...(row.snapshot_at ? { snapshotAt: nullableIso(row.snapshot_at) } : {}),
    ...(row.latest_transaction_at ? { latestTransactionAt: nullableIso(row.latest_transaction_at) } : {}),
    ...(leaseStatus
      ? {
          lease: {
            workerId: row.worker_id,
            status: leaseStatus,
            claimedAt: nullableIso(row.claimed_at),
            leaseUntil: nullableIso(row.lease_until),
            ...(row.lease_updated_at ? { updatedAt: nullableIso(row.lease_updated_at) } : {})
          }
        }
      : {})
  };
}

function statusFromReasons(reasons) {
  if (reasons.some((reason) => reason.startsWith("critical_"))) return "critical";
  return reasons.length ? "attention" : "ok";
}

export function summarizeProjectionHealth(projections, options = {}) {
  const thresholds = options.thresholds ?? defaultProjectionHealthThresholds;
  const reasons = [];
  const staleLeases = projections.filter((projection) => projection.status === "stale_lease").length;
  const lagging = projections.filter((projection) => projection.status === "lagging").length;
  const leased = projections.filter((projection) => projection.status === "leased").length;
  const ready = projections.filter((projection) => projection.status === "ready").length;
  const activeLeases = projections.filter((projection) => projection.lease?.status === "active").length;
  const pendingTransactions = projections.reduce((total, projection) => total + projection.pendingTransactions, 0);
  const maxPendingTransactions = projections.reduce(
    (max, projection) => Math.max(max, projection.pendingTransactions),
    0
  );

  if (staleLeases >= thresholds.criticalStaleLeaseCount) reasons.push("critical_stale_projection_leases");
  else if (staleLeases >= thresholds.warnStaleLeaseCount) reasons.push("stale_projection_leases");

  if (maxPendingTransactions >= thresholds.criticalPendingTransactions) reasons.push("critical_projection_lag");
  else if (pendingTransactions >= thresholds.warnPendingTransactions) reasons.push("projection_lag");

  return {
    status: statusFromReasons(reasons),
    reasons,
    thresholds,
    projections: projections.length,
    ready,
    lagging,
    leased,
    staleLeases,
    activeLeases,
    pendingTransactions,
    maxPendingTransactions
  };
}

export function projectionHealthTablePresenceSummary(rows) {
  const missing = rows.filter((row) => !row.present).map((row) => row.table_name);
  return {
    status: missing.length ? "critical" : "ok",
    requiredTables: rows.length,
    presentTables: rows.length - missing.length,
    missingTables: missing,
    reasons: missing.length ? ["missing_projection_health_tables"] : []
  };
}

export function summarizeDatasetKernelProjectionIntegrity(row = {}) {
  const heads = numberValue(row.heads);
  const latestDatasets = numberValue(row.latest_datasets);
  const missingHeads = numberValue(row.missing_heads);
  const mismatchedHeads = numberValue(row.mismatched_heads);
  const orphanHeads = numberValue(row.orphan_heads);
  const mirrorReferences = numberValue(row.mirror_references);
  const mirrorInlineEvents = numberValue(row.mirror_inline_events);
  const mirrorHeadsWithProofCountMismatch = numberValue(row.mirror_heads_with_proof_count_mismatch);
  const governanceGaps = numberValue(row.governance_gaps);
  const missingMirrorProofs = numberValue(row.missing_mirror_proofs);
  const excessMirrorProofs = numberValue(row.excess_mirror_proofs);
  const missingMirrorReferences = numberValue(row.missing_mirror_references);
  const headsWithMissingMirrorReferences = numberValue(row.heads_with_missing_mirror_references);
  const headLedgerForeignKeyPresent = row.head_ledger_fk_present === true || row.head_ledger_fk_present === "true";
  const headLedgerForeignKeyValidated = row.head_ledger_fk_validated === true || row.head_ledger_fk_validated === "true";
  const reasons = [];
  if (!headLedgerForeignKeyPresent) reasons.push("critical_dataset_kernel_projection_head_ledger_fk_missing");
  else if (!headLedgerForeignKeyValidated) reasons.push("dataset_kernel_projection_head_ledger_fk_unvalidated");
  if (missingHeads > 0) reasons.push("critical_dataset_kernel_projection_heads_missing");
  if (governanceGaps > 0) reasons.push("critical_dataset_kernel_governance_mismatch");
  if (mismatchedHeads > 0) reasons.push("critical_dataset_kernel_projection_heads_mismatched");
  if (orphanHeads > 0) reasons.push("dataset_kernel_projection_heads_orphaned");
  if (mirrorHeadsWithProofCountMismatch || missingMirrorProofs || excessMirrorProofs) {
    reasons.push("critical_dataset_kernel_mirror_proof_count_mismatch");
  }
  if (missingMirrorReferences > 0) reasons.push("dataset_kernel_mirror_journal_references_missing");
  return {
    status: statusFromReasons(reasons),
    reasons,
    heads,
    latestDatasets,
    missingHeads,
    mismatchedHeads,
    governanceGaps,
    orphanHeads,
    mirrorInlineEvents,
    mirrorHeadsWithProofCountMismatch,
    missingMirrorProofs,
    excessMirrorProofs,
    mirrorReferences,
    missingMirrorReferences,
    headsWithMissingMirrorReferences,
    mirrorJournalGaps: row.mirror_journal_gaps ?? [],
    headLedgerForeignKeyPresent,
    headLedgerForeignKeyValidated
  };
}

async function setTenantContext(client, options) {
  await client.query(
    "select set_config('foundry.organization_id', $1, true), set_config('foundry.space_id', $2, true)",
    [options.organizationId, options.spaceId]
  );
}

async function projectionHealthRequiredTables(client) {
  const result = await client.query(
    `with required(table_name) as (
       values
         ('platform_projection_checkpoints'),
         ('platform_projection_leases'),
         ('platform_transactions'),
         ('platform_transaction_records'),
         ('platform_transaction_payload_records'),
         ('platform_dataset_kernel_projection_heads'),
         ('platform_dataset_kernel_primitives'),
         ('platform_data_connection_mirror_generation_events'),
         ('platform_data_connection_mirror_generations')
     )
     select table_name,
            to_regclass(table_name) is not null as present
     from required
     order by table_name`
  );
  return projectionHealthTablePresenceSummary(result.rows);
}

const scopedDatasetKernelHeadsSql = `select *
       from platform_dataset_kernel_projection_heads
       where organization_id = $1 and space_id = $2
         and ($3::text is null or namespace = $3)`;

function currentDatasetKernelMirrorProofsSql(page = false) {
  // Decode once per matching proof. OFFSET 0 keeps PostgreSQL from inlining
  // the JSON expression in every scope check and journal comparison.
  return `select proof.organization_id, proof.space_id, proof.namespace, proof.primitive_id, heads.dataset_id,
              heads.dataset_scope, heads.dataset_transaction_id, heads.projection_status, proof.primitive_type, proof.payload_source_provider,
              decoded.payload ? 'dataConnectionRowEventReference' as journal_reference,
              case when decoded.payload ? 'dataConnectionRowEventReference' then decoded.payload end as payload
       from scoped_heads heads
       join platform_dataset_kernel_primitives proof
         on (proof.organization_id, proof.space_id, proof.namespace, proof.payload_dataset_id,
             proof.payload_transaction_id, proof.payload_source_provider) =
            (heads.organization_id, heads.space_id, heads.namespace, heads.dataset_id,
             heads.dataset_transaction_id, heads.provider)
       cross join lateral (
         select jsonb_extract_path(proof.payload, variadic array[]::text[]) as payload
         offset 0
       ) decoded
       where heads.provider = 'data_connection_mirror'
         and public.platform_dataset_kernel_dataset_scope(decoded.payload -> 'dataset') = heads.dataset_scope
         and proof.primitive_type = 'platform_storage_kernel.primitive.row_event'
       ${page ? `and decoded.payload ? 'dataConnectionRowEventReference'
       and ($4::text is null or (proof.namespace, proof.primitive_id) > ($4, $5::text))
       order by proof.namespace, proof.primitive_id
       limit $6` : ""}`;
}

export async function verifyDatasetKernelMirrorReplay(client, options, hydrateRows) {
  const { organizationId, spaceId, namespace } = options;
  const pageSize = 1000;
  let cursor = [null, null];
  let checkedReferences = 0;
  let readableReferences = 0;
  const counters = () => ({ checkedReferences: 0, readableReferences: 0, unresolvedReferences: 0 });
  const byProjectionStatus = { ready: counters(), blocked: counters() };
  while (true) {
    const { rows } = await client.query(
      `with scoped_heads as not materialized (${scopedDatasetKernelHeadsSql})
       ${currentDatasetKernelMirrorProofsSql(true)}`,
      [organizationId, spaceId, namespace ?? null, ...cursor, pageSize]
    );
    if (!rows.length) break;
    // Hydration drops missing events. Split before hydrating to keep retired
    // proof gaps distinguishable from failures on currently readable heads.
    const groups = { ready: [], blocked: [] };
    for (const row of rows) {
      if (row.projection_status !== "ready" && row.projection_status !== "blocked") {
        throw new Error("Unexpected Mirror projection status.");
      }
      groups[row.projection_status].push(row);
    }
    for (const [status, group] of Object.entries(groups)) {
      if (!group.length) continue;
      const hydrated = await hydrateRows(group, { organizationId, spaceId, namespace });
      if (hydrated.length > group.length) throw new Error("Mirror replay returned excess records.");
      checkedReferences += group.length;
      readableReferences += hydrated.length;
      const counts = byProjectionStatus[status];
      counts.checkedReferences += group.length;
      counts.readableReferences += hydrated.length;
      counts.unresolvedReferences += group.length - hydrated.length;
    }
    if (rows.length < pageSize) break;
    const last = rows.at(-1);
    cursor = [last.namespace, last.primitive_id];
  }
  return { checkedReferences, readableReferences, unresolvedReferences: checkedReferences - readableReferences, byProjectionStatus };
}

async function loadDatasetKernelProjectionIntegrity(client, options) {
  const result = await client.query(
    `with projection_records as materialized (
       -- Resolve scoped ledger keys once, then retain just the fields needed
       -- to validate heads. Keep both inline and externally stored payloads.
       select t.transaction_seq, t.created_at, t.organization_id, t.space_id, t.namespace, t.transaction_id,
              ledger.body #>> '{dataset,datasetId}' as dataset_id,
              public.platform_dataset_kernel_dataset_scope(ledger.body #> '{dataset}') as dataset_scope,
              ledger.body -> 'dataset' as dataset, ledger.body ->> 'provider' as provider,
              ledger.body #>> '{transaction,transactionId}' as dataset_transaction_id,
              ledger.body ->> 'rowEventCount' as row_event_count,
              ledger.body ->> 'projectionStatus' as projection_status
       from platform_transactions t
       cross join lateral (
         select jsonb_extract_path(coalesce(t.payload, (
           select stored.payload
           from platform_transaction_payload_records stored
           where (stored.organization_id, stored.space_id, stored.namespace, stored.payload_digest) =
                 (t.organization_id, t.space_id, t.namespace, t.payload_digest)
         )), variadic array[]::text[]) as body
         offset 0
       ) ledger
       where t.organization_id = $1 and t.space_id = $2
         and ($3::text is null or t.namespace = $3)
         and t.area = 'dataset-kernel' and t.stream = 'write-projections'
         and nullif(ledger.body #>> '{dataset,datasetId}', '') is not null
         and nullif(ledger.body #>> '{transaction,transactionId}', '') is not null
         and nullif(ledger.body ->> 'provider', '') is not null
         and ledger.body ->> 'rowEventCount' ~ '^[0-9]+$'
         and ledger.body ->> 'projectionStatus' in ('ready', 'blocked')
         and jsonb_typeof(ledger.body #> '{dataset}') = 'object'
     ), latest as materialized (
       select distinct on (organization_id, space_id, namespace, dataset_id, dataset_scope)
              organization_id, space_id, namespace, dataset_id, dataset_scope, transaction_seq
       from projection_records
       order by organization_id, space_id, namespace, dataset_id, dataset_scope, transaction_seq desc
     ), scoped_heads as materialized (
       ${scopedDatasetKernelHeadsSql}
     ), governance_targets as materialized (
       -- Under RLS, extract the lookup key before joining governance records.
       -- A computed join key can otherwise force a scan of all governance rows
       -- for each head, repeatedly decompressing the transaction payload.
       select h.organization_id, h.space_id, h.namespace, h.transaction_seq,
              tx.payload #>> '{schemaGovernance,recordId}' as record_id,
              tx.payload -> 'schemaGovernance' as expected
       from scoped_heads h
       left join platform_dataset_kernel_primitives tx
         on (tx.organization_id, tx.space_id, tx.namespace, tx.payload_dataset_id,
             tx.payload_transaction_id, tx.payload_source_provider) =
            (h.organization_id, h.space_id, h.namespace, h.dataset_id, h.dataset_transaction_id, h.provider)
        and tx.primitive_type = 'platform_storage_kernel.primitive.dataset_transaction'
        and public.platform_dataset_kernel_dataset_scope(tx.payload -> 'dataset') = h.dataset_scope
       where h.projection_status = 'ready'
     ), governance_gaps as materialized (
       select target.transaction_seq
       from governance_targets target
       left join platform_dataset_kernel_primitives governance
         on (governance.organization_id, governance.space_id, governance.namespace, governance.payload_record_id) =
            (target.organization_id, target.space_id, target.namespace, target.record_id)
        and governance.primitive_type = 'platform_storage_kernel.primitive.schema_governance'
       group by target.transaction_seq
       having count(*) <> 1 or bool_or(governance.payload is null
         or governance.payload is distinct from target.expected)
     ), current_mirror_proofs as not materialized (
       ${currentDatasetKernelMirrorProofsSql()}
     ), mirror_evidence as materialized (
       -- Reuse the scoped keys and verdicts, not the decoded row payloads.
       select proof.organization_id, proof.space_id, proof.namespace, proof.dataset_id,
              proof.dataset_scope, proof.dataset_transaction_id, proof.journal_reference,
              proof.journal_reference and not exists (
         select 1
         from platform_data_connection_mirror_generations generation
         -- Resolve each retained generation before probing its full event primary key.
         -- A reference without a journal entry must not rescan the tenant's entire history.
         cross join lateral (
           -- The empty path returns the complete JSONB value. Decode it once
           -- inside the bounded lookup before comparing its individual fields.
           select journal.organization_id, journal.space_id, journal.namespace,
                  journal.mirror_id, journal.event_id, journal.row_id, journal.operation,
                  journal.content_digest, journal.source_id,
                  jsonb_extract_path(journal.event_payload, variadic array[]::text[]) as event_payload
           from platform_data_connection_mirror_generation_events journal
           where (journal.organization_id, journal.space_id, journal.namespace,
                  journal.mirror_id, journal.generation_id, journal.event_id) =
                 (generation.organization_id, generation.space_id, generation.namespace,
                  generation.mirror_id, generation.generation_id,
                  proof.payload #>> '{dataConnectionRowEventReference,eventId}')
           limit 1
         ) source_event
         where (generation.organization_id, generation.space_id, generation.namespace, generation.mirror_id) =
               (proof.organization_id, proof.space_id,
                coalesce(proof.payload #>> '{dataConnectionRowEventReference,namespace}', proof.namespace),
                proof.payload #>> '{source,mirrorId}')
           and generation.status in ('published', 'retired')
           and ${mirrorJournalProofMatchSql}
           and row(
             proof.payload ->> 'eventId', proof.payload ->> 'rowId', proof.payload ->> 'operation',
             proof.payload ->> 'contentDigest', proof.payload ->> 'sourcePrimaryKey',
             proof.payload ->> 'committedAt', proof.payload ->> 'ingestedAt', proof.payload ->> 'deletedAt',
             proof.payload #>> '{source,sourceId}', proof.payload #>> '{source,sourceInstanceId}',
             proof.payload #>> '{source,sourceSystem}', proof.payload #>> '{source,runId}', proof.payload #>> '{source,mirrorId}',
             proof.payload #>> '{dataset,datasetId}', proof.payload #>> '{dataset,projectId}',
             proof.payload #>> '{dataset,resourceId}', proof.payload #>> '{dataset,resourceType}', proof.payload #>> '{dataset,objectTypeId}'
           ) is not distinct from row(
             source_event.event_payload ->> 'eventId', source_event.event_payload ->> 'rowId', source_event.event_payload ->> 'operation',
             source_event.event_payload ->> 'contentDigest', source_event.event_payload ->> 'sourcePrimaryKey',
             source_event.event_payload ->> 'committedAt', nullif(source_event.event_payload ->> 'ingestedAt', ''),
             nullif(source_event.event_payload ->> 'deletedAt', ''),
             source_event.event_payload ->> 'sourceId', nullif(source_event.event_payload ->> 'sourceInstanceId', ''),
             source_event.event_payload #>> '{provenance,sourceSystem}', source_event.event_payload ->> 'runId',
             source_event.event_payload ->> 'mirrorId',
             coalesce(source_event.event_payload ->> 'targetDatasetId', source_event.event_payload ->> 'mirrorId'),
             nullif(source_event.event_payload ->> 'projectId', ''), nullif(source_event.event_payload ->> 'resourceId', ''),
             nullif(source_event.event_payload ->> 'resourceType', ''), nullif(source_event.event_payload ->> 'targetObjectTypeId', '')
           )
       ) as missing
       from current_mirror_proofs proof
     ), mirror_proof_counts as (
       select organization_id, space_id, namespace, dataset_id, dataset_scope, dataset_transaction_id,
              count(*) as actual
       from mirror_evidence
       group by organization_id, space_id, namespace, dataset_id, dataset_scope, dataset_transaction_id
     ), mirror_count_gaps as materialized (
       select heads.row_event_count - coalesce(counts.actual, 0) as delta
       from scoped_heads heads
       left join mirror_proof_counts counts
         using (organization_id, space_id, namespace, dataset_id, dataset_scope, dataset_transaction_id)
       where heads.provider = 'data_connection_mirror'
         and heads.row_event_count <> coalesce(counts.actual, 0)
     ), mirror_journal_gaps as materialized (
       select namespace, dataset_id, dataset_scope, count(*)::bigint as missing_references
       from mirror_evidence where missing
       group by namespace, dataset_id, dataset_scope
     )
     select exists (
              select 1 from pg_constraint
              where conrelid = 'platform_dataset_kernel_projection_heads'::regclass
                and conname = 'platform_dataset_kernel_projection_heads_ledger_fk'
            ) as head_ledger_fk_present,
            coalesce((
              select convalidated from pg_constraint
              where conrelid = 'platform_dataset_kernel_projection_heads'::regclass
                and conname = 'platform_dataset_kernel_projection_heads_ledger_fk'
            ), false) as head_ledger_fk_validated,
            (select count(*)::bigint from scoped_heads) as heads,
            (select count(*)::bigint from governance_gaps) as governance_gaps,
            (select count(*)::bigint from latest) as latest_datasets,
            (select count(*)::bigint
               from latest records
               left join scoped_heads heads
                 on heads.organization_id = records.organization_id
                and heads.space_id = records.space_id
                and heads.namespace = records.namespace
                and heads.dataset_id = records.dataset_id
                and heads.dataset_scope = records.dataset_scope
              where heads.transaction_seq is distinct from records.transaction_seq) as missing_heads,
            (select count(*)::bigint
               from scoped_heads heads
               join projection_records records
                 on records.organization_id = heads.organization_id
                and records.space_id = heads.space_id
                and records.namespace = heads.namespace
                and records.transaction_seq = heads.transaction_seq
                and records.created_at = heads.created_at
              where heads.ledger_transaction_id is distinct from records.transaction_id
                 or heads.dataset is distinct from records.dataset
                 or heads.provider is distinct from records.provider
                 or heads.dataset_transaction_id is distinct from records.dataset_transaction_id
                 or heads.row_event_count is distinct from records.row_event_count::bigint
                 or heads.projection_status is distinct from records.projection_status) as mismatched_heads,
            (select count(*)::bigint
               from scoped_heads heads
              where not exists (
                select 1
                from projection_records records
                where records.organization_id = heads.organization_id
                  and records.space_id = heads.space_id
                  and records.namespace = heads.namespace
                  and records.transaction_seq = heads.transaction_seq
                  and records.created_at = heads.created_at
                  and records.transaction_id = heads.ledger_transaction_id
              )) as orphan_heads,
            (select count(*) from mirror_evidence where journal_reference) as mirror_references,
            (select count(*) from mirror_evidence where not journal_reference) as mirror_inline_events,
            (select count(*) from mirror_count_gaps) as mirror_heads_with_proof_count_mismatch,
            (select coalesce(sum(delta), 0)::bigint from mirror_count_gaps where delta > 0) as missing_mirror_proofs,
            (select coalesce(sum(-delta), 0)::bigint from mirror_count_gaps where delta < 0) as excess_mirror_proofs,
            (select coalesce(sum(missing_references), 0)::bigint from mirror_journal_gaps) as missing_mirror_references,
            (select count(*)::bigint from mirror_journal_gaps) as heads_with_missing_mirror_references,
            coalesce((
              select jsonb_agg(jsonb_build_object(
                'namespace', gaps.namespace, 'datasetId', gaps.dataset_id,
                'datasetScope', gaps.dataset_scope, 'missingReferences', gaps.missing_references
              ) order by gaps.missing_references desc, gaps.namespace, gaps.dataset_id, gaps.dataset_scope)
              from (
                select * from mirror_journal_gaps
                order by missing_references desc, namespace, dataset_id, dataset_scope
                limit $4
              ) gaps
            ), '[]'::jsonb) as mirror_journal_gaps`,
    [options.organizationId, options.spaceId, options.namespace ?? null, options.limit]
  );
  return summarizeDatasetKernelProjectionIntegrity(result.rows[0]);
}

async function loadProjectionHealthRows(client, options) {
  const result = await client.query(
    `with projection_keys as (
       select organization_id, space_id, namespace, area, projection_id, stream
       from platform_projection_checkpoints
       where organization_id = $1
         and space_id = $2
         and ($3::text is null or namespace = $3)
       union
       select organization_id, space_id, namespace, area, projection_id, stream
       from platform_projection_leases
       where organization_id = $1
         and space_id = $2
         and ($3::text is null or namespace = $3)
     )
     select keys.organization_id,
            keys.space_id,
            keys.namespace,
            keys.area,
            keys.projection_id,
            keys.stream,
            checkpoint.checkpoint_seq,
            checkpoint.snapshot_transaction_id,
            checkpoint.snapshot_at,
            checkpoint.updated_at as checkpoint_updated_at,
            lease.worker_id,
            lease.claimed_at,
            lease.lease_until,
            lease.updated_at as lease_updated_at,
            latest.transaction_seq as latest_transaction_seq,
            latest.created_at as latest_transaction_at
     from projection_keys keys
     left join platform_projection_checkpoints checkpoint
       on checkpoint.organization_id = keys.organization_id
      and checkpoint.space_id = keys.space_id
      and checkpoint.namespace = keys.namespace
      and checkpoint.area = keys.area
      and checkpoint.projection_id = keys.projection_id
      and checkpoint.stream = keys.stream
     left join platform_projection_leases lease
       on lease.organization_id = keys.organization_id
      and lease.space_id = keys.space_id
      and lease.namespace = keys.namespace
      and lease.area = keys.area
      and lease.projection_id = keys.projection_id
      and lease.stream = keys.stream
     left join lateral (
       select transaction_seq, created_at
       from platform_transactions transactions
       where transactions.organization_id = keys.organization_id
         and transactions.space_id = keys.space_id
         and transactions.namespace = keys.namespace
         and transactions.area = keys.area
         and transactions.stream = keys.stream
       order by transaction_seq desc
       limit 1
     ) latest on true
     order by keys.namespace, keys.area, keys.stream, keys.projection_id
     limit $4`,
    [options.organizationId, options.spaceId, options.namespace ?? null, options.limit]
  );
  return result.rows;
}

export async function readPostgresProjectionHealthStatus(client, options = {}) {
  const resolved = {
    organizationId: options.organizationId ?? DEFAULT_ORGANIZATION_ID,
    spaceId: options.spaceId ?? DEFAULT_SPACE_ID,
    namespace: options.namespace,
    limit: Math.max(1, Math.min(Number(options.limit ?? 50), 500)),
    thresholds: options.thresholds ?? defaultProjectionHealthThresholds,
    now: options.now instanceof Date ? options.now : new Date(options.now ?? Date.now())
  };
  const nowIso = resolved.now.toISOString();
  const tablePresence = await projectionHealthRequiredTables(client);
  if (tablePresence.status !== "ok") {
    return {
      status: "critical",
      tablePresence,
      summary: {
        status: "critical",
        reasons: tablePresence.reasons,
        thresholds: resolved.thresholds,
        projections: 0,
        ready: 0,
        lagging: 0,
        leased: 0,
        staleLeases: 0,
        activeLeases: 0,
        pendingTransactions: 0,
        maxPendingTransactions: 0
      },
      datasetKernel: {
        ...summarizeDatasetKernelProjectionIntegrity(),
        status: "critical",
        reasons: tablePresence.reasons
      },
      projections: []
    };
  }

  await setTenantContext(client, resolved);
  const rows = await loadProjectionHealthRows(client, resolved);
  const projections = rows.map((row) => normalizeProjectionHealthRow(row, nowIso));
  const datasetKernel = await loadDatasetKernelProjectionIntegrity(client, resolved);
  const checkpointSummary = summarizeProjectionHealth(projections, { thresholds: resolved.thresholds });
  const summary = {
    ...checkpointSummary,
    status: statusFromReasons([...checkpointSummary.reasons, ...datasetKernel.reasons]),
    reasons: [...checkpointSummary.reasons, ...datasetKernel.reasons]
  };
  return {
    status: summary.status,
    tablePresence,
    summary,
    datasetKernel,
    projections
  };
}

async function withReadOnlyTransaction(client, callback, repeatableRead = false) {
  let transactionStarted = false;
  try {
    await client.query(repeatableRead ? "begin transaction isolation level repeatable read read only" : "begin transaction read only");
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
        // Preserve the original diagnostic error.
      }
    }
    throw error;
  }
}

async function loadRuntimeMirrorReplayReader(pool) {
  let modules;
  try {
    modules = await Promise.all([
      import("../../apps/api/dist/core/persistence/platform_dataset_kernel_row_event_hydration.js"),
      import("../../apps/api/dist/core/persistence/postgres/domains/platform_persistence_postgres_data_connection_mirror_dataset.js")
    ]);
  } catch (error) {
    if (error?.code !== "ERR_MODULE_NOT_FOUND") throw error;
    throw new Error("Mirror replay verification requires the compiled Foundry API. Run npm --prefix apps/api run build.", { cause: error });
  }
  const [{ hydrateDatasetKernelRowEventRecords }, { PostgresDataConnectionMirrorDatasetPersistence }] = modules;
  const dataConnectionMirrorDataset = new PostgresDataConnectionMirrorDatasetPersistence(pool, async () => {});
  return (rows, scope) => hydrateDatasetKernelRowEventRecords({ dataConnectionMirrorDataset }, rows, scope);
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
  const options = parseProjectionHealthStatusArgs(args);
  const root = resolveRepoRoot(process.cwd());
  await loadDotEnv(join(root, ".env"));

  const connectionString = process.env.FOUNDRY_DATABASE_URL || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("FOUNDRY_DATABASE_URL or DATABASE_URL is required.");
  }

  const pool = new Pool({ connectionString, max: options.verifyMirrorReplay ? 2 : 1 });
  let client;
  try {
    const hydrateRows = options.verifyMirrorReplay ? await loadRuntimeMirrorReplayReader(pool) : undefined;
    client = await pool.connect();
    const status = await withReadOnlyTransaction(client, async () => {
      const health = await readPostgresProjectionHealthStatus(client, options);
      if (hydrateRows && health.tablePresence.status === "ok") {
        const replay = await verifyDatasetKernelMirrorReplay(client, options, hydrateRows);
        if (replay.checkedReferences !== health.datasetKernel.mirrorReferences) {
          throw new Error("Mirror replay verification did not visit every current reference.");
        }
        health.datasetKernel.mirrorReplay = replay;
        const history = await verifyHistoricalMirrorReplay(client, options, hydrateRows);
        const total = replay.checkedReferences + health.datasetKernel.mirrorInlineEvents
          + history.checkedReferences + history.historicalInlineEvents;
        if (history.allMirrorEvents !== total) throw new Error("Mirror event coverage is incomplete.");
        health.datasetKernel.mirrorHistory = history;
        const issues = [];
        if (replay.unresolvedReferences > 0) issues.push("dataset_kernel_mirror_replay_unresolved");
        if (history.unresolvedReferences > 0) issues.push("dataset_kernel_mirror_history_unresolved");
        if (history.invalidInlineEvents > 0) issues.push("critical_dataset_kernel_mirror_invalid_inline_event");
        if (issues.length) {
          for (const summary of [health.datasetKernel, health.summary]) {
            summary.reasons.push(...issues);
            summary.status = statusFromReasons(summary.reasons);
          }
          health.status = health.summary.status;
        }
      }
      return health;
    }, options.verifyMirrorReplay);
    console.log(JSON.stringify({
      checkedAt: new Date().toISOString(),
      strict: options.strict,
      organizationId: options.organizationId,
      spaceId: options.spaceId,
      ...(options.namespace ? { namespace: options.namespace } : {}),
      ...status
    }, null, 2));
    if (options.strict && status.status !== "ok") {
      process.exitCode = 1;
    }
  } finally {
    client?.release();
    await pool.end();
  }
}

if (isMainModule()) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack ?? error.message : error);
    process.exitCode = 1;
  });
}
