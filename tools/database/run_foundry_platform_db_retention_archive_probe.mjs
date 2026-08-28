import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

import {
  archivePostgresRetention,
  defaultRetentionArchiveOptions,
  retentionArchiveRunDirectory
} from "./archive_foundry_platform_db_retention.mjs";
import { enforcePostgresRetention } from "./enforce_foundry_platform_db_retention.mjs";
import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import { retentionWatchFamilies } from "./check_foundry_platform_db_retention.mjs";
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
    familyId: "data-connection-mirror-incomplete-generations",
    table: "platform_data_connection_mirror_generations",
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
       'archive-dataset', 'snapshot', 'aborted', 0, 0, 0,
       $5::timestamptz - interval '1 day',
       $5::timestamptz + (value || ' seconds')::interval
from generate_series(1, $4::int) as value`
  },
  {
    familyId: "data-connection-mirror-retired-generations",
    table: "platform_data_connection_mirror_generations",
    residualWhereSql: `organization_id = $1
      and space_id = $2
      and namespace = $3
      and generation_id like 'archive-retired-generation-%'`,
    sql: `insert into platform_data_connection_mirror_generations
  (organization_id, space_id, namespace, mirror_id, generation_id, run_id,
   target_dataset_id, mode, status, expected_row_count, staged_row_count,
   publish_event_count, created_at, sealed_at, activated_at, retired_at, expires_at)
select $1::text, $2::text, $3::text,
       'archive-retired-mirror-' || value::text,
       'archive-retired-generation-' || value::text,
       'archive-retired-run-' || value::text,
       'archive-dataset', 'snapshot', 'retired', 0, 0, 0,
       $5::timestamptz - interval '4 days',
       $5::timestamptz - interval '3 days',
       $5::timestamptz - interval '2 days',
       $5::timestamptz + (value || ' seconds')::interval,
       $5::timestamptz + interval '1 day'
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
    sql: `with active_view as (
  insert into platform_dataset_kernel_primitives
    (organization_id, space_id, namespace, primitive_type, primitive_id, payload, created_at, updated_at)
  values (
    $1::text,
    $2::text,
    $3::text,
    'platform_storage_kernel.primitive.active_view',
    'archive-dataset-kernel-active-view',
    jsonb_build_object(
      'dataset', jsonb_build_object(
        'datasetId', 'archive-dataset',
        'projectId', $6::text,
        'resourceId', $7::text,
        'resourceType', $8::text
      ),
      'transactionId', 'archive-dataset-kernel-active-transaction',
      'source', jsonb_build_object('provider', 'data_connection_mirror'),
      'probe', 'retention-archive-probe',
      'familyId', $9::text
    ),
    now(),
    now()
  )
  on conflict (organization_id, space_id, namespace, primitive_type, primitive_id)
  do update set payload = excluded.payload, updated_at = excluded.updated_at
  returning 1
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
         'dataset', jsonb_build_object(
           'datasetId', 'archive-dataset',
           'projectId', $6::text,
           'resourceId', $7::text,
           'resourceType', $8::text
         ),
         'transactionId', 'archive-dataset-kernel-transaction-' || value::text,
         'source', jsonb_build_object('provider', 'data_connection_mirror'),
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
    sql: `with active_view as (
  insert into platform_dataset_kernel_primitives
    (organization_id, space_id, namespace, primitive_type, primitive_id, payload, created_at, updated_at)
  values ($1::text, $2::text, $3::text, 'platform_storage_kernel.primitive.active_view',
          'archive-marketplace-kernel-active-view',
          jsonb_build_object('dataset', jsonb_build_object('datasetId', 'marketplace-installations'),
            'transactionId', 'archive-marketplace-active-transaction',
            'source', jsonb_build_object('provider', 'marketplace_installation'),
            'probe', 'retention-archive-probe'), now(), now())
  on conflict (organization_id, space_id, namespace, primitive_type, primitive_id)
  do update set payload = excluded.payload, updated_at = excluded.updated_at
  returning 1
)
insert into platform_dataset_kernel_primitives
  (organization_id, space_id, namespace, primitive_type, primitive_id, payload, created_at, updated_at)
select $1::text, $2::text, $3::text,
       case when value % 2 = 0 then 'platform_storage_kernel.primitive.dataset_transaction'
            else 'platform_storage_kernel.primitive.row_event' end,
       'archive-marketplace-kernel-proof-' || value::text,
       jsonb_build_object('dataset', jsonb_build_object('datasetId', 'marketplace-installations'),
         'transactionId', 'archive-marketplace-transaction-' || value::text,
         'source', jsonb_build_object('provider', 'marketplace_installation'),
         'recordId', 'archive-marketplace-record-' || value::text,
         'probe', 'retention-archive-probe', 'familyId', $9::text, 'ordinal', value,
         'projectId', $6::text, 'resourceId', $7::text, 'resourceType', $8::text),
       $5::timestamptz + (value || ' seconds')::interval,
       $5::timestamptz + (value || ' seconds')::interval
