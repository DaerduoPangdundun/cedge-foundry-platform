import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import {
  foundryPlatformMaintenanceDatabaseUrlRequirement,
  resolveFoundryPlatformMaintenanceDatabaseUrl
} from "./foundry_platform_db_connection.mjs";

const { Pool } = pg;

export const defaultRetentionProbeTimeoutMs = 2_000;
export const defaultExactRetentionProbeTimeoutMs = 30_000;

export const retentionWatchFamilies = [
  {
    id: "tool-results",
    table: "platform_tool_results",
    area: "core-audit",
    purpose: "full raw tool execution results retained for audit and manual inspection",
    timeColumn: "created_at",
    retentionDays: 90,
    warnRowEstimate: 250_000,
    criticalRowEstimate: 2_500_000,
    partitionRowEstimate: 1_000_000,
    recommendedAction: "archive exact raw result rows before pruning; retain compact tool_result.created events and agent run summaries",
    partitionStrategy: "range partition by created_at after sustained volume reaches one million retained results"
  },
  {
    id: "events-ledger",
    table: "platform_events",
    area: "core-ledger",
    purpose: "append-only platform event stream",
    timeColumn: "created_at",
    retentionDays: 90,
    warnRowEstimate: 1_000_000,
    criticalRowEstimate: 10_000_000,
    partitionRowEstimate: 5_000_000,
    recommendedAction: "archive or prune projected events by tenant, namespace, area, and created_at",
    partitionStrategy: "range partition by created_at with tenant/namespace predicates kept in local indexes"
  },
  {
    id: "transaction-ledger",
    table: "platform_transactions",
    area: "core-ledger",
    purpose: "append-only transaction and projection stream ledger",
    timeColumn: "created_at",
    retentionDays: 180,
    predicate: `exists (
      select 1
      from platform_transaction_archive_candidates candidate
      where candidate.transaction_seq = {target}.transaction_seq
        and candidate.created_at = {target}.created_at
    )`,
    warnRowEstimate: 1_000_000,
    criticalRowEstimate: 10_000_000,
    partitionRowEstimate: 5_000_000,
    recommendedAction: "archive only content-addressed Dataset Kernel transactions with complete replay receipts and a later per-dataset projection head; reclaim exact unreferenced payload blobs in the same authorized batch",
    partitionStrategy: "range partition by created_at; preserve stream ordered indexes per tenant and namespace"
  },
  {
    id: "auth-sessions",
    table: "platform_auth_sessions",
    area: "auth",
    purpose: "identity session history",
    timeColumn: "expires_at",
    retentionDays: 90,
    warnRowEstimate: 250_000,
    criticalRowEstimate: 2_500_000,
    partitionRowEstimate: 1_000_000,
    partitionChildPrefix: "platform_auth_sessions",
    recommendedAction: "retain active and recently expired sessions, then archive or prune old expired session rows",
    partitionStrategy: "range partition by expires_at so active-session indexes stay narrow while expired history can age out"
  },
  {
    id: "auth-events",
    table: "platform_auth_events",
    area: "auth",
    purpose: "identity audit event history",
    timeColumn: "created_at",
    retentionDays: 365,
    warnRowEstimate: 1_000_000,
    criticalRowEstimate: 10_000_000,
    partitionRowEstimate: 5_000_000,
    partitionChildPrefix: "platform_auth_events",
    recommendedAction: "archive security audit events before pruning old tenant event history",
    partitionStrategy: "range partition by created_at for high-volume identity audit tenants"
  },
  {
    id: "support-admin-contact-requests",
    table: "platform_admin_contact_requests",
    area: "support",
    purpose: "tenant-scoped administrator contact requests containing support PII",
    timeColumn: "expires_at",
    retentionDays: 0,
    predicate: "purged_at is null",
    warnRowEstimate: 25_000,
    criticalRowEstimate: 250_000,
    partitionRowEstimate: 1_000_000,
    recommendedAction: "archive expired support requests, then purge contact, account, network, and message PII",
    partitionStrategy: "keep the active support queue unpartitioned until sustained volume justifies range partitioning by expires_at"
  },
  {
    id: "project-file-transactions",
    table: "platform_project_resource_file_transactions",
    area: "project-files",
    purpose: "dataset-style project resource file transaction history",
    timeColumn: "committed_at",
    retentionDays: 180,
    predicate: "status = 'committed'",
    warnRowEstimate: 250_000,
    criticalRowEstimate: 2_500_000,
    partitionRowEstimate: 1_000_000,
    partitionChildPrefix: "platform_prf_tx",
    recommendedAction: "compact resources to metadata-only SNAPSHOT manifests, then prune older transaction history",
    partitionStrategy: "range partition committed history by committed_at after project/resource compaction is automated"
  },
  {
    id: "project-file-manifests",
    table: "platform_project_resource_file_manifests",
    area: "project-files",
    purpose: "metadata-only file manifests for project resource transactions",
    timeColumn: "transaction_committed_at",
    retentionDays: 180,
    warnRowEstimate: 1_000_000,
    criticalRowEstimate: 10_000_000,
    partitionRowEstimate: 5_000_000,
    partitionChildPrefix: "platform_prf_manifest",
    recommendedAction: "retain active-view rows and compacted snapshots; prune manifests superseded by compacted snapshots",
    partitionStrategy: "range partition by transaction_committed_at to colocate manifest history with transaction partitions"
  },
  {
    id: "data-connection-mirror-incomplete-generations",
    table: "platform_data_connection_mirror_generations",
    area: "data-connection",
    purpose: "expired incomplete immutable mirror generations and their cascade-owned rows and events",
    timeColumn: "expires_at",
    retentionDays: 0,
    predicate: `status in ('staging', 'sealed', 'aborted')`,
    warnRowEstimate: 10_000,
    criticalRowEstimate: 100_000,
    partitionRowEstimate: 1_000_000,
    recommendedAction: "delete expired incomplete generation manifests; rows and events are removed by foreign-key cascade",
    partitionStrategy: "keep transient manifests unpartitioned and enforce expiry continuously"
  },
  {
    id: "data-connection-mirror-retired-generations",
    table: "platform_data_connection_mirror_generations",
    area: "data-connection",
    purpose: "retired immutable mirror generations not referenced by an active head",
    timeColumn: "retired_at",
    retentionDays: 30,
    predicate: `status = 'retired' and not exists (
      select 1 from platform_data_connection_mirror_heads head
       where head.organization_id = {target}.organization_id
         and head.space_id = {target}.space_id
         and head.namespace = {target}.namespace
         and head.mirror_id = {target}.mirror_id
         and head.active_generation_id = {target}.generation_id
    )`,
    warnRowEstimate: 100_000,
    criticalRowEstimate: 1_000_000,
    partitionRowEstimate: 5_000_000,
    recommendedAction: "retire generation manifests only after archive proof; rows and events are removed by foreign-key cascade",
    partitionStrategy: "partition generation rows/events before retained retired generations exceed the configured threshold"
  },
  {
    id: "data-connection-dataset-kernel-superseded-primitives",
    table: "platform_dataset_kernel_primitives",
    area: "data-connection",
    purpose: "superseded Data Connection Dataset Kernel transactions and full-payload row-event proofs",
    timeColumn: "created_at",
    retentionDays: 30,
    predicate: `payload_source_provider = 'data_connection_mirror'
      and primitive_type in (
        'platform_storage_kernel.primitive.dataset_transaction',
        'platform_storage_kernel.primitive.row_event'
      )
      and exists (
        select 1
        from platform_dataset_kernel_primitives active_view
        where active_view.organization_id = {target}.organization_id
          and active_view.space_id = {target}.space_id
          and active_view.namespace = {target}.namespace
          and active_view.primitive_type = 'platform_storage_kernel.primitive.active_view'
          and active_view.payload_dataset_id = {target}.payload_dataset_id
      )
      and not exists (
        select 1
        from platform_dataset_kernel_primitives active_view
        where active_view.organization_id = {target}.organization_id
          and active_view.space_id = {target}.space_id
          and active_view.namespace = {target}.namespace
          and active_view.primitive_type = 'platform_storage_kernel.primitive.active_view'
          and active_view.payload_dataset_id = {target}.payload_dataset_id
          and active_view.payload_transaction_id = {target}.payload_transaction_id
      )`,
    warnRowEstimate: 1_000_000,
    criticalRowEstimate: 10_000_000,
    partitionRowEstimate: 5_000_000,
    recommendedAction: "archive superseded Dataset Kernel proofs after the current active-view transaction is governed and durable",
    partitionStrategy: "range partition superseded primitive history by created_at while retaining the active-view transaction proof"
  },
  {
    id: "marketplace-dataset-kernel-superseded-primitives",
    table: "platform_dataset_kernel_primitives",
    area: "marketplace",
    purpose: "superseded Marketplace Dataset Kernel transactions and full-payload row-event proofs",
    timeColumn: "created_at",
    retentionDays: 1,
    predicate: `payload_source_provider = 'marketplace_installation'
      and primitive_type in (
        'platform_storage_kernel.primitive.dataset_transaction',
        'platform_storage_kernel.primitive.row_event'
      )
      and exists (
        select 1
        from platform_dataset_kernel_primitives active_view
        where active_view.organization_id = {target}.organization_id
          and active_view.space_id = {target}.space_id
          and active_view.namespace = {target}.namespace
          and active_view.primitive_type = 'platform_storage_kernel.primitive.active_view'
          and active_view.payload_dataset_id = {target}.payload_dataset_id
      )
      and not exists (
        select 1
        from platform_dataset_kernel_primitives active_view
        where active_view.organization_id = {target}.organization_id
          and active_view.space_id = {target}.space_id
          and active_view.namespace = {target}.namespace
          and active_view.primitive_type = 'platform_storage_kernel.primitive.active_view'
          and active_view.payload_dataset_id = {target}.payload_dataset_id
          and active_view.payload_transaction_id = {target}.payload_transaction_id
      )`,
    warnRowEstimate: 1_000_000,
    criticalRowEstimate: 10_000_000,
    partitionRowEstimate: 1_000_000,
    recommendedAction: "archive superseded Marketplace projection proofs; durable installation business events remain in the audit event ledger",
    partitionStrategy: "keep only the current proof plus a short operational window; partition only if archival enforcement cannot hold the bound"
  },
  {
    id: "marketplace-dataset-kernel-superseded-lineage",
    table: "platform_dataset_kernel_primitives",
    area: "marketplace",
    purpose: "superseded Marketplace Dataset Kernel lineage contracts",
    timeColumn: "created_at",
    retentionDays: 1,
    predicate: `primitive_type = 'platform_storage_kernel.primitive.lineage_contract'
      and payload @? '$.upstream[*] ? (@.provider == "marketplace_installation")'
      and exists (
        select 1
        from platform_dataset_kernel_primitives active_view
        where active_view.organization_id = {target}.organization_id
          and active_view.space_id = {target}.space_id
          and active_view.namespace = {target}.namespace
          and active_view.primitive_type = 'platform_storage_kernel.primitive.active_view'
          and active_view.payload_dataset_id = 'marketplace-installations'
      )
      and not exists (
        select 1
        from platform_dataset_kernel_primitives active_view
        where active_view.organization_id = {target}.organization_id
          and active_view.space_id = {target}.space_id
          and active_view.namespace = {target}.namespace
          and active_view.primitive_type = 'platform_storage_kernel.primitive.active_view'
          and active_view.payload_dataset_id = 'marketplace-installations'
          and exists (
            select 1
            from jsonb_array_elements({target}.payload -> 'upstream') upstream
            where upstream ->> 'runId' = active_view.payload_transaction_id
          )
      )`,
    warnRowEstimate: 1_000_000,
    criticalRowEstimate: 10_000_000,
    partitionRowEstimate: 1_000_000,
    recommendedAction: "archive superseded Marketplace lineage while preserving the lineage contract referenced by the current active view",
    partitionStrategy: "keep Marketplace lineage inside the same short proof window as its transaction and row event"
  },
  {
    id: "data-connection-mirror-schema-snapshots",
    table: "platform_data_connection_mirror_schema_snapshots",
    area: "data-connection",
    purpose: "source schema fingerprints and drift evidence for governed mirrors",
    timeColumn: "recorded_at",
    retentionDays: 365,
    predicate: `exists (
      select 1
      from platform_data_connection_mirror_schema_snapshots newer
      where newer.organization_id = {target}.organization_id
        and newer.space_id = {target}.space_id
        and newer.namespace = {target}.namespace
        and newer.mirror_id = {target}.mirror_id
        and (newer.recorded_at, newer.snapshot_id) > ({target}.recorded_at, {target}.snapshot_id)
    )`,
    warnRowEstimate: 250_000,
    criticalRowEstimate: 2_500_000,
    partitionRowEstimate: 1_000_000,
    recommendedAction: "archive superseded schema fingerprints while always preserving the newest snapshot for each mirror",
    partitionStrategy: "range partition by recorded_at after sustained schema sampling reaches one million retained snapshots"
  },
  {
    id: "data-connection-mirror-schema-reviews",
    table: "platform_data_connection_mirror_schema_reviews",
    area: "data-connection",
    purpose: "completed schema-governance review decisions",
    timeColumn: "requested_at",
    retentionDays: 2_555,
    predicate: "status in ('approved', 'rejected', 'superseded')",
    warnRowEstimate: 250_000,
    criticalRowEstimate: 2_500_000,
    partitionRowEstimate: 1_000_000,
    recommendedAction: "archive terminal schema review evidence after the seven-year governance window; never age out pending reviews",
    partitionStrategy: "range partition terminal review history by requested_at while pending-review indexes remain narrow"
  },
  {
    id: "data-connection-writeback-terminal-proposals",
    table: "platform_data_connection_writeback_proposals",
    area: "data-connection",
    purpose: "terminal governed writeback proposal state after its audit ledger is durable",
    timeColumn: "updated_at",
    retentionDays: 2_555,
    predicate: "status in ('rejected', 'blocked', 'execution_recorded')",
    warnRowEstimate: 250_000,
    criticalRowEstimate: 2_500_000,
    partitionRowEstimate: 1_000_000,
    recommendedAction: "archive terminal writeback proposal payloads after the seven-year governance window; never age out ready, approved, or retryable failed proposals",
    partitionStrategy: "range partition terminal proposal history by updated_at if seven-year retained volume exceeds one million rows"
  },
  {
    id: "data-connection-source-mirror-resolved-alerts",
    table: "platform_data_connection_source_mirror_alerts",
    area: "data-connection",
    purpose: "resolved source mirror alert current-state rows after transition history is durable",
    timeColumn: "resolved_at",
    retentionDays: 365,
    predicate: "status = 'resolved' and resolved_at is not null",
    warnRowEstimate: 250_000,
    criticalRowEstimate: 2_500_000,
    partitionRowEstimate: 1_000_000,
    recommendedAction: "archive resolved source mirror alerts after one year while preserving every active alert",
    partitionStrategy: "keep active alerts unpartitioned and index the resolved_at retirement cursor with a partial predicate"
  },
  {
    id: "data-connection-source-mirror-alert-events",
    table: "platform_data_connection_source_mirror_alert_events",
    area: "data-connection",
    purpose: "source mirror alert transition history",
    timeColumn: "event_timestamp",
    retentionDays: 365,
    warnRowEstimate: 250_000,
    criticalRowEstimate: 2_500_000,
    partitionRowEstimate: 1_000_000,
    recommendedAction: "archive source mirror alert transitions before pruning aged operational history",
    partitionStrategy: "range partition by event_timestamp when alert transition history reaches sustained high volume"
  },
  {
    id: "data-connection-source-mirror-alert-notifications",
    table: "platform_data_connection_source_mirror_alert_notifications",
    area: "data-connection",
    purpose: "delivered source mirror alert notification evidence",
    timeColumn: "delivered_at",
    retentionDays: 365,
    warnRowEstimate: 250_000,
    criticalRowEstimate: 2_500_000,
    partitionRowEstimate: 1_000_000,
    recommendedAction: "archive delivered notification evidence before pruning aged per-user history",
    partitionStrategy: "range partition by delivered_at when notification history reaches sustained high volume"
  },
  {
    id: "data-connection-stream-resolved-alerts",
    table: "platform_data_connection_stream_alerts",
    area: "data-connection",
    purpose: "resolved connector stream alert current-state rows after transition history is durable",
    timeColumn: "resolved_at",
    retentionDays: 365,
    predicate: "status = 'resolved' and resolved_at is not null",
    warnRowEstimate: 250_000,
    criticalRowEstimate: 2_500_000,
    partitionRowEstimate: 1_000_000,
    recommendedAction: "archive resolved stream alerts after one year while preserving every active alert",
    partitionStrategy: "keep active alerts unpartitioned and index the resolved_at retirement cursor with a partial predicate"
  },
  {
    id: "data-connection-stream-records",
    table: "platform_data_connection_stream_records",
    area: "data-connection",
    purpose: "cold-tier connector stream records retained after governed archival",
    timeColumn: "received_at",
    retentionDays: 365,
    predicate: "storage_tier = 'cold' and archived_at is not null",
    warnRowEstimate: 1_000_000,
    criticalRowEstimate: 10_000_000,
    partitionRowEstimate: 5_000_000,
    recommendedAction: "archive only already-cold stream records; retain all hot records until the stream lifecycle explicitly moves them to cold storage",
    partitionStrategy: "range partition by received_at with hot and cold tier predicates kept in local indexes"
  },
  {
    id: "data-connection-stream-alert-events",
    table: "platform_data_connection_stream_alert_events",
    area: "data-connection",
    purpose: "connector stream alert transition history",
    timeColumn: "event_timestamp",
    retentionDays: 365,
    warnRowEstimate: 250_000,
    criticalRowEstimate: 2_500_000,
    partitionRowEstimate: 1_000_000,
    recommendedAction: "archive stream alert transitions before pruning aged operational history",
    partitionStrategy: "range partition by event_timestamp when stream alert history reaches sustained high volume"
  },
  {
    id: "data-connection-stream-alert-notifications",
    table: "platform_data_connection_stream_alert_notifications",
    area: "data-connection",
    purpose: "delivered connector stream alert notification evidence",
    timeColumn: "delivered_at",
    retentionDays: 365,
    warnRowEstimate: 250_000,
    criticalRowEstimate: 2_500_000,
    partitionRowEstimate: 1_000_000,
    recommendedAction: "archive delivered stream notifications before pruning aged per-user history",
    partitionStrategy: "range partition by delivered_at when stream notification history reaches sustained high volume"
  },
  {
    id: "data-connection-stale-source-accesses",
    table: "platform_data_connection_source_accesses",
    area: "data-connection",
    purpose: "per-user recently viewed source state that no longer contributes to current navigation",
    timeColumn: "last_viewed_at",
    retentionDays: 365,
    warnRowEstimate: 250_000,
    criticalRowEstimate: 2_500_000,
    partitionRowEstimate: 1_000_000,
    recommendedAction: "archive and remove source-access recency rows not viewed for one year; authorization and audit evidence remain in their governed ledgers",
    partitionStrategy: "keep the mutable recent-access table unpartitioned and retire stale rows through a tenant/time cursor index"
  },
  {
    id: "agent-terminal-jobs",
    table: "platform_agent_job_terminal_history",
    area: "agents",
    purpose: "terminal agent job history",
    timeColumn: "terminal_at",
    retentionDays: 30,
    warnRowEstimate: 250_000,
    criticalRowEstimate: 2_500_000,
    partitionRowEstimate: 1_000_000,
    partitionChildPrefix: "platform_agent_job_term",
    recommendedAction: "keep active queue rows, archive terminal job payloads, and retain compact run summaries",
    partitionStrategy: "partition terminal history separately from queued/running job indexes"
  },
  {
    id: "agent-terminal-dynamic-nodes",
    table: "platform_agent_runtime_dynamic_node_terminal_history",
    area: "agents",
    purpose: "terminal dynamic-node evidence rows",
    timeColumn: "terminal_at",
    retentionDays: 30,
    warnRowEstimate: 250_000,
    criticalRowEstimate: 2_500_000,
    partitionRowEstimate: 1_000_000,
    partitionChildPrefix: "platform_agent_node_term",
    recommendedAction: "retain active dynamic-node queue rows and archive terminal evidence after run summaries are durable",
    partitionStrategy: "separate active queue indexes from terminal evidence partitions"
  },
  {
    id: "execution-attempts",
    table: "platform_execution_attempts",
    area: "execution-kernel",
    purpose: "shared inline execution attempt history; content-addressed attempts remain compact references",
    timeColumn: "started_at",
    retentionDays: 180,
    predicate: "{target}.finished_at is not null and {target}.body is not null",
    warnRowEstimate: 250_000,
    criticalRowEstimate: 2_500_000,
    partitionRowEstimate: 1_000_000,
    partitionChildPrefix: "platform_execution_attempts",
    recommendedAction: "retain active attempts; archive legacy inline terminal evidence after projections are durable; govern content-addressed payload blobs separately",
    partitionStrategy: "range partition by started_at for all registered execution kinds"
  },
  {
    id: "marketplace-installations",
    table: "platform_marketplace_installations",
    area: "marketplace",
    purpose: "terminal Marketplace installation history outside the current active installation set",
    timeColumn: "installed_at",
    retentionDays: 730,
    predicate: `status in ('failed', 'uninstalled', 'superseded')
      and not exists (
        select 1
        from platform_marketplace_installations active_installation
        where active_installation.organization_id = {target}.organization_id
          and active_installation.space_id = {target}.space_id
          and active_installation.namespace = {target}.namespace
          and active_installation.status in ('installing', 'installed', 'uninstalling')
          and (
            active_installation.payload #>> '{transition,sourceInstallationId}' = {target}.installation_id
            or active_installation.payload #>> '{supersededByInstallationId}' = {target}.installation_id
          )
      )`,
    warnRowEstimate: 250_000,
    criticalRowEstimate: 2_500_000,
    partitionRowEstimate: 1_000_000,
    recommendedAction: "archive terminal Marketplace installation rows older than two years after confirming no active transition references them, then prune them in bounded batches",
    partitionStrategy: "keep the current installation ledger indexed by status and installed_at; introduce time partitioning only after sustained terminal-history volume justifies it"
  },
  {
    id: "resource-kernel-terminal-versions",
    table: "platform_resource_versions",
    area: "resource-kernel",
    purpose: "historical Resource Kernel versions for archived project resources outside the current head",
    timeColumn: "changed_at",
    retentionDays: 730,
    predicate: `kind_id = 'platform.project-resource'
      and exists (
        select 1
        from platform_resources current_resource
        where current_resource.organization_id = {target}.organization_id
          and current_resource.space_id = {target}.space_id
          and current_resource.namespace = {target}.namespace
          and current_resource.resource_id = {target}.resource_id
          and current_resource.kind_id = {target}.kind_id
          and current_resource.status in ('archived', 'deleted')
          and current_resource.revision > {target}.revision
      )`,
    warnRowEstimate: 250_000,
    criticalRowEstimate: 2_500_000,
    partitionRowEstimate: 1_000_000,
    recommendedAction: "archive old non-head versions only after the project resource is terminal and the exact row manifest is reviewed; keep active-resource history on a dedicated compaction path",
    partitionStrategy: "keep the immutable version index tenant/kind/time ordered; introduce time partitioning only after measured version-history volume justifies it"
  },
  {
    id: "workflow-lineage-relationships",
    table: "platform_workflow_lineage_relationship_tombstones",
    area: "workflow-lineage",
    purpose: "workflow lineage deleted relationship tombstone history",
    timeColumn: "tombstoned_at",
    retentionDays: 365,
    warnRowEstimate: 1_000_000,
    criticalRowEstimate: 10_000_000,
    partitionRowEstimate: 5_000_000,
    partitionChildPrefix: "platform_wlr_tombstones",
    recommendedAction: "materialize lineage snapshots and prune deleted relationship tombstones after snapshot durability",
    partitionStrategy: "range partition deleted/tombstone history separately from active lineage projections"
  },
  {
    id: "workflow-lineage-removed-edges",
    table: "platform_workflow_lineage_removed_edge_tombstones",
    area: "workflow-lineage",
    purpose: "workflow lineage inactive removed-edge tombstone history",
    timeColumn: "tombstoned_at",
    retentionDays: 365,
    warnRowEstimate: 1_000_000,
    criticalRowEstimate: 10_000_000,
    partitionRowEstimate: 5_000_000,
    partitionChildPrefix: "platform_wlre_tombstones",
    recommendedAction: "materialize lineage snapshots and prune inactive removed-edge tombstones after snapshot durability",
    partitionStrategy: "range partition inactive/tombstone history separately from active removed-edge projections"
  }
];

