export function sourceWithoutComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

export const strictPersistenceFallbackFiles = new Set([
  "apps/api/src/core/persistence/audit.ts",
  "apps/api/src/core/persistence/tool_results.ts",
  "apps/api/src/memory/memory.ts",
  "apps/api/src/data_connection/audit_store.ts",
  "apps/api/src/code/repositories/metadata_store.ts",
  "apps/api/src/platform/foundry-config/foundry_config_draft_store.ts",
  "apps/api/src/workshop/workshop.ts",
  "apps/api/src/platform/objects/platform_object_index.ts",
  "apps/api/src/workflow_lineage/relationships/relationships.ts",
  "apps/api/src/platform/scenarios/platform_scenario_runs.ts"
]);

export const atomicPersistenceWriteFiles = new Set([
  "apps/api/src/core/persistence/audit.ts",
  "apps/api/src/core/persistence/tool_results.ts",
  "apps/api/src/memory/memory.ts",
  "apps/api/src/code/core/foundry_code.ts",
  "apps/api/src/platform/foundry-config/foundry_config.ts",
  "apps/api/src/marketplace/installation/marketplace_resource_installation_transaction.ts",
  "apps/api/src/data_connection/audit_store.ts",
  "apps/api/src/workshop/workshop.ts",
  "apps/api/src/platform/agents/platform_agents.ts",
  "apps/api/src/platform/objects/platform_object_index.ts",
  "apps/api/src/workflow_lineage/relationships/relationships.ts",
  "apps/api/src/platform/scenarios/platform_scenario_runs.ts"
]);

export const genericPersistenceAllowedPrefixes = [
  "apps/api/src/core/persistence/"
];

export const dedicatedPersistenceBaselineTables = [
  "platform_agent_drafts",
  "platform_agent_harness_suites",
  "platform_agent_job_terminal_history",
  "platform_agent_jobs",
  "platform_agent_context_compactions",
  "platform_agent_provider_usage_alerts",
  "platform_agent_provider_usage_state",
  "platform_agent_runtime_budget_policies",
  "platform_agent_runtime_dynamic_node_terminal_history",
  "platform_agent_runtime_dynamic_nodes",
  "platform_agent_runtime_session_files",
  "platform_agent_runtime_sessions",
  "platform_agent_scheduler_fairness",
  "platform_subscription_checkout_intents",
  "platform_subscriptions",
  "platform_pipeline_replay_alerts",
  "platform_pipeline_replay_resources",
  "platform_pipeline_replay_runs",
  "platform_pipeline_replay_statuses",
  "platform_pipeline_replay_sweeps",
  "platform_pipeline_replay_sweep_resources",
  "platform_pipeline_replay_sweep_statuses",
  "platform_pipeline_replay_sweep_alerts",
  "platform_code_proposals",
  "platform_code_repositories",
  "platform_control_panel_approvals",
  "platform_data_connection_connector_agents",
  "platform_data_connection_source_accesses",
  "platform_governed_write_execution_outbox",
  "platform_governed_write_proposals",
  "platform_governed_external_task_runs",
  "platform_governed_external_task_workers",
  "platform_governed_external_task_alerts",
  "platform_execution_attempt_refs",
  "platform_execution_attempts",
  "platform_execution_idempotency",
  "platform_execution_kinds",
  "platform_execution_leases",
  "platform_execution_outbox",
  "platform_executions",
  "platform_logic_drafts",
  "platform_marketplace_installations",
  "platform_materialization_jobs",
  "platform_memory_ingest_job_queue",
  "platform_memory_ingest_jobs",
  "platform_model_studio_models",
  "platform_notepad_collaboration_snapshots",
  "platform_object_set_members",
  "platform_indexed_objects",
  "platform_object_sets",
  "platform_transaction_idempotency",
  "platform_projection_leases",
  "platform_project_resource_file_branches",
  "platform_project_resource_file_manifests",
  "platform_project_resource_file_transaction_refs",
  "platform_project_resource_file_transactions",
  "platform_project_resource_files",
  "platform_project_resource_search_projection",
  "platform_projects",
  "platform_secrets",
  "platform_sql_studio_history",
  "platform_workflow_lineage_relationship_tombstones",
  "platform_workflow_lineage_removed_edge_tombstones",
  "platform_workflow_lineage_settings",
  "platform_workflow_lineage_snapshots"
];

