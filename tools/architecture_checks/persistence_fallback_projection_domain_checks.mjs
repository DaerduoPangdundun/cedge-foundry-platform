export function checkPersistenceProjectionDomainBoundary(file, source, errors) {
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_ontology.ts") {
    for (const token of [
      "replacePostgresOntologyDefinitionProjections",
      "clearPostgresOntologyDefinitionProjections",
      "refreshPostgresOntologyDefinitionSummary",
      "PostgresPlatformOntologyDefinitionPersistence",
      "platform_ontology_definitions",
      "platform_ontology_definition_summary",
      "jsonb_to_recordset",
      "on conflict (organization_id, space_id, namespace, status, draft_id, published_version, definition_type, definition_id)",
      "serializedPostgresJsonbBatches"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Ontology definition projection PostgreSQL reads and writes must stay in the dedicated helper while preserving bulk replace paths (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_project_resources.ts") {
    for (const token of [
      "upsertPostgresProject",
      "upsertPostgresProjects",
      "upsertPostgresProjectResource",
      "upsertPostgresProjectResources",
      "PostgresPlatformProjectResourcePersistence",
      "platform_projects",
      "platform_project_resource_search_projection",
      "platform_project_resource_summary",
      "refreshPostgresProjectResourceSummaries",
      "search_text",
      "searchResources",
      "jsonb_to_recordset",
      "serializedPostgresJsonbBatches",
      "batch.json",
      "projectOperationTenantGroups",
      "members jsonb",
      "platform_resource_versions",
      "projectResourceSearchLateralSql",
      "cross join lateral",
      "requested_project(project_id)",
      "inferredLimitPerProject"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Project and project-resource PostgreSQL reads and writes must stay in the dedicated helper while preserving bulk upsert paths (${token})`);
      }
    }
    if (/row_number\(\)\s+over\s*\(\s*partition\s+by\s+project_id/i.test(source)) {
      errors.push(`${file}: project-resource batched per-project searches must use project-id lateral limits instead of materializing and ranking all matched resources`);
    }
    if (/chunks\((?:operations|group)\.map\(/.test(source)
      || /JSON\.stringify\((?:batch|uniqueScopes)\)/.test(source)) {
      errors.push(`${file}: Project and project-resource bulk writes must not materialize whole transformed arrays or use row-only JSONB batches`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/platform_persistence_postgres_projection.ts") {
    for (const token of [
      "PlatformPersistenceProjectionHealthQuery",
      "boundedProjectionHealthLimit",
      "keyWhere",
      "namespace = $",
      "area = $",
      "stream = $",
      "projection_id = $",
      "limit ${limitParam}"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL projection health must keep scoped, bounded projection key reads (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_project_files.ts") {
    for (const token of [
      "replacePostgresProjectResourceFiles",
      "appendPostgresProjectResourceFiles",
      "compactPostgresProjectResourceFiles",
      "deletePostgresProjectResourceFiles",
      "platform_project_resource_files",
      "platform_project_resource_file_summary",
      "platform_project_resource_file_branches",
      "platform_project_resource_file_transaction_refs",
      "platform_project_resource_file_manifests",
      "refreshPostgresProjectResourceFileSummary",
      "transaction_committed_at",
      "selected_transaction",
      "project-resource-files.compact",
      "pg_advisory_xact_lock",
      "protected_transactions",
      "from platform_project_resource_files active",
      "jsonb_to_recordset",
      "content_base64",
      "decode(rows.content_base64, 'base64')",
      "serializedPostgresJsonbBatches",
      "projectResourceFileWriteRows",
      "batch.json"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: project resource file blob persistence must stay in the dedicated helper while preserving bulk base64 decode writes (${token})`);
      }
    }
    if (/chunks\(operation\.files\.map\(/.test(source)
      || /JSON\.stringify\((?:manifestRows|files)\)/.test(source)) {
      errors.push(`${file}: project resource file manifests and active views must not materialize or serialize one whole file array`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_project_file_reads.ts") {
    if (/select\s+count\(\*\).*from\s+platform_project_resource_files/is.test(source)) {
      errors.push(`${file}: project resource file metadata pages must not run exact count(*) scans; use limit-plus-one keyset pagination and lower-bound totals`);
    }
    for (const token of [
      "listBranches",
      "listTransactions",
      "listFilesAtBranch",
      "listFilesAtTransaction",
      "PostgresPlatformProjectResourceFilePersistence",
      "platform_project_resource_files",
      "platform_project_resource_file_branches",
      "branch_pointer",
      "requested_branches",
      "projectResourceFileBranchResolutionChain",
      "fallbackBranchNames",
      "unnest($6::text[])",
      "target_transaction",
      "reset_transaction",
      "select distinct on (manifest.file_id)",
      "encodeProjectResourceFileBranchCursor",
      "encodeProjectResourceFileTransactionCursor",
      "totalMode: \"lower_bound\"",
      "lockPostgresProjectResourceFileScope"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: project resource file reads and branch pointers must stay bounded and resource-serialized (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_project_file_candidates.ts") {
    for (const token of [
      "projectResourceFileWriteRows",
      "insertPostgresProjectResourceFileTransactionManifests",
      "lockPostgresProjectResourceFileScope"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: staged project resource files must delegate lazy bounded manifest writes (${token})`);
      }
    }
    if (/chunks\(operation\.files\.map\(/.test(source)) {
      errors.push(`${file}: staged project resource files must not materialize the whole transformed file array`);
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/platform_persistence_postgres_summary.ts") {
    if (/from\s+platform_records\b/is.test(source)) {
      errors.push(`${file}: platform persistence summary must read generic record counts from platform_record_summary, not the large record table`);
    }
    if (/from\s+platform_events\b/is.test(source)) {
      errors.push(`${file}: platform persistence summary must read event counts from platform_event_summary, not the large event ledger`);
    }
    if (/from\s+platform_asset_graph_latest\b/is.test(source)) {
      errors.push(`${file}: platform persistence summary must read asset graph counts from platform_asset_graph_summary, not the latest pointer table`);
    }
    if (/from\s+platform_asset_graph_snapshots\b/is.test(source)) {
      errors.push(`${file}: platform persistence summary must read asset graph counts from platform_asset_graph_summary, not the snapshot table`);
    }
    if (/from\s+platform_asset_nodes\b/is.test(source)) {
      errors.push(`${file}: platform persistence summary must read asset graph counts from platform_asset_graph_summary, not the node table`);
    }
    if (/from\s+platform_asset_edges\b/is.test(source)) {
      errors.push(`${file}: platform persistence summary must read asset graph counts from platform_asset_graph_summary, not the edge table`);
    }
    if (/from\s+platform_project_resource_search_projection\b/is.test(source)) {
      errors.push(`${file}: platform persistence summary must read project-resource counts from platform_project_resource_summary, not the large resource table`);
    }
    if (/from\s+platform_logic_drafts\b/is.test(source)) {
      errors.push(`${file}: platform persistence summary must read logic draft counts from platform_logic_draft_summary, not the large draft table`);
    }
    if (/from\s+platform_workflow_lineage_relationships\b/is.test(source)) {
      errors.push(`${file}: platform persistence summary must read workflow lineage runtime counts from platform_workflow_lineage_runtime_summary, not the large relationship table`);
    }
    if (/from\s+platform_workflow_lineage_removed_edges\b/is.test(source)) {
      errors.push(`${file}: platform persistence summary must read workflow lineage runtime counts from platform_workflow_lineage_runtime_summary, not the large removed-edge table`);
    }
    if (/from\s+platform_project_resource_files\b/is.test(source)) {
      errors.push(`${file}: platform persistence summary must read project-resource file counts from platform_project_resource_file_summary, not the large active-view table`);
    }
    for (const token of [
      "readPostgresPlatformPersistenceSummary",
      "platform_record_summary",
      "platform_event_summary",
      "platform_asset_graph_summary",
      "platform_ontology_definition_summary",
      "platform_project_resource_summary",
      "platform_logic_draft_summary",
      "platform_workflow_lineage_runtime_summary",
      "platform_project_resource_file_summary",
      "resources",
      "coalesce(sum(files), 0)::int as files",
      "coalesce(sum(bytes), 0)::bigint as bytes"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: platform persistence summary must stay on bounded projection tables (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_workflow_lineage.ts") {
    for (const token of [
      "upsertPostgresWorkflowLineageRelationship",
      "upsertPostgresWorkflowLineageRelationships",
      "upsertPostgresWorkflowLineageRemovedEdge",
      "upsertPostgresWorkflowLineageRemovedEdges",
      "upsertPostgresWorkflowLineageSettings",
      "upsertPostgresWorkflowLineageSnapshot",
      "seedNormalizedPostgresWorkflowLineageSnapshot",
      "PostgresPlatformWorkflowLineagePersistence",
      "platform_workflow_lineage_relationships",
      "platform_workflow_lineage_relationship_tombstones",
      "platform_workflow_lineage_removed_edges",
      "platform_workflow_lineage_removed_edge_tombstones",
      "platform_workflow_lineage_runtime_summary",
      "refreshPostgresWorkflowLineageRuntimeSummaries",
      "platform_workflow_lineage_settings",
      "platform_workflow_lineage_snapshots",
      "tombstoned_at",
      "jsonb_to_recordset",
      "serializedPostgresJsonbBatches",
      'storageMode: "normalized_rows"',
      "relationships: []",
      "removedEdgeIds: []",
      "and state = 'deleted'",
      "and state = 'inactive'",
      "batch.json",
      "batch.rows.filter",
      "workflowLineageOperationTenantGroups",
      "listRelationshipStatesPage",
      "listRemovedEdgeStatesPage",
      "boundedLimit(options.limit ?? 1000, 1000, 1000)",
      "updated_at < $",
      "relationship_id < $",
      "edge_id < $",
      "limit + 1",
      "order by updated_at desc, relationship_id desc",
      "order by updated_at desc, edge_id desc"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workflow Lineage PostgreSQL reads and writes must stay in the dedicated helper while preserving bulk upsert paths (${token})`);
      }
    }
    if (/boundedLimit\s*\(\s*options\.limit\s*\?\?\s*1000\s*,\s*1000\s*,\s*5000\s*\)/.test(source)) {
      errors.push(`${file}: Workflow Lineage projection rebuild pages must stay capped at 1000 rows per keyset page`);
    }
    if (/chunks\(operations\.map\(/.test(source)
      || /JSON\.stringify\((?:batch|uniqueScopes)\)/.test(source)
      || /serializedPostgresJsonbValue\(\s*snapshot\b/.test(source)) {
      errors.push(`${file}: Workflow Lineage bulk writes must not materialize whole transformed arrays or use row-only batches`);
    }
  }
  if (file === "apps/api/src/workflow_lineage/relationships/relationship_operations.ts") {
    for (const token of [
      "activeRelationshipDedicatedOperation(runtimeId, relationship, scope)",
      'removedEdgeDedicatedOperation(runtimeId, relationship.id, "inactive"',
      "eventDetails.generatedEdgeRemoved === true"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workflow Lineage mutations must persist only changed normalized rows (${token})`);
      }
    }
    if (/relationships\.relationships\.map\(/.test(source)
      || /for\s*\(const removedEdgeId of relationships\.removedEdgeIds\)/.test(source)) {
      errors.push(`${file}: Workflow Lineage mutations must not expand one change into whole-graph write operations`);
    }
  }
  if (file === "packages/shared/src/platform_dataset_kernel_workflow_lineage.ts") {
    for (const token of [
      "platformDatasetKernelWriteProjectionFromWorkflowLineageMutation",
      "fixedWorkflowLineageCollectionDigest",
      "workflow-lineage:fnv1a128:",
      "evidence: [contentDigest]",
      "evidence: [`workflow-lineage-snapshot:${options.snapshotId}`, contentDigest]"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Workflow Lineage Dataset Kernel projections must keep fixed digests and bounded lineage evidence (${token})`);
      }
    }
    if (/\.map\([^\n]+\)\.sort\(\)\.join\(["']\s*,/.test(source)
      || /\.removedEdgeIds\.slice\(\)\.sort\(\)\.join/.test(source)
      || /evidence:\s*\[[\s\S]{0,300}\.relationships\.map\(/.test(source)) {
      errors.push(`${file}: Workflow Lineage digests and lineage evidence must not concatenate whole graph identities`);
    }
  }
}
