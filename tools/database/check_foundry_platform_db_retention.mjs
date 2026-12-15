import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";
import {
  projectFileManifestRetentionId,
  projectFileSharedContentArchiveAvailable
} from "./foundry_platform_db_retention_project_files.mjs";
import { mirrorJournalProofMatchSql } from "./foundry_platform_db_retention_mirror.mjs";
import {
  agentSessionDetailEventSql,
  agentSessionDetailRetentionId,
  agentUnusedSessionDetailPredicate
} from "./foundry_platform_db_retention_agent_sessions.mjs";
import {
  mcpExpiredResultBindingPredicate, mcpResultBindingRetentionId, resolveMcpResultBindingRetentionDefinition
} from "./foundry_platform_db_retention_mcp_result_bindings.mjs";
import { discoverableCadHistoryResult, toolResultHasMcpBinding, toolResultHasReference, transientMcpToolResult } from "./foundry_platform_db_retention_tool_results.mjs";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import {
  dataConnectionRetentionDaysForFamily,
  dataConnectionRetentionScopeSql
} from "../storage/data_connection_retention_policy.mjs";
import {
  foundryPlatformMaintenanceDatabaseUrlRequirement,
  resolveFoundryPlatformMaintenanceDatabaseUrl
} from "./foundry_platform_db_connection.mjs";

const { Pool } = pg;

export const defaultRetentionProbeTimeoutMs = 2_000;
export const defaultExactRetentionProbeTimeoutMs = 30_000;
const projectionScopeMigration = "40_base_database_storage_and_queries_public_v1.sql";
const agentRunToolResultReferenceMigration = "100_agent_run_tool_result_references_public_v1.sql";
const mirrorPrimitiveRetentionId = "data-connection-dataset-kernel-superseded-primitives";
const transientMcpRetentionPredicate = `not ${toolResultHasReference} and not ${toolResultHasMcpBinding} and ${transientMcpToolResult} is true`;
const decodedPayloadProbes = new Set([
  "tool-results", "transient-mcp-tool-results", mirrorPrimitiveRetentionId,
  "marketplace-dataset-kernel-superseded-lineage"
]);

const mirrorGenerationHasNoActiveProof = `not exists (
  select 1 from platform_dataset_kernel_primitives view_proof
  where (view_proof.organization_id, view_proof.space_id, view_proof.namespace) =
        ({target}.organization_id, {target}.space_id, {target}.namespace)
    and view_proof.primitive_type = 'platform_storage_kernel.primitive.active_view'
    and view_proof.payload_dataset_id = {target}.target_dataset_id
    and view_proof.payload_transaction_id = {target}.run_id
) and not exists (
  select 1 from platform_dataset_kernel_projection_heads projection_head
  where (projection_head.organization_id, projection_head.space_id, projection_head.namespace,
         projection_head.dataset_id, projection_head.dataset_transaction_id) =
        ({target}.organization_id, {target}.space_id, {target}.namespace,
         {target}.target_dataset_id, {target}.run_id)
)`;

// A retained Dataset Kernel proof can address a journal in another namespace
// or an earlier run. Release that proof before archiving its journal generation.
// Drive a point lookup in the journal for each relevant proof instead of
// rescanning the generation's events for every proof.
const mirrorGenerationHasNoJournalReferences = `not exists (
  select 1 from platform_dataset_kernel_primitives proof
  where (proof.organization_id, proof.space_id,
         coalesce(proof.payload #>> '{dataConnectionRowEventReference,namespace}', proof.namespace),
         proof.payload #>> '{source,mirrorId}') =
        ({target}.organization_id, {target}.space_id, {target}.namespace, {target}.mirror_id)
    and proof.primitive_type = 'platform_storage_kernel.primitive.row_event'
    and proof.payload_source_provider = 'data_connection_mirror'
    and exists (
      select 1 from platform_data_connection_mirror_generation_events source_event
      where (source_event.organization_id, source_event.space_id, source_event.namespace,
             source_event.mirror_id, source_event.generation_id, source_event.event_id) =
            ({target}.organization_id, {target}.space_id, {target}.namespace, {target}.mirror_id,
             {target}.generation_id, proof.payload #>> '{dataConnectionRowEventReference,eventId}')
        and ${mirrorJournalProofMatchSql}
      offset 0
    )
)`;

// Legacy imports can replay a compact proof from an immutable imported row and its original sync snapshot.
const mirrorGenerationHasNoImportedRowReferences = `({target}.generation_id not like 'legacy-import:%' or not exists (
  select 1 from platform_data_connection_mirror_generation_rows imported
  join platform_dataset_kernel_primitives proof
    on (proof.organization_id, proof.space_id,
        coalesce(proof.payload #>> '{dataConnectionRowEventReference,namespace}', proof.namespace),
        proof.payload #>> '{source,mirrorId}', proof.payload #>> '{dataConnectionRowEventReference,eventId}') =
       (imported.organization_id, imported.space_id, imported.namespace, imported.mirror_id, imported.latest_event_id)
   and proof.primitive_type = 'platform_storage_kernel.primitive.row_event'
   and proof.payload_source_provider = 'data_connection_mirror'
   and proof.payload #>> '{dataConnectionRowEventReference,kind}' = 'platform_dataset_kernel_data_connection_row_event_reference'
  where (imported.organization_id, imported.space_id, imported.namespace, imported.mirror_id, imported.generation_id) =
        ({target}.organization_id, {target}.space_id, {target}.namespace, {target}.mirror_id, {target}.generation_id)
))`;

// The default file branch maintained by the native writer is "master".
const projectFileDefaultBranch = "master";

function projectFileResourceMatches(alias) {
  return `(${alias}.organization_id, ${alias}.space_id, ${alias}.namespace,
          ${alias}.project_id, ${alias}.resource_id) =
         ({target}.organization_id, {target}.space_id, {target}.namespace,
          {target}.project_id, {target}.resource_id)`;
}