function printHelp() {
  console.log([
    "Foundry PostgreSQL retention status check",
    "",
    "Usage:",
    "  npm run db:retention:status",
    "  npm run db:retention:status -- --strict",
    "  npm run db:retention:status -- --exact",
    "  npm run db:retention:status:help",
    "  npm run db:retention:status:test",
    "",
    "Behavior:",
    "  Runs read-only retention-window and partition-pressure diagnostics for high-growth history tables.",
    "  Uses pg_stat_user_tables row estimates by default and bounded stale-row existence probes.",
    "  With --exact, counts stale rows for each watched retention family.",
    "  FOUNDRY_DB_RETENTION_PROBE_TIMEOUT_MS bounds each family probe (default 2000ms; 30000ms with --exact).",
    "  Reports recommended archive, compaction, pruning, or partitioning actions. Does not modify data.",
    "  Without --strict, attention findings are reported as JSON but do not fail the command.",
    "",
    "Exit codes:",
    "  0  Diagnostics completed. With --strict, retention status is ok.",
    "  1  With --strict, one or more retention diagnostics need attention.",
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

function positiveIntegerValue(value, fallback) {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function booleanValue(value) {
  return value === true || value === "t" || value === "true" || value === 1 || value === "1";
}

function nullableIso(value) {
  if (!value) return undefined;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function quoteIdentifier(value) {
  if (!/^[a-z_][a-z0-9_]*$/i.test(value)) {
    throw new Error(`Unsafe SQL identifier in retention diagnostics: ${value}`);
  }
  return `"${value.replaceAll("\"", "\"\"")}"`;
}

function retentionCutoff(now, retentionDays) {
  return new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000);
}

function predicateSql(definition, targetAlias = "target") {
  return definition.predicate
    ? `(${definition.predicate.replaceAll("{target}", targetAlias)})`
    : "true";
}

export function retentionFamilyProbeSql(definition, exact = false) {
  const table = quoteIdentifier(definition.table);
  const timeColumn = quoteIdentifier(definition.timeColumn);
  const predicate = predicateSql(definition, "target");
  if (!exact) {
    return `select null::timestamptz as oldest_at,
                   null::timestamptz as newest_at,
                   exists (
                     select 1
                     from ${table} target
                     where ${predicate}
                       and target.${timeColumn} < $1::timestamptz
                     limit 1
                   ) as stale_exists,
                   null::bigint as stale_rows`;
  }
  return `select min(target.${timeColumn}) filter (where ${predicate}) as oldest_at,
                 max(target.${timeColumn}) filter (where ${predicate}) as newest_at,
                 exists (
                   select 1
                   from ${table} target
                   where ${predicate}
                     and target.${timeColumn} < $1::timestamptz
                   limit 1
                 ) as stale_exists,
                 ${exact ? `count(*) filter (where ${predicate} and target.${timeColumn} < $1::timestamptz)::bigint` : "null::bigint"} as stale_rows
          from ${table} target`;
}

export function normalizeRetentionFamilyRow(
  definition,
  tableRow = {},
  probeRow = {},
  options = {}
) {
  const now = options.now instanceof Date ? options.now : new Date(options.now ?? Date.now());
  const exact = Boolean(options.exact);
  const present = tableRow.present !== false && Boolean(tableRow.table_name ?? definition.table);
  const rowEstimate = Math.max(0, Math.round(numberValue(tableRow.row_estimate ?? tableRow.live_tuples)));
  const probeTimedOut = booleanValue(probeRow.probe_timed_out);
  const staleExists = !probeTimedOut && booleanValue(probeRow.stale_exists);
  const staleRows = probeRow.stale_rows === null || probeRow.stale_rows === undefined
    ? undefined
    : numberValue(probeRow.stale_rows);
  const partitionRecommended = present && rowEstimate >= definition.partitionRowEstimate;
  const reasons = [];

  if (!present) {
    reasons.push("missing_table");
  } else {
    if (probeTimedOut) {
      reasons.push("retention_probe_timed_out");
    }
    if (rowEstimate >= definition.criticalRowEstimate) {
      reasons.push("critical_row_estimate");
    } else if (rowEstimate >= definition.warnRowEstimate) {
      reasons.push("high_row_estimate");
    }
    if (partitionRecommended) {
      reasons.push("partition_recommended");
    }
    if (staleRows !== undefined ? staleRows > 0 : staleExists) {
      reasons.push("retention_window_exceeded");
    }
  }

  let status = "ok";
  if (!present || rowEstimate >= definition.criticalRowEstimate) {
    status = "critical";
  } else if (reasons.length) {
    status = "attention";
  }

  return {
    id: definition.id,
    table: definition.table,
    area: definition.area,
    purpose: definition.purpose,
    timeColumn: definition.timeColumn,
    predicate: definition.predicate,
    present,
    status,
    reasons,
    retentionDays: definition.retentionDays,
    cutoffAt: retentionCutoff(now, definition.retentionDays).toISOString(),
    rowEstimate,
    warnRowEstimate: definition.warnRowEstimate,
    criticalRowEstimate: definition.criticalRowEstimate,
    partitionRowEstimate: definition.partitionRowEstimate,
    partitionRecommended,
    staleExists,
    probeStatus: probeTimedOut ? "timed_out" : "ok",
    ...(exact ? { staleRows: staleRows ?? 0 } : {}),
    oldestAt: nullableIso(probeRow.oldest_at),
    newestAt: nullableIso(probeRow.newest_at),
    recommendedAction: definition.recommendedAction,
    partitionStrategy: definition.partitionStrategy
  };
}

export function summarizeRetentionFamilies(families) {
  const presentFamilies = families.filter((family) => family.present);
  const missingFamilies = families.filter((family) => !family.present);
  const attentionFamilies = families.filter((family) => family.status === "attention");
  const criticalFamilies = families.filter((family) => family.status === "critical");
  const staleFamilies = families.filter((family) => family.reasons.includes("retention_window_exceeded"));
  const timedOutFamilies = families.filter((family) => family.probeStatus === "timed_out");
  const partitionFamilies = families.filter((family) => family.partitionRecommended);
  return {
    status: criticalFamilies.length ? "critical" : attentionFamilies.length ? "attention" : "ok",
    watchedFamilies: families.length,
    presentFamilies: presentFamilies.length,
    missingFamilies: missingFamilies.length,
    attentionFamilies: attentionFamilies.length,
    criticalFamilies: criticalFamilies.length,
    staleFamilies: staleFamilies.length,
    timedOutFamilies: timedOutFamilies.length,
    partitionRecommendedFamilies: partitionFamilies.length,
    rowEstimate: families.reduce((sum, family) => sum + family.rowEstimate, 0),
    staleRows: families.reduce((sum, family) => sum + (family.staleRows ?? 0), 0)
  };
}

async function loadRetentionTableRows(client) {
  const result = await client.query(
    `with watched(table_name) as (
       select unnest($1::text[])
     )
     select watched.table_name,
            cls.oid is not null as present,
            case when partitioned.partrelid is not null
              then coalesce(children.child_row_estimate, 0)::bigint
              else greatest(coalesce(stats.n_live_tup, 0)::numeric, greatest(coalesce(cls.reltuples, 0), 0))::bigint
            end as row_estimate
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
       select coalesce(sum(
                greatest(
                  coalesce(child_stats.n_live_tup, 0)::numeric,
                  greatest(coalesce(child.reltuples, 0), 0)
                )
              ), 0)::bigint as child_row_estimate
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
  return result.rows;
}

async function loadRetentionProbeRow(client, definition, cutoffAt, exact, probeTimeoutMs) {
  await client.query("savepoint retention_family_probe");
  try {
    await client.query("select set_config('statement_timeout', $1, true)", [`${probeTimeoutMs}ms`]);
    const result = await client.query(retentionFamilyProbeSql(definition, exact), [cutoffAt.toISOString()]);
    await client.query("release savepoint retention_family_probe");
    return result.rows[0] ?? {};
  } catch (error) {
    await client.query("rollback to savepoint retention_family_probe");
    await client.query("release savepoint retention_family_probe");
    if (error && typeof error === "object" && error.code === "57014") {
      return { probe_timed_out: true };
    }
    throw error;
  }
}

export async function readPostgresRetentionStatus(client, options = {}) {
  if (options.manageTransaction) {
    await client.query("begin transaction read only");
    try {
      const retention = await readPostgresRetentionStatus(client, {
        ...options,
        manageTransaction: false
      });
      await client.query("commit");
      return retention;
    } catch (error) {
      try {
        await client.query("rollback");
      } catch {
        // Preserve the original retention diagnostic error.
      }
      throw error;
    }
  }

  const now = options.now instanceof Date ? options.now : new Date(options.now ?? Date.now());
  const exact = Boolean(options.exact);
  const probeTimeoutMs = positiveIntegerValue(
    options.probeTimeoutMs,
    exact ? defaultExactRetentionProbeTimeoutMs : defaultRetentionProbeTimeoutMs
  );
  const tableRows = await loadRetentionTableRows(client);
  const rowsByTable = new Map(tableRows.map((row) => [row.table_name, row]));
  const families = [];

  for (const definition of retentionWatchFamilies) {
    const tableRow = rowsByTable.get(definition.table) ?? { table_name: definition.table, present: false };
    const present = tableRow.present !== false && Boolean(tableRow.table_name);
    const probeRow = present
      ? await loadRetentionProbeRow(
        client,
        definition,
        retentionCutoff(now, definition.retentionDays),
        exact,
        probeTimeoutMs
      )
      : {};
    families.push(normalizeRetentionFamilyRow(definition, tableRow, probeRow, { now, exact }));
  }

  const summary = summarizeRetentionFamilies(families);
  return {
    status: summary.status,
    probeTimeoutMs,
    summary,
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
  const strict = args.includes("--strict");
  const exact = args.includes("--exact");
  const probeTimeoutMs = positiveIntegerValue(
    process.env.FOUNDRY_DB_RETENTION_PROBE_TIMEOUT_MS,
    exact ? defaultExactRetentionProbeTimeoutMs : defaultRetentionProbeTimeoutMs
  );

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
    const retention = await readPostgresRetentionStatus(client, { exact, probeTimeoutMs });
    console.log(JSON.stringify({
      checkedAt: new Date().toISOString(),
      schema: "current_schema()",
      strict,
      exact,
      ...retention
    }, null, 2));
    if (strict && retention.status !== "ok") {
      process.exitCode = 1;
    }
    await client.query("commit");
    transactionStarted = false;
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("rollback");
      } catch {
        // Preserve the original diagnostic error.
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
