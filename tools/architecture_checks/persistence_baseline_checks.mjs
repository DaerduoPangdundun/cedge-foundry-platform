import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  dedicatedPersistenceBaselineTables,
  searchOptimizedRlsForceExceptions,
  sourceWithoutComments
} from './persistence_checks_shared.mjs';

export async function checkDedicatedPersistenceBaseline(root, errors) {
  const file = "apps/api/schema/baseline";
  const baselineDir = join(root, "apps", "api", "schema", "baseline");
  const manifestFile = "apps/api/schema/baseline/manifest.json";
  const requiredBaselineFiles = [
    "00_base_database_reset.sql",
    "10_base_database_foundations.sql",
    "20_base_database_product_domains.sql",
    "30_base_database_control_planes.sql",
    "40_base_database_storage_and_queries.sql",
    "50_base_database_governance.sql",
    "60_base_database_finalization.sql"
  ];
  const manifest = JSON.parse(await readFile(join(root, manifestFile), "utf8"));
  const manifestModules = Array.isArray(manifest.modules) ? manifest.modules : [];
  if (!validPostgresBaselineManifest(manifest, requiredBaselineFiles)) {
    errors.push(`${manifestFile}: PostgreSQL base schema manifest must declare the ordered destructive baseline modules`);
  }
  const baselineFiles = (await readdir(baselineDir))
    .filter((name) => /^[a-z0-9][a-z0-9_-]*\.sql$/.test(name))
    .sort();
  if (baselineFiles.join("|") !== manifestModules.join("|")) {
    errors.push(`apps/api/schema/baseline: PostgreSQL base schema modules must match manifest.json (${manifestModules.join(", ")})`);
  }
  const baselineSources = await Promise.all(baselineFiles.map((name) => readFile(join(baselineDir, name), "utf8")));
  const baselineSql = sourceWithoutComments(baselineSources.join("\n"));
  const schemaApplyTool = sourceWithoutComments(await readFile(join(root, "tools", "database", "apply_foundry_platform_db_schema.mjs"), "utf8"));
  const rebuildOnlyDropTables = new Set(
    [...(schemaApplyTool.match(/REBUILD_ONLY_DROP_TABLES\s*=\s*\[([\s\S]*?)\]/)?.[1] ?? "").matchAll(/["'](platform_[a-z0-9_]+)["']/g)]
      .map((match) => match[1])
  );
  const resetDropLists = [...baselineSql.matchAll(/drop\s+table\s+if\s+exists([\s\S]*?)cascade\s*;/gi)]
    .map((match) => match[1] ?? "")
    .join("\n");
  const resetDroppedTables = new Set([...resetDropLists.matchAll(/\b(platform_[a-z0-9_]+)\b/g)].map((match) => match[1]));
  const partitionedParents = new Set();
  for (const match of baselineSql.matchAll(/\bcreate\s+table\s+(?:if\s+not\s+exists\s+)?(platform_[a-z0-9_]+)\b([\s\S]*?);/g)) {
    const table = match[1];
    const definition = match[2] ?? "";
    if (/\bpartition\s+by\b/.test(definition)) {
      partitionedParents.add(table);
    }
    if (table === "platform_schema_baseline" || /\bpartition\s+of\b/.test(definition)) {
      continue;
    }
    if (!resetDroppedTables.has(table) && !rebuildOnlyDropTables.has(table)) {
      errors.push(`apps/api/schema/baseline: destructive base-schema modules must drop ${table}`);
    }
  }
  for (const match of baselineSql.matchAll(/\balter\s+table\s+(platform_[a-z0-9_]+)\s+set\s*\(/g)) {
    const table = match[1];
    if (partitionedParents.has(table)) {
      errors.push(`apps/api/schema/baseline: storage parameters must target leaf partitions, not partitioned parent ${table}`);
    }
  }
  for (const match of baselineSql.matchAll(/\b(?:create\s+(?:unique\s+)?index|create\s+table|constraint)\s+(platform_[a-z0-9_]+)/g)) {
    const identifier = match[1];
    if (identifier.length > 63) {
      errors.push(`apps/api/schema/baseline: PostgreSQL identifier exceeds 63 bytes and will be truncated (${identifier})`);
    }
  }
  const source = baselineSql;
  for (const table of dedicatedPersistenceBaselineTables) {
    const createTokens = [`create table ${table}`, `create table if not exists ${table}`];
    if (!createTokens.some((token) => source.includes(token))) {
      errors.push(`${file}: dedicated persistence table must keep tenant isolation and RLS contract (${createTokens[0]})`);
    }
    for (const token of [
      `create policy ${table}_tenant_isolation`,
      `alter table ${table} enable row level security`
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: dedicated persistence table must keep tenant isolation and RLS contract (${token})`);
      }
    }
    if (
      !searchOptimizedRlsForceExceptions.has(table)
      && !source.includes(`alter table ${table} force row level security`)
    ) {
      errors.push(`${file}: dedicated persistence table must keep tenant isolation and RLS contract (alter table ${table} force row level security)`);
    }
    if (
      searchOptimizedRlsForceExceptions.has(table)
      && source.includes(`alter table ${table} force row level security`)
    ) {
      errors.push(`${file}: search-optimized projection table must not force RLS because PostgreSQL cannot push trigram LIKE into GIN behind the RLS security barrier (${table})`);
    }
  }
  for (const token of [
    "create extension if not exists pg_trgm",
    "create table platform_events (",
    "primary key (event_id, created_at)",
    ") partition by range (created_at)",
    "platform_events_p_",
    "make_interval(months => partition_offset)",
    "partition_name || '_tenant_isolation'",
    "platform_events_default partition of platform_events default",
    "platform_events_default_tenant_isolation",
    "alter table platform_events_default set",
    "platform_events_created_brin_idx",
    "create table platform_transactions (",
    "primary key (transaction_seq, created_at)",
    "platform_transactions_p_",
    "platform_transactions_default partition of platform_transactions default",
    "platform_transactions_default_tenant_isolation",
    "create table platform_transaction_idempotency",
    "platform_transaction_idempotency_ledger_idx",
    "create policy platform_transaction_idempotency_tenant_isolation",
    "alter table platform_transaction_idempotency enable row level security",
    "alter table platform_transaction_idempotency force row level security",
    "latest_object_index_snapshot_id",
    "snapshot_id text not null",
    "is_latest boolean not null default false",
    "platform_object_index_snapshots_latest_idx",
    "platform_object_index_snapshot_provider_refs",
    "platform_object_index_snapshot_provider_refs_physical_idx",
    "platform_object_index_snapshot_link_refs",
    "platform_object_index_snapshot_link_refs_physical_idx",
    "providerReferenceCompacted",
    "linkReferenceCompacted",
    "search_text text not null default ''",
    "property_text jsonb not null default '{}'::jsonb",
    "platform_indexed_objects_search_scope_gin_idx",
    "where search_text <> ''",
    "platform_indexed_objects_property_text_gin_idx",
    "platform_search_indexed_object_keys_all",
    "platform_search_indexed_object_keys_like",
    "platform_search_indexed_object_keys_regex",
    "platform_search_indexed_object_keys_fuzzy",
    "security definer",
    "set row_security = off",
    "set search_path = pg_catalog, public",
    "revoke all on function platform_search_indexed_object_keys_like(text, text, text) from public"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: indexed object persistence must keep DB-side search/filter index support (${token})`);
    }
  }
  for (const token of [
    "platform_object_set_members",
    "platform_object_set_members_lookup_idx",
    "platform_object_set_members_object_idx",
    "object_type_id, object_id, collection_kind, object_set_id, ordinal"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: ObjectSet membership must use dedicated indexed rows (${token})`);
    }
  }
  for (const token of [
    "platform_record_summary",
    "primary key (organization_id, space_id, namespace, area, record_type)",
    "platform_record_summary_nonnegative_chk",
    "platform_dataset_kernel_primitives",
    "platform_dataset_kernel_primitives_updated_idx",
    "platform_dataset_kernel_active_view_proof_idx",
    "payload_dataset_id",
    "payload_dataset_project_id",
    "payload_dataset_resource_id",
    "payload_dataset_resource_type",
    "payload_dataset_object_type_id",
    "payload_transaction_id",
    "payload_source_provider",
    "payload_record_id",
    "platform_dataset_kernel_transaction_proof_idx",
    "platform_dataset_kernel_row_event_proof_idx",
    "platform_dataset_kernel_dc_retention_idx",
    "platform_tool_results_created_idx",
    "platform_dataset_kernel_governance_record_idx",
    "Generic record convergence blocked by % unclassified rows",
    "Generic key-value convergence blocked by % unclassified rows",
    "drop table if exists platform_key_values",
    "drop table if exists platform_records",
    "platform_event_summary",
    "primary key (organization_id, space_id, namespace, area, event_type)",
    "platform_event_summary_nonnegative_chk"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Dataset Kernel primitives and bounded record/event summaries must preserve their governed convergence contract (${token})`);
    }
  }
  for (const token of [
    "platform_project_resource_search_project_status_idx",
    "platform_project_resource_search_project_type_status_idx",
    "platform_project_resource_search_text_gin_idx",
    "platform_project_resource_read_model",
    "'platform.project-resource'",
    "drop table if exists platform_project_resources",
    "platform_project_resource_summary",
    "primary key (organization_id, space_id, namespace, project_id, resource_type, status)",
    "platform_project_resource_summary_nonnegative_chk"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Resource Kernel project-resource facts must keep an indexed rebuildable search projection and bounded summary (${token})`);
    }
  }
  for (const token of [
    "platform_project_resource_files_resource_created_idx",
    "created_at asc, file_id asc",
    "platform_project_resource_file_summary",
    "primary key (organization_id, space_id, namespace, project_id, resource_id)",
    "platform_project_resource_file_summary_nonnegative_chk",
    "platform_project_resource_file_transaction_refs",
    "platform_prf_tx_refs_committed_idx",
    "platform_project_resource_file_transactions",
    "primary key (organization_id, space_id, namespace, project_id, resource_id, transaction_id, committed_at)",
    ") partition by range (committed_at)",
    "platform_prf_tx_p_",
    "platform_prf_tx_default partition of platform_project_resource_file_transactions default",
    "platform_prf_tx_resource_committed_idx",
    "transaction_type in ('SNAPSHOT', 'APPEND', 'UPDATE', 'DELETE')",
    "platform_project_resource_file_manifests",
    "transaction_committed_at timestamptz not null",
    "primary key (organization_id, space_id, namespace, project_id, resource_id, transaction_id, transaction_committed_at, file_id)",
    ") partition by range (transaction_committed_at)",
    "platform_prf_manifest_p_",
    "platform_prf_manifest_default partition of platform_project_resource_file_manifests default",
    "platform_prf_manifest_tx_created_idx",
    "platform_prf_manifest_blob_ref_idx"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: project resource file storage must keep active-view indexes plus dataset-style transaction manifest tables (${token})`);
    }
  }
  for (const token of [
    "platform_data_connection_writeback_proposals",
    "platform_dc_writeback_proposals_project_created_idx",
    "platform_data_connection_writeback_proposals_status_updated_idx",
    "platform_dc_writeback_terminal_retention_idx",
    "platform_dc_source_mirror_resolved_retention_idx",
    "platform_dc_stream_resolved_retention_idx",
    "platform_dc_source_access_retention_idx",
    "platform_data_connection_sync_schedules",
    "platform_data_connection_sync_schedules_project_next_run_idx",
    "platform_data_connection_sync_schedules_status_next_run_idx",
    "platform_data_connection_source_mirrors",
    "platform_data_connection_source_mirrors_project_updated_idx",
    "platform_dc_source_mirrors_source_status_mode_idx",
    "platform_dc_source_mirrors_target_schema_idx",
    "platform_data_connection_mirror_schema_snapshots",
    "platform_dcmss_source_change_recorded_idx",
    "platform_dcmss_target_fingerprint_idx",
    "platform_data_connection_mirror_schema_reviews",
    "platform_dc_mirror_reviews_project_status_idx",
    "platform_dc_mirror_reviews_mirror_requested_idx",
    "platform_dc_mirror_reviews_status_requested_idx",
    "platform_dc_mirror_reviews_source_status_idx",
    "platform_data_connection_mirror_schema_reviews_fingerprint_idx",
    "platform_data_connection_mirror_generations",
    "platform_data_connection_mirror_generation_rows",
    "platform_data_connection_mirror_generation_events",
    "platform_data_connection_mirror_heads",
    "platform_dc_mirror_generation_rows_project_source_updated_idx",
    "platform_dc_mirror_generation_rows_dataset_object_updated_idx",
    "platform_dc_mirror_generation_events_run_operation_idx",
    "the sole authoritative active-generation pointer",
    "legacy Data Connection mirror retirement found",
    "immutable Dataset Kernel proof",
    "drop table if exists platform_data_connection_mirrored_dataset_row_event_refs cascade",
    "drop table if exists platform_data_connection_mirrored_dataset_row_events cascade",
    "drop table if exists platform_data_connection_mirrored_dataset_row_tombstones cascade",
    "drop table if exists platform_data_connection_mirrored_dataset_rows cascade"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Data Connection must keep immutable-generation indexes and verified legacy retirement (${token})`);
    }
  }
  for (const token of [
    "to_regclass('public.platform_data_connection_operations')",
    "to_regclass('public.platform_data_connection_sync_runs')",
    "to_regclass('public.platform_data_connection_sync_snapshots')",
    "to_regclass('public.platform_data_connection_source_mirror_runs')",
    "'platform.data-connection.operation'",
    "'platform.data-connection.sync-run'",
    "'platform.data-connection.sync-snapshot'",
    "'platform.data-connection.source-mirror-run'",
    "'data-connection/operation/' || operation_id",
    "'data-connection/sync-run/' || run_id",
    "'data-connection/sync-snapshot/' || snapshot_id",
    "'data-connection/source-mirror-run/' || run_id",
    "insert into platform_executions",
    "insert into platform_execution_attempt_refs",
    "insert into platform_execution_attempts",
    "drop table platform_data_connection_operations cascade",
    "drop table platform_data_connection_operation_refs",
    "drop table platform_data_connection_sync_runs cascade",
    "drop table platform_data_connection_sync_run_refs",
    "drop table platform_data_connection_sync_snapshots cascade",
    "drop table platform_data_connection_sync_snapshot_refs",
    "drop table platform_data_connection_source_mirror_runs cascade",
    "drop table platform_data_connection_source_mirror_run_refs"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Execution Kernel must own Data Connection runtime history and preserve the verified legacy convergence migration (${token})`);
    }
  }
  for (const table of [
    "platform_data_connection_operations",
    "platform_data_connection_operation_refs",
    "platform_data_connection_sync_runs",
    "platform_data_connection_sync_run_refs",
    "platform_data_connection_sync_snapshots",
    "platform_data_connection_sync_snapshot_refs",
    "platform_data_connection_source_mirror_runs",
    "platform_data_connection_source_mirror_run_refs"
  ]) {
    if (source.includes(`create table ${table}`)) {
      errors.push(`${file}: clean baseline must not recreate legacy Data Connection runtime history table ${table}`);
    }
  }
  for (const token of [
    "to_regclass('public.platform_agent_runs')",
    "to_regclass('public.platform_agent_harness_runs')",
    "'platform.agent.run'",
    "'platform.agent.harness-run'",
    "'agent/run/' || legacy.run_id",
    "'agent/harness-run/' || legacy.harness_run_id",
    "insert into platform_executions",
    "insert into platform_execution_attempt_refs",
    "insert into platform_execution_attempts",
    "drop table platform_agent_runs cascade",
    "drop table platform_agent_run_refs",
    "drop table platform_agent_harness_runs cascade",
    "drop table platform_agent_harness_run_refs"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Execution Kernel must own Agent run history and preserve the verified legacy convergence migration (${token})`);
    }
  }
  for (const table of [
    "platform_agent_runs",
    "platform_agent_run_refs",
    "platform_agent_harness_runs",
    "platform_agent_harness_run_refs"
  ]) {
    if (source.includes(`create table ${table}`)) {
      errors.push(`${file}: clean baseline must not recreate legacy Agent history table ${table}`);
    }
  }
  for (const token of [
    "create table if not exists platform_simulation_run_cursors",
    "platform_simulation_run_cursors_scenario_updated_idx",
    "to_regclass('public.platform_simulation_runs')",
    "'platform.simulation.run'",
    "'simulation/run/' || legacy.run_id",
    "insert into platform_executions",
    "insert into platform_execution_attempt_refs",
    "insert into platform_execution_attempts",
    "insert into platform_simulation_run_cursors",
    "drop table platform_simulation_runs",
    "platform_simulation_ticks_run_cursor_fk",
    "platform_simulation_object_states_run_cursor_fk"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Execution Kernel must own Simulation run lifecycle while the cursor projection fences tick commits (${token})`);
    }
  }
  if (source.includes("create table platform_simulation_runs")) {
    errors.push(`${file}: clean baseline must not recreate legacy Simulation run history table platform_simulation_runs`);
  }
  for (const token of [
    "to_regclass('public.platform_ai_scenario_runs')",
    "'platform.ai.scenario-run'",
    "'ai/scenario-run/' || legacy.run_id",
    "insert into platform_executions",
    "insert into platform_execution_attempt_refs",
    "insert into platform_execution_attempts",
    "drop table platform_ai_scenario_runs"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Execution Kernel must own AI scenario run history and preserve the verified legacy convergence migration (${token})`);
    }
  }
  if (source.includes("create table platform_ai_scenario_runs")) {
    errors.push(`${file}: clean baseline must not recreate legacy AI scenario run table platform_ai_scenario_runs`);
  }
  for (const token of ["to_regclass('public.platform_code_builds')", "'platform.code.build'", "'code/build/'||build_id", "drop table platform_code_builds"]) {
    if (!source.includes(token)) errors.push(`${file}: Execution Kernel must own Code build history (${token})`);
  }
  if (source.includes("create table platform_code_builds")) errors.push(`${file}: clean baseline must not recreate legacy Code build table`);
  for (const token of ["to_regclass('public.platform_model_studio_training_jobs')", "'platform.model-studio.training-job'", "'model-studio/training-job/'||job_id", "drop table platform_model_studio_training_jobs"]) {
    if (!source.includes(token)) errors.push(`${file}: Execution Kernel must own Model Studio training lifecycle (${token})`);
  }
  if (source.includes("create table platform_model_studio_training_jobs")) errors.push(`${file}: clean baseline must not recreate legacy Model Studio training-job table`);
  for (const token of [
    "create table if not exists platform_notepad_ai_jobs",
    "create table if not exists platform_notepad_ai_sessions",
    "create table if not exists platform_notepad_ai_session_messages",
    "create table if not exists platform_notepad_ai_audit_records",
    "platform_notepad_ai_jobs_claim_idx",
    "platform_notepad_ai_sessions_document_owner_idx",
    "primary key (organization_id, space_id, namespace, session_id, sequence)",
    "platform_notepad_ai_audit_records_document_history_idx",
    "Notepad AI convergence left % unmatched legacy rows",
    "delete from platform_records"
  ]) {
    if (!source.toLowerCase().includes(token.toLowerCase())) {
      errors.push(`${file}: Notepad AI must converge out of generic records into queue, conversation, and immutable audit storage (${token})`);
    }
  }
  for (const token of [
    "platform_logic_draft_summary",
    "primary key (organization_id, space_id, namespace, project_id, status)",
    "platform_logic_draft_summary_nonnegative_chk",
    "refresh_platform_logic_draft_summary_scope"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Logic draft persistence must keep its dedicated summary projection (${token})`);
    }
  }
  for (const token of [
    "create table platform_execution_kinds",
    "create table platform_executions",
    "create table platform_execution_attempt_refs",
    "create table platform_execution_attempts",
    ") partition by range (started_at)",
    "platform_execution_attempts_p_",
    "platform_execution_attempts_default partition of platform_execution_attempts default",
    "platform_executions_project_resource_kind_started_idx",
    "platform_executions_correlation_started_idx",
    "platform_execution_attempt_refs_started_idx",
    "platform_execution_attempts_kind_started_idx",
    "platform_execution_attempts_execution_started_idx",
    "create table platform_execution_leases",
    "create table platform_execution_idempotency",
    "create table platform_execution_outbox",
    "to_regclass('public.platform_logic_runs')",
    "to_regclass('public.platform_logic_eval_runs')",
    "insert into platform_executions",
    "insert into platform_execution_attempt_refs",
    "insert into platform_execution_attempts",
    "drop table platform_logic_runs cascade",
    "drop table platform_logic_run_refs",
    "drop table platform_logic_eval_runs cascade",
    "drop table platform_logic_eval_run_refs"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Execution Kernel must own partitioned run/eval history and the legacy Logic convergence migration (${token})`);
    }
  }
  for (const table of [
    "platform_logic_runs",
    "platform_logic_run_refs",
    "platform_logic_eval_runs",
    "platform_logic_eval_run_refs"
  ]) {
    if (source.includes(`create table ${table}`)) {
      errors.push(`${file}: clean baseline must not recreate legacy Logic history table ${table}`);
    }
  }
  for (const token of [
    "platform_ontology_definitions_published_idx",
    "published_at, draft_id, published_version, definition_type, definition_id",
    "platform_ontology_definitions_lookup_idx",
    "platform_ontology_definitions_project_scope_idx",
    "platform_ontology_definition_summary",
    "definitions integer not null"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: ontology definition projections must keep published-list and lookup indexes (${token})`);
    }
  }
  for (const token of [
    "platform_asset_graph_summary",
    "latest_snapshot_id text not null",
    "primary key (organization_id, space_id, namespace)",
    "platform_asset_graph_summary_nonnegative_chk"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: asset graph projections must keep latest-snapshot summary rows for control-plane summaries (${token})`);
    }
  }
  for (const token of [
    "platform_workflow_lineage_relationships_runtime_idx",
    "runtime_id, updated_at desc, relationship_id desc",
    "platform_workflow_lineage_removed_edges_runtime_idx",
    "runtime_id, updated_at desc, edge_id desc",
    "platform_workflow_lineage_runtime_summary",
    "primary key (organization_id, space_id, namespace, runtime_id)",
    "platform_workflow_lineage_runtime_summary_nonnegative_chk",
    "platform_workflow_lineage_relationship_tombstones",
    ") partition by range (tombstoned_at)",
    "platform_wlr_tombstones_p_",
    "platform_wlr_tombstones_default partition of platform_workflow_lineage_relationship_tombstones default",
    "platform_wlr_tombstones_runtime_idx",
    "runtime_id, tombstoned_at desc, relationship_id desc",
    "platform_workflow_lineage_removed_edge_tombstones",
    "platform_wlre_tombstones_p_",
    "platform_wlre_tombstones_default partition of platform_workflow_lineage_removed_edge_tombstones default",
    "platform_wlre_tombstones_runtime_idx",
    "runtime_id, tombstoned_at desc, edge_id desc"
  ]) {
    if (!source.includes(token)) {
      errors.push(`${file}: Workflow Lineage projections must keep runtime-list indexes aligned with hot reads (${token})`);
    }
  }
}

export function validPostgresBaselineManifest(manifest, requiredBaselineFiles) {
  const modules = Array.isArray(manifest?.modules) ? manifest.modules : [];
  const moduleChecksums = manifest?.moduleChecksums;
  const uniqueModules = new Set(modules);
  const activeVersions = new Set(modules.map((module) => module.replace(/\.sql$/, "")));
  const retiredModules = Array.isArray(manifest?.retiredModules) ? manifest.retiredModules : [];
  const retiredVersions = new Set(retiredModules.map((item) => item?.version));
  const validRetiredModules = retiredModules.every((item) => item
    && typeof item.version === "string"
    && typeof item.filename === "string"
    && item.filename.replace(/\.sql$/, "") === item.version
    && /^[a-f0-9]{64}$/.test(item.checksum)
    && /^\d{4}-\d{2}-\d{2}$/.test(item.retiredAt)
    && typeof item.reason === "string"
    && item.reason.trim().length > 0
    && !activeVersions.has(item.version));
  return manifest?.kind === "postgres_schema_baseline_manifest"
    && manifest?.version === 1
    && modules.length === uniqueModules.size
    && moduleChecksums
    && typeof moduleChecksums === "object"
    && !Array.isArray(moduleChecksums)
    && Object.keys(moduleChecksums).join("|") === modules.join("|")
    && Object.values(moduleChecksums).every((checksum) => /^[a-f0-9]{64}$/.test(checksum))
    && modules.every((module) => typeof module === "string" && /^(?:\d{2}|zz)_[a-z0-9_-]+\.sql$/.test(module))
    // Keep the same code-unit ordering used by the schema loader and apply tool.
    // localeCompare places a suffixed module such as `projection_rls` before
    // its prerequisite `projection` on this host, which would make a valid
    // dependency order fail the architecture gate.
    && modules.join("|") === [...modules].sort().join("|")
    && requiredBaselineFiles.every((module) => uniqueModules.has(module))
    && retiredVersions.size === retiredModules.length
    && retiredModules.map((item) => item.version).join("|") === [...retiredModules].sort((left, right) => left.version.localeCompare(right.version)).map((item) => item.version).join("|")
    && validRetiredModules;
}