from generate_series(1, $4::int) as value cross join active_view`
  },
  {
    familyId: "marketplace-dataset-kernel-superseded-lineage",
    table: "platform_dataset_kernel_primitives",
    area: "marketplace",
    residualWhereSql: `organization_id = $1 and space_id = $2 and namespace = $3
      and primitive_id like 'archive-marketplace-kernel-lineage-%'`,
    sql: `with active_view as (
  insert into platform_dataset_kernel_primitives
    (organization_id, space_id, namespace, primitive_type, primitive_id, payload, created_at, updated_at)
  values ($1::text, $2::text, $3::text, 'platform_storage_kernel.primitive.active_view',
          'archive-marketplace-kernel-active-view',
          jsonb_build_object('dataset', jsonb_build_object('datasetId', 'marketplace-installations'),
            'transactionId', 'archive-marketplace-active-transaction',
            'source', jsonb_build_object('provider', 'marketplace_installation'),
            'probe', 'retention-archive-probe'), now(), now())
  on conflict (organization_id, space_id, namespace, primitive_type, primitive_id)
  do update set payload = excluded.payload, updated_at = excluded.updated_at
  returning 1
)
insert into platform_dataset_kernel_primitives
  (organization_id, space_id, namespace, primitive_type, primitive_id, payload, created_at, updated_at)
select $1::text, $2::text, $3::text, 'platform_storage_kernel.primitive.lineage_contract',
       'archive-marketplace-kernel-lineage-' || value::text,
       jsonb_build_object('datasetId', 'marketplace-installations',
         'upstream', jsonb_build_array(jsonb_build_object('provider', 'marketplace_installation',
           'runId', 'archive-marketplace-lineage-run-' || value::text)),
         'probe', 'retention-archive-probe', 'familyId', $9::text, 'ordinal', value,
         'projectId', $6::text, 'resourceId', $7::text, 'resourceType', $8::text),
       $5::timestamptz + (value || ' seconds')::interval,
       $5::timestamptz + (value || ' seconds')::interval