function projectFileReplayBoundary(committedAt, transactionId) {
  return `select reset.committed_at, reset.transaction_id, reset.transaction_type, reset.file_count
    from platform_project_resource_file_transactions reset
    where ${projectFileResourceMatches("reset")}
      and reset.status = 'committed'
      and reset.transaction_type in ('SNAPSHOT', 'DELETE')
      and (reset.committed_at, reset.transaction_id) <= (${committedAt}, ${transactionId})
    order by reset.committed_at desc, reset.transaction_id desc
    limit 1`;
}

const projectFileReplayBoundaryIsIncomplete = `boundary.transaction_id is null
  or (boundary.transaction_type = 'DELETE' and boundary.file_count <> 0)
  or boundary.file_count <> (
    select count(*) from platform_project_resource_file_manifests reset_manifest
    where ${projectFileResourceMatches("reset_manifest")}
      and reset_manifest.transaction_id = boundary.transaction_id
      and reset_manifest.transaction_committed_at = boundary.committed_at
  )`;

function projectFileHistoryIsSuperseded(timeColumn) {
  const candidate = `({target}.${timeColumn}, {target}.transaction_id)`;
  return `exists (
    select 1 from platform_project_resource_file_branches current_branch
    where ${projectFileResourceMatches("current_branch")}
      and current_branch.branch_name = '${projectFileDefaultBranch}'
      and current_branch.transaction_id is not null
      and current_branch.transaction_committed_at is not null
  ) and not exists (
    select 1 from platform_project_resource_file_branches branch
    left join platform_project_resource_file_transactions head
      on ${projectFileResourceMatches("head")}
      and head.transaction_id = branch.transaction_id
      and head.committed_at = branch.transaction_committed_at
      and head.status = 'committed'
    left join lateral (
      ${projectFileReplayBoundary("branch.transaction_committed_at", "branch.transaction_id")}
    ) boundary on true
    where ${projectFileResourceMatches("branch")}
      and (branch.transaction_id is not null or branch.transaction_committed_at is not null)
      and (
        head.transaction_id is null or ${projectFileReplayBoundaryIsIncomplete}
        or (
          (branch.branch_name = '${projectFileDefaultBranch}' or ${candidate} <= (branch.transaction_committed_at, branch.transaction_id))
          and ${candidate} >= (boundary.committed_at, boundary.transaction_id)
        )
      )
  )`;
}

// A retired transaction can be pruned before its manifests. Its exact writer
// receipt still identifies the committed transaction for the later batch.
const projectFileManifestHasCommittedTransaction = `coalesce((
  select manifest_transaction.status = 'committed'
  from platform_project_resource_file_transactions manifest_transaction
  where ${projectFileResourceMatches("manifest_transaction")}
    and manifest_transaction.transaction_id = {target}.transaction_id
    and manifest_transaction.committed_at = {target}.transaction_committed_at
), exists (
  select 1 from platform_project_resource_file_transaction_refs transaction_ref
  where ${projectFileResourceMatches("transaction_ref")}
    and transaction_ref.transaction_id = {target}.transaction_id
    and transaction_ref.transaction_committed_at = {target}.transaction_committed_at
))`;

function jsonbArrayOrEmpty(value) {
  return `case when jsonb_typeof(${value}) = 'array' then ${value} else '[]'::jsonb end`;
}

function jsonbNonblankText(value) {
  return `jsonb_typeof(${value}) = 'string' and nullif(btrim(${value} #>> '{}'), '') is not null`;
}

function projectFileHistoryHasNoPublicationPin(timeColumn) {
  const metadata = "(application.body -> 'metadata')";
  const current = `${metadata} -> 'freeApplicationPublication'`;
  const history = `${metadata} -> 'freeApplicationPublicationHistory'`;
  const candidate = `({target}.${timeColumn}, {target}.transaction_id)`;
  // The canonical head stores the current binding and live history receipts. Archived resources can be restored.
  // An unresolved receipt protects the resource because the missing endpoint cannot bound its replay window.
  return `not exists (
    select 1 from platform_resources application
    where (application.organization_id, application.space_id, application.namespace, application.project_id) =
          ({target}.organization_id, {target}.space_id, {target}.namespace, {target}.project_id)
      and application.resource_id = 'project-resource/' || {target}.project_id || '/' || {target}.resource_id
      and application.kind_id = 'platform.project-resource'
      and application.status <> 'deleted'
      and application.body ->> 'resourceType' = 'runtime-free-application'
      and (
        coalesce(jsonb_typeof(${metadata}), 'null') not in ('object', 'null')
        or coalesce(jsonb_typeof(${history}), 'null') not in ('array', 'null')
        or exists (
          select 1
          from (
            select ${current} as receipt where jsonb_typeof(${current}) <> 'null'
            union all
            select receipt from jsonb_array_elements(${jsonbArrayOrEmpty(history)}) history(receipt)
          ) publication
          cross join lateral (values
            (publication.receipt -> 'sourceTransactionId', false),
            (publication.receipt #> '{artifact,transactionId}', true)
          ) pin(transaction_id_json, is_artifact)
          left join platform_project_resource_file_transaction_refs pin_receipt
            on ${projectFileResourceMatches("pin_receipt")}
            and pin_receipt.transaction_id = pin.transaction_id_json #>> '{}'
          left join lateral (
            select min(tx.committed_at) as committed_at
            from platform_project_resource_file_transactions tx
            where ${projectFileResourceMatches("tx")}
              and tx.transaction_id = pin_receipt.transaction_id and tx.status = 'committed'
            having count(*) = 1
          ) pin_head on true
          left join lateral (
            ${projectFileReplayBoundary("pin_head.committed_at", "pin_receipt.transaction_id")}
          ) boundary on true
          where (${jsonbNonblankText("pin.transaction_id_json")}) is not true
            or pin_head.committed_at is null
            or pin_head.committed_at is distinct from pin_receipt.transaction_committed_at
            or ${projectFileReplayBoundaryIsIncomplete}
            or ${candidate} between (boundary.committed_at, boundary.transaction_id)
                                  and (pin_head.committed_at, pin_receipt.transaction_id)
            or (pin.is_artifact and not exists (
              select 1 from platform_project_resource_file_manifests artifact
              where ${projectFileResourceMatches("artifact")}
                and artifact.transaction_id = pin_receipt.transaction_id
                and artifact.transaction_committed_at = pin_head.committed_at
                and ${jsonbNonblankText("(publication.receipt #> '{artifact,fileId}')")}
                and jsonb_typeof(publication.receipt #> '{artifact,sha256}') = 'string'
                and publication.receipt #>> '{artifact,sha256}' ~ '^[a-f0-9]{64}$'
                and artifact.file_id = publication.receipt #>> '{artifact,fileId}'
                and artifact.sha256 = publication.receipt #>> '{artifact,sha256}'
            ))
            or exists (
              select 1 from platform_project_resource_file_transaction_refs window_receipt
              where ${projectFileResourceMatches("window_receipt")}
                and (window_receipt.transaction_committed_at, window_receipt.transaction_id)
                    between (boundary.committed_at, boundary.transaction_id)
                        and (pin_head.committed_at, pin_receipt.transaction_id)
                and not exists (
                  select 1 from platform_project_resource_file_transactions window_tx
                  where ${projectFileResourceMatches("window_tx")}
                    and window_tx.transaction_id = window_receipt.transaction_id
                    and window_tx.committed_at = window_receipt.transaction_committed_at
                    and window_tx.status = 'committed'
                )
            )
        )
      )
  )`;
}