export const searchOptimizedRlsForceExceptions = new Set([
  "platform_project_resource_search_projection"
]);

export const searchOptimizedTenantScopedTables = [
  "platform_global_search_documents",
  "platform_indexed_objects",
  "platform_project_resource_search_projection"
];

export const searchOptimizedTenantPredicateColumns = ["organization_id", "space_id", "namespace"];

export function assertSearchOptimizedTableTenantPredicates(file, source, errors) {
  if (!file.startsWith("apps/api/src/core/persistence/postgres/")) return;
  if (file.includes("/tests/")) return;
  for (const table of searchOptimizedTenantScopedTables) {
    const accessPattern = new RegExp(`\\b(from|delete\\s+from|update)\\s+${table}\\b`, "gi");
    for (const match of source.matchAll(accessPattern)) {
      const start = match.index ?? 0;
      const statement = source.slice(start, start + 1200).toLowerCase();
      const missing = searchOptimizedTenantPredicateColumns.filter((column) => !statement.includes(column));
      if (missing.length && isTenantScopedDynamicTableAccess(source, start)) continue;
      if (missing.length) {
        errors.push(`${file}: every search-optimized read/update/delete statement must keep explicit organization_id, space_id, and namespace predicates near the table access as defense in depth (missing ${missing.join(", ")})`);
      }
    }
  }
}

function isTenantScopedDynamicTableAccess(source, start) {
  const context = source.slice(Math.max(0, start - 3000), Math.min(source.length, start + 1200)).toLowerCase();
  if (context.includes('where ${options.where.join(" and ")}')
    && searchOptimizedTenantPredicateColumns.every((column) => context.includes(column))) {
    return true;
  }
  if (!/where\s+\$\{\s*(?:\w+|\w+\.\w+)\.join\(["'] and ["']\)\s*\}/.test(context)) return false;
  return searchOptimizedTenantPredicateColumns.every((column) => context.includes(column));
}

export const postgresDomainPersistenceFiles = [
  "platform_persistence_postgres_agents.ts",
  "platform_persistence_postgres_agents_query_helpers.ts",
  "platform_persistence_postgres_agents_repository.ts",
  "platform_persistence_postgres_agents_runtime_claims.ts",
  "platform_persistence_postgres_agents_writes.ts",
  "platform_persistence_postgres_aip_control.ts",
  "platform_persistence_postgres_application_workbench.ts",
  "platform_persistence_postgres_asset_graph.ts",
  "platform_persistence_postgres_code.ts",
  "platform_persistence_postgres_connector_agents.ts",
  "platform_persistence_postgres_core_audit.ts",
  "platform_persistence_postgres_data_connection.ts",
  "platform_persistence_postgres_experience.ts",
  "platform_persistence_postgres_foundry_config.ts",
  "platform_persistence_postgres_governed_external_tasks.ts",
  "platform_persistence_postgres_logic_drafts.ts",
  "platform_persistence_postgres_materializations.ts",
  "platform_persistence_postgres_memory.ts",
  "platform_persistence_postgres_model_resources.ts",
  "platform_persistence_postgres_model_studio.ts",
  "platform_persistence_postgres_object_index.ts",
  "platform_persistence_postgres_objects.ts",
  "platform_persistence_postgres_ontology.ts",
  "platform_persistence_postgres_project_files.ts",
  "platform_persistence_postgres_project_file_reads.ts",
  "platform_persistence_postgres_project_resources.ts",
  "platform_persistence_postgres_scenario_runs.ts",
  "platform_persistence_postgres_secrets.ts",
  "platform_persistence_postgres_sql_studio.ts",
  "platform_persistence_postgres_subscriptions.ts",
  "platform_persistence_postgres_workflow_lineage.ts"
];
