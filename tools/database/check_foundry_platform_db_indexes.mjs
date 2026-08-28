import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import pg from "pg";

import { resolveRepoRoot } from "./check_foundry_platform_db_schema.mjs";
import {
  foundryPlatformMaintenanceDatabaseUrlRequirement,
  resolveFoundryPlatformMaintenanceDatabaseUrl
} from "./foundry_platform_db_connection.mjs";
import {
  addForeignKeyAccessPathAudit,
  foreignKeyAccessPathAuditSql,
  foreignKeyAccessPathIndexes
} from "./foundry_platform_db_foreign_key_access_paths.mjs";

const { Pool } = pg;

export const criticalPostgresIndexes = [
  ...foreignKeyAccessPathIndexes,
  {
    table: "platform_notepad_ai_jobs",
    indexName: "platform_notepad_ai_jobs_document_history_idx",
    purpose: "Notepad AI job history by governed document",
    createSql: "create index platform_notepad_ai_jobs_document_history_idx\n  on platform_notepad_ai_jobs (organization_id, space_id, namespace, project_id, document_id, updated_at desc, job_id desc)"
  },
  {
    table: "platform_notepad_ai_jobs",
    indexName: "platform_notepad_ai_jobs_claim_idx",
    purpose: "Notepad AI queued and expired-running job claims",
    createSql: "create index platform_notepad_ai_jobs_claim_idx\n  on platform_notepad_ai_jobs (organization_id, space_id, namespace, requested_at, job_id)\n  where ((status = any (array['queued', 'running'])) and (cancellation_requested_at is null))"
  },
  {
    table: "platform_notepad_ai_sessions",
    indexName: "platform_notepad_ai_sessions_document_owner_idx",
    purpose: "Notepad AI session history by document and owner",
    createSql: "create index platform_notepad_ai_sessions_document_owner_idx\n  on platform_notepad_ai_sessions (organization_id, space_id, namespace, project_id, document_id, created_by, updated_at desc, session_id desc)"
  },
  {
    table: "platform_notepad_ai_audit_records",
    indexName: "platform_notepad_ai_audit_records_document_history_idx",
    purpose: "Notepad AI immutable audit history by document and record type",
    createSql: "create index platform_notepad_ai_audit_records_document_history_idx\n  on platform_notepad_ai_audit_records (organization_id, space_id, namespace, project_id, document_id, record_type, recorded_at desc, record_id desc)"
  },
  {
    table: "platform_dataset_kernel_primitives",
    indexName: "platform_dataset_kernel_primitives_updated_idx",
    purpose: "Dataset Kernel primitive reads by tenant, namespace, type, and updated cursor",
    usageClass: "on_demand_query_plan",
    createSql: `create index platform_dataset_kernel_primitives_updated_idx
  on platform_dataset_kernel_primitives (organization_id, space_id, namespace, primitive_type, updated_at desc, primitive_id desc)
  include (payload_project_id, payload_resource_id, payload_resource_type, payload_status)`
  },
  {
    table: "platform_dataset_kernel_primitives",
    indexName: "platform_dataset_kernel_dc_retention_idx",
    purpose: "Data Connection Dataset Kernel superseded-transaction retention scans",
    createSql: `create index platform_dataset_kernel_dc_retention_idx
  on platform_dataset_kernel_primitives (payload_source_provider, created_at, organization_id, space_id, namespace, payload_dataset_id, payload_transaction_id)
  where (primitive_type = any (array['platform_storage_kernel.primitive.dataset_transaction', 'platform_storage_kernel.primitive.row_event']))`
  },
  {
    table: "platform_dataset_kernel_primitives",
    indexName: "platform_dataset_kernel_marketplace_retention_idx",
    purpose: "Marketplace Dataset Kernel superseded-proof retention scans",
    createSql: `create index platform_dataset_kernel_marketplace_retention_idx
  on platform_dataset_kernel_primitives (created_at, organization_id, space_id, namespace, payload_dataset_id, payload_transaction_id)
  where ((payload_source_provider = 'marketplace_installation')
    and (primitive_type = any (array['platform_storage_kernel.primitive.dataset_transaction', 'platform_storage_kernel.primitive.row_event'])))`
  },
  {
    table: "platform_events",
    indexName: "platform_events_area_created_idx",
    purpose: "event reads by tenant, namespace, area, type, and created cursor",
    createSql: "create index platform_events_area_created_idx\n  on platform_events (organization_id, space_id, namespace, area, event_type, created_at desc, event_id desc)"
  },
  {
    table: "platform_tool_results",
    indexName: "platform_tool_results_created_idx",
    purpose: "Tool Result retention archive and pruning scans",
    createSql: "create index platform_tool_results_created_idx\n  on platform_tool_results (created_at asc, result_id asc)"
  },
  {
    table: "platform_transactions",
    indexName: "platform_transactions_stream_seq_idx",
    purpose: "append stream reads and projection transaction batch claims",
    createSql: "create index platform_transactions_stream_seq_idx\n  on platform_transactions (organization_id, space_id, namespace, area, stream, transaction_seq)"
  },
  {
    table: "platform_transaction_idempotency",
    indexName: "platform_transaction_idempotency_ledger_idx",
    purpose: "transaction idempotency conflict lookups back to the partitioned ledger row",
    createSql: "create index platform_transaction_idempotency_ledger_idx\n  on platform_transaction_idempotency (transaction_seq, ledger_created_at)"
  },
  {
    table: "platform_projection_leases",
    indexName: "platform_projection_leases_expiry_idx",
    purpose: "expired projection lease claiming",
    createSql: "create index platform_projection_leases_expiry_idx\n  on platform_projection_leases (organization_id, space_id, namespace, area, lease_until, projection_id, stream)"
  },
  {
    table: "platform_auth_sessions",
    indexName: "platform_auth_sessions_expiry_idx",
    purpose: "Auth session retention and expired-session lifecycle scans",
    createSql: "create index platform_auth_sessions_expiry_idx\n  on platform_auth_sessions (expires_at asc, session_id asc)"
  },
  {
    table: "platform_auth_users",
    indexName: "platform_auth_users_organization_user_uidx",
    purpose: "Auth bounded session-user batch resolution by tenant and user id",
    createSql: "create unique index platform_auth_users_organization_user_uidx\n  on platform_auth_users (organization_id, user_id)"
  },
  {
    table: "platform_auth_events",
    indexName: "platform_auth_events_created_idx",
    purpose: "Auth audit-event retention and archive window scans",
    createSql: "create index platform_auth_events_created_idx\n  on platform_auth_events (created_at asc, event_id asc)"
  },
  {
    table: "platform_materialization_jobs",
    indexName: "platform_materialization_jobs_queue_idx",
    purpose: "materialization job queue ordering and expired-running recovery",
    createSql: "create index platform_materialization_jobs_queue_idx\n  on platform_materialization_jobs (organization_id, space_id, namespace, status, priority desc, queued_at asc, job_id asc)\n  where (status = any (array['queued', 'running']))"
  },
  {
    table: "platform_materialization_jobs",
    indexName: "platform_materialization_jobs_project_updated_idx",
    purpose: "materialization job diagnostics by project and status",
    createSql: "create index platform_materialization_jobs_project_updated_idx\n  on platform_materialization_jobs (organization_id, space_id, namespace, project_id, status, updated_at desc, job_id desc)"
  },
  {
    table: "platform_materialization_jobs",
    indexName: "platform_materialization_jobs_target_idx",
    purpose: "materialization job diagnostics by target identity",
    createSql: "create index platform_materialization_jobs_target_idx\n  on platform_materialization_jobs (organization_id, space_id, namespace, target_kind, materialization_id, updated_at desc, job_id desc)"
  },
  {
    table: "platform_materialization_jobs",
    indexName: "platform_materialization_jobs_lease_idx",
    purpose: "expired materialization job lease scans",
    createSql: "create index platform_materialization_jobs_lease_idx\n  on platform_materialization_jobs (organization_id, space_id, namespace, lease_until, job_id)\n  where status = 'running'"
  },
  {
    table: "platform_governed_external_task_runs",
    indexName: "platform_governed_external_task_runs_queue_idx",
    purpose: "governed external task queue ordering and expired-running recovery",
    createSql: "create index platform_governed_external_task_runs_queue_idx\n  on platform_governed_external_task_runs\n    (organization_id, space_id, namespace, status, queued_at asc, run_id asc)\n  where (status = any (array['queued', 'running']))"
  },
  {
    table: "platform_governed_external_task_runs",
    indexName: "platform_governed_external_task_runs_task_queue_idx",
    purpose: "governed external task candidate selection and queue ordering by task",
    createSql: "create index platform_governed_external_task_runs_task_queue_idx\n  on platform_governed_external_task_runs\n    (organization_id, space_id, namespace, task_id, status, queued_at asc, run_id asc)\n  where (status = any (array['queued', 'running']))"
  },
  {
    table: "platform_governed_external_task_runs",
    indexName: "platform_governed_external_task_runs_task_lease_idx",
    purpose: "governed external task concurrency and active-lease checks by task",
    createSql: "create index platform_governed_external_task_runs_task_lease_idx\n  on platform_governed_external_task_runs\n    (organization_id, space_id, namespace, task_id, status, lease_until asc, run_id asc)\n  where status = 'running'"
  },
  {
    table: "platform_governed_external_task_workers",
    indexName: "platform_governed_external_task_workers_heartbeat_idx",
    purpose: "governed external task worker lifecycle and stale-heartbeat reads",
    createSql: "create index platform_governed_external_task_workers_heartbeat_idx\n  on platform_governed_external_task_workers\n    (organization_id, space_id, namespace, desired_state, last_heartbeat_at asc, worker_id asc)"
  },
  {
    table: "platform_simulation_worker_registrations",
    indexName: "platform_simulation_worker_registrations_health_idx",
    purpose: "project-scoped Simulation worker health inventory and lease expiry reads",
    createSql: "create index platform_simulation_worker_registrations_health_idx\n  on platform_simulation_worker_registrations\n    (organization_id, space_id, project_id, status, lease_expires_at, worker_id)"
  },
  {
    table: "platform_simulation_worker_registrations",
    indexName: "platform_simulation_worker_registrations_principal_idx",
    purpose: "Simulation worker identity ownership and recent registration audit reads",
    createSql: "create index platform_simulation_worker_registrations_principal_idx\n  on platform_simulation_worker_registrations\n    (organization_id, space_id, project_id, principal_id, updated_at desc, worker_id desc)"
  },
  {
    table: "platform_simulation_worker_registrations",
    indexName: "platform_simulation_worker_registrations_pool_idx",
    purpose: "Simulation worker pool ownership and project fleet operations reads",
    createSql: "create index platform_simulation_worker_registrations_pool_idx\n  on platform_simulation_worker_registrations\n    (organization_id, space_id, project_id, ((payload #>> '{pool,ownerPrincipalId}'::text[])), ((payload #>> '{pool,poolId}'::text[])), worker_id)"
  },
  {
    table: "platform_simulation_worker_fleet_observations",
    indexName: "platform_simulation_worker_fleet_observations_history_idx",
    purpose: "bounded project-scoped Simulation worker fleet observation history",
    createSql: "create index platform_simulation_worker_fleet_observations_history_idx\n  on platform_simulation_worker_fleet_observations\n    (organization_id, space_id, project_id, observed_at desc, observation_id desc)"
  },
  {
    table: "platform_simulation_worker_fleet_alert_states",
    indexName: "platform_simulation_worker_fleet_alert_states_active_idx",
    purpose: "current project-scoped Simulation worker fleet alert reconciliation",
    createSql: "create index platform_simulation_worker_fleet_alert_states_active_idx\n  on platform_simulation_worker_fleet_alert_states\n    (organization_id, space_id, project_id, active, severity, changed_at desc, alert_kind)"
  },
  {
    table: "platform_simulation_worker_fleet_alert_events",
    indexName: "platform_simulation_worker_fleet_alert_events_history_idx",
    purpose: "bounded project-scoped Simulation worker fleet alert transition history",
    createSql: "create index platform_simulation_worker_fleet_alert_events_history_idx\n  on platform_simulation_worker_fleet_alert_events\n    (organization_id, space_id, project_id, occurred_at desc, event_id desc)"
  },
  {
    table: "platform_simulation_worker_fleet_alert_events",
    indexName: "platform_simulation_worker_fleet_alert_events_observation_idx",
    purpose: "idempotent Simulation worker fleet observation response replay",
    createSql: "create index platform_simulation_worker_fleet_alert_events_observation_idx\n  on platform_simulation_worker_fleet_alert_events\n    (organization_id, space_id, project_id, ((payload ->> 'observationId')), alert_kind)"
  },
  {
    table: "platform_governed_external_task_alerts",
    indexName: "platform_governed_external_task_alerts_active_idx",
    purpose: "active governed external task alert reads by severity and recency",
    createSql: "create index platform_governed_external_task_alerts_active_idx\n  on platform_governed_external_task_alerts\n    (organization_id, space_id, namespace, active, severity, updated_at desc, alert_id desc)"
  },
  {
    table: "platform_global_search_snapshots",
    indexName: "platform_global_search_snapshots_generated_idx",
    purpose: "Global Search snapshot history and compaction ordering",
    createSql: "create index platform_global_search_snapshots_generated_idx\n  on platform_global_search_snapshots (organization_id, space_id, namespace, generated_at desc, snapshot_id desc)"
  },
  {
    table: "platform_global_search_snapshots",
    indexName: "platform_global_search_snapshots_latest_idx",
    purpose: "latest Global Search snapshot lookup",
    createSql: `create unique index platform_global_search_snapshots_latest_idx
  on platform_global_search_snapshots (organization_id, space_id, namespace)
  where is_latest`
  },
  {
    table: "platform_global_search_documents",
    indexName: "platform_global_search_documents_scope_idx",
    purpose: "Global Search kind/project/resource scoped ranking reads",
    createSql: `create index platform_global_search_documents_scope_idx
  on platform_global_search_documents (
    organization_id,
    space_id,
    namespace,
    snapshot_id,
    kind,
    project_id,
    resource_type,
    score_base desc,
    title asc,
    document_id
  )`
  },
  {
    table: "platform_global_search_documents",
    indexName: "platform_global_search_documents_resource_idx",
    purpose: "Global Search resource-scoped lookup and compaction diagnostics",
    createSql: `create index platform_global_search_documents_resource_idx
  on platform_global_search_documents (
    organization_id,
    space_id,
    namespace,
    snapshot_id,
    resource_id,
    kind,
    score_base desc,
    title asc,
    document_id
  )
  where resource_id is not null`
  },
  {
    table: "platform_global_search_documents",
    indexName: "platform_global_search_documents_search_gin_idx",
    purpose: "Global Search trigram text candidate search by latest snapshot",
    createSql: "create index platform_global_search_documents_search_gin_idx\n  on platform_global_search_documents using gin (search_text gin_trgm_ops)\n  where search_text <> ''"
  },
  {
    table: "platform_projects",
    indexName: "platform_projects_status_updated_idx",
    purpose: "project list reads by status",
    createSql: "create index platform_projects_status_updated_idx\n  on platform_projects (organization_id, space_id, namespace, status, updated_at desc, project_id desc)"
  },
  {
    table: "platform_project_resource_search_projection",
    indexName: "platform_project_resource_search_project_status_idx",
    purpose: "project resource search projection reads by project and status",
    createSql: "create index platform_project_resource_search_project_status_idx\n  on platform_project_resource_search_projection (organization_id, space_id, namespace, project_id, status, updated_at desc, resource_id desc)"
  },
  {
    table: "platform_project_resource_search_projection",
    indexName: "platform_project_resource_search_project_type_status_idx",
    purpose: "project resource search projection reads by project, resource type, and status",
    createSql: "create index platform_project_resource_search_project_type_status_idx\n  on platform_project_resource_search_projection (organization_id, space_id, namespace, project_id, resource_type, status, updated_at desc, resource_id desc)"
  },
  {
    table: "platform_project_resource_search_projection",
    indexName: "platform_project_resource_search_text_gin_idx",
    purpose: "project resource rebuildable projection trigram text candidate search",
    createSql: "create index platform_project_resource_search_text_gin_idx\n  on platform_project_resource_search_projection using gin (search_text gin_trgm_ops)\n  where search_text <> ''"
  },
  {
    table: "platform_project_resource_files",
    indexName: "platform_project_resource_files_resource_created_idx",
    purpose: "resource file listing in deterministic created order",
    createSql: "create index platform_project_resource_files_resource_created_idx\n  on platform_project_resource_files (organization_id, space_id, namespace, project_id, resource_id, created_at asc, file_id asc)"
  },
  {
    table: "platform_project_resource_file_transaction_refs",
    indexName: "platform_prf_tx_refs_committed_idx",
    purpose: "project resource file transaction idempotency lookups and committed-history cursors",
    createSql: `create index platform_prf_tx_refs_committed_idx
  on platform_project_resource_file_transaction_refs
    (organization_id, space_id, namespace, project_id, resource_id, transaction_committed_at desc, transaction_id desc)`
  },
  {
    table: "platform_project_resource_file_transactions",
    indexName: "platform_prf_tx_resource_committed_idx",
    purpose: "project resource file transaction history by committed cursor",
    createSql: `create index platform_prf_tx_resource_committed_idx
  on platform_project_resource_file_transactions
    (organization_id, space_id, namespace, project_id, resource_id, committed_at desc, transaction_id desc)`
  },
  {
    table: "platform_project_resource_file_manifests",
    indexName: "platform_prf_manifest_tx_created_idx",
    purpose: "project resource file manifest reads by transaction and created cursor",
    createSql: `create index platform_prf_manifest_tx_created_idx
  on platform_project_resource_file_manifests
    (organization_id, space_id, namespace, project_id, resource_id, transaction_id, transaction_committed_at desc, created_at asc, file_id asc)`
  },
  {
    table: "platform_project_resource_file_manifests",
    indexName: "platform_prf_manifest_blob_ref_idx",
    purpose: "project resource file manifest lifecycle scans by blob reference",
    createSql: `create index platform_prf_manifest_blob_ref_idx
  on platform_project_resource_file_manifests
    (organization_id, space_id, namespace, blob_ref)
  where blob_ref is not null`
  },
  {
    table: "platform_data_connection_source_mirrors",
    indexName: "platform_dc_source_mirrors_source_status_mode_idx",
    purpose: "Data Connection source mirror current state by source, status, and mode",
    createSql: "create index platform_dc_source_mirrors_source_status_mode_idx\n  on platform_data_connection_source_mirrors\n    (organization_id, space_id, namespace, source_id, status, mode, updated_at desc, mirror_id asc)"
  },
  {
    table: "platform_data_connection_source_mirrors",
    indexName: "platform_dc_source_mirrors_target_schema_idx",
    purpose: "Data Connection source mirror current state by target dataset/object/schema",
    createSql: "create index platform_dc_source_mirrors_target_schema_idx\n  on platform_data_connection_source_mirrors\n    (organization_id, space_id, namespace, target_dataset_id, target_object_type_id, schema_digest, updated_at desc, mirror_id asc)"
  },
  {
    table: "platform_data_connection_source_mirror_checkpoints",
    indexName: "platform_dcsmc_source_status_mode_next_idx",
    purpose: "Data Connection source mirror checkpoint scheduling by source, status, mode, and next run",
    createSql: "create index platform_dcsmc_source_status_mode_next_idx\n  on platform_data_connection_source_mirror_checkpoints\n    (organization_id, space_id, namespace, source_id, status, mode, next_run_at asc, checkpoint_id asc)"
  },
  {
    table: "platform_data_connection_source_mirror_checkpoints",
    indexName: "platform_dcsmc_lease_expiry_idx",
    purpose: "Data Connection source mirror checkpoint expired lease recovery",
    createSql: "create index platform_dcsmc_lease_expiry_idx\n  on platform_data_connection_source_mirror_checkpoints\n    (organization_id, space_id, namespace, status, lease_expires_at asc, checkpoint_id asc)\n  where lease_expires_at is not null"
  },
  {
    table: "platform_data_connection_mirror_schema_snapshots",
    indexName: "platform_dcmss_source_change_recorded_idx",
    purpose: "Data Connection source mirror schema snapshot history by source and change status",
    createSql: "create index platform_dcmss_source_change_recorded_idx\n  on platform_data_connection_mirror_schema_snapshots\n    (organization_id, space_id, namespace, source_id, change_status, recorded_at desc, snapshot_id desc)"
  },
  {
    table: "platform_data_connection_mirror_schema_snapshots",
    indexName: "platform_dcmss_target_fingerprint_idx",
    purpose: "Data Connection source mirror schema snapshot target/schema/fingerprint history",
    createSql: "create index platform_dcmss_target_fingerprint_idx\n  on platform_data_connection_mirror_schema_snapshots\n    (organization_id, space_id, namespace, target_dataset_id, target_object_type_id, schema_digest, field_fingerprint, recorded_at desc, snapshot_id desc)"
  },
  {
    table: "platform_data_connection_mirror_schema_reviews",
    indexName: "platform_dc_mirror_reviews_status_requested_idx",
    purpose: "Data Connection source mirror health pending schema review summary",
    createSql: "create index platform_dc_mirror_reviews_status_requested_idx\n  on platform_data_connection_mirror_schema_reviews\n    (organization_id, space_id, namespace, status, requested_at desc, review_id desc)"
  },
  {
    table: "platform_data_connection_mirror_schema_reviews",
    indexName: "platform_dc_mirror_reviews_source_status_idx",
    purpose: "Data Connection source mirror health pending schema review summary by source instance",
    createSql: "create index platform_dc_mirror_reviews_source_status_idx\n  on platform_data_connection_mirror_schema_reviews\n    (organization_id, space_id, namespace, source_id, source_instance_id, status, requested_at desc, review_id desc)"
  },
  {
    table: "platform_data_connection_mirror_generation_rows",
    indexName: "platform_dc_mirror_generation_rows_project_source_updated_idx",
    purpose: "Data Connection active-generation rows by project, source, and updated cursor",
    createSql: "create index platform_dc_mirror_generation_rows_project_source_updated_idx\n  on platform_data_connection_mirror_generation_rows\n    (organization_id, space_id, namespace, project_id, source_id, updated_at desc, row_id, mirror_id, generation_id)"
  },
  {
    table: "platform_data_connection_writeback_proposals",
    indexName: "platform_dc_writeback_proposals_project_created_idx",
    purpose: "Data Connection governed writeback proposals by project resource",
    createSql: "create index platform_dc_writeback_proposals_project_created_idx\n  on platform_data_connection_writeback_proposals\n    (organization_id, space_id, namespace, project_id, resource_id, resource_type, created_at desc, proposal_id desc)"
  },
  {
    table: "platform_data_connection_writeback_proposals",
    indexName: "platform_data_connection_writeback_proposals_status_updated_idx",
    purpose: "Data Connection governed writeback proposal queue by status",
    createSql: "create index platform_data_connection_writeback_proposals_status_updated_idx\n  on platform_data_connection_writeback_proposals\n    (organization_id, space_id, namespace, status, updated_at desc, proposal_id desc)"
  },
  {
    table: "platform_data_connection_writeback_proposals",
    indexName: "platform_dc_writeback_terminal_retention_idx",
    purpose: "Data Connection terminal writeback archive and retirement cursor",
    createSql: "create index platform_dc_writeback_terminal_retention_idx\n  on platform_data_connection_writeback_proposals\n    (updated_at asc, organization_id, space_id, namespace, proposal_id asc)\n  where (status = any (array['rejected', 'blocked', 'execution_recorded']))"
  },
  {
    table: "platform_data_connection_source_mirror_alerts",
    indexName: "platform_dc_source_mirror_resolved_retention_idx",
    purpose: "Data Connection resolved source mirror alert archive and retirement cursor",
    createSql: "create index platform_dc_source_mirror_resolved_retention_idx\n  on platform_data_connection_source_mirror_alerts\n    (resolved_at asc, organization_id, space_id, namespace, alert_id asc)\n  where status = 'resolved' and resolved_at is not null"
  },
  {
    table: "platform_data_connection_stream_alerts",
    indexName: "platform_dc_stream_resolved_retention_idx",
    purpose: "Data Connection resolved stream alert archive and retirement cursor",
    createSql: "create index platform_dc_stream_resolved_retention_idx\n  on platform_data_connection_stream_alerts\n    (resolved_at asc, organization_id, space_id, namespace, alert_id asc)\n  where status = 'resolved' and resolved_at is not null"
  },
  {
    table: "platform_data_connection_source_accesses",
    indexName: "platform_dc_source_access_retention_idx",
    purpose: "Data Connection stale recent-source access archive and retirement cursor",
    createSql: "create index platform_dc_source_access_retention_idx\n  on platform_data_connection_source_accesses\n    (last_viewed_at asc, organization_id, space_id, namespace, project_id, actor, source_id)"
  },
  {
    table: "platform_data_connection_mirror_generations",
    indexName: "platform_dc_mirror_generations_expiry_idx",
    purpose: "Data Connection expired incomplete generation cascade-retirement cursor",
    createSql: "create index platform_dc_mirror_generations_expiry_idx\n  on platform_data_connection_mirror_generations\n    (expires_at, organization_id, space_id, namespace, mirror_id, generation_id)\n  where (status = any (array['staging', 'sealed', 'aborted']))"
  },
  {
    table: "platform_data_connection_mirror_generations",
    indexName: "platform_dc_mirror_retired_generation_retention_idx",
    purpose: "Data Connection retired immutable generation archive and cascade-retirement cursor",
    createSql: "create index platform_dc_mirror_retired_generation_retention_idx\n  on platform_data_connection_mirror_generations\n    (retired_at asc, organization_id, space_id, namespace, mirror_id, generation_id)\n  where status = 'retired' and retired_at is not null"
  },
  {
    table: "platform_data_connection_mirror_schema_snapshots",
    indexName: "platform_dc_mirror_schema_snapshot_retention_idx",
    purpose: "Data Connection schema snapshot archive cursor",
    createSql: "create index platform_dc_mirror_schema_snapshot_retention_idx\n  on platform_data_connection_mirror_schema_snapshots\n    (recorded_at asc, organization_id, space_id, namespace, mirror_id, snapshot_id)"
  },
  {
    table: "platform_data_connection_mirror_schema_reviews",
    indexName: "platform_dc_mirror_schema_review_retention_idx",
    purpose: "Data Connection terminal schema review archive cursor",
    createSql: "create index platform_dc_mirror_schema_review_retention_idx\n  on platform_data_connection_mirror_schema_reviews\n    (requested_at asc, organization_id, space_id, namespace, mirror_id, review_id)\n  where (status = any (array['approved', 'rejected', 'superseded']))"
  },
  {
    table: "platform_data_connection_source_mirror_alert_events",
    indexName: "platform_dc_source_mirror_alert_event_retention_idx",
    purpose: "Data Connection source mirror alert event archive cursor",
    createSql: "create index platform_dc_source_mirror_alert_event_retention_idx\n  on platform_data_connection_source_mirror_alert_events\n    (event_timestamp asc, organization_id, space_id, namespace, event_id)"
  },
  {
    table: "platform_data_connection_source_mirror_alert_notifications",
    indexName: "platform_dc_source_mirror_alert_note_retention_idx",
    purpose: "Data Connection source mirror alert notification archive cursor",
    createSql: "create index platform_dc_source_mirror_alert_note_retention_idx\n  on platform_data_connection_source_mirror_alert_notifications\n    (delivered_at asc, organization_id, space_id, namespace, notification_id)"
  },
  {
    table: "platform_data_connection_stream_records",
    indexName: "platform_dc_stream_record_retention_idx",
    purpose: "Data Connection archived cold stream record retirement cursor",
    createSql: "create index platform_dc_stream_record_retention_idx\n  on platform_data_connection_stream_records\n    (received_at asc, organization_id, space_id, namespace, record_id)\n  where storage_tier = 'cold' and archived_at is not null"
  },
  {
    table: "platform_data_connection_stream_records",
    indexName: "platform_dc_stream_records_archive_fk_idx",
    purpose: "Data Connection stream archive reference checks and foreign-key deletes",
    createSql: "create index platform_dc_stream_records_archive_fk_idx\n  on platform_data_connection_stream_records\n    (organization_id, space_id, namespace, archive_id)\n  where archive_id is not null"
  },
  {
    table: "platform_data_connection_stream_archives",
    indexName: "platform_dc_stream_archive_retention_idx",
    purpose: "Data Connection unreferenced stream archive manifest retirement cursor",
    createSql: "create index platform_dc_stream_archive_retention_idx\n  on platform_data_connection_stream_archives\n    (organization_id, space_id, namespace, last_received_at asc, archive_id asc)"
  },
  {
    table: "platform_data_connection_stream_alert_events",
    indexName: "platform_dc_stream_alert_event_retention_idx",
    purpose: "Data Connection stream alert event archive cursor",
    createSql: "create index platform_dc_stream_alert_event_retention_idx\n  on platform_data_connection_stream_alert_events\n    (event_timestamp asc, organization_id, space_id, namespace, event_id)"
  },
  {
    table: "platform_data_connection_stream_alert_notifications",
    indexName: "platform_dc_stream_alert_note_retention_idx",
    purpose: "Data Connection stream alert notification archive cursor",
    createSql: "create index platform_dc_stream_alert_note_retention_idx\n  on platform_data_connection_stream_alert_notifications\n    (delivered_at asc, organization_id, space_id, namespace, notification_id)"
  },
  {
    table: "platform_data_connection_sync_schedules",
    indexName: "platform_data_connection_sync_schedules_project_next_run_idx",
    purpose: "Data Connection sync schedules by project resource and due time",
    createSql: "create index platform_data_connection_sync_schedules_project_next_run_idx\n  on platform_data_connection_sync_schedules\n    (organization_id, space_id, namespace, project_id, resource_id, resource_type, next_run_at asc, schedule_id asc)"
  },
  {
    table: "platform_data_connection_sync_schedules",
    indexName: "platform_data_connection_sync_schedules_status_next_run_idx",
    purpose: "Data Connection sync schedule queue by status and due time",
    createSql: "create index platform_data_connection_sync_schedules_status_next_run_idx\n  on platform_data_connection_sync_schedules\n    (organization_id, space_id, namespace, status, next_run_at asc, schedule_id asc)"
  },
  {
    table: "platform_data_connection_sync_schedules",
    indexName: "platform_dc_sync_schedule_source_status_next_idx",
    purpose: "Data Connection sync schedules by source, status, and due time",
    createSql: "create index platform_dc_sync_schedule_source_status_next_idx\n  on platform_data_connection_sync_schedules\n    (organization_id, space_id, namespace, source_id, status, next_run_at asc, schedule_id asc)"
  },
  {
    table: "platform_memory_ingest_jobs",
    indexName: "platform_memory_ingest_jobs_status_updated_idx",
    purpose: "Long-turn memory ingest jobs by status and recency",
    createSql: "create index platform_memory_ingest_jobs_status_updated_idx\n  on platform_memory_ingest_jobs (organization_id, space_id, namespace, status, updated_at desc, job_id desc)"
  },
  {
    table: "platform_memory_ingest_jobs",
    indexName: "platform_memory_ingest_jobs_project_updated_idx",
    purpose: "Long-turn memory ingest jobs by project resource",
    createSql: "create index platform_memory_ingest_jobs_project_updated_idx\n  on platform_memory_ingest_jobs (organization_id, space_id, namespace, project_id, resource_id, resource_type, updated_at desc, job_id desc)"
  },
  {
    table: "platform_memory_ingest_job_queue",
    indexName: "platform_memory_ingest_job_queue_status_updated_idx",
    purpose: "Long-turn memory ingest queue by status and recency",
    createSql: "create index platform_memory_ingest_job_queue_status_updated_idx\n  on platform_memory_ingest_job_queue (organization_id, space_id, namespace, status, updated_at desc, job_id desc)"
  },
  {
    table: "platform_memory_ingest_job_queue",
    indexName: "platform_memory_ingest_job_queue_project_updated_idx",
    purpose: "Long-turn memory ingest queue by project resource",
    createSql: "create index platform_memory_ingest_job_queue_project_updated_idx\n  on platform_memory_ingest_job_queue (organization_id, space_id, namespace, project_id, resource_id, resource_type, updated_at desc, job_id desc)"
  },
  {
    table: "platform_governed_write_proposals",
    indexName: "platform_governed_write_proposals_project_created_idx",
    purpose: "Governed write proposals by project resource and recency",
    createSql: "create index platform_governed_write_proposals_project_created_idx\n  on platform_governed_write_proposals (organization_id, space_id, namespace, project_id, resource_id, resource_type, created_at desc, proposal_id desc)"
  },
  {
    table: "platform_governed_write_proposals",
    indexName: "platform_governed_write_proposals_status_created_idx",
    purpose: "Governed write proposals by status and recency",
    createSql: "create index platform_governed_write_proposals_status_created_idx\n  on platform_governed_write_proposals (organization_id, space_id, namespace, status, created_at desc, proposal_id desc)"
  },
  {
    table: "platform_governed_write_execution_outbox",
    indexName: "platform_governed_write_outbox_project_updated_idx",
    purpose: "Governed write execution outbox by project resource and recency",
    createSql: "create index platform_governed_write_outbox_project_updated_idx\n  on platform_governed_write_execution_outbox (organization_id, space_id, namespace, project_id, resource_id, resource_type, updated_at desc, outbox_id desc)"
  },
  {
    table: "platform_governed_write_execution_outbox",
    indexName: "platform_governed_write_outbox_status_updated_idx",
    purpose: "Governed write execution outbox by status and recency",
    createSql: "create index platform_governed_write_outbox_status_updated_idx\n  on platform_governed_write_execution_outbox (organization_id, space_id, namespace, status, updated_at desc, outbox_id desc)"
  },
  {
    table: "platform_governed_write_execution_outbox",
    indexName: "platform_governed_write_outbox_retry_idx",
    purpose: "Governed write execution outbox retry queue",
    createSql: "create index platform_governed_write_outbox_retry_idx\n  on platform_governed_write_execution_outbox (organization_id, space_id, namespace, next_retry_at asc, outbox_id asc)\n  where next_retry_at is not null"
  },
  {
    table: "platform_governed_write_execution_outbox",
    indexName: "platform_governed_write_outbox_claim_idx",
    purpose: "Concurrent governed write outbox claim and expired-lease recovery",
    createSql: "create index platform_governed_write_outbox_claim_idx\n  on platform_governed_write_execution_outbox (organization_id, space_id, namespace, status, lease_until asc, next_retry_at asc, created_at asc, outbox_id asc)\n  where (status = any (array['waiting_executor', 'ready_for_retry']))"
  },
  {
    table: "platform_governed_write_execution_outbox",
    indexName: "platform_governed_write_outbox_lease_token_uidx",
    purpose: "Unique governed write worker lease tokens within a tenant namespace",
    createSql: "create unique index platform_governed_write_outbox_lease_token_uidx\n  on platform_governed_write_execution_outbox (organization_id, space_id, namespace, lease_token)\n  where lease_token is not null"
  },
  {
    table: "platform_agent_context_compactions",
    indexName: "platform_agent_context_compactions_updated_idx",
    purpose: "Agent context compaction packets by recency",
    createSql: "create index platform_agent_context_compactions_updated_idx\n  on platform_agent_context_compactions (organization_id, space_id, namespace, updated_at desc, job_id desc)"
  },
  {
    table: "platform_agent_scheduler_fairness",
    indexName: "platform_agent_scheduler_fairness_updated_idx",
    purpose: "Agent scheduler fairness state by recency",
    createSql: "create index platform_agent_scheduler_fairness_updated_idx\n  on platform_agent_scheduler_fairness (organization_id, space_id, namespace, updated_at desc, fairness_key desc)"
  },
  {
    table: "platform_agent_provider_usage_state",
    indexName: "platform_agent_provider_usage_state_updated_idx",
    purpose: "Agent provider usage state by recency",
    createSql: "create index platform_agent_provider_usage_state_updated_idx\n  on platform_agent_provider_usage_state (organization_id, space_id, namespace, updated_at desc, usage_key desc)"
  },
  {
    table: "platform_subscriptions",
    indexName: "platform_subscriptions_status_updated_idx",
    purpose: "Subscription state by status and recency",
    createSql: "create index platform_subscriptions_status_updated_idx\n  on platform_subscriptions (organization_id, space_id, namespace, status, updated_at desc, user_id desc)"
  },
  {
    table: "platform_subscription_checkout_intents",
    indexName: "platform_subscription_checkout_user_updated_idx",
    purpose: "Subscription checkout intents by user and recency",
    createSql: "create index platform_subscription_checkout_user_updated_idx\n  on platform_subscription_checkout_intents (organization_id, space_id, namespace, user_id, updated_at desc, reference_id desc)"
  },
  {
    table: "platform_subscription_checkout_intents",
    indexName: "platform_subscription_checkout_status_updated_idx",
    purpose: "Subscription checkout intents by status and recency",
    createSql: "create index platform_subscription_checkout_status_updated_idx\n  on platform_subscription_checkout_intents (organization_id, space_id, namespace, status, updated_at desc, reference_id desc)"
  },
  {
    table: "platform_agent_job_terminal_history",
    indexName: "platform_agent_job_terminal_history_agent_idx",
    purpose: "terminal agent job history by agent",
    createSql: "create index platform_agent_job_terminal_history_agent_idx\n  on platform_agent_job_terminal_history (organization_id, space_id, namespace, agent_id, terminal_at desc, job_id desc)"
  },
  {
    table: "platform_agent_job_terminal_history",
    indexName: "platform_agent_job_terminal_history_project_idx",
    purpose: "terminal agent job history by project resource",
    createSql: "create index platform_agent_job_terminal_history_project_idx\n  on platform_agent_job_terminal_history (organization_id, space_id, namespace, project_id, resource_id, resource_type, terminal_at desc, job_id desc)"
  },
  {
    table: "platform_agent_runtime_sessions",
    indexName: "platform_agent_runtime_sessions_cleanup_idx",
    purpose: "expired and closing Agent runtime session cleanup scans",
    createSql: "create index platform_agent_runtime_sessions_cleanup_idx\n  on platform_agent_runtime_sessions (organization_id, space_id, namespace, status, expires_at asc, session_id asc)\n  where status <> 'deleted'"
  },
  {
    table: "platform_agent_runtime_session_files",
    indexName: "platform_agent_runtime_session_files_session_updated_idx",
    purpose: "Agent runtime session file metadata by session",
    createSql: "create index platform_agent_runtime_session_files_session_updated_idx\n  on platform_agent_runtime_session_files (organization_id, space_id, namespace, agent_id, session_id, updated_at desc, file_id desc)"
  },
  {
    table: "platform_agent_runtime_dynamic_node_terminal_history",
    indexName: "platform_agent_node_term_project_idx",
    purpose: "agent runtime dynamic-node terminal evidence by project resource",
    createSql: `create index platform_agent_node_term_project_idx
  on platform_agent_runtime_dynamic_node_terminal_history (
    organization_id,
    space_id,
    namespace,
    project_id,
    resource_id,
    resource_type,
    terminal_at desc,
    queued_at desc,
    owner_job_id asc,
    node_id asc
  )`
  },
  {
    table: "platform_agent_runtime_dynamic_node_terminal_history",
    indexName: "platform_agent_node_term_owner_idx",
    purpose: "agent runtime dynamic-node terminal evidence by owner job",
    createSql: `create index platform_agent_node_term_owner_idx
  on platform_agent_runtime_dynamic_node_terminal_history (
    organization_id,
    space_id,
    namespace,
    owner_job_id,
    terminal_at desc,
    queue_item_id asc
  )`
  },
  {
    table: "platform_execution_kinds",
    indexName: "platform_execution_kinds_scope_idx",
    purpose: "execution kind catalog by scope and lifecycle",
    createSql: "create index platform_execution_kinds_scope_idx\n  on platform_execution_kinds (organization_id, space_id, namespace, scope, lifecycle, kind_id)"
  },
  {
    table: "platform_marketplace_installations",
    indexName: "platform_marketplace_installations_project_installed_idx",
    purpose: "project-scoped Marketplace installation pages by stable install cursor",
    createSql: "create index platform_marketplace_installations_project_installed_idx\n  on platform_marketplace_installations (organization_id, space_id, namespace, project_id, installed_at desc, installation_id desc)"
  },
  {
    table: "platform_marketplace_installations",
    indexName: "platform_marketplace_installations_installed_idx",
    purpose: "tenant-scoped Marketplace installation pages by stable install cursor",
    createSql: "create index platform_marketplace_installations_installed_idx\n  on platform_marketplace_installations (organization_id, space_id, namespace, installed_at desc, installation_id desc)"
  },
  {
    table: "platform_marketplace_installations",
    indexName: "platform_marketplace_installations_status_installed_idx",
    purpose: "status-filtered Marketplace recovery pages by stable install cursor",
    createSql: "create index platform_marketplace_installations_status_installed_idx\n  on platform_marketplace_installations (organization_id, space_id, namespace, status, installed_at desc, installation_id desc)"
  },
  {
    table: "platform_marketplace_installations",
    indexName: "platform_marketplace_installations_product_installed_idx",
    purpose: "product-scoped Marketplace installation reads by stable install cursor",
    createSql: "create index platform_marketplace_installations_product_installed_idx\n  on platform_marketplace_installations (organization_id, space_id, namespace, product_id, installed_at desc, installation_id desc)"
  },
  {
    table: "platform_marketplace_installations",
    indexName: "platform_marketplace_installations_project_product_idx",
    purpose: "project and product scoped Marketplace installation reads by stable install cursor",
    createSql: "create index platform_marketplace_installations_project_product_idx\n  on platform_marketplace_installations (organization_id, space_id, namespace, project_id, product_id, installed_at desc, installation_id desc)"
  },
  {
    table: "platform_marketplace_catalog_projection",
    indexName: "platform_marketplace_catalog_projection_source_idx",
    purpose: "atomic Marketplace catalog projection replacement by published source record",
    createSql: "create index platform_marketplace_catalog_projection_source_idx\n  on platform_marketplace_catalog_projection (organization_id, space_id, namespace, source_record_id)"
  },
  {
    table: "platform_pipeline_version_control_heads",
    indexName: "platform_pipeline_vc_heads_kernel_resource_idx",
    purpose: "bounded foreign-key lookup when canonical project resources are removed",
    createSql: "create index platform_pipeline_vc_heads_kernel_resource_idx\n  on platform_pipeline_version_control_heads (organization_id, space_id, namespace, kernel_resource_id)"
  },
  {
    table: "platform_pipeline_version_control_revisions",
    indexName: "platform_pipeline_vc_revisions_page_idx",
    purpose: "bounded Pipeline revision pages by resource and ordinal cursor",
    createSql: "create index platform_pipeline_vc_revisions_page_idx\n  on platform_pipeline_version_control_revisions (organization_id, space_id, namespace, project_id, resource_id, revision_ordinal desc)"
  },
  {
    table: "platform_pipeline_version_control_proposals",
    indexName: "platform_pipeline_vc_proposals_status_idx",
    purpose: "bounded Pipeline proposal pages by resource, status, and creation cursor",
    createSql: "create index platform_pipeline_vc_proposals_status_idx\n  on platform_pipeline_version_control_proposals (organization_id, space_id, namespace, project_id, resource_id, proposal_status, created_at desc, proposal_id)"
  },
  {
    table: "platform_pipeline_version_control_revisions",
    indexName: "platform_pipeline_vc_revisions_workspace_idx",
    purpose: "reverse Pipeline revision references for bounded orphan workspace collection",
    createSql: "create index platform_pipeline_vc_revisions_workspace_idx\n  on platform_pipeline_version_control_revisions (organization_id, space_id, namespace, workspace_digest)"
  },
  {
    table: "platform_pipeline_version_control_branches",
    indexName: "platform_pipeline_vc_branches_workspace_idx",
    purpose: "reverse Pipeline branch references for bounded orphan workspace collection",
    createSql: "create index platform_pipeline_vc_branches_workspace_idx\n  on platform_pipeline_version_control_branches (organization_id, space_id, namespace, workspace_digest)"
  },
  {
    table: "platform_simulation_run_cursors",
    indexName: "platform_simulation_run_cursors_scenario_updated_idx",
    purpose: "simulation run pages by scenario and stable updated cursor",
    createSql: "create index platform_simulation_run_cursors_scenario_updated_idx\n  on platform_simulation_run_cursors (organization_id, space_id, namespace, scenario_id, updated_at desc, run_id desc)"
  },
  {
    table: "platform_executions",
    indexName: "platform_executions_kind_updated_idx",
    purpose: "execution heads by kind and status",
    createSql: "create index platform_executions_kind_updated_idx\n  on platform_executions (organization_id, space_id, namespace, kind_id, status, updated_at desc, execution_id desc)"
  },
  {
    table: "platform_executions",
    indexName: "platform_executions_kind_started_idx",
    purpose: "execution heads by kind and start time",
    createSql: "create index platform_executions_kind_started_idx\n  on platform_executions (organization_id, space_id, namespace, kind_id, started_at desc, execution_id desc)"
  },
  {
    table: "platform_executions",
    indexName: "platform_executions_project_resource_kind_started_idx",
    purpose: "project-resource execution heads by kind and start time",
    createSql: "create index platform_executions_project_resource_kind_started_idx\n  on platform_executions (organization_id, space_id, namespace, project_id, resource_id, kind_id, started_at desc, execution_id desc)\n  where project_id is not null and resource_id is not null"
  },
  {
    table: "platform_executions",
    indexName: "platform_executions_project_kind_started_idx",
    purpose: "project execution heads by kind and start time",
    createSql: "create index platform_executions_project_kind_started_idx\n  on platform_executions (organization_id, space_id, namespace, project_id, kind_id, started_at desc, execution_id desc)\n  where project_id is not null"
  },
  {
    table: "platform_executions",
    indexName: "platform_executions_correlation_started_idx",
    purpose: "execution heads by kind, domain correlation, and start time",
    createSql: "create index platform_executions_correlation_started_idx\n  on platform_executions (organization_id, space_id, namespace, kind_id, correlation_id, started_at desc, execution_id desc)\n  where correlation_id is not null"
  },
  {
    table: "platform_executions",
    indexName: "platform_executions_kind_finished_idx",
    purpose: "completed execution heads by kind and finish time",
    createSql: "create index platform_executions_kind_finished_idx\n  on platform_executions (organization_id, space_id, namespace, kind_id, finished_at desc, execution_id desc)\n  where finished_at is not null"
  },
  {
    table: "platform_executions",
    indexName: "platform_executions_project_resource_kind_finished_idx",
    purpose: "project-resource execution heads by kind and finish time",
    createSql: "create index platform_executions_project_resource_kind_finished_idx\n  on platform_executions (organization_id, space_id, namespace, project_id, resource_id, kind_id, finished_at desc, execution_id desc)\n  where project_id is not null and resource_id is not null and finished_at is not null"
  },
  {
    table: "platform_executions",
    indexName: "platform_executions_project_kind_finished_idx",
    purpose: "project-scoped terminal execution and snapshot pages by finish time",
    createSql: "create index platform_executions_project_kind_finished_idx\n  on platform_executions (organization_id, space_id, namespace, project_id, kind_id, finished_at desc, execution_id desc)\n  where project_id is not null and finished_at is not null"
  },
  {
    table: "platform_executions",
    indexName: "platform_executions_correlation_finished_idx",
    purpose: "completed execution heads by kind, domain correlation, and finish time",
    createSql: "create index platform_executions_correlation_finished_idx\n  on platform_executions (organization_id, space_id, namespace, kind_id, correlation_id, finished_at desc, execution_id desc)\n  where correlation_id is not null and finished_at is not null"
  },
  {
    table: "platform_executions",
    indexName: "platform_executions_metadata_gin_idx",
    purpose: "catalog-driven execution metadata filters",
    createSql: "create index platform_executions_metadata_gin_idx\n  on platform_executions using gin (metadata jsonb_path_ops)"
  },
  {
    table: "platform_executions",
    indexName: "platform_executions_project_kind_updated_idx",
    purpose: "project-scoped execution heads by kind and status",
    createSql: "create index platform_executions_project_kind_updated_idx\n  on platform_executions (organization_id, space_id, namespace, project_id, kind_id, status, updated_at desc, execution_id desc)\n  where project_id is not null"
  },
  {
    table: "platform_executions",
    indexName: "platform_executions_resource_kind_updated_idx",
    purpose: "resource-scoped execution heads by kind",
    createSql: "create index platform_executions_resource_kind_updated_idx\n  on platform_executions (organization_id, space_id, namespace, resource_id, kind_id, updated_at desc, execution_id desc)\n  where resource_id is not null"
  },
  {
    table: "platform_execution_attempt_refs",
    indexName: "platform_execution_attempt_refs_started_idx",
    purpose: "execution attempt routing by claimed start time",
    createSql: "create index platform_execution_attempt_refs_started_idx\n  on platform_execution_attempt_refs (organization_id, space_id, namespace, attempt_started_at desc, execution_id desc, attempt desc)"
  },
  {
    table: "platform_execution_attempts",
    indexName: "platform_execution_attempts_kind_started_idx",
    purpose: "execution attempt history by kind and status",
    createSql: "create index platform_execution_attempts_kind_started_idx\n  on platform_execution_attempts (organization_id, space_id, namespace, kind_id, status, started_at desc, execution_id desc, attempt desc)"
  },
  {
    table: "platform_execution_attempts",
    indexName: "platform_execution_attempts_execution_started_idx",
    purpose: "attempt history by execution",
    createSql: "create index platform_execution_attempts_execution_started_idx\n  on platform_execution_attempts (organization_id, space_id, namespace, execution_id, started_at desc, attempt desc)"
  },
  {
    table: "platform_execution_leases",
    indexName: "platform_execution_leases_expiry_idx",
    purpose: "execution lease expiry scans",
    createSql: "create index platform_execution_leases_expiry_idx\n  on platform_execution_leases (organization_id, space_id, namespace, lease_until asc, execution_id asc, attempt asc)"
  },
  {
    table: "platform_execution_idempotency",
    indexName: "platform_execution_idempotency_execution_idx",
    purpose: "idempotency records by execution",
    createSql: "create index platform_execution_idempotency_execution_idx\n  on platform_execution_idempotency (organization_id, space_id, namespace, execution_id, created_at desc)"
  },
  {
    table: "platform_execution_outbox",
    indexName: "platform_execution_outbox_drain_idx",
    purpose: "execution outbox drain queue",
    createSql: "create index platform_execution_outbox_drain_idx\n  on platform_execution_outbox (organization_id, space_id, namespace, next_attempt_at asc, created_at asc, outbox_id asc)\n  where (status = any (array['pending', 'delivering']))"
  },
  {
    table: "platform_execution_outbox",
    indexName: "platform_execution_outbox_execution_idx",
    purpose: "execution outbox history",
    createSql: "create index platform_execution_outbox_execution_idx\n  on platform_execution_outbox (organization_id, space_id, namespace, execution_id, attempt, created_at desc, outbox_id desc)"
  },
  {
    table: "platform_object_index_snapshots",
    indexName: "platform_object_index_snapshots_latest_idx",
    purpose: "latest object-index snapshot lookup",
    createSql: `create unique index platform_object_index_snapshots_latest_idx
  on platform_object_index_snapshots (organization_id, space_id, namespace)
  where is_latest`
  },
  {
    table: "platform_object_index_snapshot_provider_refs",
    indexName: "platform_object_index_snapshot_provider_refs_physical_idx",
    purpose: "immutable provider-reference retention and storage-segment GC",
    createSql: "create index platform_object_index_snapshot_provider_refs_physical_idx\n  on platform_object_index_snapshot_provider_refs (organization_id, space_id, namespace, physical_snapshot_id, provider_id)"
  },
  {
    table: "platform_object_index_snapshot_link_refs",
    indexName: "platform_object_index_snapshot_link_refs_physical_idx",
    purpose: "immutable link-reference retention and storage-segment GC",
    createSql: "create index platform_object_index_snapshot_link_refs_physical_idx\n  on platform_object_index_snapshot_link_refs (organization_id, space_id, namespace, physical_snapshot_id, link_key)"
  },
  {
    table: "platform_indexed_objects",
    indexName: "platform_indexed_objects_type_updated_idx",
    purpose: "object index scans by object type and updated cursor",
    createSql: "create index platform_indexed_objects_type_updated_idx\n  on platform_indexed_objects (organization_id, space_id, namespace, snapshot_id, object_type_id, updated_at desc, object_id desc)"
  },
  {
    table: "platform_indexed_objects",
    indexName: "platform_indexed_objects_source_type_idx",
    purpose: "project-scoped object type counts without wide object payload reads",
    createSql: "create index platform_indexed_objects_source_type_idx\n  on platform_indexed_objects (organization_id, space_id, namespace, snapshot_id, data_source_id text_pattern_ops, object_type_id)"
  },
  {
    table: "platform_indexed_objects",
    indexName: "platform_indexed_objects_search_scope_gin_idx",
    purpose: "object index trigram text candidate search",
    createSql: "create index platform_indexed_objects_search_scope_gin_idx\n  on platform_indexed_objects using gin (search_text gin_trgm_ops)\n  where search_text <> ''"
  },
  {
    table: "platform_object_links",
    indexName: "platform_object_links_source_idx",
    purpose: "outbound object-link traversal",
    createSql: `create index platform_object_links_source_idx
  on platform_object_links (
    organization_id, space_id, namespace, snapshot_id,
    source_object_type_id, source_object_id, link_type_id,
    updated_at desc, target_object_id desc
  )`
  },
  {
    table: "platform_object_links",
    indexName: "platform_object_links_target_idx",
    purpose: "inbound object-link traversal",
    createSql: `create index platform_object_links_target_idx
  on platform_object_links (
    organization_id, space_id, namespace, snapshot_id,
    target_object_type_id, target_object_id, link_type_id,
    updated_at desc, source_object_id desc
  )`
  },
  {
    table: "platform_object_set_members",
    indexName: "platform_object_set_members_lookup_idx",
    purpose: "ObjectSet member page reads by collection",
    createSql: "create index platform_object_set_members_lookup_idx\n  on platform_object_set_members (organization_id, space_id, namespace, collection_kind, object_set_id, object_id)"
  },
  {
    table: "platform_object_set_members",
    indexName: "platform_object_set_members_object_idx",
    purpose: "ObjectSet membership reverse lookups by object",
    createSql: "create index platform_object_set_members_object_idx\n  on platform_object_set_members (organization_id, space_id, namespace, object_type_id, object_id, collection_kind, object_set_id, ordinal)"
  },
  {
    table: "platform_ontology_definitions",
    indexName: "platform_ontology_definitions_lookup_idx",
    purpose: "published ontology definition lookup by type and id",
    createSql: "create index platform_ontology_definitions_lookup_idx\n  on platform_ontology_definitions (organization_id, space_id, namespace, status, definition_type, definition_id, published_at desc)"
  },
  {
    table: "platform_ontology_definitions",
    indexName: "platform_ontology_definitions_published_idx",
    purpose: "published ontology definition full-list reads",
    createSql: "create index platform_ontology_definitions_published_idx\n  on platform_ontology_definitions (organization_id, space_id, namespace, status, published_at, draft_id, published_version, definition_type, definition_id)"
  },
  {
    table: "platform_ontology_definitions",
    indexName: "platform_ontology_definitions_project_scope_idx",
    purpose: "project-scoped ontology definition reads",
    createSql: `create index platform_ontology_definitions_project_scope_idx
  on platform_ontology_definitions (organization_id, space_id, namespace, status, project_id, resource_type, resource_id, definition_type, definition_id)
  where project_id is not null`
  },
  {
    table: "platform_workflow_lineage_relationships",
    indexName: "platform_workflow_lineage_relationships_runtime_idx",
    purpose: "Workflow Lineage relationship state reads by runtime",
    createSql: "create index platform_workflow_lineage_relationships_runtime_idx\n  on platform_workflow_lineage_relationships (organization_id, space_id, namespace, runtime_id, updated_at desc, relationship_id desc)"
  },
  {
    table: "platform_workflow_lineage_relationships",
    indexName: "platform_workflow_lineage_relationships_from_idx",
    purpose: "Workflow Lineage upstream/downstream traversal from a node",
    createSql: "create index platform_workflow_lineage_relationships_from_idx\n  on platform_workflow_lineage_relationships (organization_id, space_id, namespace, runtime_id, from_node_id, updated_at desc)"
  },
  {
    table: "platform_workflow_lineage_relationships",
    indexName: "platform_workflow_lineage_relationships_to_idx",
    purpose: "Workflow Lineage upstream/downstream traversal to a node",
    createSql: "create index platform_workflow_lineage_relationships_to_idx\n  on platform_workflow_lineage_relationships (organization_id, space_id, namespace, runtime_id, to_node_id, updated_at desc)"
  },
  {
    table: "platform_workflow_lineage_relationship_tombstones",
    indexName: "platform_wlr_tombstones_runtime_idx",
    purpose: "Workflow Lineage deleted relationship tombstone history by runtime",
    createSql: "create index platform_wlr_tombstones_runtime_idx\n  on platform_workflow_lineage_relationship_tombstones (organization_id, space_id, namespace, runtime_id, tombstoned_at desc, relationship_id desc)"
  },
  {
    table: "platform_workflow_lineage_removed_edges",
    indexName: "platform_workflow_lineage_removed_edges_runtime_idx",
    purpose: "Workflow Lineage removed-edge state reads by runtime",
    createSql: "create index platform_workflow_lineage_removed_edges_runtime_idx\n  on platform_workflow_lineage_removed_edges (organization_id, space_id, namespace, runtime_id, updated_at desc, edge_id desc)"
  },
  {
    table: "platform_workflow_lineage_removed_edge_tombstones",
    indexName: "platform_wlre_tombstones_runtime_idx",
    purpose: "Workflow Lineage inactive removed-edge tombstone history by runtime",
    createSql: "create index platform_wlre_tombstones_runtime_idx\n  on platform_workflow_lineage_removed_edge_tombstones (organization_id, space_id, namespace, runtime_id, tombstoned_at desc, edge_id desc)"
  }
];

