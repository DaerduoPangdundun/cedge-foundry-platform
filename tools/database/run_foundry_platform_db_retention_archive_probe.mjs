import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import pg from "pg";

import {
  archivePostgresRetention,
  defaultRetentionArchiveOptions,
  retentionArchiveRunDirectory
} from "./archive_foundry_platform_db_retention.mjs";
import { defaultRetentionEnforcementOptions, enforcePostgresRetention } from "./enforce_foundry_platform_db_retention.mjs";
import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import { retentionWatchFamilies } from "./check_foundry_platform_db_retention.mjs";
import { mcpResultBindingRetentionId } from "./foundry_platform_db_retention_mcp_result_bindings.mjs";
import { isRetentionMirrorGenerationFamily, retentionMirrorDependents } from "./foundry_platform_db_retention_mirror.mjs";
import {
  foundryPlatformMaintenanceDatabaseUrlRequirement,
  resolveFoundryPlatformMaintenanceDatabaseUrl
} from "./foundry_platform_db_connection.mjs";

const { Pool } = pg;

const PROBE_ORGANIZATION_ID = "platform";
const PROBE_SPACE_ID = "platform-default";
const PROBE_NAMESPACE = "foundry-retention-archive-probe";
const PROBE_PROJECT_ID = "retention-archive-project";
const PROBE_RESOURCE_ID = "retention-archive-resource";
const PROBE_RESOURCE_TYPE = "dataset";
const PROBE_AGENT_ID = "retention-archive-agent";
const PROBE_RUNTIME_ID = "retention-archive-runtime";
const PROBE_USER_ID = "retention-archive-user";
const PROBE_STALE_AT = "2000-01-01T00:00:00.000Z";
const sharedFileContentsKind = "shared-file-contents";
const sharedFileContentsTable = "platform_project_resource_file_contents";
const projectFileManifestsTable = "platform_project_resource_file_manifests";
const projectFileTransactionsTable = "platform_project_resource_file_transactions";
const currentProjectFilesTable = "platform_project_resource_files";
const sharedFileProbeScope = {
  organization_id: PROBE_ORGANIZATION_ID,
  space_id: PROBE_SPACE_ID,
  namespace: `${PROBE_NAMESPACE}-shared-files`,
  project_id: PROBE_PROJECT_ID,
  resource_id: PROBE_RESOURCE_ID
};
const sharedFileScopeColumns = Object.keys(sharedFileProbeScope);
const sharedFileScopeMatch = `(${sharedFileScopeColumns.join(", ")}) = ($1,$2,$3,$4,$5)`;
const marketplaceProbeDataset = `jsonb_build_object('datasetId', 'marketplace-installations',
            'projectId', $6::text, 'resourceType', 'marketplace_installation')`;
// Either Marketplace family can run on its own or share this zero-change successor.
const marketplaceProbeSuccessor = `with scope as (
  select ${marketplaceProbeDataset} as dataset,
         'archive-marketplace-active-transaction'::text as tx,
         jsonb_build_object('provider', 'marketplace_installation',
           'runId', 'archive-marketplace-active-transaction') as source
), proofs as (
  select dataset, tx,
    jsonb_build_object('recordId', 'archive-marketplace-kernel-active-view',
      'dataset', dataset, 'transactionId', tx) as view_proof,
    jsonb_build_object('recordId', 'archive-marketplace-current-tx', 'dataset', dataset,
      'transactionId', tx, 'source', source, 'status', 'committed') as tx_proof,
    jsonb_build_object('recordId', 'archive-marketplace-current-lineage',
      'downstream', jsonb_build_array(dataset), 'upstream', jsonb_build_array(source)) as lineage_proof
  from scope
), current_proofs as (
  insert into platform_dataset_kernel_primitives
    (organization_id, space_id, namespace, primitive_type, primitive_id, payload, created_at, updated_at)
  select $1::text, $2::text, $3::text, kind, proof ->> 'recordId', proof, now(), now()
  from proofs cross join lateral (values
    ('platform_storage_kernel.primitive.active_view', view_proof),
    ('platform_storage_kernel.primitive.dataset_transaction', tx_proof),
    ('platform_storage_kernel.primitive.lineage_contract', lineage_proof)
  ) as current_proof(kind, proof) where true
  on conflict (organization_id, space_id, namespace, primitive_type, primitive_id) do nothing
), projection_ledger as (
  insert into platform_transactions
    (organization_id, space_id, namespace, area, stream, transaction_id, transaction_type, subject_id, payload, created_at)
  select $1::text, $2::text, $3::text, 'dataset-kernel', 'write-projections',
    'dataset-kernel:marketplace_installation:' || tx, 'SNAPSHOT', 'marketplace_installation:marketplace-installations',
    jsonb_build_object('kind', 'platform_dataset_kernel_write_projection_ledger_entry',
      'dataset', dataset, 'provider', 'marketplace_installation', 'projectionStatus', 'ready', 'rowEventCount', 0,
      'transaction', tx_proof, 'activeView', view_proof, 'lineage', lineage_proof), now()
  from proofs where not exists (
    select 1 from platform_transactions
    where (organization_id, space_id, namespace, area, stream, transaction_id) =
      ($1, $2, $3, 'dataset-kernel', 'write-projections', 'dataset-kernel:marketplace_installation:' || tx)
  )
  returning transaction_seq, transaction_id, created_at
), projection_head as (
  insert into platform_dataset_kernel_projection_heads
    (organization_id, space_id, namespace, dataset_id, transaction_seq, ledger_transaction_id,
     dataset, provider, dataset_transaction_id, row_event_count, projection_status, created_at)
  select $1::text, $2::text, $3::text, dataset ->> 'datasetId', transaction_seq, transaction_id,
    dataset, 'marketplace_installation', tx, 0, 'ready', created_at
  from projection_ledger cross join scope
)`;
const mirrorProbeDataset = `jsonb_build_object('datasetId', 'archive-dataset',
            'projectId', $6::text, 'resourceId', $7::text, 'resourceType', $8::text)`;
const mirrorProbeSource = `jsonb_build_object('provider', 'data_connection_mirror', 'mirrorId', 'archive-mirror')`;
const mcpBindingProbePrefix = "mcp/oauth/result-scope/archive-probe-binding-";
const mcpBindingProbeScope = `organization_id = $1 and space_id = $2 and namespace = $3
  and left(execution_id, ${mcpBindingProbePrefix.length}) = '${mcpBindingProbePrefix}'`;

export const defaultRetentionArchiveProbeOptions = {
  rows: 2_000,
  limitRows: 2_000,
  outputDir: "artifacts/db-retention-archive-probe",
  keepArtifacts: false
};

export const retentionArchiveProbeFamilyIds = [
  "auth-sessions",
  "auth-events",
  "support-admin-contact-requests",
  "project-file-transactions",
  "project-file-manifests",
  "tool-results",
  "transient-mcp-tool-results",
  "data-connection-mirror-incomplete-generations",
  "data-connection-mirror-retired-generations",
  "data-connection-dataset-kernel-superseded-primitives",
  "data-connection-mirror-schema-snapshots",
  "data-connection-mirror-schema-reviews",
  "data-connection-writeback-terminal-proposals",
  "data-connection-source-mirror-resolved-alerts",
  "data-connection-source-mirror-alert-events",
  "data-connection-source-mirror-alert-notifications",
  "data-connection-stream-resolved-alerts",
  "data-connection-stream-records",
  "data-connection-stream-alert-events",
  "data-connection-stream-alert-notifications",
  "data-connection-stale-source-accesses",
  "marketplace-dataset-kernel-superseded-primitives",
  "marketplace-dataset-kernel-superseded-lineage",
  "agent-terminal-jobs",
  "agent-terminal-dynamic-nodes",
  "execution-attempts",
  mcpResultBindingRetentionId,
  "marketplace-installations",
  "resource-kernel-terminal-versions",
  "workflow-lineage-relationships",
  "workflow-lineage-removed-edges"
];