// Keep shared file references protected on paths that cannot archive their bytes.
// The JSON probe also works against a schema that predates shared content.
function projectFileManifestHasSharedContent(alias) {
  return `case when ${alias}.storage_kind = 'postgres-bytea'
    and not ${alias}.blob_metadata ? 'inlineContentBase64'
    then to_jsonb(${alias}) ->> 'shared_content_sha256' is not null else false end`;
}

const projectFileManifestHasNoSharedContent = `not (${projectFileManifestHasSharedContent("{target}")})`;
const projectFileManifestRetentionPredicate = `${projectFileManifestHasCommittedTransaction}
  and ${projectFileHistoryIsSuperseded("transaction_committed_at")}
  and ${projectFileHistoryHasNoPublicationPin("transaction_committed_at")}`;
const metadataManifestPredicate = `${projectFileManifestRetentionPredicate} and ${projectFileManifestHasNoSharedContent}`;

export function projectFileManifestArchiveDefinition(definition) {
  return definition.id === projectFileManifestRetentionId
    ? { ...definition, predicate: projectFileManifestRetentionPredicate }
    : definition;
}

const projectFileTransactionHasNoSharedContent = `not exists (
  select 1 from platform_project_resource_file_manifests shared_manifest
  where ${projectFileResourceMatches("shared_manifest")}
    and shared_manifest.transaction_id = {target}.transaction_id
    and shared_manifest.transaction_committed_at = {target}.committed_at
    and ${projectFileManifestHasSharedContent("shared_manifest")}
)`;

function datasetKernelDatasetRefIsKnown(dataset) {
  const optionalScope = ["projectId", "resourceId", "resourceType", "objectTypeId"]
    .map((field) => `coalesce(jsonb_typeof(${dataset} -> '${field}'), 'null') in ('string', 'null')`)
    .join("\n      and ");
  return `jsonb_typeof(${dataset}) = 'object'
      and ${jsonbNonblankText(`${dataset} -> 'datasetId'`)}
      and ${optionalScope}`;
}

function marketplaceDatasetRefIsKnown(dataset) {
  return `${datasetKernelDatasetRefIsKnown(dataset)}
      and (${dataset} ->> 'datasetId' <> 'marketplace-installations'
        or ${dataset} ->> 'resourceType' = 'marketplace_installation')`;
}

const mirrorProofDataset = "({target}.payload -> 'dataset')";
const mirrorProofEventId = "({target}.payload #> '{dataConnectionRowEventReference,eventId}')";
const mirrorProofSource = "({target}.payload #> '{source,mirrorId}')";
const mirrorProofHasDurableSuccessor = `
  ${jsonbNonblankText(mirrorProofSource)}
  and exists (
    select 1 from platform_dataset_kernel_projection_heads successor
    join platform_dataset_kernel_primitives active_view
      on (active_view.organization_id, active_view.space_id, active_view.namespace,
          active_view.payload_dataset_id, active_view.payload_transaction_id) =
         (successor.organization_id, successor.space_id, successor.namespace,
          successor.dataset_id, successor.dataset_transaction_id)
     and active_view.primitive_type = 'platform_storage_kernel.primitive.active_view'
     and ${datasetKernelDatasetRefIsKnown("(active_view.payload -> 'dataset')")}
     and ${jsonbNonblankText("(active_view.payload -> 'transactionId')")}
     and public.platform_dataset_kernel_dataset_scope(active_view.payload -> 'dataset') = successor.dataset_scope
    join platform_dataset_kernel_primitives transaction_proof
      on (transaction_proof.organization_id, transaction_proof.space_id, transaction_proof.namespace,
          transaction_proof.payload_dataset_id, transaction_proof.payload_transaction_id) =
         (successor.organization_id, successor.space_id, successor.namespace,
          successor.dataset_id, successor.dataset_transaction_id)
     and transaction_proof.primitive_type = 'platform_storage_kernel.primitive.dataset_transaction'
     and transaction_proof.payload_source_provider = 'data_connection_mirror'
     and transaction_proof.payload ->> 'status' = 'committed'
     and ${datasetKernelDatasetRefIsKnown("(transaction_proof.payload -> 'dataset')")}
     and public.platform_dataset_kernel_dataset_scope(transaction_proof.payload -> 'dataset') = successor.dataset_scope
     and transaction_proof.payload #> '{source,mirrorId}' = ${mirrorProofSource}
    where (successor.organization_id, successor.space_id, successor.namespace,
           successor.dataset_id, successor.dataset_scope) =
          ({target}.organization_id, {target}.space_id, {target}.namespace, {target}.payload_dataset_id,
           public.platform_dataset_kernel_dataset_scope(${mirrorProofDataset}))
      and successor.provider = 'data_connection_mirror'
      and successor.projection_status = 'ready'
      and successor.dataset_transaction_id <> {target}.payload_transaction_id
      and successor.created_at > greatest({target}.created_at, {target}.updated_at)
      and active_view.updated_at > greatest({target}.created_at, {target}.updated_at)
  )`;