function printHelp() {
  console.log([
    "Foundry PostgreSQL critical index status check",
    "",
    "Usage:",
    "  npm run db:index:status",
    "  npm run db:index:repair-plan",
    "  npm run db:index:status:help",
    "  npm run db:index:status:test",
    "  npm run db:index:status -- --help",
    "",
    "Behavior:",
    "  Reads pg_indexes in a PostgreSQL read-only transaction.",
    "  Verifies critical indexes and every non-partition-child foreign-key access path.",
    "  Index definitions must match canonical SQL and remain valid/ready.",
    "  Prints JSON with summary counts plus present, missing, definitionDrift, and invalid index rows.",
    "  With --repair-plan, also prints concurrent repair steps for missing, drifted, invalid, or not-ready indexes.",
    "  Repair-plan steps marked no_transaction_block must be run outside an explicit transaction block.",
    "  Does not modify schema and does not repair schema baseline checksum drift.",
    "  Use npm run db:index:status:test to test comparison behavior without connecting to PostgreSQL.",
    "",
    "Exit codes:",
    "  0  All critical indexes are present.",
    "  1  One or more critical indexes are missing, drifted, invalid, or not ready.",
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

export function compareIndexCoverage(expectedIndexes, databaseIndexes) {
  const databaseByName = new Map(databaseIndexes.map((row) => [row.indexname, row]));
  const present = [];
  const missing = [];
  const definitionDrift = [];
  const invalid = [];

  for (const expected of expectedIndexes) {
    const { createSql: _createSql, ...publicExpected } = expected;
    const row = databaseByName.get(expected.indexName);
    if (!row) {
      missing.push(publicExpected);
      continue;
    }
    present.push({
      ...publicExpected,
      definition: row.indexdef,
      valid: row.is_valid ?? true,
      ready: row.is_ready ?? true
    });
    if (row.is_valid === false || row.is_ready === false) {
      invalid.push({
        ...publicExpected,
        valid: row.is_valid,
        ready: row.is_ready
      });
    }
    if (!indexDefinitionsMatch(expected.createSql, row.indexdef)) {
      definitionDrift.push({
        ...publicExpected,
        expectedDefinition: canonicalIndexDefinition(expected.createSql),
        databaseDefinition: canonicalIndexDefinition(row.indexdef)
      });
    }
  }

  const status = indexCoverageStatus({
    missing: missing.length,
    definitionDrift: definitionDrift.length,
    invalid: invalid.length
  });

  return {
    status,
    summary: {
      expected: expectedIndexes.length,
      present: present.length,
      missing: missing.length,
      definitionDrift: definitionDrift.length,
      invalid: invalid.length
    },
    present,
    missing,
    definitionDrift,
    invalid
  };
}

export function indexCoverageStatus(summary) {
  const hasMissing = summary.missing > 0;
  const hasDefinitionDrift = summary.definitionDrift > 0;
  const hasInvalid = summary.invalid > 0;
  if (hasMissing && hasDefinitionDrift && hasInvalid) return "missing_definition_and_invalid_drift";
  if (hasMissing && hasDefinitionDrift) return "missing_and_definition_drift";
  if (hasMissing && hasInvalid) return "missing_and_invalid_drift";
  if (hasDefinitionDrift && hasInvalid) return "definition_and_invalid_drift";
  if (hasMissing) return "missing_indexes";
  if (hasDefinitionDrift) return "index_definition_drift";
  if (hasInvalid) return "invalid_indexes";
  return "ok";
}

export function buildIndexRepairPlan(comparison, expectedIndexes = criticalPostgresIndexes) {
  const expectedByName = new Map(expectedIndexes.map((index) => [index.indexName, index]));
  const invalidNames = new Set(comparison.invalid.map((index) => index.indexName));
  return [
    ...comparison.missing.map((index) => ({
      action: "create_missing",
      table: index.table,
      indexName: index.indexName,
      purpose: index.purpose,
      transactionMode: "no_transaction_block",
      createSql: `${toConcurrentCreateIndexSql(expectedByName.get(index.indexName)?.createSql)};`,
      steps: [
        {
          order: 1,
          sql: `${toConcurrentCreateIndexSql(expectedByName.get(index.indexName)?.createSql)};`,
          note: "Run outside an explicit transaction block because CREATE INDEX CONCURRENTLY requires autocommit."
        }
      ]
    })),
    ...comparison.definitionDrift.filter((index) => !invalidNames.has(index.indexName)).map((index) => ({
      action: "recreate_drifted",
      table: index.table,
      indexName: index.indexName,
      purpose: index.purpose,
      transactionMode: "no_transaction_block",
      createSql: `${toConcurrentCreateIndexSql(expectedByName.get(index.indexName)?.createSql, `${index.indexName}__repair`)};`,
      dropSql: `drop index concurrently ${index.indexName};`,
      renameSql: `alter index ${index.indexName}__repair rename to ${index.indexName};`,
      steps: [
        {
          order: 1,
          sql: `${toConcurrentCreateIndexSql(expectedByName.get(index.indexName)?.createSql, `${index.indexName}__repair`)};`,
          note: "Build the replacement index concurrently under a temporary name outside an explicit transaction block."
        },
        {
          order: 2,
          sql: `drop index concurrently ${index.indexName};`,
          note: "Drop the drifted index concurrently outside an explicit transaction block after the replacement is valid."
        },
        {
          order: 3,
          sql: `alter index ${index.indexName}__repair rename to ${index.indexName};`,
          note: "Rename is a short metadata operation; run it only after the concurrent drop completes."
        }
      ]
    })),
    ...comparison.invalid.map((index) => ({
      action: "recreate_invalid",
      table: index.table,
      indexName: index.indexName,
      purpose: index.purpose,
      transactionMode: "no_transaction_block",
      dropSql: `drop index concurrently ${index.indexName};`,
      createSql: `${toConcurrentCreateIndexSql(expectedByName.get(index.indexName)?.createSql)};`,
      steps: [
        {
          order: 1,
          sql: `drop index concurrently ${index.indexName};`,
          note: "Drop the invalid or not-ready index concurrently outside an explicit transaction block."
        },
        {
          order: 2,
          sql: `${toConcurrentCreateIndexSql(expectedByName.get(index.indexName)?.createSql)};`,
          note: "Recreate the critical index concurrently outside an explicit transaction block."
        }
      ]
    }))
  ];
}

export function validateCriticalIndexDefinitions(expectedIndexes = criticalPostgresIndexes) {
  const errors = [];
  const seenIndexNames = new Set();
  for (const index of expectedIndexes) {
    if (seenIndexNames.has(index.indexName)) {
      errors.push(`${index.indexName}: duplicate critical index definition`);
    }
    seenIndexNames.add(index.indexName);
    if (!index.createSql?.trim()) {
      errors.push(`${index.indexName}: missing canonical createSql`);
      continue;
    }
    const sqlIndexName = indexNameFromCreateSql(index.createSql);
    if (sqlIndexName !== index.indexName) {
      errors.push(`${index.indexName}: canonical createSql index name mismatch (${sqlIndexName ?? "missing"})`);
    }
    const sqlTableName = tableNameFromCreateSql(index.createSql);
    if (sqlTableName !== index.table) {
      errors.push(`${index.indexName}: canonical createSql table mismatch (${sqlTableName ?? "missing"})`);
    }
  }
  return errors;
}

function indexNameFromCreateSql(createSql) {
  return createSql.trim().match(/^create\s+(?:unique\s+)?index\s+([^\s]+)\s+/i)?.[1];
}

function tableNameFromCreateSql(createSql) {
  return createSql.trim().match(/\s+on\s+([^\s(]+)\s*/i)?.[1];
}

export function canonicalIndexDefinition(definition) {
  return definition
    .replace(/^create\s+(unique\s+)?index\s+\S+\s+on\s+(?:only\s+)?(?:\S+\.)?/i, "create $1index on ")
    .replace(/\s+using\s+btree\s+/i, " ")
    .replace(/('[^']*')::text/g, "$1")
    .replace(/\s+/g, " ")
    .replace(/\s*;\s*$/, "")
    .replace(/\(\s+/g, "(")
    .replace(/\s+\)/g, ")")
    .replace(
      /\s+where\s+\(\(([^()]+)\)((?:\s+and\s+\([^()]+\))+)\)$/i,
      (_match, firstClause, remainingClauses) => {
        const clauses = [
          firstClause,
          ...[...remainingClauses.matchAll(/\s+and\s+\(([^()]+)\)/gi)].map((match) => match[1])
        ];
        return ` where ${clauses.join(" and ")}`;
      }
    )
    .replace(/\s+where\s+\(([^()]+)\)$/i, " where $1")
    .replace(/\s+asc\b/g, "")
    .trim()
    .toLowerCase();
}

function indexDefinitionsMatch(expectedSql, databaseDefinition) {
  return canonicalIndexDefinition(expectedSql) === canonicalIndexDefinition(databaseDefinition);
}

export function toConcurrentCreateIndexSql(createSql, replacementIndexName) {
  const trimmed = createSql.trim().replace(/\s*;\s*$/, "");
  const named = replacementIndexName
    ? trimmed.replace(/^(create\s+(?:unique\s+)?index\s+)\S+/i, `$1${replacementIndexName}`)
    : trimmed;
  return named.replace(/^create\s+(unique\s+)?index\s+/i, "create $1index concurrently ");
}

async function loadDatabaseIndexes(client) {
  const tables = [...new Set(criticalPostgresIndexes.map((index) => index.table))];
  const result = await client.query(
    `select indexes.schemaname,
            indexes.tablename,
            indexes.indexname,
            indexes.indexdef,
            pg_index.indisvalid as is_valid,
            pg_index.indisready as is_ready
     from pg_indexes indexes
     left join pg_namespace namespace
       on namespace.nspname = indexes.schemaname
     left join pg_class index_class
       on index_class.relname = indexes.indexname
      and index_class.relnamespace = namespace.oid
     left join pg_index
       on pg_index.indexrelid = index_class.oid
     where indexes.schemaname = current_schema()
       and indexes.tablename = any($1::text[])
     order by indexes.tablename asc, indexes.indexname asc`,
    [tables]
  );
  return result.rows;
}

async function loadForeignKeyAccessPathGaps(client) {
  const result = await client.query(foreignKeyAccessPathAuditSql);
  return result.rows;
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
  const repairPlan = args.includes("--repair-plan");

  const root = resolveRepoRoot(process.cwd());
  await loadDotEnv(join(root, ".env"));

  const definitionErrors = validateCriticalIndexDefinitions();
  if (definitionErrors.length) {
    throw new Error(`Invalid critical PostgreSQL index definitions: ${definitionErrors.join("; ")}`);
  }

  const databaseTarget = resolveFoundryPlatformMaintenanceDatabaseUrl();
  if (!databaseTarget) throw new Error(foundryPlatformMaintenanceDatabaseUrlRequirement);

  const pool = new Pool({ connectionString: databaseTarget.connectionString, max: 1 });
  const client = await pool.connect();
  let transactionStarted = false;

  try {
    await client.query("begin transaction read only");
    transactionStarted = true;
    const databaseIndexes = await loadDatabaseIndexes(client);
    const indexComparison = compareIndexCoverage(criticalPostgresIndexes, databaseIndexes);
    const foreignKeyAccessPathGaps = await loadForeignKeyAccessPathGaps(client);
    const comparison = addForeignKeyAccessPathAudit(indexComparison, foreignKeyAccessPathGaps);
    console.log(JSON.stringify({
      checkedAt: new Date().toISOString(),
      databaseUrlSource: databaseTarget.source,
      schema: "current_schema()",
      databaseIndexCount: databaseIndexes.length,
      repairPlan: repairPlan ? buildIndexRepairPlan(comparison) : undefined,
      ...comparison
    }, null, 2));
    if (comparison.status !== "ok") {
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
  await main();
}