export const retentionArchiveProbeFixtureStatements = [
  {
    familyId: "auth-sessions",
    table: "platform_auth_sessions",
    residualWhereSql: `organization_id = $1
      and space_id = $2
      and metadata @> '{"probe":"retention-archive-probe"}'::jsonb
      and metadata ->> 'namespace' = $3`,
    sql: `with probe_user as (
  insert into platform_auth_users
    (user_id, username, username_normalized, email, email_normalized, display_name,
     password_hash, password_algorithm, status, roles, permissions, realm_id,
     organization_id, default_space_id, metadata, created_at, updated_at)
  values (
    $10::text,
    'retention-archive-probe',
    'retention-archive-probe',
    'retention-archive-probe@example.invalid',
    'retention-archive-probe@example.invalid',
    'Retention Archive Probe',
    'probe-password-hash',
    'probe',
    'active',
    array[]::text[],
    array[]::text[],
    'internal',
    $1::text,
    $2::text,
    jsonb_build_object(
      'probe', 'retention-archive-probe',
      'namespace', $3::text,
      'projectId', $6::text,
      'resourceId', $7::text,
      'resourceType', $8::text
    ),
    $5::timestamptz,
    $5::timestamptz
  )
  on conflict (user_id) do update
    set organization_id = excluded.organization_id,
        default_space_id = excluded.default_space_id,
        updated_at = excluded.updated_at,
        metadata = excluded.metadata
  returning user_id
)
insert into platform_auth_sessions
  (session_id, user_id, organization_id, space_id, token_hash, issued_at, expires_at,
   last_seen_at, revoked_at, revoked_reason, credential_source, user_agent, ip_address,
   created_by_session_id, metadata)
select 'archive-auth-session-' || value::text,
       probe_user.user_id,
       $1::text,
       $2::text,
       'archive-auth-token-hash-' || value::text,
       $5::timestamptz + (value || ' seconds')::interval,
       $5::timestamptz + (value || ' seconds')::interval,
       $5::timestamptz + (value || ' seconds')::interval,
       $5::timestamptz + (value || ' seconds')::interval,
       'retention-archive-probe',
       'probe',
       'retention-archive-probe',
       '127.0.0.1',
       null,
       jsonb_build_object(
         'probe', 'retention-archive-probe',
         'familyId', $9::text,
         'ordinal', value,
         'namespace', $3::text
       )
from generate_series(1, $4::int) as value
cross join probe_user
on conflict (session_id) do update
  set expires_at = excluded.expires_at,
      revoked_at = excluded.revoked_at,
      metadata = excluded.metadata`
  },
  {
    familyId: "auth-events",
    table: "platform_auth_events",
    residualWhereSql: `organization_id = $1
      and space_id = $2
      and payload @> '{"probe":"retention-archive-probe"}'::jsonb
      and payload ->> 'namespace' = $3`,
    sql: `insert into platform_auth_events
  (event_type, user_id, actor_user_id, session_id, organization_id, space_id,
   ip_address, user_agent, payload, created_at)
select 'auth.probe.retention_archive',
       $10::text,
       $10::text,
       'archive-auth-session-' || value::text,
       $1::text,
       $2::text,
       '127.0.0.1',
       'retention-archive-probe',
       jsonb_build_object(
         'probe', 'retention-archive-probe',
         'familyId', $9::text,
         'ordinal', value,
         'namespace', $3::text,
         'projectId', $6::text,
         'resourceId', $7::text,
         'resourceType', $8::text
       ),
       $5::timestamptz + (value || ' seconds')::interval
from generate_series(1, $4::int) as value`
  },
  {
    familyId: "support-admin-contact-requests",
    table: "platform_admin_contact_requests",
    residualWhereSql: `organization_id = $1
      and space_id = $2
      and metadata @> '{"probe":"retention-archive-probe"}'::jsonb
      and metadata ->> 'namespace' = $3`,
    sql: `insert into platform_admin_contact_requests
  (request_id, organization_id, space_id, created_at, expires_at, purged_at,
   status, source, reason, name, contact, subject, message, page_url,
   user_agent, ip_address, metadata)
select 'archive-admin-contact-' || value::text,
       $1::text,
       $2::text,
       $5::timestamptz + (value || ' seconds')::interval,
       $5::timestamptz + (value || ' seconds')::interval,
       null,
       'closed',
       'retention-archive-probe:' || $3::text,
       'technical',
       'Retention Archive Probe',
       'retention-archive-probe@example.invalid',
       'Retention archive probe ' || $6::text || '/' || value::text,
       'Synthetic support request for ' || $7::text || ' used only inside the rolled-back retention archive probe.',
       'probe://retention-archive/support/' || $8::text || '/' || value::text,
       'retention-archive-probe',
       '127.0.0.1',
       jsonb_build_object(
         'probe', 'retention-archive-probe',
         'familyId', $9::text,
         'ordinal', value,
         'namespace', $3::text,
         'userId', $10::text
       )
from generate_series(1, $4::int) as value
on conflict (request_id) do update set
  organization_id = excluded.organization_id,
  space_id = excluded.space_id,
  created_at = excluded.created_at,
  expires_at = excluded.expires_at,
  purged_at = excluded.purged_at,
  status = excluded.status,
  metadata = excluded.metadata`
  },
  {
    familyId: "project-file-transactions",
    table: "platform_project_resource_file_transactions",
    preservedWhereSql: "transaction_id = 'archive-project-file-snapshot' and transaction_type = 'SNAPSHOT'",
    sql: `insert into platform_project_resource_file_transactions
  (organization_id, space_id, namespace, project_id, resource_id, transaction_id,
   transaction_type, status, committed_at, created_at, created_by, file_count, payload)
select $1::text, $2::text, $3::text, $6::text, $7::text,
       'archive-project-file-tx-' || value::text,
       'APPEND',
       'committed',
       $5::timestamptz + (value || ' seconds')::interval,
       $5::timestamptz + (value || ' seconds')::interval,
       'retention-archive-probe',
       1,
       jsonb_build_object('probe', 'retention-archive-probe', 'familyId', $9::text, 'ordinal', value, 'resourceType', $8::text)
from generate_series(1, $4::int) as value
on conflict (organization_id, space_id, namespace, project_id, resource_id, transaction_id, committed_at)
do update set
  status = excluded.status,
  created_at = excluded.created_at,
  created_by = excluded.created_by,
  file_count = excluded.file_count,
  payload = excluded.payload`
  },
  {
    familyId: "project-file-manifests",
    table: "platform_project_resource_file_manifests",
    sql: `insert into platform_project_resource_file_manifests
  (organization_id, space_id, namespace, project_id, resource_id, transaction_id,
   transaction_committed_at, file_id, file_name, mime_type, size_bytes, sha256,
   storage_kind, blob_ref, blob_metadata, created_at, created_by)
select $1::text, $2::text, $3::text, $6::text, $7::text,
       'archive-project-file-tx-' || value::text,
       $5::timestamptz + (value || ' seconds')::interval,
       'archive-project-file-' || value::text,
       'archive-project-file-' || value::text || '.csv',
       'text/csv',
       value::bigint,
       'archive-project-file-sha-' || value::text,
       'blob-ref',
       'probe://retention-archive/project-file/' || value::text,
       jsonb_build_object('probe', 'retention-archive-probe', 'familyId', $9::text, 'ordinal', value, 'resourceType', $8::text),
       $5::timestamptz + (value || ' seconds')::interval,
       'retention-archive-probe'
from generate_series(1, $4::int) as value
on conflict (organization_id, space_id, namespace, project_id, resource_id, transaction_id, transaction_committed_at, file_id)
do update set
  file_name = excluded.file_name,
  mime_type = excluded.mime_type,
  size_bytes = excluded.size_bytes,
  sha256 = excluded.sha256,
  storage_kind = excluded.storage_kind,
  blob_ref = excluded.blob_ref,
  blob_metadata = excluded.blob_metadata,
  created_at = excluded.created_at,
  created_by = excluded.created_by`
  },
  {
    familyId: "tool-results",
    table: "platform_tool_results",
    residualWhereSql: `organization_id = $1
      and space_id = $2
      and namespace = $3
      and payload @> '{"probe":"retention-archive-probe"}'::jsonb`,
    sql: `insert into platform_tool_results
  (organization_id, space_id, namespace, result_id, project_id, resource_id,
   resource_type, tool_name, toolbox_id, bytes, sha256, payload, created_at)
select $1::text,
       $2::text,
       $3::text,
       'archive-tool-result-' || value::text,
       $6::text,
       $7::text,
       $8::text,
       'retention-archive-probe',
       'retention-archive-probe',
       128,
       repeat('a', 64),
       jsonb_build_object(
         'probe', 'retention-archive-probe',
         'familyId', $9::text,
         'ordinal', value
       ),
       $5::timestamptz + (value || ' seconds')::interval
from generate_series(1, $4::int) as value
on conflict (organization_id, space_id, namespace, result_id) do update
  set payload = excluded.payload,
      created_at = excluded.created_at`,
  },
  {
    familyId: "transient-mcp-tool-results",
    table: "platform_tool_results",
    residualWhereSql: `organization_id = $1 and space_id = $2 and namespace = $3
      and result_id like 'archive-mcp-tool-result-%'`,
    sql: `insert into platform_tool_results
  (organization_id, space_id, namespace, result_id, project_id, resource_id,
   resource_type, tool_name, toolbox_id, bytes, sha256, payload, created_at)
select $1::text, $2::text, $3::text,
       'archive-mcp-tool-result-' || value::text, $6::text, $7::text, $8::text,
       'platform.cad.query.v1', 'platform.cad.operations', 128, repeat('a', 64),
       jsonb_build_object('probe', 'retention-archive-probe', 'familyId', $9::text,
         'result', '{"kind":"platform_operation_result","operation":{"apiName":"platform.cad.query.v1"},
           "execution":{"surface":"mcp"},"ok":true}'::jsonb),
       $5::timestamptz + (value || ' seconds')::interval
from generate_series(1, $4::int) as value`
  },
  {
    familyId: "data-connection-mirror-incomplete-generations",
    table: "platform_data_connection_mirror_generations",
    mirrorGenerationPrefix: "archive-incomplete-generation-",
    residualWhereSql: `organization_id = $1
      and space_id = $2
      and namespace = $3
      and generation_id like 'archive-incomplete-generation-%'`,
    sql: `insert into platform_data_connection_mirror_generations
  (organization_id, space_id, namespace, mirror_id, generation_id, run_id,
   target_dataset_id, mode, status, expected_row_count, staged_row_count,
   publish_event_count, created_at, expires_at)
select $1::text, $2::text, $3::text,
       'archive-incomplete-mirror-' || value::text,
       'archive-incomplete-generation-' || value::text,
       'archive-incomplete-run-' || value::text,
       'archive-dataset', 'snapshot', 'staging', 1, 0, 0,
       $5::timestamptz - interval '1 day',
       $5::timestamptz + (value || ' seconds')::interval
from generate_series(1, $4::int) as value`
  },
  {
    familyId: "data-connection-mirror-retired-generations",
    table: "platform_data_connection_mirror_generations",
    mirrorGenerationPrefix: "archive-retired-generation-",
    residualWhereSql: `organization_id = $1
      and space_id = $2
      and namespace = $3
      and generation_id like 'archive-retired-generation-%'`,
    sql: `insert into platform_data_connection_mirror_generations
  (organization_id, space_id, namespace, mirror_id, generation_id, run_id,
   target_dataset_id, mode, status, expected_row_count, staged_row_count,
   publish_event_count, created_at, expires_at)
select $1::text, $2::text, $3::text,
       'archive-retired-mirror-' || value::text,
       'archive-retired-generation-' || value::text,
       'archive-retired-run-' || value::text,
       'archive-dataset', 'snapshot', 'staging', 1, 0, 0,
       $5::timestamptz - interval '4 days',
       $5::timestamptz + interval '1 day' + (value || ' seconds')::interval
from generate_series(1, $4::int) as value`
  },
  {
    familyId: "data-connection-dataset-kernel-superseded-primitives",
    table: "platform_dataset_kernel_primitives",
    area: "data-connection",
    residualWhereSql: `organization_id = $1
      and space_id = $2
      and namespace = $3
      and primitive_id like 'archive-dataset-kernel-%'`,
    preservedWhereSql: `primitive_id in ('archive-dataset-kernel-active-view',
      'archive-dataset-kernel-current-proof', 'archive-dataset-kernel-other-project')`,
    preservedProbeRows: 3,
    sql: `with projection_ledger as (
  insert into platform_transactions
    (organization_id, space_id, namespace, area, stream, transaction_id, transaction_type, subject_id, payload, created_at)
  values ($1::text, $2::text, $3::text, 'dataset-kernel', 'write-projections',
    'archive-dataset-kernel-ledger', 'SNAPSHOT', 'data_connection_mirror:archive-dataset',
    jsonb_build_object('kind', 'platform_dataset_kernel_write_projection_ledger_entry',
      'dataset', ${mirrorProbeDataset}, 'provider', 'data_connection_mirror', 'projectionStatus', 'ready',
      'rowEventCount', 0, 'transaction', jsonb_build_object('transactionId', 'archive-dataset-kernel-active-transaction',
        'source', ${mirrorProbeSource}, 'status', 'committed')), now())
  returning transaction_seq, transaction_id, created_at
), projection_head as (
  insert into platform_dataset_kernel_projection_heads
    (organization_id, space_id, namespace, dataset_id, transaction_seq, ledger_transaction_id,
     dataset, provider, dataset_transaction_id, row_event_count, projection_status, created_at)
  select $1::text, $2::text, $3::text, 'archive-dataset', transaction_seq, transaction_id,
         ${mirrorProbeDataset}, 'data_connection_mirror', 'archive-dataset-kernel-active-transaction', 0, 'ready', created_at
  from projection_ledger
), active_view as (
  insert into platform_dataset_kernel_primitives
    (organization_id, space_id, namespace, primitive_type, primitive_id, payload, created_at, updated_at)
  values (
    $1::text,
    $2::text,
    $3::text,
    'platform_storage_kernel.primitive.active_view',
    'archive-dataset-kernel-active-view',
    jsonb_build_object(
      'dataset', ${mirrorProbeDataset},
      'transactionId', 'archive-dataset-kernel-active-transaction',
      'probe', 'retention-archive-probe',
      'familyId', $9::text
    ),
    now(),
    now()
  )
  on conflict (organization_id, space_id, namespace, primitive_type, primitive_id)
  do update set payload = excluded.payload, updated_at = excluded.updated_at
  returning 1
), preserved_proofs as (
  insert into platform_dataset_kernel_primitives
    (organization_id, space_id, namespace, primitive_type, primitive_id, payload, created_at, updated_at)
  values
    ($1::text, $2::text, $3::text, 'platform_storage_kernel.primitive.dataset_transaction',
     'archive-dataset-kernel-current-proof', jsonb_build_object('dataset', ${mirrorProbeDataset},
       'transactionId', 'archive-dataset-kernel-active-transaction', 'source', ${mirrorProbeSource}, 'status', 'committed'), now(), now()),
    ($1::text, $2::text, $3::text, 'platform_storage_kernel.primitive.dataset_transaction',
     'archive-dataset-kernel-other-project', jsonb_build_object('dataset',
       ${mirrorProbeDataset} || jsonb_build_object('projectId', 'retention-archive-other-project'),
       'transactionId', 'archive-dataset-kernel-other-transaction', 'source', ${mirrorProbeSource}, 'status', 'committed'),
     $5::timestamptz, $5::timestamptz)
)
insert into platform_dataset_kernel_primitives
  (organization_id, space_id, namespace, primitive_type, primitive_id, payload, created_at, updated_at)
select $1::text,
       $2::text,
       $3::text,
       case when value % 2 = 0
            then 'platform_storage_kernel.primitive.dataset_transaction'
            else 'platform_storage_kernel.primitive.row_event'
       end,
       'archive-dataset-kernel-' || value::text,
       jsonb_build_object(
         'dataset', ${mirrorProbeDataset},
         'transactionId', 'archive-dataset-kernel-transaction-' || value::text,
         'source', ${mirrorProbeSource},
         'recordId', 'archive-dataset-kernel-record-' || value::text,
         'probe', 'retention-archive-probe',
         'familyId', $9::text,
         'ordinal', value
       ),
       $5::timestamptz + (value || ' seconds')::interval,
       $5::timestamptz + (value || ' seconds')::interval
from generate_series(1, $4::int) as value
cross join active_view`
  },
  {
    familyId: "data-connection-mirror-schema-snapshots",
    table: "platform_data_connection_mirror_schema_snapshots",
    residualWhereSql: `organization_id = $1 and space_id = $2 and namespace = $3
      and snapshot_id like 'archive-schema-snapshot-stale-%'`,
    sql: `with current_row as (
  insert into platform_data_connection_mirror_schema_snapshots
    (organization_id, space_id, namespace, snapshot_id, mirror_id, run_id, project_id,
     resource_id, resource_type, source_id, source_instance_id, mode, target_dataset_id,
     target_object_type_id, schema_version, schema_digest, previous_schema_digest,
     field_fingerprint, previous_field_fingerprint, change_status, artifact_count,
     field_count, recorded_at, payload)
  values ($1::text, $2::text, $3::text, 'archive-schema-snapshot-current',
          'archive-schema-mirror', 'archive-schema-run-current', $6::text, $7::text, $8::text,
          'archive-source', 'archive-source-instance', 'snapshot', 'archive-dataset',
          'archive-object-type', 'archive-schema-version', 'archive-schema-digest-current', null,
          'archive-field-fingerprint-current', null, 'changed', 1, 3, now(),
          jsonb_build_object('probe', 'retention-archive-probe', 'familyId', $9::text, 'current', true))
  on conflict (organization_id, space_id, namespace, snapshot_id)
  do update set recorded_at = excluded.recorded_at, payload = excluded.payload
  returning 1
)
insert into platform_data_connection_mirror_schema_snapshots
  (organization_id, space_id, namespace, snapshot_id, mirror_id, run_id, project_id,
   resource_id, resource_type, source_id, source_instance_id, mode, target_dataset_id,
   target_object_type_id, schema_version, schema_digest, previous_schema_digest,
   field_fingerprint, previous_field_fingerprint, change_status, artifact_count,
   field_count, recorded_at, payload)
select $1::text, $2::text, $3::text,
       'archive-schema-snapshot-stale-' || value::text,
       'archive-schema-mirror', 'archive-schema-run-' || value::text,
       $6::text, $7::text, $8::text, 'archive-source', 'archive-source-instance',
       'snapshot', 'archive-dataset', 'archive-object-type', 'archive-schema-version',
       'archive-schema-digest-' || value::text, null,
       'archive-field-fingerprint-' || value::text, null,
       case when value = 1 then 'first_seen' else 'changed' end,
       1, 3, $5::timestamptz + (value || ' seconds')::interval,
       jsonb_build_object('probe', 'retention-archive-probe', 'familyId', $9::text, 'ordinal', value)
from generate_series(1, $4::int) as value
cross join current_row`
  },
  {
    familyId: "data-connection-mirror-schema-reviews",
    table: "platform_data_connection_mirror_schema_reviews",
    residualWhereSql: `organization_id = $1 and space_id = $2 and namespace = $3
      and review_id like 'archive-schema-review-%'`,
    sql: `insert into platform_data_connection_mirror_schema_reviews
  (organization_id, space_id, namespace, review_id, mirror_id, run_id, project_id,
   resource_id, resource_type, source_id, source_instance_id, status, change_status,
   field_fingerprint, previous_field_fingerprint, schema_digest, previous_schema_digest,
   requested_at, decided_at, payload)
select $1::text, $2::text, $3::text, 'archive-schema-review-' || value::text,
       'archive-schema-mirror', 'archive-schema-run-' || value::text,
       $6::text, $7::text, $8::text, 'archive-source', 'archive-source-instance',
       'approved', 'changed', 'archive-field-fingerprint-' || value::text, null,
       'archive-schema-digest-' || value::text, null,
       $5::timestamptz + (value || ' seconds')::interval,
       $5::timestamptz + (value || ' seconds')::interval,
       jsonb_build_object('probe', 'retention-archive-probe', 'familyId', $9::text, 'ordinal', value)
from generate_series(1, $4::int) as value`
  },
  {
    familyId: "data-connection-writeback-terminal-proposals",
    table: "platform_data_connection_writeback_proposals",
    residualWhereSql: `organization_id = $1 and space_id = $2 and namespace = $3
      and proposal_id like 'archive-writeback-terminal-%'`,
    sql: `insert into platform_data_connection_writeback_proposals
  (organization_id, space_id, namespace, proposal_id, status, project_id,
   resource_id, resource_type, source_type_id, source_id, object_ref,
   operation_id, execution_operation_id, action, execution_mode, target,
   dry_run, approval_required, record_count, blocked_count, completed_count,
   created_at, updated_at, decided_at, executed_at, reconciled_at,
   next_retry_at, payload)
select $1::text, $2::text, $3::text,
       'archive-writeback-terminal-' || value::text,
       case when value % 3 = 0 then 'rejected'
            when value % 3 = 1 then 'blocked'
            else 'execution_recorded' end,
       $6::text, $7::text, $8::text, 'archive-source-type', 'archive-source',
       'archive-object-' || value::text, 'archive-operation-' || value::text,
       'archive-execution-' || value::text, 'update', 'live_write',
       'archive-target', false, true, 1,
       case when value % 3 = 1 then 1 else 0 end,
       case when value % 3 = 2 then 1 else 0 end,
       $5::timestamptz + (value || ' seconds')::interval,
       $5::timestamptz + (value || ' seconds')::interval,
       $5::timestamptz + (value || ' seconds')::interval,
       case when value % 3 = 2 then $5::timestamptz + (value || ' seconds')::interval else null end,
       case when value % 3 = 2 then $5::timestamptz + (value || ' seconds')::interval else null end,
       null,
       jsonb_build_object('probe', 'retention-archive-probe', 'familyId', $9::text,
         'ordinal', value, 'resourceType', $8::text)
from generate_series(1, $4::int) as value`
  },
  {
    familyId: "data-connection-source-mirror-resolved-alerts",
    table: "platform_data_connection_source_mirror_alerts",
    residualWhereSql: `organization_id = $1 and space_id = $2 and namespace = $3
      and alert_id like 'archive-source-alert-resolved-%'`,
    sql: `insert into platform_data_connection_source_mirror_alerts
  (organization_id, space_id, namespace, alert_id, project_id, resource_id,
   resource_type, source_id, status, severity, payload, opened_at, changed_at, resolved_at)
select $1::text, $2::text, $3::text,
       'archive-source-alert-resolved-' || value::text,
       $6::text, $7::text, $8::text, 'archive-source', 'resolved', 'attention',
       jsonb_build_object('probe', 'retention-archive-probe', 'familyId', $9::text,
         'ordinal', value, 'resourceType', $8::text),
       $5::timestamptz + (value || ' seconds')::interval,
       $5::timestamptz + (value || ' seconds')::interval,
       $5::timestamptz + (value || ' seconds')::interval
from generate_series(1, $4::int) as value`
  },
  {
    familyId: "data-connection-source-mirror-alert-events",
    table: "platform_data_connection_source_mirror_alert_events",
    sql: `insert into platform_data_connection_source_mirror_alert_events
  (organization_id, space_id, namespace, event_id, alert_id, project_id, resource_id,
   resource_type, source_id, action, severity, payload, event_timestamp)
select $1::text, $2::text, $3::text, 'archive-source-alert-event-' || value::text,
       'archive-source-alert-' || value::text, $6::text, $7::text, $8::text,
       'archive-source', 'resolved', 'attention',
       jsonb_build_object('probe', 'retention-archive-probe', 'familyId', $9::text, 'ordinal', value,
         'resourceType', $8::text),
       $5::timestamptz + (value || ' seconds')::interval
from generate_series(1, $4::int) as value`
  },
  {
    familyId: "data-connection-source-mirror-alert-notifications",
    table: "platform_data_connection_source_mirror_alert_notifications",
    sql: `insert into platform_data_connection_source_mirror_alert_notifications
  (organization_id, space_id, namespace, notification_id, subscription_id, alert_id,
   event_id, project_id, resource_id, resource_type, source_id, user_id, severity,
   action, payload, delivered_at)
select $1::text, $2::text, $3::text, 'archive-source-alert-note-' || value::text,
       'archive-source-subscription', 'archive-source-alert-' || value::text,
       'archive-source-alert-event-' || value::text, $6::text, $7::text, $8::text,
       'archive-source', 'archive-user', 'attention', 'opened',
       jsonb_build_object('probe', 'retention-archive-probe', 'familyId', $9::text, 'ordinal', value,
         'resourceType', $8::text),
       $5::timestamptz + (value || ' seconds')::interval
from generate_series(1, $4::int) as value`
  },
  {
    familyId: "data-connection-stream-resolved-alerts",
    table: "platform_data_connection_stream_alerts",
    residualWhereSql: `organization_id = $1 and space_id = $2 and namespace = $3
      and alert_id like 'archive-stream-alert-resolved-%'`,
    sql: `insert into platform_data_connection_stream_alerts
  (organization_id, space_id, namespace, alert_id, project_id, stream_id,
   resource_id, source_id, sync_id, status, severity, payload,
   opened_at, changed_at, resolved_at)
select $1::text, $2::text, $3::text,
       'archive-stream-alert-resolved-' || value::text,
       $6::text, 'archive-stream', $7::text, 'archive-source', 'archive-sync',
       'resolved', 'attention',
       jsonb_build_object('probe', 'retention-archive-probe', 'familyId', $9::text,
         'ordinal', value, 'resourceType', $8::text),
       $5::timestamptz + (value || ' seconds')::interval,
       $5::timestamptz + (value || ' seconds')::interval,
       $5::timestamptz + (value || ' seconds')::interval
from generate_series(1, $4::int) as value`
  },
  {
    familyId: "data-connection-stream-records",
    table: "platform_data_connection_stream_records",
    sql: `insert into platform_data_connection_stream_records
  (organization_id, space_id, namespace, record_id, stream_id, project_id, resource_id,
   source_id, sync_id, partition_id, checkpoint_kind, source_checkpoint, schema_digest,
   storage_tier, payload, received_at, archived_at)
select $1::text, $2::text, $3::text, 'archive-stream-record-' || value::text,
       'archive-stream', $6::text, $7::text, 'archive-source', 'archive-sync', 0,
       'kafka_offset', value::text, 'archive-schema-digest', 'cold',
       jsonb_build_object('probe', 'retention-archive-probe', 'familyId', $9::text, 'ordinal', value,
         'resourceType', $8::text),
       $5::timestamptz + (value || ' seconds')::interval,
       $5::timestamptz + (value || ' seconds')::interval
from generate_series(1, $4::int) as value`
  },
  {
    familyId: "data-connection-stream-alert-events",
    table: "platform_data_connection_stream_alert_events",
    sql: `insert into platform_data_connection_stream_alert_events
  (organization_id, space_id, namespace, event_id, alert_id, project_id, stream_id,
   resource_id, source_id, sync_id, action, severity, payload, event_timestamp)
select $1::text, $2::text, $3::text, 'archive-stream-alert-event-' || value::text,
       'archive-stream-alert-' || value::text, $6::text, 'archive-stream', $7::text,
       'archive-source', 'archive-sync', 'resolved', 'attention',
       jsonb_build_object('probe', 'retention-archive-probe', 'familyId', $9::text, 'ordinal', value,
         'resourceType', $8::text),
       $5::timestamptz + (value || ' seconds')::interval
from generate_series(1, $4::int) as value`
  },
  {
    familyId: "data-connection-stream-alert-notifications",
    table: "platform_data_connection_stream_alert_notifications",
    sql: `insert into platform_data_connection_stream_alert_notifications
  (organization_id, space_id, namespace, notification_id, subscription_id, alert_id,
   event_id, project_id, stream_id, resource_id, source_id, sync_id, user_id, severity,
   action, payload, delivered_at)
select $1::text, $2::text, $3::text, 'archive-stream-alert-note-' || value::text,
       'archive-stream-subscription', 'archive-stream-alert-' || value::text,
       'archive-stream-alert-event-' || value::text, $6::text, 'archive-stream', $7::text,
       'archive-source', 'archive-sync', 'archive-user', 'attention', 'opened',
       jsonb_build_object('probe', 'retention-archive-probe', 'familyId', $9::text, 'ordinal', value,
         'resourceType', $8::text),
       $5::timestamptz + (value || ' seconds')::interval
from generate_series(1, $4::int) as value`
  },
  {
    familyId: "data-connection-stale-source-accesses",
    table: "platform_data_connection_source_accesses",
    residualWhereSql: `organization_id = $1 and space_id = $2 and namespace = $3
      and actor like 'archive-source-access-actor-%'`,
    sql: `insert into platform_data_connection_source_accesses
  (organization_id, space_id, namespace, project_id, actor, source_id, last_viewed_at)
select $1::text, $2::text, $3::text, $6::text,
       'archive-source-access-actor-' || value::text,
       'archive-source-access-source-' || value::text,
       $5::timestamptz + (value || ' seconds')::interval
from generate_series(1, $4::int) as value`
  },
  {
    familyId: "marketplace-dataset-kernel-superseded-primitives",
    table: "platform_dataset_kernel_primitives",
    area: "marketplace",
    residualWhereSql: `organization_id = $1 and space_id = $2 and namespace = $3
      and primitive_id like 'archive-marketplace-kernel-proof-%'`,
    sql: `${marketplaceProbeSuccessor}
insert into platform_dataset_kernel_primitives
  (organization_id, space_id, namespace, primitive_type, primitive_id, payload, created_at, updated_at)
select $1::text, $2::text, $3::text,
       case when value % 2 = 0 then 'platform_storage_kernel.primitive.dataset_transaction'
            else 'platform_storage_kernel.primitive.row_event' end,
       'archive-marketplace-kernel-proof-' || value::text,
       jsonb_build_object('dataset', ${marketplaceProbeDataset},
         'transactionId', 'archive-marketplace-transaction-' || value::text,
         'source', jsonb_build_object('provider', 'marketplace_installation'),
         'recordId', 'archive-marketplace-record-' || value::text,
         'probe', 'retention-archive-probe', 'familyId', 'marketplace-dataset-kernel-superseded-primitives', 'ordinal', value),
       $5::timestamptz + (value || ' seconds')::interval,
       $5::timestamptz + (value || ' seconds')::interval
from generate_series(1, $4::int) as value`
  },
  {
    familyId: "marketplace-dataset-kernel-superseded-lineage",
    table: "platform_dataset_kernel_primitives",
    area: "marketplace",
    residualWhereSql: `organization_id = $1 and space_id = $2 and namespace = $3
      and primitive_id like 'archive-marketplace-kernel-lineage-%'`,
    sql: `${marketplaceProbeSuccessor}
insert into platform_dataset_kernel_primitives
  (organization_id, space_id, namespace, primitive_type, primitive_id, payload, created_at, updated_at)
select $1::text, $2::text, $3::text, 'platform_storage_kernel.primitive.lineage_contract',
       'archive-marketplace-kernel-lineage-' || value::text,
       jsonb_build_object('downstream', jsonb_build_array(${marketplaceProbeDataset}),
         'upstream', jsonb_build_array(jsonb_build_object('provider', 'marketplace_installation',
           'runId', 'archive-marketplace-lineage-run-' || value::text)),
         'probe', 'retention-archive-probe', 'familyId', 'marketplace-dataset-kernel-superseded-lineage', 'ordinal', value),
       $5::timestamptz + (value || ' seconds')::interval,
       $5::timestamptz + (value || ' seconds')::interval
from generate_series(1, $4::int) as value`
  },
  {
    familyId: "agent-terminal-jobs",
    table: "platform_agent_job_terminal_history",
    sql: `insert into platform_agent_job_terminal_history
  (organization_id, space_id, namespace, job_id, agent_id, job_type, status, project_id, resource_id,
   resource_type, suite_id, priority, attempts, max_attempts, queued_at, started_at, completed_at,
   canceled_at, terminal_at, updated_at, updated_by, payload)
select $1::text, $2::text, $3::text,
       'archive-agent-job-' || value::text,
       $10::text,
       'run',
       'completed',
       $6::text, $7::text, $8::text,
       null,
       50,
       1,
       1,
       $5::timestamptz + (value || ' seconds')::interval,
       $5::timestamptz + (value || ' seconds')::interval,
       $5::timestamptz + (value || ' seconds')::interval,
       null,
       $5::timestamptz + (value || ' seconds')::interval,
       $5::timestamptz + (value || ' seconds')::interval,
       'retention-archive-probe',
       jsonb_build_object('probe', 'retention-archive-probe', 'familyId', $9::text, 'ordinal', value)
from generate_series(1, $4::int) as value`
  },
  {
    familyId: "agent-terminal-dynamic-nodes",
    table: "platform_agent_runtime_dynamic_node_terminal_history",
    sql: `insert into platform_agent_runtime_dynamic_node_terminal_history
  (organization_id, space_id, namespace, queue_item_id, owner_job_id, agent_id, project_id,
   resource_id, resource_type, node_id, kind, reason, status, priority, queued_at,
   terminal_at, updated_at, work_item, standalone_execution, payload)
select $1::text, $2::text, $3::text,
       'archive-dynamic-node-' || value::text,
       'archive-agent-job-' || value::text,
       $10::text,
       $6::text,
       $7::text,
       $8::text,
       'archive-node-' || value::text,
       'tool_call',
       'retention-archive-probe',
       'completed',
       50,
       $5::timestamptz + (value || ' seconds')::interval,
       $5::timestamptz + (value || ' seconds')::interval,
       $5::timestamptz + (value || ' seconds')::interval,
       jsonb_build_object('probe', 'retention-archive-probe', 'ordinal', value),
       jsonb_build_object('enabled', false),
       jsonb_build_object('probe', 'retention-archive-probe', 'familyId', $9::text, 'ordinal', value)
from generate_series(1, $4::int) as value
on conflict (organization_id, space_id, namespace, queue_item_id, terminal_at)
do update set
  reason = excluded.reason,
  status = excluded.status,
  updated_at = excluded.updated_at,
  work_item = excluded.work_item,
  standalone_execution = excluded.standalone_execution,
  payload = excluded.payload`
  },
  {
    familyId: "execution-attempts",
    table: "platform_execution_attempts",
    sql: `with kind as (
  insert into platform_execution_kinds
    (organization_id, space_id, namespace, kind_id, display_name, description, scope, lifecycle,
     allowed_statuses, terminal_statuses, default_max_attempts, json_schema, metadata, created_at, updated_at)
  values
    ($1::text, $2::text, $3::text, 'platform.probe.execution', 'Retention archive probe',
     'Synthetic execution kind used only inside the rolled-back retention archive probe.',
     'platform', 'run', array['running', 'completed', 'failed']::text[],
     array['completed', 'failed']::text[], 1, '{}'::jsonb,
     jsonb_build_object('probe', 'retention-archive-probe'), $5::timestamptz, $5::timestamptz)
  on conflict (organization_id, space_id, namespace, kind_id)
  do update set updated_at = excluded.updated_at
  returning 1
), heads as (
  insert into platform_executions
    (organization_id, space_id, namespace, execution_id, kind_id, project_id, resource_id, status,
     current_attempt, max_attempts, priority, queued_at, started_at, finished_at, body, metadata,
     revision, created_at, created_by, updated_at, updated_by)
  select $1::text, $2::text, $3::text,
         'archive-execution-attempt-' || value::text,
         'platform.probe.execution', null, $7::text, 'completed', 1, 1, 0,
         $5::timestamptz + (value || ' seconds')::interval,
         $5::timestamptz + (value || ' seconds')::interval,
         $5::timestamptz + (value || ' seconds')::interval,
         jsonb_build_object(
           'probe', 'retention-archive-probe',
           'familyId', $9::text,
           'ordinal', value,
           'projectId', $6::text,
           'resourceType', $8::text
         ),
         jsonb_build_object('probe', 'retention-archive-probe'), 1,
         $5::timestamptz + (value || ' seconds')::interval, 'retention-archive-probe',
         $5::timestamptz + (value || ' seconds')::interval, 'retention-archive-probe'
  from generate_series(1, $4::int) as value
  cross join kind
  on conflict (organization_id, space_id, namespace, execution_id)
  do update set body = excluded.body, metadata = excluded.metadata, updated_at = excluded.updated_at
  returning execution_id, current_attempt as attempt, started_at, body, metadata, created_at, updated_at, updated_by
), refs as (
  insert into platform_execution_attempt_refs
    (organization_id, space_id, namespace, execution_id, attempt, attempt_started_at, claimed_at)
  select $1::text, $2::text, $3::text, execution_id, attempt, started_at, created_at
  from heads
  on conflict (organization_id, space_id, namespace, execution_id, attempt)
  do update set attempt_started_at = excluded.attempt_started_at
  returning execution_id, attempt, attempt_started_at
)
insert into platform_execution_attempts
  (organization_id, space_id, namespace, execution_id, attempt, kind_id, status, started_at, finished_at,
   body, metadata, created_at, updated_at, updated_by)
select $1::text, $2::text, $3::text, heads.execution_id, heads.attempt, 'platform.probe.execution',
       'completed', refs.attempt_started_at, refs.attempt_started_at, heads.body, heads.metadata,
       heads.created_at, heads.updated_at, heads.updated_by
from heads
join refs using (execution_id, attempt)
on conflict (organization_id, space_id, namespace, execution_id, attempt, started_at) do nothing`
  },
  {
    familyId: mcpResultBindingRetentionId,
    table: "platform_executions",
    residualWhereSql: mcpBindingProbeScope,
    sql: `with kind as (
  insert into platform_execution_kinds
    (organization_id, space_id, namespace, kind_id, display_name, scope, lifecycle, allowed_statuses, terminal_statuses)
  values ($1::text, $2::text, $3::text, 'mcp.oauth.result-scope', 'MCP result binding', 'platform', 'run', '{bound}', '{bound}')
  on conflict (organization_id, space_id, namespace, kind_id) do update set display_name = excluded.display_name
  returning kind_id
), fixtures as (
  select jsonb_build_object('version', 1, 'resultId', 'archive-probe-binding-' || value::text,
    'credential', jsonb_build_object('kind', 'mcp_oauth', 'organizationId', $1::text, 'spaceId', $2::text,
      'namespace', $3::text, 'expiresAt', to_char(($5::timestamptz + interval '1 minute') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))) as body
  from generate_series(1, $4::int) as value
), blobs as (
  insert into platform_execution_payload_blobs
    (organization_id, space_id, namespace, payload_digest, payload, logical_bytes)
  select $1::text, $2::text, $3::text, encode(sha256(jsonb_send(body)), 'hex'), body, octet_length(jsonb_send(body))
  from fixtures returning payload_digest, payload
), bindings as (
  insert into platform_executions
    (organization_id, space_id, namespace, execution_id, kind_id, status, current_attempt, max_attempts,
     queued_at, finished_at, body_digest, metadata, created_at, updated_at)
  select $1::text, $2::text, $3::text, 'mcp/oauth/result-scope/' || (payload ->> 'resultId'),
     kind.kind_id, 'bound', 1, 1, $5::timestamptz, $5::timestamptz, payload_digest,
     '{"probe":"retention-archive-probe"}'::jsonb, $5::timestamptz, $5::timestamptz
  from blobs cross join kind returning organization_id, space_id, namespace, execution_id, kind_id, finished_at, body_digest
), refs as (
  insert into platform_execution_attempt_refs (organization_id, space_id, namespace, execution_id, attempt, attempt_started_at)
  select organization_id, space_id, namespace, execution_id, 1, finished_at from bindings
  returning organization_id, space_id, namespace, execution_id, attempt, attempt_started_at
)
insert into platform_execution_attempts
  (organization_id, space_id, namespace, execution_id, attempt, kind_id, status, started_at, finished_at,
   body_digest, created_at, updated_at)
select organization_id, space_id, namespace, execution_id, refs.attempt, kind_id, 'bound', refs.attempt_started_at,
       finished_at, body_digest, finished_at, finished_at
from bindings join refs using (organization_id, space_id, namespace, execution_id)`
  },
  {
    familyId: "marketplace-installations",
    table: "platform_marketplace_installations",
    residualWhereSql: `organization_id = $1
      and space_id = $2
      and namespace = $3
      and installation_id like 'archive-marketplace-installation-%'`,
    sql: `insert into platform_marketplace_installations
  (organization_id, space_id, namespace, installation_id, product_id, product_name,
   version, project_id, project_name, status, installed_at, installed_by, payload)
select $1::text,
       $2::text,
       $3::text,
       'archive-marketplace-installation-' || value::text,
       'archive-marketplace-product',
       'Retention Archive Probe Product',
       '1.0.0',
       $6::text,
       'Retention Archive Probe Project',
       'uninstalled',
       $5::timestamptz + (value || ' seconds')::interval,
       'retention-archive-probe',
       jsonb_build_object(
         'probe', 'retention-archive-probe',
         'familyId', 'marketplace-installations',
         'ordinal', value,
         'projectId', $6::text
       )
from generate_series(1, $4::int) as value
on conflict (organization_id, space_id, namespace, installation_id)
do update set
  status = excluded.status,
  installed_at = excluded.installed_at,
  payload = excluded.payload`
  },
  {
    familyId: "resource-kernel-terminal-versions",
    table: "platform_resource_versions",
    residualWhereSql: `organization_id = $1
      and space_id = $2
      and namespace = $3
      and resource_id = 'project-resource/retention-archive-project/retention-archive-resource'
      and kind_id = 'platform.project-resource'`,
    sql: `with kind as (
  insert into platform_resource_kinds
    (organization_id, space_id, namespace, kind_id, display_name, description,
     scope, lifecycle, current_schema_version, json_schema, metadata, created_at, updated_at)
  values
    ($1::text, $2::text, $3::text, 'platform.project-resource', 'Project resource',
     'Synthetic Resource Kernel kind used only inside the rolled-back retention archive probe.',
     'project', 'versioned', 1,
     '{"type":"object"}'::jsonb,
     jsonb_build_object('probe', 'retention-archive-probe'),
     $5::timestamptz, $5::timestamptz)
  on conflict (organization_id, space_id, namespace, kind_id)
  do update set updated_at = excluded.updated_at
  returning 1
), project as (
  insert into platform_projects
    (organization_id, space_id, namespace, project_id, name, status, icon,
     tags, members, metadata, payload, created_at, created_by, updated_at, updated_by)
  values
    ($1::text, $2::text, $3::text, $6::text, 'Retention Archive Probe Project',
     'active', 'folder', '[]'::jsonb, '[]'::jsonb,
     jsonb_build_object('probe', 'retention-archive-probe'),
     jsonb_build_object('projectId', $6::text, 'probe', 'retention-archive-probe'),
     $5::timestamptz, 'retention-archive-probe', $5::timestamptz, 'retention-archive-probe')
  on conflict (organization_id, space_id, namespace, project_id)
  do update set updated_at = excluded.updated_at
  returning 1
), resource as (
  insert into platform_resources
    (organization_id, space_id, namespace, resource_id, kind_id, project_id, name, status,
     schema_version, revision, body, metadata, created_at, created_by, updated_at, updated_by, archived_at)
  select $1::text, $2::text, $3::text,
         'project-resource/retention-archive-project/retention-archive-resource',
         'platform.project-resource', $6::text, 'Retention Archive Probe Resource', 'archived',
         1, $4::bigint + 1,
         jsonb_build_object(
           'projectId', $6::text,
           'resourceId', $7::text,
           'resourceType', $8::text,
           'status', 'archived',
           'metadata', jsonb_build_object('probe', 'retention-archive-probe', 'rows', $4::int)
         ),
         jsonb_build_object('probe', 'retention-archive-probe', 'rows', $4::int),
         $5::timestamptz, 'retention-archive-probe', $5::timestamptz, 'retention-archive-probe', $5::timestamptz
  from kind
  cross join project
  on conflict (organization_id, space_id, namespace, resource_id)
  do update set status = excluded.status, revision = excluded.revision, updated_at = excluded.updated_at
  returning 1
)
insert into platform_resource_versions
  (organization_id, space_id, namespace, resource_id, revision, kind_id, project_id, name, status,
   schema_version, body, metadata, change_kind, changed_at, changed_by)
select $1::text, $2::text, $3::text,
       'project-resource/retention-archive-project/retention-archive-resource',
       value::bigint,
       'platform.project-resource',
       $6::text,
       'Retention Archive Probe Resource',
       'archived',
       1,
       jsonb_build_object(
         'projectId', $6::text,
         'resourceId', $7::text,
         'resourceType', $8::text,
       'status', 'archived',
         'metadata', jsonb_build_object('probe', 'retention-archive-probe', 'rows', $4::int)
       ),
       jsonb_build_object('probe', 'retention-archive-probe', 'rows', $4::int),
       case when value = 1 then 'created' else 'updated' end,
       $5::timestamptz + (value || ' seconds')::interval,
       'retention-archive-probe'
from resource
cross join generate_series(1, $4::int) as value
on conflict (organization_id, space_id, namespace, resource_id, revision) do nothing`
  },
  {
    familyId: "workflow-lineage-relationships",
    table: "platform_workflow_lineage_relationship_tombstones",
    sql: `insert into platform_workflow_lineage_relationship_tombstones
  (organization_id, space_id, namespace, runtime_id, relationship_id, tombstoned_at, from_node_id,
   to_node_id, relation_type, label, branch_state, deleted_at, updated_at, updated_by, payload)
select $1::text, $2::text, $3::text,
       $10::text,
       'archive-relationship-tombstone-' || value::text,
       $5::timestamptz + (value || ' seconds')::interval,
       'archive-from-node-' || value::text,
       'archive-to-node-' || value::text,
       'depends_on',
       'Archive probe relationship tombstone ' || value::text,
       'main',
       $5::timestamptz + (value || ' seconds')::interval,
       $5::timestamptz + (value || ' seconds')::interval,
       'retention-archive-probe',
       jsonb_build_object('probe', 'retention-archive-probe', 'familyId', $9::text, 'ordinal', value, 'projectId', $6::text, 'resourceId', $7::text, 'resourceType', $8::text)
from generate_series(1, $4::int) as value`
  },
  {
    familyId: "workflow-lineage-removed-edges",
    table: "platform_workflow_lineage_removed_edge_tombstones",
    sql: `insert into platform_workflow_lineage_removed_edge_tombstones
  (organization_id, space_id, namespace, runtime_id, edge_id, tombstoned_at,
   updated_at, updated_by, payload)
select $1::text, $2::text, $3::text,
       $10::text,
       'archive-removed-edge-tombstone-' || value::text,
       $5::timestamptz + (value || ' seconds')::interval,
       $5::timestamptz + (value || ' seconds')::interval,
       'retention-archive-probe',
       jsonb_build_object('probe', 'retention-archive-probe', 'familyId', $9::text, 'ordinal', value, 'projectId', $6::text, 'resourceId', $7::text, 'resourceType', $8::text)
from generate_series(1, $4::int) as value
on conflict (organization_id, space_id, namespace, runtime_id, edge_id, tombstoned_at)
do update set
  updated_at = excluded.updated_at,
  updated_by = excluded.updated_by,
  payload = excluded.payload`
  }
];