function marketplaceDatasetKernelIsSuperseded(dataset, datasetId, referencesTransaction) {
  const scope = `public.platform_dataset_kernel_dataset_scope(${dataset})`;
  const activeDataset = "(active_view.payload -> 'dataset')";
  const activeViewMatches = `(active_view.organization_id, active_view.space_id, active_view.namespace, active_view.payload_dataset_id) =
          ({target}.organization_id, {target}.space_id, {target}.namespace, ${datasetId})
        and active_view.primitive_type = 'platform_storage_kernel.primitive.active_view'
        and public.platform_dataset_kernel_dataset_scope(${activeDataset}) = ${scope}`;
  return `exists (
      select 1 from platform_dataset_kernel_primitives active_view
      where ${activeViewMatches}
        and ${marketplaceDatasetRefIsKnown(activeDataset)}
        and ${jsonbNonblankText("(active_view.payload -> 'transactionId')")}
        and active_view.updated_at > greatest({target}.created_at, {target}.updated_at)
    )
    and not exists (
      select 1 from platform_dataset_kernel_primitives active_view
      where ${activeViewMatches}
        and (${referencesTransaction("active_view.payload_transaction_id")})
    )
    and not exists (
      select 1 from platform_dataset_kernel_projection_heads projection_head
      where (projection_head.organization_id, projection_head.space_id, projection_head.namespace,
             projection_head.dataset_id, projection_head.dataset_scope) =
            ({target}.organization_id, {target}.space_id, {target}.namespace, ${datasetId}, ${scope})
        and (${referencesTransaction("projection_head.dataset_transaction_id")})
    )`;
}

const marketplaceLineageUpstream = jsonbArrayOrEmpty("{target}.payload -> 'upstream'");
const marketplaceLineageDownstream = jsonbArrayOrEmpty("{target}.payload -> 'downstream'");

function marketplaceLineageReferencesTransaction(transactionId) {
  return `exists (
      select 1 from jsonb_array_elements(${marketplaceLineageUpstream}) as upstream(source)
      where upstream.source ->> 'provider' = 'marketplace_installation'
        and upstream.source ->> 'runId' = ${transactionId}
    )`;
}

