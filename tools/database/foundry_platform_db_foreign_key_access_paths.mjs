export const foreignKeyAccessPathIndexes = [
  {
    table: "platform_auth_sessions",
    indexName: "platform_auth_sessions_tenant_user_fk_idx",
    purpose: "Tenant-scoped Auth user cascades into sessions",
    createSql: "create index platform_auth_sessions_tenant_user_fk_idx\n  on platform_auth_sessions (organization_id, user_id)"
  },
  {
    table: "platform_ontology_versions",
    indexName: "platform_ontology_versions_parent_fk_idx",
    purpose: "Ontology parent-version referential checks",
    createSql: "create index platform_ontology_versions_parent_fk_idx\n  on platform_ontology_versions (organization_id, space_id, namespace, parent_version_id)\n  where parent_version_id is not null"
  },
  {
    table: "platform_auth_role_set_operations",
    indexName: "platform_auth_role_set_operations_group_fk_idx",
    purpose: "Role-set operation-group cascades",
    createSql: "create index platform_auth_role_set_operations_group_fk_idx\n  on platform_auth_role_set_operations (role_set_id, group_id)"
  },
  {
    table: "platform_simulation_metrics",
    indexName: "platform_simulation_metrics_tick_fk_idx",
    purpose: "Simulation tick cascades into metrics",
    createSql: "create index platform_simulation_metrics_tick_fk_idx\n  on platform_simulation_metrics (organization_id, space_id, run_id, tick_index)"
  },
  {
    table: "platform_auth_service_accounts",
    indexName: "platform_auth_service_accounts_tenant_user_fk_idx",
    purpose: "Tenant-scoped Auth user cascades and service-account lookup",
    createSql: "create index platform_auth_service_accounts_tenant_user_fk_idx\n  on platform_auth_service_accounts (organization_id, user_id, default_space_id)"
  },
  {
    table: "platform_project_resource_file_branches",
    indexName: "platform_prf_branches_transaction_pointer_fk_idx",
    purpose: "Project-file branch transaction-pointer referential checks",
    createSql: "create index platform_prf_branches_transaction_pointer_fk_idx\n  on platform_project_resource_file_branches (organization_id, space_id, namespace, project_id, resource_id, transaction_id, transaction_committed_at)\n  where transaction_id is not null"
  },
  {
    table: "platform_auth_api_keys",
    indexName: "platform_auth_api_keys_tenant_service_account_fk_idx",
    purpose: "Tenant-scoped service-account cascades into API keys",
    createSql: "create index platform_auth_api_keys_tenant_service_account_fk_idx\n  on platform_auth_api_keys (organization_id, service_account_id)"
  },
  {
    table: "platform_auth_api_keys",
    indexName: "platform_auth_api_keys_tenant_user_fk_idx",
    purpose: "Tenant-scoped Auth user cascades into API keys",
    createSql: "create index platform_auth_api_keys_tenant_user_fk_idx\n  on platform_auth_api_keys (organization_id, user_id)"
  },
  {
    table: "platform_ontology_active_versions",
    indexName: "platform_ontology_active_versions_version_fk_idx",
    purpose: "Active Ontology version referential checks",
    createSql: "create index platform_ontology_active_versions_version_fk_idx\n  on platform_ontology_active_versions (organization_id, space_id, namespace, version_id)"
  },
  {
    table: "platform_pipeline_version_control_branches",
    indexName: "platform_pipeline_vc_branches_head_revision_fk_idx",
    purpose: "Pipeline branch-head revision referential checks",
    createSql: "create index platform_pipeline_vc_branches_head_revision_fk_idx\n  on platform_pipeline_version_control_branches (organization_id, space_id, namespace, project_id, resource_id, head_revision_id)\n  where head_revision_id is not null"
  },
  {
    table: "platform_simulation_run_cursors",
    indexName: "platform_simulation_run_cursors_execution_fk_idx",
    purpose: "Execution cascades into Simulation run cursors",
    createSql: "create index platform_simulation_run_cursors_execution_fk_idx\n  on platform_simulation_run_cursors (organization_id, space_id, namespace, execution_id)\n  where execution_id is not null"
  },
  {
    table: "platform_simulation_run_cursors",
    indexName: "platform_simulation_run_cursors_scenario_fk_idx",
    purpose: "Scenario cascades into Simulation run cursors",
    createSql: "create index platform_simulation_run_cursors_scenario_fk_idx\n  on platform_simulation_run_cursors (organization_id, space_id, scenario_id)"
  },
  {
    table: "platform_asset_graph_latest",
    indexName: "platform_asset_graph_latest_snapshot_fk_idx",
    purpose: "Asset Graph snapshot cascades into latest pointers",
    createSql: "create index platform_asset_graph_latest_snapshot_fk_idx\n  on platform_asset_graph_latest (organization_id, space_id, namespace, snapshot_id)"
  }
];

export const foreignKeyAccessPathAuditSql = `
with foreign_keys as (
  select constraint_row.conrelid,
         constraint_row.conname,
         constraint_row.conkey,
         pg_get_constraintdef(constraint_row.oid) as definition
  from pg_constraint constraint_row
  join pg_class referencing_table
    on referencing_table.oid = constraint_row.conrelid
  where constraint_row.contype = 'f'
    and not referencing_table.relispartition
), missing as (
  select foreign_key.*
  from foreign_keys foreign_key
  where not exists (
    select 1
    from pg_index index_row
    where index_row.indrelid = foreign_key.conrelid
      and index_row.indisvalid
      and index_row.indisready
      and index_row.indexprs is null
      and index_row.indnkeyatts >= cardinality(foreign_key.conkey)
      and (
        select array_agg(index_row.indkey[position]::smallint order by position)
        from generate_series(0, cardinality(foreign_key.conkey) - 1) position
      ) = foreign_key.conkey
  )
)
select conrelid::regclass::text as table_name,
       conname as constraint_name,
       definition
from missing
order by conrelid::regclass::text, conname`;

export function addForeignKeyAccessPathAudit(comparison, gaps) {
  const foreignKeyAccessPaths = {
    status: gaps.length === 0 ? "ok" : "missing_access_paths",
    missing: gaps
  };
  if (gaps.length === 0) return { ...comparison, foreignKeyAccessPaths };
  return {
    ...comparison,
    status: comparison.status === "ok"
      ? "missing_foreign_key_access_paths"
      : `${comparison.status}_and_missing_foreign_key_access_paths`,
    summary: {
      ...comparison.summary,
      foreignKeyAccessPathGaps: gaps.length
    },
    foreignKeyAccessPaths
  };
}