from generate_series(1, $4::int) as value cross join active_view`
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
    (organization_id, space_id, namespace, project_id, name, portfolio, status, icon,
     tags, members, metadata, payload, created_at, created_by, updated_at, updated_by)
  values
    ($1::text, $2::text, $3::text, $6::text, 'Retention Archive Probe Project', null,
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
    "  npm run db:retention:archive:probe",
    "  npm run db:retention:archive:probe -- --yes --strict",
    "  npm run db:retention:archive:probe -- --yes --rows 5000 --limit 5000",
    "  npm run db:retention:archive:probe -- --yes --family execution-attempts --keep-artifacts",
    "  npm run db:retention:archive:probe:help",
    "  npm run db:retention:archive:probe:test",
    "",
    "Behavior:",
    "  Defaults to dry-run. It prints the fixture/export plan without touching PostgreSQL.",
    "  With --yes, writes stale fixture rows inside one transaction, exports them through db:retention:archive,",
    "  verifies manifest and JSONL probe-row counts, rolls the fixture transaction back, VACUUM ANALYZE runs touched tables, and checks residual rows.",
    "  Fixture coverage includes every non-core watched retention family across Auth, project-file, operational history, and tombstone tables.",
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
  return retentionArchiveProbeFixtureStatements.filter((statement) => selected.has(statement.familyId));
}

export function buildRetentionArchiveProbePlan(options = {}) {
  const rows = Math.max(1, Math.floor(Number(options.rows ?? defaultRetentionArchiveProbeOptions.rows)));
  const limitRows = Math.max(1, Math.floor(Number(options.limitRows ?? rows)));
  const fixtureStatements = selectedFixtureStatements(options.familyIds);
  return {
    status: fixtureStatements.length ? "ready" : "noop",
    execute: Boolean(options.execute),
    strict: Boolean(options.strict),
    rows,
    limitRows,
    expectedProbeRowsPerFamily: Math.min(rows, limitRows),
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

async function readProbeResidualRows(client, plan) {
  const params = [PROBE_ORGANIZATION_ID, PROBE_SPACE_ID, PROBE_NAMESPACE];
  const rows = [];
  for (const statement of selectedFixtureStatements(plan.familyIds)) {
    const whereSql = statement.residualWhereSql
      ?? "organization_id = $1 and space_id = $2 and namespace = $3";
    const result = await client.query(
      `select count(*)::int as count from ${statement.table} where ${whereSql}`,
      params
    );
    rows.push({
      familyId: statement.familyId,
      table: statement.table,
      rows: Number(result.rows[0]?.count ?? 0)
    });
  }
  return rows;
}

export async function vacuumAnalyzeRetentionArchiveProbeTables(client, plan) {
  const vacuumed = [];
  for (const table of plan.fixtureTables) {
    await client.query(`vacuum (analyze) ${table}`);
    vacuumed.push(table);
  }
  return vacuumed;
}

function exportedProbeRowsFromContent(content) {
  if (!content.trim()) return 0;
  return content
    .trim()
    .split(/\r?\n/)
    .reduce((count, line) => {
      const entry = JSON.parse(line);
      const row = entry?.row ?? {};
      const hasNamespace = Object.prototype.hasOwnProperty.call(row, "namespace");
      const hasProbeMarker = row?.payload?.probe === "retention-archive-probe"
        || row?.row_payload?.probe === "retention-archive-probe"
        || row?.provenance?.probe === "retention-archive-probe"
        || row?.metadata?.probe === "retention-archive-probe"
        || row?.blob_metadata?.probe === "retention-archive-probe"
        || row?.event_id?.startsWith("archive-")
        || row?.latest_event_id?.startsWith("archive-")
        || row?.generation_id?.startsWith("archive-")
        || row?.primitive_id?.startsWith("archive-")
        || row?.actor?.startsWith("archive-source-access-actor-");
      return hasProbeMarker && (!hasNamespace || row.namespace === PROBE_NAMESPACE)
        ? count + 1
        : count;
    }, 0);
}

export async function readRetentionArchiveProbeExports(exports = []) {
  const rows = [];
  for (const item of exports) {
    if (!item.file) {
      rows.push({ familyId: item.id, table: item.table, exportedProbeRows: 0 });
      continue;
    }
    const content = await readFile(item.file, "utf8");
    rows.push({
      familyId: item.id,
      table: item.table,
      fileName: item.fileName,
      exportedRows: item.exportedRows,
      exportedProbeRows: exportedProbeRowsFromContent(content)
    });
  }
  return rows;
}

export function summarizeRetentionArchiveProbe({
  plan,
  fixtureInserts = [],
  archive,
  enforcement,
  exportedProbeRows = [],
  residualRows = []
}) {
  const reasons = [];
  const expected = plan.expectedProbeRowsPerFamily;
  const insertedByFamily = new Map(fixtureInserts.map((item) => [item.familyId, item.rows]));
  const exportedByFamily = new Map(exportedProbeRows.map((item) => [item.familyId, item.exportedProbeRows]));
  for (const familyId of plan.familyIds) {
    if ((insertedByFamily.get(familyId) ?? 0) < plan.rows) {
      reasons.push(`fixture_rows_below_expected:${familyId}`);
    }
    if ((exportedByFamily.get(familyId) ?? 0) < expected) {
      reasons.push(`exported_probe_rows_below_expected:${familyId}`);
    }
  }
  const residualTotal = residualRows.reduce((sum, item) => sum + item.rows, 0);
  if (residualTotal > 0) reasons.push("residual_probe_rows");
  if (archive && archive.status !== "ok" && archive.status !== "partial") {
    reasons.push(`archive_status_${archive.status}`);
  }
  const expectedDeletedRows = expected * plan.familyIds.length;
  if (enforcement && enforcement.status !== "ok") {
    reasons.push(`enforcement_status_${enforcement.status}`);
  }
  if (enforcement && enforcement.deletedRows !== expectedDeletedRows) {
    reasons.push("enforcement_deleted_rows_below_expected");
  }
  return {
    status: reasons.length ? "attention" : "ok",
    reasons,
    fixtureFamilies: plan.familyIds.length,
    insertedRows: fixtureInserts.reduce((sum, item) => sum + item.rows, 0),
    expectedProbeRowsPerFamily: expected,
    exportedProbeRows: exportedProbeRows.reduce((sum, item) => sum + item.exportedProbeRows, 0),
    enforcedDeletedRows: enforcement?.deletedRows,
    residualRows: residualTotal,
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
    await client.query("begin");
    transactionStarted = true;
    await setTenantContext(client);
    await client.query("set local lock_timeout = '5000ms'");
    await client.query("set local idle_in_transaction_session_timeout = '30000ms'");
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
    const enforcement = await enforcePostgresRetention(client, {
      dryRun: false,
      archiveManifestPath: archive.manifestPath,
      familyIds: plan.familyIds,
      batchSize: plan.limitRows,
      maxBatches: 1,
      manageTransactions: false
    });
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
        exports: archive.exports
      },
      enforcement: {
        status: enforcement.status,
        deletedRows: enforcement.deletedRows,
        preflight: enforcement.archiveAuthority?.preflight,
        deletions: enforcement.deletions
      },
      exportedProbeRows,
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