export const retentionWatchFamilies = [
  {
    id: "tool-results",
    table: "platform_tool_results",
    area: "core-audit",
    purpose: "sealed tool results eligible for audit and replay",
    timeColumn: "created_at",
    retentionDays: 90,
    requiresTable: "platform_tool_result_references",
    requiresAgentRunToolResultReferences: true,
    predicate: `not ${toolResultHasReference} and (${discoverableCadHistoryResult}) is not true and ${transientMcpToolResult} is not true`,
    warnRowEstimate: 250_000,
    criticalRowEstimate: 2_500_000,
    partitionRowEstimate: 1_000_000,
    recommendedAction: "archive exact eligible result rows before pruning and preserve discoverable Free Application history",
    partitionStrategy: "evaluate tenant-key partitioning while preserving scoped result uniqueness and foreign keys"
  },
  {
    id: "events-ledger",
    table: "platform_events",
    area: "core-ledger",
    purpose: "append-only platform event stream",
    timeColumn: "created_at",
    retentionDays: 90,
    predicate: `not (${agentSessionDetailEventSql})`,
    warnRowEstimate: 1_000_000,
    criticalRowEstimate: 10_000_000,
    partitionRowEstimate: 5_000_000,
    recommendedAction: "archive or prune projected events by tenant, namespace, area, and created_at",
    partitionStrategy: "range partition by created_at with tenant/namespace predicates kept in local indexes"
  },
  {
    id: agentSessionDetailRetentionId,
    table: "platform_events",
    area: "agents",
    purpose: "duplicate session logs and session diagnostics whose Agent run is gone or deleted",
    timeColumn: "created_at",
    retentionDays: 0,
    requiresTable: "platform_execution_records",
    predicate: agentUnusedSessionDetailPredicate,
    warnRowEstimate: 1_000_000,
    criticalRowEstimate: 10_000_000,
    partitionRowEstimate: 5_000_000,
    recommendedAction: "archive unused session detail while preserving replay for visible runs and logs without an exact copy",
    partitionStrategy: "use the existing event partitions and retire only scope-verified session detail"
  },
  {
    id: "transaction-ledger",
    table: "platform_transactions",
    existenceProbeView: "platform_transaction_archive_candidates",
    unscopedExactProbeFavorsHashJoins: true,
    area: "core-ledger",
    requiresProjectionScope: true,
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
    id: mcpResultBindingRetentionId,
    table: "platform_executions",
    area: "auth",
    purpose: "result bindings that can no longer authorize a read after the original MCP credential expires",
    timeColumn: "finished_at",
    retentionDays: 0,
    requiresTable: "platform_execution_records",
    predicate: mcpExpiredResultBindingPredicate,
    warnRowEstimate: 250_000,
    criticalRowEstimate: 2_500_000,
    partitionRowEstimate: 1_000_000,
    recommendedAction: "retire only expired MCP result bindings whose matching execution attempt is archived with the binding",
    partitionStrategy: "retain the scope key for the credential lifetime and retire primary execution and attempt together"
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
    unscopedExactProbeFavorsHashJoins: true,
    area: "project-files",
    purpose: "dataset-style project resource file transaction history",
    timeColumn: "committed_at",
    retentionDays: 180,
    requiresTable: "platform_resources",
    predicate: `{target}.status = 'committed' and ${projectFileHistoryIsSuperseded("committed_at")}
      and ${projectFileHistoryHasNoPublicationPin("committed_at")} and ${projectFileTransactionHasNoSharedContent}`,
    warnRowEstimate: 250_000,
    criticalRowEstimate: 2_500_000,
    partitionRowEstimate: 1_000_000,
    partitionChildPrefix: "platform_prf_tx",
    recommendedAction: "archive superseded file transactions after preserving published replay windows and shared content references",
    partitionStrategy: "range partition committed history by committed_at after project/resource compaction is automated"
  },
  {
    id: projectFileManifestRetentionId,
    table: "platform_project_resource_file_manifests",
    unscopedExactProbeFavorsHashJoins: true,
    area: "project-files",
    purpose: "metadata-only file manifests for project resource transactions",
    timeColumn: "transaction_committed_at",
    retentionDays: 180,
    requiresTable: "platform_resources",
    predicate: metadataManifestPredicate,
    warnRowEstimate: 1_000_000,
    criticalRowEstimate: 10_000_000,
    partitionRowEstimate: 5_000_000,
    partitionChildPrefix: "platform_prf_manifest",
    recommendedAction: "archive superseded manifests after preserving published replay windows and shared content references",
    partitionStrategy: "range partition by transaction_committed_at to colocate manifest history with transaction partitions"
  },
  {
    id: "data-connection-mirror-incomplete-generations",
    table: "platform_data_connection_mirror_generations",
    area: "data-connection",
    purpose: "expired incomplete immutable mirror generations and their rows and events",
    timeColumn: "expires_at",
    retentionDays: 0,
    predicate: `status in ('staging', 'sealed', 'aborted') and ${mirrorGenerationHasNoActiveProof}`,
    warnRowEstimate: 10_000,
    criticalRowEstimate: 100_000,
    partitionRowEstimate: 1_000_000,
    recommendedAction: "verify the archived generation, rows and events before the foreign-key cascade and release unowned staged Dataset Kernel proofs in the same transaction",
    partitionStrategy: "keep transient manifests unpartitioned and enforce expiry continuously"
  },
  {
    id: "data-connection-mirror-retired-generations",
    table: "platform_data_connection_mirror_generations",
    area: "data-connection",
    purpose: "retired immutable mirror generations whose events are unused by the current view and publishable siblings",
    timeColumn: "retired_at",
    retentionDays: 30,
    predicate: `status = 'retired' and not exists (
      select 1 from platform_data_connection_mirror_heads head
       where head.organization_id = {target}.organization_id
         and head.space_id = {target}.space_id
         and head.namespace = {target}.namespace
         and head.mirror_id = {target}.mirror_id
         and head.active_generation_id = {target}.generation_id
    ) and ${mirrorGenerationHasNoActiveProof} and ${mirrorGenerationHasNoJournalReferences}
    and ${mirrorGenerationHasNoImportedRowReferences}
    and not exists (
      select 1 from platform_data_connection_mirror_generation_events source_event
      join platform_data_connection_mirror_heads active_head
        using (organization_id, space_id, namespace, mirror_id)
      join platform_data_connection_mirror_generation_rows active_row
        on (active_row.organization_id, active_row.space_id, active_row.namespace, active_row.mirror_id,
            active_row.generation_id, active_row.row_id) =
           (active_head.organization_id, active_head.space_id, active_head.namespace, active_head.mirror_id,
            active_head.active_generation_id, source_event.row_id)
       and active_row.target_dataset_id = source_event.target_dataset_id
       and active_row.latest_event_id = source_event.event_id
      where (source_event.organization_id, source_event.space_id, source_event.namespace,
             source_event.mirror_id, source_event.generation_id) =
            ({target}.organization_id, {target}.space_id, {target}.namespace,
             {target}.mirror_id, {target}.generation_id)
    ) and not exists (
      select 1 from platform_data_connection_mirror_generations sibling
      left join platform_data_connection_mirror_heads current_head
        using (organization_id, space_id, namespace, mirror_id)
      join platform_data_connection_mirror_generation_events source_event
        using (organization_id, space_id, namespace, mirror_id)
      join platform_data_connection_mirror_generation_rows sibling_row
        on (sibling_row.organization_id, sibling_row.space_id, sibling_row.namespace, sibling_row.mirror_id,
            sibling_row.generation_id, sibling_row.row_id) =
           (sibling.organization_id, sibling.space_id, sibling.namespace, sibling.mirror_id,
            sibling.generation_id, source_event.row_id)
       and sibling_row.target_dataset_id = source_event.target_dataset_id
       and sibling_row.latest_event_id = source_event.event_id
      where (source_event.organization_id, source_event.space_id, source_event.namespace,
             source_event.mirror_id, source_event.generation_id) =
            ({target}.organization_id, {target}.space_id, {target}.namespace,
             {target}.mirror_id, {target}.generation_id)
        and sibling.status in ('staging', 'sealed')
        and sibling.base_generation_id is not distinct from current_head.active_generation_id
    )`,
    warnRowEstimate: 100_000,
    criticalRowEstimate: 1_000_000,
    partitionRowEstimate: 5_000_000,
    recommendedAction: "retire generation manifests only after archive proof; rows and events are removed by foreign-key cascade",
    partitionStrategy: "partition generation rows/events before retained retired generations exceed the configured threshold"
  },
  {
    id: mirrorPrimitiveRetentionId,
    table: "platform_dataset_kernel_primitives",
    unscopedExactProbeFavorsHashJoins: true,
    area: "data-connection",
    requiresProjectionScope: true,
    purpose: "superseded Data Connection Dataset Kernel transactions, row-event proofs, and orphaned compact references",
    timeColumn: "created_at",
    retentionDays: 30,
    predicate: `payload_source_provider = 'data_connection_mirror'
      and primitive_type in (
        'platform_storage_kernel.primitive.dataset_transaction',
        'platform_storage_kernel.primitive.row_event'
      )
      and ${datasetKernelDatasetRefIsKnown(mirrorProofDataset)}
      and ${jsonbNonblankText("({target}.payload -> 'transactionId')")}
      and (
        (
          ${mirrorProofHasDurableSuccessor}
          and not exists (
            select 1 from platform_data_connection_mirror_generations generation
            where (generation.organization_id, generation.space_id, generation.namespace) =
                  ({target}.organization_id, {target}.space_id, {target}.namespace)
              and generation.run_id = {target}.payload_transaction_id
              and generation.target_dataset_id = {target}.payload_dataset_id
              and generation.status in ('staging', 'sealed', 'published')
          )
        ) or (
          {target}.primitive_type = 'platform_storage_kernel.primitive.row_event'
          and {target}.payload #>> '{dataConnectionRowEventReference,kind}' = 'platform_dataset_kernel_data_connection_row_event_reference'
          and {target}.payload #>> '{dataConnectionRowEventReference,namespace}' = {target}.namespace
          and ${jsonbNonblankText(mirrorProofEventId)}
          and not exists (
            select 1 from platform_data_connection_mirror_generation_events events
            where (events.organization_id, events.space_id, events.namespace) =
                  ({target}.organization_id, {target}.space_id, {target}.namespace)
              and events.event_id = {target}.payload #>> '{dataConnectionRowEventReference,eventId}'
          )
          and not exists (
            select 1 from platform_data_connection_mirror_generations generation
            where (generation.organization_id, generation.space_id, generation.namespace) =
                  ({target}.organization_id, {target}.space_id, {target}.namespace)
              and generation.run_id = {target}.payload_transaction_id
          )
        )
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
      )
      and not exists (
        select 1 from platform_dataset_kernel_projection_heads projection_head
        where (projection_head.organization_id, projection_head.space_id, projection_head.namespace,
               projection_head.dataset_id, projection_head.dataset_transaction_id) =
              ({target}.organization_id, {target}.space_id, {target}.namespace,
               {target}.payload_dataset_id, {target}.payload_transaction_id)
      )
      and not exists (
        select 1 from platform_data_connection_mirror_heads active_head
        join platform_data_connection_mirror_generation_rows active_row
          on (active_row.organization_id, active_row.space_id, active_row.namespace, active_row.mirror_id,
              active_row.generation_id) =
             (active_head.organization_id, active_head.space_id, active_head.namespace, active_head.mirror_id,
              active_head.active_generation_id)
        where (active_head.organization_id, active_head.space_id, active_head.namespace) =
              ({target}.organization_id, {target}.space_id, {target}.namespace)
          and active_row.target_dataset_id = {target}.payload_dataset_id
          and active_row.row_id = {target}.payload ->> 'rowId'
          and active_row.latest_event_id = {target}.payload #>> '{dataConnectionRowEventReference,eventId}'
      )
      and not exists (
        select 1 from platform_data_connection_mirror_generations sibling
        left join platform_data_connection_mirror_heads current_head
          using (organization_id, space_id, namespace, mirror_id)
        join platform_data_connection_mirror_generation_rows sibling_row
          using (organization_id, space_id, namespace, mirror_id, generation_id)
        where (sibling.organization_id, sibling.space_id, sibling.namespace, sibling.target_dataset_id) =
              ({target}.organization_id, {target}.space_id, {target}.namespace, {target}.payload_dataset_id)
          and sibling.status in ('staging', 'sealed')
          and sibling.base_generation_id is not distinct from current_head.active_generation_id
          and sibling_row.row_id = {target}.payload ->> 'rowId'
          and sibling_row.latest_event_id = {target}.payload #>> '{dataConnectionRowEventReference,eventId}'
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
    requiresProjectionScope: true,
    purpose: "superseded Marketplace Dataset Kernel transactions and full-payload row-event proofs",
    timeColumn: "created_at",
    retentionDays: 1,
    predicate: `payload_source_provider = 'marketplace_installation'
      and primitive_type in (
        'platform_storage_kernel.primitive.dataset_transaction',
        'platform_storage_kernel.primitive.row_event'
      )
      and ${marketplaceDatasetRefIsKnown("({target}.payload -> 'dataset')")}
      and ${jsonbNonblankText("({target}.payload -> 'transactionId')")}
      and ${marketplaceDatasetKernelIsSuperseded(
        "({target}.payload -> 'dataset')",
        "{target}.payload_dataset_id",
        (transactionId) => `${transactionId} = {target}.payload_transaction_id`
      )}`,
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
    requiresProjectionScope: true,
    purpose: "superseded Marketplace Dataset Kernel lineage contracts",
    timeColumn: "created_at",
    retentionDays: 1,
    predicate: `primitive_type = 'platform_storage_kernel.primitive.lineage_contract'
      and jsonb_array_length(${marketplaceLineageUpstream}) > 0
      and jsonb_array_length(${marketplaceLineageDownstream}) > 0
      and not exists (
        select 1 from jsonb_array_elements(${marketplaceLineageUpstream}) as upstream(source)
        where (upstream.source ->> 'provider' = 'marketplace_installation'
               and ${jsonbNonblankText("(upstream.source -> 'runId')")}) is not true
      )
      and not exists (
        select 1 from jsonb_array_elements(${marketplaceLineageDownstream}) as downstream(dataset)
        where (${marketplaceDatasetRefIsKnown("downstream.dataset")}
          and ${marketplaceDatasetKernelIsSuperseded(
            "downstream.dataset",
            "downstream.dataset ->> 'datasetId'",
            marketplaceLineageReferencesTransaction
          )}) is not true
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
  },
  {
    id: "transient-mcp-tool-results",
    table: "platform_tool_results",
    area: "core-audit",
    purpose: "legacy MCP query and listing results for operations now delivered without persistence",
    timeColumn: "created_at",
    retentionDays: 7,
    requiresTable: "platform_tool_result_references",
    requiresAgentRunToolResultReferences: true,
    predicate: transientMcpRetentionPredicate,
    warnRowEstimate: 250_000,
    criticalRowEstimate: 2_500_000,
    partitionRowEstimate: 1_000_000,
    recommendedAction: "reclaim the exact archived and unreferenced MCP response rows after the compatibility window",
    partitionStrategy: "use the existing scoped Tool Result keys"
  }
];

function printHelp() {
  console.log([
    "Foundry PostgreSQL retention status check",
    "",
    "Usage:",
    "  node tools/database/check_foundry_platform_db_retention.mjs",
    "  node tools/database/check_foundry_platform_db_retention.mjs --strict",
    "  node tools/database/check_foundry_platform_db_retention.mjs --exact",
    "  node tools/database/check_foundry_platform_db_retention.mjs --help",
    "  node --test tools/database/check_foundry_platform_db_retention.test.mjs",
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

export function retentionFamilyProbeSql(definition, exact = false, scopePredicate) {
  // The candidate view already applies the ledger replay and successor checks.
  // An existence probe needs only one candidate, so avoid joining it back to the ledger.
  const probeView = exact ? undefined : definition.existenceProbeView;
  const table = quoteIdentifier(probeView ?? definition.table);
  const timeColumn = quoteIdentifier(definition.timeColumn);
  let source = `${table} target`;
  let familyPredicate = probeView ? "true" : predicateSql(definition);
  if (!probeView && decodedPayloadProbes.has(definition.id)) {
    // An empty path decodes the whole JSONB value. OFFSET 0 keeps the planner
    // from inlining it into every field test and repeatedly decompressing large results.
    source += ` cross join lateral (
      select jsonb_extract_path(target.payload, variadic array[]::text[]) as body
      offset 0
    ) decoded`;
    familyPredicate = familyPredicate.replaceAll(/\btarget\.payload\b/gu, "decoded.body");
    if (definition.predicate === transientMcpRetentionPredicate) {
      // Expose the existing MCP resource constraint before decoding CAD agent results.
      familyPredicate = `target.resource_type is distinct from 'runtime-agent' and ${familyPredicate}`;
    }
  }
  const predicate = scopePredicate ? `${familyPredicate} and (${scopePredicate})` : familyPredicate;
  if (!exact) {
    return `select null::timestamptz as oldest_at,
                   null::timestamptz as newest_at,
                   exists (
                     select 1
                     from ${source}
                     where ${predicate}
                       and target.${timeColumn} < $1::timestamptz
                     limit 1
                   ) as stale_exists,
                   null::bigint as stale_rows`;
  }
  if (!scopePredicate && definition.id === "tool-results") {
    // Only expired results contribute to the count. For recent results, probe
    // the creation index at both ends instead of decoding every CAD payload.
    // The same eligibility checks must cover both sides of the strict cutoff.
    return `with eligible as not materialized (
              select target.${timeColumn} from ${source}
              where ${predicate}
            ), expired as (
              select min(target.${timeColumn}) as oldest_at, max(target.${timeColumn}) as newest_at,
                     count(*)::bigint as stale_rows
              from eligible target where target.${timeColumn} < $1::timestamptz
            )
            select coalesce(expired.oldest_at, (
                     select ${timeColumn} from eligible where ${timeColumn} >= $1::timestamptz
                     order by ${timeColumn} limit 1
                   )) as oldest_at,
                   coalesce((
                     select ${timeColumn} from eligible where ${timeColumn} >= $1::timestamptz
                     order by ${timeColumn} desc limit 1
                   ), expired.newest_at) as newest_at,
                   stale_rows > 0 as stale_exists, stale_rows
            from expired`;
  }
  // Apply each file's shared-content hold first. Only then can the replay
  // and publication checks run once per transaction. Keep custom scopes row-wise.
  if (!scopePredicate && definition.id === projectFileManifestRetentionId
      && [projectFileManifestRetentionPredicate, metadataManifestPredicate].includes(definition.predicate)) {
    const keys = "organization_id, space_id, namespace, project_id, resource_id, transaction_id, transaction_committed_at";
    const eligibleFiles = definition.predicate === metadataManifestPredicate
      ? `where ${projectFileManifestHasNoSharedContent.replaceAll("{target}", "target")}` : "";
    return `with manifest_groups as materialized (
              select ${keys}, count(*) as manifest_count from ${source} ${eligibleFiles} group by ${keys}
            )
            select oldest_at, newest_at, stale_rows > 0 as stale_exists, stale_rows
            from (
              select min(target.${timeColumn}) as oldest_at, max(target.${timeColumn}) as newest_at,
                     coalesce(sum(target.manifest_count) filter (where target.${timeColumn} < $1::timestamptz), 0)::bigint as stale_rows
              from manifest_groups target where ${projectFileManifestRetentionPredicate.replaceAll("{target}", "target")}
            ) eligible_history`;
  }
  return `select oldest_at, newest_at, stale_rows > 0 as stale_exists, stale_rows
          from (
            select min(target.${timeColumn}) as oldest_at,
                   max(target.${timeColumn}) as newest_at,
                   count(*) filter (where target.${timeColumn} < $1::timestamptz)::bigint as stale_rows
            from ${source}
            where ${predicate}
          ) eligible_history`;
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
  const missingRequiredTable = options.missingRequiredTable;
  const missingRequiredMigration = options.missingRequiredMigration;
  const staleExists = !probeTimedOut && booleanValue(probeRow.stale_exists);
  const staleRows = probeRow.stale_rows === null || probeRow.stale_rows === undefined
    ? undefined
    : numberValue(probeRow.stale_rows);
  const partitionRecommended = present && rowEstimate >= definition.partitionRowEstimate;
  const reasons = [];

  if (!present) {
    reasons.push("missing_table");
  } else {
    if (missingRequiredTable) {
      reasons.push("missing_required_table");
    }
    if (missingRequiredMigration) {
      reasons.push("missing_required_migration");
    }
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
  if (!present || missingRequiredTable || missingRequiredMigration || rowEstimate >= definition.criticalRowEstimate) {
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
    probeStatus: missingRequiredTable ? "missing_required_table"
      : missingRequiredMigration ? "missing_required_migration" : probeTimedOut ? "timed_out" : "ok",
    ...(missingRequiredTable ? { missingRequiredTable } : {}),
    ...(missingRequiredMigration ? { missingRequiredMigration } : {}),
    ...(exact && !missingRequiredTable && !missingRequiredMigration && !probeTimedOut ? { staleRows: staleRows ?? 0 } : {}),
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
    staleRowCountsComplete: families.every((family) => family.staleRows !== undefined
      || (family.probeStatus === "ok" && !family.staleExists)),
    staleRows: families.reduce((sum, family) => sum + (family.staleRows ?? 0), 0)
  };
}

async function loadRetentionTableRows(client, definitions) {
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
      and (cls.relkind in ('r', 'p')
        or (cls.relkind = 'v' and not (watched.table_name = any($2::text[]))))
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
    [
      [...new Set(definitions.flatMap((family) => family.requiresTable ? [family.table, family.requiresTable] : [family.table]))],
      [...new Set(definitions.map(family => family.table))]
    ]
  );
  return result.rows;
}

async function loadRetentionProbeRow(client, definition, cutoffAt, exact, probeTimeoutMs, scope) {
  const preferHashJoins = exact && !scope && definition.unscopedExactProbeFavorsHashJoins;
  const tunePlanner = preferHashJoins || (!exact && definition.id === mirrorPrimitiveRetentionId);
  await client.query("savepoint retention_family_probe");
  try {
    await client.query("select set_config('statement_timeout', $1, true)", [`${probeTimeoutMs}ms`]);
    if (tunePlanner) {
      // JIT compilation can consume the budget for these retention predicates.
      await client.query("set local jit = off");
    }
    if (preferHashJoins) {
      // Unscoped counts test every candidate. Favor joining reference sets once
      // over rescanning them for each candidate.
      await client.query("set local enable_nestloop = off");
    }
    const result = await client.query(
      retentionFamilyProbeSql(definition, exact, scope?.predicate),
      [cutoffAt.toISOString(), ...(scope?.values ?? [])]
    );
    if (tunePlanner) await client.query("rollback to savepoint retention_family_probe");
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

async function scopedProjectionHeadsAvailable(client) {
  const { rows: [capability] } = await client.query(`select
    to_regprocedure('public.platform_dataset_kernel_dataset_scope(jsonb)') is not null and exists (
      select 1 from pg_attribute
      where attrelid = to_regclass('public.platform_dataset_kernel_projection_heads')
        and attname = 'dataset_scope' and attgenerated = 's' and not attisdropped
    ) as available`);
  return booleanValue(capability?.available);
}

async function agentRunToolResultReferencesAvailable(client) {
  const { rows: [capability] } = await client.query(`select count(*) = 3 as available
    from pg_catalog.pg_trigger
    where tgrelid = pg_catalog.to_regclass('public.platform_executions')
      and tgfoid = pg_catalog.to_regprocedure('public.platform_sync_agent_run_tool_result_references()')
      and tgname in ('platform_agent_run_result_refs_insert', 'platform_agent_run_result_refs_update',
                     'platform_agent_run_result_refs_delete')
      and tgenabled in ('O', 'A') and not tgisinternal`);
  return booleanValue(capability?.available);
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
  const selected = new Set(options.familyIds ?? []);
  const definitions = selected.size ? retentionWatchFamilies.filter((family) => selected.has(family.id)) : retentionWatchFamilies;
  if (selected.size && definitions.length !== selected.size) {
    const known = new Set(definitions.map((family) => family.id));
    throw new Error(`Unknown retention families: ${[...selected].filter((id) => !known.has(id)).join(", ")}.`);
  }
  const tableRows = await loadRetentionTableRows(client, definitions);
  const rowsByTable = new Map(tableRows.map((row) => [row.table_name, row]));
  const projectionScopeAvailable = !definitions.some((family) => family.requiresProjectionScope)
    || await scopedProjectionHeadsAvailable(client);
  const agentRunReferencesAvailable = !definitions.some((family) => family.requiresAgentRunToolResultReferences
    && rowsByTable.get(family.table)?.present && rowsByTable.get(family.requiresTable)?.present)
    || await agentRunToolResultReferencesAvailable(client);
  const families = [];
  const scopePolicy = options.dataConnectionScopePolicy;

  for (const family of definitions) {
    const scopedDays = scopePolicy ? dataConnectionRetentionDaysForFamily(family.id, scopePolicy) : undefined;
    const tableRow = rowsByTable.get(family.table) ?? { table_name: family.table, present: false };
    const present = tableRow.present !== false && Boolean(tableRow.table_name);
    const sharedFileContentArchive = present && family.id === projectFileManifestRetentionId
      && options.archiveProjectFileSharedContents && await projectFileSharedContentArchiveAvailable(client);
    const eligibleFamily = sharedFileContentArchive ? projectFileManifestArchiveDefinition(family) : family;
    const definition = scopedDays === undefined ? eligibleFamily : { ...eligibleFamily, retentionDays: scopedDays };
    const missingRequiredTable = present && definition.requiresTable && !rowsByTable.get(definition.requiresTable)?.present
      ? definition.requiresTable
      : undefined;
    let missingRequiredMigration;
    if (present && !missingRequiredTable) {
      if (definition.requiresProjectionScope && !projectionScopeAvailable) missingRequiredMigration = projectionScopeMigration;
      if (definition.requiresAgentRunToolResultReferences && !agentRunReferencesAvailable) {
        missingRequiredMigration = agentRunToolResultReferenceMigration;
      }
    }
    const probeRow = present && !missingRequiredTable && !missingRequiredMigration
      ? await loadRetentionProbeRow(
        client,
        await resolveMcpResultBindingRetentionDefinition(client, definition),
        retentionCutoff(now, definition.retentionDays),
        exact,
        probeTimeoutMs,
        scopedDays === undefined ? undefined : dataConnectionRetentionScopeSql(family.id, scopePolicy, 2)
      )
      : {};
    const normalized = normalizeRetentionFamilyRow(definition, tableRow, probeRow, {
      now, exact, missingRequiredTable, missingRequiredMigration
    });
    families.push(sharedFileContentArchive ? { ...normalized, sharedFileContentArchive: true } : normalized);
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