export const retentionArchiveProbeFixtureTables = retentionArchiveProbeFixtureStatements.map((statement) => statement.table);

function printHelp() {
  console.log([
    "Foundry PostgreSQL retention archive high-cardinality probe",
    "",
    "Usage:",
    "  node tools/database/run_foundry_platform_db_retention_archive_probe.mjs",
    "  node tools/database/run_foundry_platform_db_retention_archive_probe.mjs --yes --strict",
    "  node tools/database/run_foundry_platform_db_retention_archive_probe.mjs --yes --rows 5000 --limit 5000",
    "  node tools/database/run_foundry_platform_db_retention_archive_probe.mjs --yes --family execution-attempts --keep-artifacts",
    "  node tools/database/run_foundry_platform_db_retention_archive_probe.mjs --help",
    "  node --test tools/database/run_foundry_platform_db_retention_archive_probe.test.mjs",
    "",
    "Behavior:",
    "  Defaults to dry-run. It prints the fixture/export plan without touching PostgreSQL.",
    "  With --yes, writes stale fixture rows inside one transaction, exports them through db:retention:archive,",
    "  verifies manifest and JSONL probe-row counts, rolls the fixture transaction back, VACUUM ANALYZE runs touched tables, and checks residual rows.",
    "  Fixture coverage includes every non-core watched retention family across Auth, project-file, operational history, and tombstone tables.",
    "  With schema 96, the project-file manifest probe also verifies shared byte archives, garbage collection, and SQL recovery.",
    "  Archive files are temporary by default; pass --keep-artifacts to keep the generated manifest and JSONL files.",
    "",
    "Exit codes:",
    "  0  Probe dry-run or execution completed. With --strict, status is ok.",
    "  1  Probe failed or strict mode found incomplete archive evidence.",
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

export function parseRetentionArchiveProbeArgs(args) {
  return {
    execute: args.includes("--yes"),
    strict: args.includes("--strict"),
    keepArtifacts: args.includes("--keep-artifacts"),
    rows: positiveIntegerArg(args, "--rows", defaultRetentionArchiveProbeOptions.rows),
    limitRows: positiveIntegerArg(args, "--limit", defaultRetentionArchiveProbeOptions.limitRows),
    familyIds: stringListArgs(args, "--family"),
    outputDir: stringArg(args, "--output-dir", defaultRetentionArchiveProbeOptions.outputDir)
  };
}

function selectedFixtureStatements(familyIds = []) {
  const selected = new Set(familyIds.filter(Boolean));
  if (!selected.size) return retentionArchiveProbeFixtureStatements;
  const fixtures = retentionArchiveProbeFixtureStatements.filter((statement) => selected.has(statement.familyId));
  if (fixtures.length !== selected.size) {
    const known = new Set(fixtures.map((statement) => statement.familyId));
    throw new Error(`Unknown retention archive probe fixture families: ${[...selected].filter((id) => !known.has(id)).join(", ")}.`);
  }
  return fixtures;
}

export function buildRetentionArchiveProbePlan(options = {}) {
  const rows = Math.max(1, Math.floor(Number(options.rows ?? defaultRetentionArchiveProbeOptions.rows)));
  const limitRows = Math.max(1, Math.floor(Number(options.limitRows ?? rows)));
  if (!Number.isSafeInteger(rows) || !Number.isSafeInteger(limitRows) || rows > limitRows) {
    throw new Error("A complete retention archive probe requires --limit to be at least --rows.");
  }
  const fixtureStatements = selectedFixtureStatements(options.familyIds);
  return {
    status: fixtureStatements.length ? "ready" : "noop",
    execute: Boolean(options.execute),
    strict: Boolean(options.strict),
    rows,
    limitRows,
    expectedProbeRowsPerFamily: rows,
    keepArtifacts: Boolean(options.keepArtifacts),
    tenant: {
      organizationId: PROBE_ORGANIZATION_ID,
      spaceId: PROBE_SPACE_ID,
      namespace: PROBE_NAMESPACE
    },
    outputDir: options.outputDir ?? defaultRetentionArchiveProbeOptions.outputDir,
    familyIds: fixtureStatements.map((statement) => statement.familyId),
    fixtureTables: fixtureStatements.map((statement) => statement.table),
    fixtureRows: fixtureStatements.map((statement) => ({
      familyId: statement.familyId,
      table: statement.table,
      rows
    }))
  };
}

export function retentionArchiveProbeFixtureSql(familyId) {
  const statement = retentionArchiveProbeFixtureStatements.find((item) => item.familyId === familyId);
  if (!statement) throw new Error(`Unknown retention archive probe fixture family: ${familyId}`);
  return statement.sql;
}

async function setTenantContext(client) {
  await client.query(
    "select set_config('foundry.organization_id', $1, false), set_config('foundry.space_id', $2, false)",
    [PROBE_ORGANIZATION_ID, PROBE_SPACE_ID]
  );
}

function fixtureParams(statement, rows) {
  const params = [
    PROBE_ORGANIZATION_ID,
    PROBE_SPACE_ID,
    PROBE_NAMESPACE,
    rows,
    PROBE_STALE_AT,
    PROBE_PROJECT_ID,
    PROBE_RESOURCE_ID,
    PROBE_RESOURCE_TYPE,
    statement.familyId
  ];
  if (
    statement.familyId === "agent-terminal-jobs"
    || statement.familyId === "agent-terminal-dynamic-nodes"
  ) {
    return [...params, PROBE_AGENT_ID].slice(0, maximumFixtureParameter(statement.sql));
  }
  if (
    statement.familyId === "workflow-lineage-relationships"
    || statement.familyId === "workflow-lineage-removed-edges"
  ) {
    return [...params, PROBE_RUNTIME_ID].slice(0, maximumFixtureParameter(statement.sql));
  }
  if (
    statement.familyId === "auth-sessions"
    || statement.familyId === "auth-events"
    || statement.familyId === "support-admin-contact-requests"
  ) {
    return [...params, PROBE_USER_ID].slice(0, maximumFixtureParameter(statement.sql));
  }
  return params.slice(0, maximumFixtureParameter(statement.sql));
}

async function seedProjectFileBranchHead(client, plan) {
  if (!plan.familyIds.some((id) => id === "project-file-transactions" || id === "project-file-manifests")) return;
  await client.query(`with head as (
    insert into platform_project_resource_file_transactions
      (organization_id, space_id, namespace, project_id, resource_id, transaction_id,
       transaction_type, status, committed_at, created_at, created_by, file_count, payload)
    values ($1,$2,$3,$4,$5,'archive-project-file-snapshot','SNAPSHOT','committed',now(),now(),
      'retention-archive-probe',0,jsonb_build_object('probe','retention-archive-probe'))
    returning transaction_id, committed_at
  ), refs as (
    insert into platform_project_resource_file_transaction_refs
      (organization_id, space_id, namespace, project_id, resource_id, transaction_id, transaction_committed_at)
    select $1,$2,$3,$4,$5,head.transaction_id,head.committed_at from head
    union all
    select $1,$2,$3,$4,$5,'archive-project-file-tx-' || value, $6::timestamptz + (value || ' seconds')::interval
    from generate_series(1,$7::int) fixture(value)
    returning transaction_id, transaction_committed_at
  )
  insert into platform_project_resource_file_branches
    (organization_id, space_id, namespace, project_id, resource_id, branch_name, transaction_id, transaction_committed_at,
     created_at, created_by, updated_at, updated_by, payload)
  select $1,$2,$3,$4,$5,'master',refs.transaction_id,refs.transaction_committed_at,now(),
    'retention-archive-probe',now(),'retention-archive-probe',jsonb_build_object('probe','retention-archive-probe')
  from refs where refs.transaction_id = 'archive-project-file-snapshot'`,
  [PROBE_ORGANIZATION_ID, PROBE_SPACE_ID, PROBE_NAMESPACE, PROBE_PROJECT_ID, PROBE_RESOURCE_ID, PROBE_STALE_AT, plan.rows]);
}

function sharedFileProbeSha(value) {
  return createHash("sha256").update(value).digest("hex");
}

async function insertSharedFileProbeRows(client, table, rows, { ignoreConflict = false } = {}) {
  await client.query(`insert into ${table}
    select * from jsonb_populate_recordset(null::${table}, $1::jsonb)
    ${ignoreConflict ? "on conflict do nothing" : ""}`, [JSON.stringify(rows)]);
}

async function seedSharedFileProbe(client, now) {
  const fileBytes = ["00ff5c0d0a80", "63697263756c6174696e6700", "7265706c6179ff"];
  const [orphan, current, historic] = fileBytes.map((hex) => ({
    ...sharedFileProbeScope, sha256: sharedFileProbeSha(Buffer.from(hex, "hex")), content: `\\x${hex}`
  }));
  // The other tenant deliberately has no reference protecting these identical bytes.
  const otherTenant = { ...orphan, organization_id: "retention-archive-probe-other-organization" };
  const marker = { probe: "retention-archive-probe" };
  const author = "retention-archive-probe";
  const file = (id, contents, createdAt) => ({
    ...sharedFileProbeScope, file_id: id, file_name: `${id}.bin`, mime_type: "application/octet-stream",
    sha256: contents.sha256, shared_content_sha256: contents.sha256,
    size_bytes: (contents.content.length - 2) / 2, storage_kind: "postgres-bytea", blob_metadata: marker,
    created_at: createdAt, created_by: author
  });
  const manifest = (id, contents, committedAt, transactionId = id) => ({
    ...file(id, contents, committedAt), transaction_id: transactionId, transaction_committed_at: committedAt
  });
  const staleManifests = [orphan, orphan, current, historic].map((contents, index) => manifest(
    `archive-shared-file-${index + 1}`, contents,
    new Date(Date.parse(PROBE_STALE_AT) + (index + 1) * 1000).toISOString()
  ));
  const historicSnapshot = manifest("archive-shared-historical-file", historic, "2000-01-02T00:00:00.000Z",
    "archive-shared-historical-snapshot");
  const currentSnapshotId = "archive-shared-current-snapshot";
  const transaction = (id, committedAt, type, fileCount) => ({
    ...sharedFileProbeScope, transaction_id: id, committed_at: committedAt, transaction_type: type,
    status: "committed", created_at: committedAt, created_by: author, file_count: fileCount, payload: marker
  });
  const staleTransactions = staleManifests.map(({ transaction_id, transaction_committed_at }) =>
    transaction(transaction_id, transaction_committed_at, "APPEND", 1));
  const transactions = [
    ...staleTransactions,
    transaction(historicSnapshot.transaction_id, historicSnapshot.transaction_committed_at, "SNAPSHOT", 1),
    transaction(currentSnapshotId, now.toISOString(), "SNAPSHOT", 0)
  ];

  await insertSharedFileProbeRows(client, sharedFileContentsTable, [orphan, current, historic, otherTenant]);
  await insertSharedFileProbeRows(client, projectFileTransactionsTable, transactions);
  await insertSharedFileProbeRows(client, "platform_project_resource_file_transaction_refs", transactions.map((row) => ({
    ...sharedFileProbeScope, transaction_id: row.transaction_id,
    transaction_committed_at: row.committed_at, created_at: row.created_at
  })));
  await insertSharedFileProbeRows(client, "platform_project_resource_file_branches", transactions.slice(-2).map((row) => ({
    ...sharedFileProbeScope, branch_name: row.transaction_id === currentSnapshotId ? "master" : "archive-history",
    transaction_id: row.transaction_id, transaction_committed_at: row.committed_at,
    created_at: row.created_at, created_by: author, updated_at: row.created_at, updated_by: author, payload: marker
  })));
  await insertSharedFileProbeRows(client, projectFileManifestsTable, [...staleManifests, historicSnapshot]);
  const currentFile = file("archive-shared-current-file", current, now.toISOString());
  // The current file and the historical branch each hold the sole surviving reference to their bytes.
  await insertSharedFileProbeRows(client, currentProjectFilesTable, [currentFile]);
  return { orphan, current, historic, otherTenant, staleManifests, staleTransactions, historicSnapshot, currentFile };
}

async function readSharedFileProbeArchiveRows(archiveRoot, entry) {
  const path = join(archiveRoot, entry.fileName);
  const bytes = await readFile(path);
  assert.equal(bytes.length, entry.bytes, `${entry.fileName} byte count`);
  assert.equal(sharedFileProbeSha(bytes), entry.sha256, `${entry.fileName} file seal`);
  const rows = bytes.toString("utf8").trimEnd().split("\n").map((line) => {
    const { row, rowSha256 } = JSON.parse(line);
    const rowStart = line.indexOf(',"row":');
    assert.ok(rowStart > 0, `${entry.fileName} PostgreSQL row image`);
    assert.equal(sharedFileProbeSha(line.slice(rowStart + ',"row":'.length, -1)), rowSha256,
      `${entry.fileName} PostgreSQL row seal`);
    return row;
  });
  assert.equal(rows.length, entry.exportedRows, `${entry.fileName} row count`);
  return { path, bytes, rows };
}

function sharedFileProbeKeys(rows, columns) {
  return rows.map((row) => JSON.stringify(columns.map((column) => column.endsWith("_at")
    ? new Date(row[column]).toISOString() : row[column]))).sort();
}

async function verifyRejectedSharedFileSidecars(apply, sidecar, orphan) {
  const missing = `${sidecar.path}.probe-missing`;
  await rename(sidecar.path, missing);
  try {
    await assert.rejects(apply, (error) => (error.code === "ENOENT" && error.path === sidecar.path)
      || /shared.file.contents|sidecar/iu.test(error.message));
  } finally {
    await rename(missing, sidecar.path);
  }
  const original = sidecar.bytes.toString("utf8");
  const tampered = original.replace(JSON.stringify(orphan.content), JSON.stringify(`\\x01${orphan.content.slice(4)}`));
  assert.notEqual(tampered, original, "Shared file sidecar contains the binary fixture to tamper with");
  try {
    await writeFile(sidecar.path, tampered, "utf8");
    await assert.rejects(apply, /PostgreSQL row SHA-256 mismatch|failed file size or SHA-256 verification|shared file content|sidecar/iu);
  } finally {
    await writeFile(sidecar.path, sidecar.bytes);
  }
  return ["missing", "tampered"];
}

async function runSharedProjectFileArchiveProbe(client, archiveRoot, now) {
  const schema = await client.query("select to_regclass($1) as contents_table", [sharedFileContentsTable]);
  if (!schema.rows[0].contents_table) return undefined;

  const manifestId = "project-file-manifests";
  const transactionId = "project-file-transactions";
  const fixture = await seedSharedFileProbe(client, now);
  const { orphan, current, historic, otherTenant, staleManifests, staleTransactions } = fixture;
  const count = staleManifests.length;
  const exportOptions = { dryRun: false, readOnlyTransaction: false, now, limitRows: count };
  const apply = (archive, familyId) => enforcePostgresRetention(client, {
    dryRun: false, archiveManifestPath: archive.manifestPath, familyIds: [familyId],
    batchSize: count, maxBatches: 1, manageTransactions: false
  });

  const bundle = await archivePostgresRetention(client, {
    ...exportOptions, archiveRoot: join(archiveRoot, "shared-project-files"), familyIds: [transactionId, manifestId]
  });
  assert.equal(bundle.status, "ok", "Shared project-file manifest archive status");
  const externalManifest = JSON.parse(await readFile(bundle.manifestPath, "utf8"));
  assert.deepEqual(externalManifest.exports.map(({ id }) => id), [manifestId],
    "Shared manifests must archive while their transactions stay guarded");
  const [manifestEntry] = externalManifest.exports;
  assert.equal(manifestEntry.fileName, `${manifestId}.jsonl`);
  assert.equal(manifestEntry.exportedRows, count);
  assert.equal(manifestEntry.dependentExports?.length, 1);
  const [sidecarEntry] = manifestEntry.dependentExports;
  assert.equal(sidecarEntry.kind, sharedFileContentsKind);
  assert.equal(sidecarEntry.fileName, `${manifestId}.${sharedFileContentsKind}.jsonl`);
  assert.equal(sidecarEntry.table, sharedFileContentsTable);
  assert.deepEqual(sidecarEntry.keyColumns, [...sharedFileScopeColumns, "sha256"]);

  const manifests = await readSharedFileProbeArchiveRows(bundle.archiveRoot, manifestEntry);
  const sidecar = await readSharedFileProbeArchiveRows(bundle.archiveRoot, sidecarEntry);
  const manifestKeys = [...sharedFileScopeColumns, "transaction_id", "transaction_committed_at", "file_id", "shared_content_sha256"];
  const contentColumns = [...sharedFileScopeColumns, "sha256", "content"];
  assert.deepEqual(sharedFileProbeKeys(manifests.rows, manifestKeys), sharedFileProbeKeys(staleManifests, manifestKeys));
  assert.deepEqual(sharedFileProbeKeys(sidecar.rows, contentColumns),
    sharedFileProbeKeys([orphan, current, historic], contentColumns), "Deduplicated scoped bytea rows");

  const invalidSidecarsRejected = await verifyRejectedSharedFileSidecars(() => apply(bundle, manifestId), sidecar, orphan);
  const manifestDeletion = await apply(bundle, manifestId);
  assert.equal(manifestDeletion.status, "ok", "Shared project-file manifest enforcement status");
  assert.equal(manifestDeletion.deletedRows, count);
  assert.equal(manifestDeletion.deletions[0]?.deletedPayloadBlobs, 1, "Manifest enforcement garbage-collected one content row");

  const scope = Object.values(sharedFileProbeScope);
  const retained = await client.query(`select ${sharedFileScopeColumns.join(", ")}, sha256, encode(content, 'hex') as hex
    from ${sharedFileContentsTable} where (space_id, namespace, project_id, resource_id) = ($1,$2,$3,$4)`, scope.slice(1));
  assert.deepEqual(sharedFileProbeKeys(retained.rows.map((row) => ({ ...row, content: `\\x${row.hex}` })), contentColumns),
    sharedFileProbeKeys([current, historic, otherTenant], contentColumns), "Only the scoped orphan may be garbage-collected");
  for (const [table, file] of [[currentProjectFilesTable, fixture.currentFile], [projectFileManifestsTable, fixture.historicSnapshot]]) {
    const remaining = await client.query(`select file_id, shared_content_sha256 from ${table} where ${sharedFileScopeMatch}`, scope);
    assert.deepEqual(remaining.rows, [{ file_id: file.file_id, shared_content_sha256: file.shared_content_sha256 }]);
  }

  const transactionArchive = await archivePostgresRetention(client, {
    ...exportOptions, archiveRoot: join(bundle.archiveRoot, "transaction-follow-up"), familyIds: [transactionId]
  });
  assert.equal(transactionArchive.status, "ok", "Transactions become eligible once shared manifests are removed");
  assert.equal(transactionArchive.exportedRows, count);
  const transactions = await readSharedFileProbeArchiveRows(transactionArchive.archiveRoot, transactionArchive.exports[0]);
  const transactionKeys = [...sharedFileScopeColumns, "transaction_id", "committed_at"];
  assert.deepEqual(sharedFileProbeKeys(transactions.rows, transactionKeys), sharedFileProbeKeys(staleTransactions, transactionKeys));
  const transactionDeletion = await apply(transactionArchive, transactionId);
  assert.equal(transactionDeletion.status, "ok", "Follow-up project-file transaction enforcement status");
  assert.equal(transactionDeletion.deletedRows, count);

  await insertSharedFileProbeRows(client, sharedFileContentsTable, sidecar.rows, { ignoreConflict: true });
  await insertSharedFileProbeRows(client, projectFileTransactionsTable, transactions.rows);
  await insertSharedFileProbeRows(client, projectFileManifestsTable, manifests.rows);
  const scopeColumns = sharedFileScopeColumns.join(", ");
  const restored = await client.query(`select manifest.file_id, manifest.transaction_id, manifest.transaction_committed_at,
      manifest.shared_content_sha256, encode(sha256(contents.content), 'hex') as sha256, contents.content
    from ${projectFileManifestsTable} manifest
    join ${projectFileTransactionsTable} tx using (${scopeColumns}, transaction_id)
    join ${sharedFileContentsTable} contents using (${scopeColumns})
    where ${sharedFileScopeMatch} and manifest.transaction_committed_at = tx.committed_at
      and manifest.shared_content_sha256 = contents.sha256 and manifest.file_id = any($6::text[])
    order by manifest.file_id`, [...scope, staleManifests.map(({ file_id }) => file_id)]);
  const expectedBytes = new Map([orphan, current, historic].map((row) => [row.sha256, Buffer.from(row.content.slice(2), "hex")]));
  assert.deepEqual(restored.rows, staleManifests.map((row) => ({
    file_id: row.file_id, transaction_id: row.transaction_id, transaction_committed_at: new Date(row.transaction_committed_at),
    shared_content_sha256: row.shared_content_sha256, sha256: row.sha256, content: expectedBytes.get(row.sha256)
  })), "Restored manifest keys must yield the original bytes and SHA-256 in PostgreSQL");
  const reapplication = await apply(transactionArchive, transactionId);
  const guardedTransactions = reapplication.deletions[0]?.protectedRows;
  assert.equal(reapplication.deletedRows, 0, "Reapplying transaction authority must keep restored shared manifests safe");
  assert.equal(guardedTransactions, count);

  return {
    archivedManifests: count,
    sidecarRows: sidecar.rows.length,
    invalidSidecarsRejected,
    deletedManifests: manifestDeletion.deletedRows,
    garbageCollectedContents: manifestDeletion.deletions[0].deletedPayloadBlobs,
    retainedCurrentContents: 1,
    retainedHistoricalContents: 1,
    retainedCrossTenantContents: 1,
    guardedTransactions,
    followUpDeletedTransactions: transactionDeletion.deletedRows,
    restoredFiles: restored.rows.map(({ file_id, sha256, content }) => ({ fileId: file_id, sha256, bytes: content.length }))
  };
}

function maximumFixtureParameter(sql) {
  return [...sql.matchAll(/\$(\d+)/g)].reduce(
    (maximum, match) => Math.max(maximum, Number(match[1] ?? 0)),
    0
  );
}

async function insertProbeFixtures(client, plan) {
  const inserted = [];
  for (const statement of selectedFixtureStatements(plan.familyIds)) {
    let result;
    try {
      result = await client.query(statement.sql, fixtureParams(statement, plan.rows));
      if (statement.mirrorGenerationPrefix) {
        await insertProbeMirrorDependents(client, statement, plan.rows);
      }
    } catch (error) {
      const detail = error instanceof Error ? ` ${error.message}` : ` ${String(error)}`;
      throw new Error(
        `Retention archive probe fixture failed for ${statement.familyId} (${statement.table}).${detail}`,
        { cause: error }
      );
    }
    inserted.push({
      familyId: statement.familyId,
      table: statement.table,
      rows: result.rowCount ?? 0
    });
  }
  return inserted;
}

async function insertProbeMirrorDependents(client, statement, rows) {
  const scope = [PROBE_ORGANIZATION_ID, PROBE_SPACE_ID, PROBE_NAMESPACE];
  const keys = "organization_id, space_id, namespace, mirror_id, generation_id";
  const parents = `from ${statement.table} where ${statement.residualWhereSql}`;
  const row = await client.query(
    `insert into platform_data_connection_mirror_generation_rows
       (${keys}, row_id, source_id, source_primary_key, target_dataset_id, content_digest,
        row_payload, provenance, latest_event_id, last_run_id, first_seen_at, updated_at, row_digest)
     select ${keys}, 'archive-row-' || generation_id, 'archive-source', 'probe-key', target_dataset_id,
            repeat('a',64), '{"probe":"retention-archive-probe"}'::jsonb, '{}'::jsonb,
            'archive-event-' || generation_id, run_id, created_at, created_at, repeat('b',64)
     ${parents}`,
    scope
  );
  const event = await client.query(
    `insert into platform_data_connection_mirror_generation_events
       (${keys}, event_id, row_id, run_id, source_id, source_primary_key, operation, target_dataset_id,
        content_digest, event_digest, event_payload, committed_at, ingested_at)
     select ${keys}, 'archive-event-' || generation_id, 'archive-row-' || generation_id, run_id,
            'archive-source', 'probe-key', 'upsert', target_dataset_id, repeat('a',64), repeat('c',64),
            '{"probe":"retention-archive-probe"}'::jsonb, created_at, created_at
     ${parents}`,
    scope
  );
  if (row.rowCount !== rows || event.rowCount !== rows) {
    throw new Error("Mirror archive probe requires one staged row and event for each fixture generation.");
  }

  // Child writes are allowed only in staging. Publish or abort the parent after inserting both children.
  const transitions = statement.familyId === "data-connection-mirror-retired-generations"
    ? [
      "status = 'sealed', sealed_at = created_at + interval '1 day', active_view_content_digest = repeat('d',64)",
      "publish_event_count = 1, row_event_record_ids_digest = repeat('e',64)",
      "status = 'published', activated_at = created_at + interval '2 days'",
      "status = 'retired', retired_at = expires_at - interval '1 day'"
    ]
    : ["status = 'aborted'"];
  for (const assignments of ["staged_row_count = 1", ...transitions]) {
    await client.query(`update ${statement.table} set ${assignments} where ${statement.residualWhereSql}`, scope);
  }
}

async function readProbeResidualRows(client, plan, beforeRollback = false) {
  const params = [PROBE_ORGANIZATION_ID, PROBE_SPACE_ID, PROBE_NAMESPACE];
  const rows = [];
  for (const statement of selectedFixtureStatements(plan.familyIds)) {
    const whereSql = statement.residualWhereSql
      ?? "organization_id = $1 and space_id = $2 and namespace = $3";
    const preservedCount = statement.preservedWhereSql
      ? `count(*) filter (where ${statement.preservedWhereSql})::int`
      : "0::int";
    const result = await client.query(
      `select count(*)::int as count, ${preservedCount} as preserved_count from ${statement.table} where ${whereSql}`,
      params
    );
    let remaining = Number(result.rows[0]?.count ?? 0);
    if (statement.familyId === mcpResultBindingRetentionId) {
      const { rows: [dependents] } = await client.query(
        `select ((select count(*) from platform_execution_attempt_refs where ${whereSql})
                + (select count(*) from platform_execution_attempts where ${whereSql}))::int as count`,
        params
      );
      remaining += dependents.count;
    }
    const preserved = Number(result.rows[0]?.preserved_count ?? 0);
    const mirrorDependents = {};
    if (statement.mirrorGenerationPrefix) {
      for (const { kind, table } of retentionMirrorDependents) {
        const dependent = await client.query(
          `select count(*)::int as count from ${table} where ${whereSql}`,
          params
        );
        mirrorDependents[kind] = Number(dependent.rows[0].count);
      }
    }
    rows.push({
      familyId: statement.familyId,
      table: statement.table,
      rows: remaining - (beforeRollback ? preserved : 0),
      ...(statement.preservedWhereSql ? { preservedRows: preserved } : {}),
      ...(statement.mirrorGenerationPrefix ? { mirrorDependents } : {})
    });
  }
  return rows;
}

export async function vacuumAnalyzeRetentionArchiveProbeTables(client, plan) {
  const vacuumed = [];
  const tables = new Set(plan.fixtureTables);
  if (plan.familyIds.some(isRetentionMirrorGenerationFamily)) {
    for (const { table } of retentionMirrorDependents) tables.add(table);
  }
  if (plan.familyIds.includes(mcpResultBindingRetentionId)) {
    tables.add("platform_execution_attempts");
    tables.add("platform_execution_attempt_refs");
    tables.add("platform_execution_payload_blobs");
  }
  for (const table of tables) {
    await client.query(`vacuum (analyze) ${table}`);
    vacuumed.push(table);
  }
  return vacuumed;
}

async function countExportedProbeRows(file, mirrorDependent) {
  const input = createReadStream(file);
  const lines = createInterface({ input, crlfDelay: Infinity });
  let count = 0;
  try {
    for await (const line of lines) {
      if (!line.trim()) continue;
      const row = JSON.parse(line)?.row ?? {};
      if (mirrorDependent) {
        const payload = mirrorDependent.kind === "rows" ? row.row_payload : row.event_payload;
        if (row.organization_id === PROBE_ORGANIZATION_ID && row.space_id === PROBE_SPACE_ID
          && row.namespace === PROBE_NAMESPACE && row.generation_id?.startsWith(mirrorDependent.prefix)
          && payload?.probe === "retention-archive-probe") count += 1;
        continue;
      }
      const hasNamespace = Object.hasOwn(row, "namespace");
      const hasProbeMarker = row.payload?.probe === "retention-archive-probe"
        || row.row_payload?.probe === "retention-archive-probe"
        || row.provenance?.probe === "retention-archive-probe"
        || row.metadata?.probe === "retention-archive-probe"
        || row.blob_metadata?.probe === "retention-archive-probe"
        || row.event_id?.startsWith("archive-")
        || row.latest_event_id?.startsWith("archive-")
        || row.generation_id?.startsWith("archive-")
        || row.primitive_id?.startsWith("archive-")
        || row.actor?.startsWith("archive-source-access-actor-");
      if (hasProbeMarker && (!hasNamespace || row.namespace === PROBE_NAMESPACE)) count += 1;
    }
  } finally {
    input.destroy();
  }
  return count;
}

async function readMirrorDependentProbeExports(item, prefix) {
  const exports = item.dependentExports;
  if (!Array.isArray(exports) || exports.length !== retentionMirrorDependents.length) return [];
  const results = [];
  for (const { kind, table } of retentionMirrorDependents) {
    const fileName = item.id + "." + kind + ".jsonl";
    const child = exports.find((entry) => entry.kind === kind);
    if (child?.table !== table || child.fileName !== fileName) continue;
    results.push({
      kind,
      table,
      fileName,
      exportedRows: child.exportedRows,
      exportedProbeRows: await countExportedProbeRows(join(dirname(item.file), fileName), { kind, prefix })
    });
  }
  return results;
}

export async function readRetentionArchiveProbeExports(exports = []) {
  const rows = [];
  for (const item of exports) {
    if (!item.file) {
      rows.push({ familyId: item.id, table: item.table, exportedProbeRows: 0 });
      continue;
    }
    const mirrorFixture = retentionArchiveProbeFixtureStatements.find((fixture) => fixture.familyId === item.id);
    rows.push({
      familyId: item.id,
      table: item.table,
      fileName: item.fileName,
      exportedRows: item.exportedRows,
      exportedProbeRows: await countExportedProbeRows(item.file),
      ...(mirrorFixture?.mirrorGenerationPrefix ? {
        dependentExports: await readMirrorDependentProbeExports(item, mirrorFixture.mirrorGenerationPrefix)
      } : {})
    });
  }
  return rows;
}

function hasCompleteMirrorProbeExports(result, expected) {
  const exports = result?.dependentExports ?? [];
  return exports.length === retentionMirrorDependents.length
    && retentionMirrorDependents.every(({ kind }) => exports.some((entry) => entry.kind === kind
      && entry.exportedRows === expected && entry.exportedProbeRows === expected));
}

export function summarizeRetentionArchiveProbe({
  plan,
  fixtureInserts = [],
  archive,
  enforcement,
  exportedProbeRows = [],
  preRollbackResidualRows = [],
  residualRows = []
}) {
  const reasons = [];
  const expected = plan.expectedProbeRowsPerFamily;
  const insertedByFamily = new Map(fixtureInserts.map((item) => [item.familyId, item.rows]));
  const exportedByFamily = new Map(exportedProbeRows.map((item) => [item.familyId, item]));
  const deletedByFamily = new Map((enforcement?.deletions ?? []).map((item) => [item.id, item.deletedRows]));
  const beforeRollback = new Map(preRollbackResidualRows.map((item) => [item.familyId, item]));
  const afterRollback = new Map(residualRows.map((item) => [item.familyId, item]));
  const guardedFixtures = new Map(retentionArchiveProbeFixtureStatements.filter((item) => item.preservedWhereSql)
    .map((item) => [item.familyId, item.preservedProbeRows ?? 1]));
  const mirrorDependents = [];
  for (const familyId of plan.familyIds) {
    if (insertedByFamily.get(familyId) !== expected) reasons.push(`fixture_rows_mismatch:${familyId}`);
    const exported = exportedByFamily.get(familyId);
    if (exported?.exportedProbeRows !== expected) reasons.push(`exported_probe_rows_mismatch:${familyId}`);
    if (deletedByFamily.get(familyId) !== expected) reasons.push(`enforced_probe_rows_mismatch:${familyId}`);
    const residual = beforeRollback.get(familyId);
    if (residual?.rows !== 0) reasons.push(`probe_rows_not_cleared_before_rollback:${familyId}`);
    if (guardedFixtures.has(familyId) && residual?.preservedRows !== guardedFixtures.get(familyId)) {
      reasons.push(`protected_probe_row_missing:${familyId}`);
    }
    const cleanup = afterRollback.get(familyId);
    if (cleanup?.rows !== 0) reasons.push(`probe_rows_not_cleared_after_rollback:${familyId}`);
    if (isRetentionMirrorGenerationFamily(familyId)) {
      if (!hasCompleteMirrorProbeExports(exported, expected)) reasons.push(`mirror_dependent_exports_mismatch:${familyId}`);
      for (const { kind } of retentionMirrorDependents) {
        const before = residual?.mirrorDependents?.[kind];
        const after = cleanup?.mirrorDependents?.[kind];
        if (before !== 0 || after !== 0) reasons.push(`mirror_dependent_rows_not_cleared:${familyId}:${kind}`);
        mirrorDependents.push({
          familyId,
          kind,
          exportedProbeRows: exported?.dependentExports?.find((entry) => entry.kind === kind)?.exportedProbeRows,
          preRollbackResidualRows: before,
          residualRows: after
        });
      }
    }
  }
  const residualTotal = residualRows.reduce((sum, item) => sum + item.rows, 0);
  const expectedDeletedRows = expected * plan.familyIds.length;
  if (archive?.status !== "ok") reasons.push(`archive_status_${archive?.status ?? "missing"}`);
  if (archive?.exportedRows !== expectedDeletedRows) reasons.push("archive_exported_rows_mismatch");
  if (enforcement?.status !== "ok") reasons.push(`enforcement_status_${enforcement?.status ?? "missing"}`);
  if (enforcement?.deletedRows !== expectedDeletedRows) reasons.push("enforcement_deleted_rows_mismatch");
  return {
    status: reasons.length ? "attention" : "ok",
    reasons,
    fixtureFamilies: plan.familyIds.length,
    insertedRows: fixtureInserts.reduce((sum, item) => sum + item.rows, 0),
    expectedProbeRowsPerFamily: expected,
    exportedProbeRows: exportedProbeRows.reduce((sum, item) => sum + item.exportedProbeRows, 0),
    enforcedDeletedRows: enforcement?.deletedRows,
    preRollbackResidualRows: preRollbackResidualRows.reduce((sum, item) => sum + item.rows, 0),
    residualRows: residualTotal,
    mirrorDependents,
    archiveStatus: archive?.status,
    enforcementStatus: enforcement?.status
  };
}

async function archiveRootForProbe(options, now) {
  if (options.keepArtifacts) {
    return {
      archiveRoot: resolve(retentionArchiveRunDirectory(options.outputDir ?? defaultRetentionArchiveProbeOptions.outputDir, now)),
      cleanupRoot: undefined
    };
  }
  const cleanupRoot = await mkdtemp(join(tmpdir(), "foundry-retention-archive-probe-"));
  return {
    archiveRoot: join(cleanupRoot, "archive"),
    cleanupRoot
  };
}

export async function runPostgresRetentionArchiveProbe(client, options = {}) {
  const plan = buildRetentionArchiveProbePlan(options);
  const now = options.now instanceof Date ? options.now : new Date(options.now ?? Date.now());
  if (!options.execute) {
    return {
      mode: "dry-run",
      status: "planned",
      checkedAt: now.toISOString(),
      plan,
      fixtureInserts: [],
      archive: undefined,
      exportedProbeRows: [],
      residualRows: []
    };
  }

  let transactionStarted = false;
  let cleanupRoot;
  try {
    const archiveTarget = await archiveRootForProbe(options, now);
    cleanupRoot = archiveTarget.cleanupRoot;
    await client.query("begin isolation level repeatable read");
    transactionStarted = true;
    await setTenantContext(client);
    await client.query("set local lock_timeout = '5000ms'");
    await client.query("set local idle_in_transaction_session_timeout = '30000ms'");
    await seedProjectFileBranchHead(client, plan);
    const fixtureInserts = await insertProbeFixtures(client, plan);
    const archive = await archivePostgresRetention(client, {
      dryRun: false,
      now,
      readOnlyTransaction: false,
      familyIds: plan.familyIds,
      limitRows: plan.limitRows,
      outputDir: options.outputDir ?? defaultRetentionArchiveProbeOptions.outputDir,
      archiveRoot: archiveTarget.archiveRoot
    });
    const exportedProbeRows = await readRetentionArchiveProbeExports(archive.exports);
    const exactFixtureArchive = archive.status === "ok" && archive.exportedRows === plan.rows * plan.familyIds.length
      && plan.familyIds.every((id) => exportedProbeRows.some((row) => row.familyId === id && row.exportedProbeRows === plan.rows
        && (!isRetentionMirrorGenerationFamily(id) || hasCompleteMirrorProbeExports(row, plan.rows))));
    // Bound each exact-key verification and delete without reducing the fixture or archive coverage.
    const batchSize = Math.min(plan.limitRows, defaultRetentionEnforcementOptions.batchSize);
    const enforcement = exactFixtureArchive ? await enforcePostgresRetention(client, {
      dryRun: false,
      archiveManifestPath: archive.manifestPath,
      familyIds: plan.familyIds,
      batchSize,
      maxBatches: Math.ceil(plan.rows / batchSize),
      manageTransactions: false
    }) : undefined;
    const preRollbackResidualRows = await readProbeResidualRows(client, plan, true);
    const projectFileSharedContents = plan.familyIds.includes("project-file-manifests") && enforcement?.status === "ok"
      ? await runSharedProjectFileArchiveProbe(client, archive.archiveRoot, now) : undefined;
    await client.query("rollback");
    transactionStarted = false;
    const vacuumedTables = await vacuumAnalyzeRetentionArchiveProbeTables(client, plan);
    await setTenantContext(client);
    const residualRows = await readProbeResidualRows(client, plan);
    const summary = summarizeRetentionArchiveProbe({
      plan,
      fixtureInserts,
      archive,
      enforcement,
      exportedProbeRows,
      preRollbackResidualRows,
      residualRows
    });
    return {
      mode: "probe",
      status: summary.status,
      checkedAt: now.toISOString(),
      plan,
      fixtureInserts,
      archive: {
        status: archive.status,
        archiveRoot: archive.archiveRoot,
        manifestPath: archive.manifestPath,
        exportedRows: archive.exportedRows,
        exportedBytes: archive.exportedBytes,
        exports: archive.exports,
        ...(archive.status === "blocked" ? { blockers: archive.plan.skippedFamilies } : {})
      },
      enforcement: enforcement && {
        status: enforcement.status,
        deletedRows: enforcement.deletedRows,
        preflight: enforcement.archiveAuthority?.preflight,
        deletions: enforcement.deletions
      },
      exportedProbeRows,
      ...(projectFileSharedContents ? { projectFileSharedContents } : {}),
      preRollbackResidualRows,
      residualRows,
      vacuumedTables,
      artifactsKept: Boolean(options.keepArtifacts),
      summary
    };
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query("rollback");
      } catch {
        // Preserve the original retention archive probe error.
      }
    }
    try {
      await vacuumAnalyzeRetentionArchiveProbeTables(client, plan);
    } catch {
      // Preserve the original retention archive probe error.
    }
    throw error;
  } finally {
    if (cleanupRoot && !options.keepArtifacts) {
      await rm(cleanupRoot, { recursive: true, force: true });
    }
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
  const options = parseRetentionArchiveProbeArgs(args);
  if (!options.execute) {
    console.log(JSON.stringify(await runPostgresRetentionArchiveProbe(null, options), null, 2));
    return;
  }
  buildRetentionArchiveProbePlan(options);

  const root = resolveRepoRoot(process.cwd());
  await loadDotEnv(join(root, ".env"));
  const databaseTarget = resolveFoundryPlatformMaintenanceDatabaseUrl();
  if (!databaseTarget) {
    throw new Error(foundryPlatformMaintenanceDatabaseUrlRequirement);
  }
  const pool = new Pool({ connectionString: databaseTarget.connectionString, max: 1 });
  const client = await pool.connect();
  try {
    const result = await runPostgresRetentionArchiveProbe(client, options);
    const schemaResult = await client.query("select current_schema() as schema");
    console.log(JSON.stringify({
      databaseSchema: schemaResult.rows[0]?.schema ?? null,
      strict: options.strict,
      ...result
    }, null, 2));
    if (options.strict && result.status !== "ok") {
      process.exitCode = 1;
    }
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
