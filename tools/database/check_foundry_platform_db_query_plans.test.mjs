import assert from "node:assert/strict";
import test from "node:test";

import {
  collectPlanNodes,
  extractExplainPlan,
  hotQueryPlanFilterCoverageRequirements,
  hotQueryPlanChecks,
  readPostgresQueryPlanProductionReview,
  readPostgresQueryPlanStatus,
  summarizePlan,
  summarizeHotQueryPlanFilterCoverage,
  summarizeHotQueryPlanProductionReview,
  summarizeQueryPlanStatus
} from "./check_foundry_platform_db_query_plans.mjs";

test("hotQueryPlanChecks covers object-index, link, and ObjectSet reads", () => {
  const ids = new Set(hotQueryPlanChecks.map((check) => check.id));
  for (const id of [
    "object-index-type-page",
    "object-index-project-type-counts",
    "object-index-search-text",
    "object-links-source-traversal",
    "object-links-target-traversal",
    "object-set-members-page",
    "object-set-materialization-search",
    "object-set-members-object-lookup",
    "projects-status-page",
    "marketplace-installations-project-product-active-page",
    "marketplace-installation-exact-id",
    "marketplace-catalog-projection-page",
    "marketplace-publication-source-history-page",
    "project-resources-status-page",
    "project-resources-type-status-page",
    "project-resources-search",
    "dataset-kernel-projection-head",
    "dataset-kernel-primitive-keyset-page",
    "dataset-kernel-row-event-proof",
    "persistence-record-summary",
    "persistence-event-summary",
    "auth-users-directory",
    "auth-session-users-batch",
    "auth-users-realm-count",
    "auth-users-group-count",
    "auth-groups-directory",
    "auth-groups-realm-count",
    "auth-service-accounts-directory",
    "auth-api-keys-service-account",
    "auth-api-keys-active-count",
    "auth-sessions-active-count",
    "auth-sessions-admin-page",
    "auth-sessions-user-page",
    "auth-events-recent-page",
    "foundry-config-published-action-types-project-page",
    "code-repositories-project-list",
    "code-repositories-project-cursor-page",
    "code-repositories-project-include-archived-cursor-page",
    "code-files-tree-prefix",
    "code-files-search",
    "project-resource-files-page",
    "project-resource-file-manifest-blob-ref",
    "project-resource-file-transactions-page",
    "project-resource-file-transaction-view",
    "project-resource-file-branch-view",
    "materialization-jobs-queued-page",
    "materialization-jobs-expired-lease",
    "materialization-jobs-project-status",
    "materialization-jobs-target",
    "global-search-latest-snapshot",
    "global-search-documents-search",
    "global-search-documents-scope-page",
    "data-connection-operations-project-history",
    "data-connection-sync-runs-project-history",
    "data-connection-sync-snapshots-history",
    "data-connection-sync-snapshots-project-history",
    "data-connection-source-mirror-runs-project-history",
    "data-connection-source-mirrors-source-status-mode-page",
    "data-connection-source-mirrors-target-schema-page",
    "data-connection-source-mirror-checkpoints-source-status-mode-due",
    "data-connection-source-mirror-checkpoints-expired-lease",
    "data-connection-mirror-schema-snapshots-source-change-history",
    "data-connection-mirror-schema-snapshots-target-fingerprint-history",
    "data-connection-source-mirror-runs-source-status-mode-history",
    "data-connection-source-mirror-runs-target-schema-history",
    "data-connection-mirror-schema-reviews-project-status",
    "data-connection-mirror-schema-reviews-status-requested",
    "data-connection-mirror-schema-reviews-source-status",
    "data-connection-mirror-generation-rows-project-page",
    "data-connection-mirror-generation-rows-source-key-page",
    "data-connection-mirror-generation-rows-dataset-object-active-page",
    "data-connection-mirror-generation-events-project-history",
    "data-connection-mirror-generation-events-run-operation-history",
    "agent-run-executions-agent-history",
    "agent-harness-run-executions-agent-history",
    "agent-job-terminal-history-agent",
    "agent-dynamic-node-terminal-history-project",
    "logic-run-executions-project-history",
    "logic-eval-executions-project-history",
    "ontology-published-list",
    "workflow-lineage-relationships-runtime",
    "workflow-lineage-relationships-runtime-cursor-page",
    "workflow-lineage-removed-edges-runtime",
    "workflow-lineage-removed-edges-runtime-cursor-page",
    "workflow-lineage-relationship-tombstones-runtime",
    "workflow-lineage-removed-edge-tombstones-runtime"
  ]) {
    assert.equal(ids.has(id), true, `${id} should be covered by db:query-plans:status`);
  }
  const expectedIndexes = new Set(hotQueryPlanChecks.flatMap((check) => check.expectedIndexes));
  for (const indexName of [
    "platform_indexed_objects_type_updated_idx",
    "platform_indexed_objects_search_scope_gin_idx",
    "platform_object_links_source_idx",
    "platform_object_links_target_idx",
    "platform_object_set_members_pkey",
    "platform_object_set_members_object_idx",
    "platform_projects_status_updated_idx",
    "platform_marketplace_installations_project_product_idx",
    "platform_marketplace_installations_pkey",
    "platform_marketplace_catalog_projection_pkey",
    "platform_resources_kind_updated_idx",
    "platform_project_resource_search_project_status_idx",
    "platform_project_resource_search_project_type_status_idx",
    "platform_project_resource_search_text_gin_idx",
    "platform_dataset_kernel_projection_heads_pkey",
    "platform_dataset_kernel_primitives_updated_idx",
    "platform_dataset_kernel_row_event_proof_idx",
    "platform_record_summary_pkey",
    "platform_event_summary_pkey",
    "platform_auth_users_org_username_idx",
    "platform_auth_users_organization_user_uidx",
    "platform_auth_users_realm_count_idx",
    "platform_auth_user_group_memberships_pkey",
    "platform_auth_groups_org_name_idx",
    "platform_auth_groups_realm_count_idx",
    "platform_auth_service_accounts_org_space_name_idx",
    "platform_auth_api_keys_service_account_idx",
    "platform_auth_api_keys_active_idx",
    "platform_auth_sessions_org_space_active_idx",
    "platform_auth_sessions_org_space_issued_idx",
    "platform_auth_sessions_org_space_user_idx",
    "platform_auth_events_org_space_created_idx",
    "platform_resources_body_gin_idx",
    "platform_code_repositories_project_active_name_idx",
    "platform_code_repositories_project_name_idx",
    "platform_code_files_active_path_idx",
    "platform_code_files_search_gin_idx",
    "platform_project_resource_files_resource_created_idx",
    "platform_prf_manifest_blob_ref_idx",
    "platform_prf_tx_resource_committed_idx",
    "platform_prf_manifest_tx_created_idx",
    "platform_project_resource_file_branches_pkey",
    "platform_materialization_jobs_queue_idx",
    "platform_materialization_jobs_lease_idx",
    "platform_materialization_jobs_project_updated_idx",
    "platform_materialization_jobs_target_idx",
    "platform_global_search_snapshots_latest_idx",
    "platform_global_search_documents_search_gin_idx",
    "platform_global_search_documents_scope_idx",
    "platform_executions_project_resource_kind_finished_idx",
    "platform_executions_kind_started_idx",
    "platform_executions_metadata_gin_idx",
    "platform_dc_source_mirrors_source_status_mode_idx",
    "platform_dc_source_mirrors_target_schema_idx",
    "platform_dcsmc_source_status_mode_next_idx",
    "platform_dcsmc_lease_expiry_idx",
    "platform_dcmss_source_change_recorded_idx",
    "platform_dcmss_target_fingerprint_idx",
    "platform_dc_mirror_reviews_project_status_idx",
    "platform_dc_mirror_reviews_status_requested_idx",
    "platform_dc_mirror_reviews_source_status_idx",
    "platform_dc_mirror_generation_rows_project_updated_idx",
    "platform_dc_mirror_generation_rows_project_source_updated_idx",
    "platform_dc_mirror_generation_rows_source_key_idx",
    "platform_dc_mirror_generation_rows_dataset_object_updated_idx",
    "platform_dc_mirror_generation_events_project_idx",
    "platform_dc_mirror_generation_events_run_operation_idx",
    "platform_executions_correlation_started_idx",
    "platform_agent_job_terminal_history_agent_idx",
    "platform_agent_node_term_project_idx",
    "platform_executions_project_resource_kind_started_idx",
    "platform_ontology_definitions_published_idx",
    "platform_workflow_lineage_relationships_runtime_idx",
    "platform_workflow_lineage_removed_edges_runtime_idx",
    "platform_wlr_tombstones_runtime_idx",
    "platform_wlre_tombstones_runtime_idx"
  ]) {
    assert.equal(expectedIndexes.has(indexName), true, `${indexName} should be asserted by a hot query plan check`);
  }
  for (const [id, functionName] of [
    ["object-index-search-text", "platform_search_indexed_object_keys_like"],
    ["object-set-materialization-search", "platform_search_indexed_object_keys_regex"]
  ]) {
    const check = hotQueryPlanChecks.find((item) => item.id === id);
    assert.deepEqual(check?.expectedFunctions, [functionName]);
    assert.equal(check?.acceptedSmallTableFallbackIndexes, undefined);
    assert.match(check?.sql ?? "", new RegExp(functionName));
  }
  const observedSmallTableFallbacks = [
    ["auth-sessions-active-count", "platform_auth_sessions_tenant_user_fk_idx"],
    ["auth-session-last-seen-throttled-update", "platform_auth_sessions_tenant_user_fk_idx"],
    ["object-set-members-object-lookup", "platform_object_set_members_pkey"],
    ["project-resources-search", "platform_project_resource_search_projection_pkey"],
    ["project-resources-search", "platform_project_resource_search_project_placement_idx"],
    ["dataset-kernel-row-event-proof", "platform_dataset_kernel_primitives_updated_idx"],
    ["auth-session-users-batch", "platform_auth_users_pkey"],
    ["auth-users-realm-count", "platform_auth_users_realm_idx"],
    ["auth-groups-realm-count", "platform_auth_groups_realm_idx"],
    ["auth-users-group-count", "platform_auth_user_group_memberships_user_idx"],
    ["auth-events-recent-page", "platform_auth_events_created_idx"],
    ["auth-events-exact-summary", "platform_auth_events_actor_idx"],
    ["auth-sessions-active-count", "platform_auth_sessions_expiry_idx"],
    ["foundry-config-published-action-types-project-page", "platform_resources_kind_updated_idx"],
    ["code-files-tree-prefix", "platform_code_files_repo_path_idx"],
    ["data-connection-mirror-schema-reviews-source-status", "platform_dc_mirror_reviews_status_requested_idx"],
    ["data-connection-source-mirror-checkpoints-source-status-mode-due", "platform_dcsmc_operational_state_idx"],
    ["agent-run-executions-agent-history", "platform_executions_kind_started_idx"],
    ["agent-harness-run-executions-agent-history", "platform_executions_kind_started_idx"],
    ["code-build-executions-repository-history", "platform_executions_kind_started_idx"],
    ["data-connection-operations-project-history", "platform_executions_kind_finished_idx"],
    ["data-connection-sync-snapshots-project-history", "platform_executions_kind_finished_idx"],
    ["model-training-executions-project-history", "platform_executions_pkey"],
    ["ai-scenario-run-executions-project-history", "platform_executions_kind_started_idx"],
    ["pipeline-version-control-head-exact", "platform_pipeline_vc_heads_kernel_resource_idx"],
    [
      "data-connection-source-mirrors-source-status-mode-page",
      "platform_data_connection_source_mirrors_source_updated_idx"
    ]
  ];
  for (const [checkId, fallbackIndex] of observedSmallTableFallbacks) {
    const check = hotQueryPlanChecks.find((item) => item.id === checkId);
    assert.equal(
      check?.acceptedSmallTableFallbackIndexes?.includes(fallbackIndex),
      true,
      `${checkId} should retain its observed small-table fallback without weakening production review`
    );
  }
  const objectMembershipLookup = hotQueryPlanChecks.find((item) => item.id === "object-set-members-object-lookup");
  assert.match(objectMembershipLookup?.sql ?? "", /order by object_set_id asc, ordinal asc/);
  const codeRepositoryCursorPage = hotQueryPlanChecks.find((item) => item.id === "code-repositories-project-cursor-page");
  assert.match(codeRepositoryCursorPage?.sql ?? "", /\(name > \$5 or \(name = \$5 and repo_id > \$6\)\)/);
  assert.match(codeRepositoryCursorPage?.sql ?? "", /order by name asc, repo_id asc/);
  const codeRepositoryArchivedCursorPage = hotQueryPlanChecks.find((item) => item.id === "code-repositories-project-include-archived-cursor-page");
  assert.deepEqual(codeRepositoryArchivedCursorPage?.expectedIndexes, ["platform_code_repositories_project_name_idx"]);
  assert.doesNotMatch(codeRepositoryArchivedCursorPage?.sql ?? "", /status <> 'archived'/);
  assert.match(codeRepositoryArchivedCursorPage?.sql ?? "", /\(name > \$5 or \(name = \$5 and repo_id > \$6\)\)/);
  assert.match(codeRepositoryArchivedCursorPage?.sql ?? "", /order by name asc, repo_id asc/);
  const foundryConfigActionTypePage = hotQueryPlanChecks.find((item) => item.id === "foundry-config-published-action-types-project-page");
  assert.match(foundryConfigActionTypePage?.sql ?? "", /from platform_resources/);
  assert.match(foundryConfigActionTypePage?.sql ?? "", /kind_id = \$4/);
  assert.match(foundryConfigActionTypePage?.sql ?? "", /body @> \$5::jsonb/);
  assert.match(foundryConfigActionTypePage?.sql ?? "", /metadata ->> 'recordId' > \$9/);
  assert.match(foundryConfigActionTypePage?.sql ?? "", /metadata ->> 'publishedAt'/);
  const workflowRelationshipCursorPage = hotQueryPlanChecks.find((item) => item.id === "workflow-lineage-relationships-runtime-cursor-page");
  assert.match(workflowRelationshipCursorPage?.sql ?? "", /updated_at < \$5::timestamptz/);
  assert.match(workflowRelationshipCursorPage?.sql ?? "", /relationship_id < \$6/);
  const workflowRemovedEdgeCursorPage = hotQueryPlanChecks.find((item) => item.id === "workflow-lineage-removed-edges-runtime-cursor-page");
  assert.match(workflowRemovedEdgeCursorPage?.sql ?? "", /updated_at < \$5::timestamptz/);
  assert.match(workflowRemovedEdgeCursorPage?.sql ?? "", /edge_id < \$6/);
});

test("Data Connection runtime query plans use Execution Kernel indexes and metadata containment", () => {
  const checks = new Map(hotQueryPlanChecks.map((check) => [check.id, check]));
  const boundedSnapshots = checks.get("data-connection-sync-snapshots-history");
  assert.ok(boundedSnapshots);
  assert.deepEqual(boundedSnapshots.expectedIndexes, ["platform_executions_kind_finished_idx"]);
  assert.doesNotMatch(boundedSnapshots.sql, /count\s*\(/i);
  assert.match(boundedSnapshots.sql, /limit \$5/);
  for (const id of [
    "data-connection-operations-project-history",
    "data-connection-sync-runs-project-history",
    "data-connection-sync-snapshots-project-history",
    "data-connection-source-mirror-runs-project-history",
    "data-connection-source-mirror-runs-source-status-mode-history",
    "data-connection-source-mirror-runs-target-schema-history"
  ]) {
    const check = checks.get(id);
    assert.ok(check, `expected query-plan contract ${id}`);
    assert.deepEqual(check.watchedRelations, ["platform_executions"]);
    assert.match(check.sql, /kind_id = \$/);
    assert.match(check.sql, /metadata @> \$\d+::jsonb/);
    assert.match(check.sql, /execution_id desc/);
    assert.ok(check.expectedIndexes.some((indexName) => indexName.startsWith("platform_executions_")));
  }
});

test("summarizeHotQueryPlanFilterCoverage covers required read-filter families", () => {
  const coverage = summarizeHotQueryPlanFilterCoverage();

  assert.equal(coverage.status, "ok");
  assert.equal(coverage.summary.totalRequirements, hotQueryPlanFilterCoverageRequirements.length);
  assert.equal(coverage.summary.coveredRequirements, hotQueryPlanFilterCoverageRequirements.length);
  assert.equal(coverage.summary.totalChecks, hotQueryPlanChecks.length);
  for (const id of [
    "tenant-scope-all-hot-checks",
    "search-candidate-materialization",
    "marketplace-catalog-projection-filter-shape",
    "marketplace-publication-source-retention-filter-shape",
    "project-resource-file-versioned-views",
    "materialization-queue-filter-shapes",
    "governed-task-claim-filter-shapes",
    "global-search-filter-shapes",
    "data-connection-history-filter-shapes",
    "agent-history-filter-shapes",
    "workflow-lineage-tombstone-filter-shapes"
  ]) {
    assert.equal(
      coverage.requirements.find((requirement) => requirement.id === id)?.status,
      "ok",
      `${id} should be covered`
    );
  }
});

test("summarizeHotQueryPlanFilterCoverage reports missing checks, SQL fragments, indexes, and properties", () => {
  const coverage = summarizeHotQueryPlanFilterCoverage(
    [
      {
        id: "search-check",
        expectedIndexes: ["search_idx"],
        disableIndexScan: false,
        sql: "select id from search_table where organization_id = $1 and space_id = $2 and namespace = $3"
      }
    ],
    [
      {
        id: "broken-search-coverage",
        label: "Broken search coverage",
        checkIds: ["search-check", "missing-check"],
        requiredSqlFragments: ["search_text like"],
        requiredIndexes: ["search_idx", "missing_idx"],
        requiredProperties: { disableIndexScan: true }
      }
    ]
  );

  assert.equal(coverage.status, "attention");
  assert.equal(coverage.summary.attentionRequirements, 1);
  assert.deepEqual(coverage.requirements[0].missingChecks, ["missing-check"]);
  assert.deepEqual(coverage.requirements[0].missingSqlFragments, ["search_text like"]);
  assert.deepEqual(coverage.requirements[0].missingIndexes, ["missing_idx"]);
  assert.deepEqual(coverage.requirements[0].propertyMismatches, [
    { checkId: "search-check", property: "disableIndexScan", expected: true, actual: false }
  ]);
});

test("extractExplainPlan reads PostgreSQL FORMAT JSON rows", () => {
  const plan = {
    "Node Type": "Index Scan",
    "Index Name": "example_idx",
    "Relation Name": "example_table"
  };
  assert.deepEqual(extractExplainPlan([{ "QUERY PLAN": [{ Plan: plan }] }]), plan);
  assert.throws(
    () => extractExplainPlan([{ "QUERY PLAN": [] }]),
    /did not include a plan/
  );
});

test("collectPlanNodes flattens nested plan trees", () => {
  const nodes = collectPlanNodes({
    "Node Type": "Nested Loop",
    Plans: [
      { "Node Type": "Index Scan", "Index Name": "left_idx" },
      {
        "Node Type": "Bitmap Heap Scan",
        Plans: [{ "Node Type": "Bitmap Index Scan", "Index Name": "right_idx" }]
      }
    ]
  });
  assert.deepEqual(nodes.map((node) => node["Node Type"]), [
    "Nested Loop",
    "Index Scan",
    "Bitmap Heap Scan",
    "Bitmap Index Scan"
  ]);
});

test("summarizePlan reports ok when an expected index is used", () => {
  const result = summarizePlan({
    id: "object-index-type-page",
    label: "Object index object-type keyset page",
    purpose: "test",
    expectedIndexes: ["platform_indexed_objects_type_updated_idx"],
    watchedRelations: ["platform_indexed_objects"]
  }, {
    "Node Type": "Limit",
    "Total Cost": 12.5,
    "Plan Rows": 100,
    Plans: [{
      "Node Type": "Index Scan",
      "Relation Name": "platform_indexed_objects",
      "Index Name": "platform_indexed_objects_type_updated_idx"
    }]
  });

  assert.equal(result.status, "ok");
  assert.deepEqual(result.reasons, []);
  assert.deepEqual(result.usedExpectedIndexes, ["platform_indexed_objects_type_updated_idx"]);
  assert.deepEqual(result.sequentialScans, []);
  assert.equal(result.totalCost, 12.5);
  assert.equal(result.planRows, 100);
});

test("summarizePlan accepts partition child index prefixes for partitioned parents", () => {
  const cases = [
    {
      expectedIndex: "platform_dc_mirrored_row_events_project_committed_idx",
      prefix: "platform_dcmre_",
      relation: "platform_dcmre_p_202606",
      usedIndex: "platform_dcmre_p_202606_organization_id_space_id_namespace_p_idx"
    },
    {
      expectedIndex: "platform_dc_mirrored_row_events_run_operation_idx",
      prefix: "platform_dcmre_",
      relation: "platform_dcmre_p_202606",
      usedIndex: "platform_dcmre_p_202606_organization_id_space_id_namespace_r_idx"
    },
    {
      expectedIndex: "platform_agent_job_terminal_history_agent_idx",
      prefix: "platform_agent_job_term_p_",
      relation: "platform_agent_job_term_p_202606",
      usedIndex: "platform_agent_job_term_p_202606_organization_id_space_id_namespace_agent_idx"
    },
    {
      expectedIndex: "platform_agent_node_term_project_idx",
      prefix: "platform_agent_node_term_p_",
      relation: "platform_agent_node_term_p_202606",
      usedIndex: "platform_agent_node_term_p_202606_organization_id_space_id_namespace_project_idx"
    },
    {
      expectedIndex: "platform_wlr_tombstones_runtime_idx",
      prefix: "platform_wlr_tombstones_p_",
      relation: "platform_wlr_tombstones_p_202606",
      usedIndex: "platform_wlr_tombstones_p_202606_organization_id_space_id_namespace_runtime_idx"
    },
    {
      expectedIndex: "platform_wlre_tombstones_runtime_idx",
      prefix: "platform_wlre_tombstones_p_",
      relation: "platform_wlre_tombstones_p_202606",
      usedIndex: "platform_wlre_tombstones_p_202606_organization_id_space_id_namespace_runtime_idx"
    }
  ];

  for (const item of cases) {
    const result = summarizePlan({
      id: "data-connection-partitioned-history",
      label: "Data Connection partitioned history",
      purpose: "test",
      expectedIndexes: [item.expectedIndex],
      acceptedIndexPrefixes: [item.prefix],
      watchedRelations: ["platform_data_connection_partitioned_history"]
    }, {
      "Node Type": "Limit",
      Plans: [{
        "Node Type": "Index Scan",
        "Relation Name": item.relation,
        "Index Name": item.usedIndex
      }]
    });

    assert.equal(result.status, "ok");
    assert.deepEqual(result.reasons, []);
    assert.deepEqual(result.usedExpectedIndexes, [item.expectedIndex]);
  }
});

test("summarizePlan flags missing indexes and watched sequential scans", () => {
  const result = summarizePlan({
    id: "object-links-source-traversal",
    label: "Object link source traversal",
    purpose: "test",
    expectedIndexes: ["platform_object_links_source_idx"],
    watchedRelations: ["platform_object_links"]
  }, {
    "Node Type": "Seq Scan",
    "Relation Name": "platform_object_links",
    Alias: "platform_object_links"
  });

  assert.equal(result.status, "attention");
  assert.deepEqual(result.reasons, ["expected_index_not_used", "watched_relation_seq_scan"]);
  assert.deepEqual(result.sequentialScans, [{
    relation: "platform_object_links",
    alias: "platform_object_links",
    nodeType: "Seq Scan"
  }]);
});

test("summarizePlan accepts a required tenant-search function boundary", () => {
  const result = summarizePlan({
    id: "object-index-search-text",
    label: "Object index text search",
    purpose: "test",
    expectedIndexes: ["platform_indexed_objects_search_scope_gin_idx"],
    expectedFunctions: ["platform_search_indexed_object_keys_like"],
    watchedRelations: ["platform_indexed_objects"]
  }, {
    "Node Type": "Limit",
    Plans: [{
      "Node Type": "Function Scan",
      "Function Name": "platform_search_indexed_object_keys_like"
    }]
  });

  assert.equal(result.status, "ok");
  assert.deepEqual(result.reasons, []);
  assert.deepEqual(result.usedExpectedFunctions, ["platform_search_indexed_object_keys_like"]);
  assert.deepEqual(result.functionNames, ["platform_search_indexed_object_keys_like"]);
});

test("summarizePlan accepts explicit small-table fallback indexes", () => {
  const result = summarizePlan({
    id: "project-resources-search",
    label: "Project resource scoped text search",
    purpose: "test",
    expectedIndexes: ["platform_project_resource_search_text_gin_idx"],
    acceptedSmallTableFallbackIndexes: ["platform_project_resource_search_project_type_status_idx"],
    acceptedSmallTableFallbackMaxPlanRows: 20,
    watchedRelations: ["platform_project_resource_search_projection"]
  }, {
    "Node Type": "Limit",
    "Plan Rows": 1,
    Plans: [{
      "Node Type": "Bitmap Index Scan",
      "Relation Name": "platform_project_resource_search_projection",
      "Index Name": "platform_project_resource_search_project_type_status_idx"
    }]
  });

  assert.equal(result.status, "ok");
  assert.deepEqual(result.reasons, []);
  assert.deepEqual(result.usedExpectedIndexes, []);
  assert.deepEqual(result.usedSmallTableFallbackIndexes, ["platform_project_resource_search_project_type_status_idx"]);
});

test("summarizePlan does not accept small-table fallback indexes for large estimates", () => {
  const result = summarizePlan({
    id: "global-search-documents-search",
    label: "Global Search document text search",
    purpose: "test",
    expectedIndexes: ["platform_global_search_documents_search_gin_idx"],
    acceptedSmallTableFallbackIndexes: ["platform_global_search_documents_pkey"],
    acceptedSmallTableFallbackMaxPlanRows: 20,
    watchedRelations: ["platform_global_search_documents"]
  }, {
    "Node Type": "Limit",
    "Plan Rows": 500,
    Plans: [{
      "Node Type": "Index Scan",
      "Relation Name": "platform_global_search_documents",
      "Index Name": "platform_global_search_documents_pkey"
    }]
  });

  assert.equal(result.status, "attention");
  assert.deepEqual(result.reasons, ["expected_index_not_used"]);
  assert.deepEqual(result.usedSmallTableFallbackIndexes, []);
});

test("summarizePlan can allow sequential scans while still requiring expected indexes", () => {
  const result = summarizePlan({
    id: "object-set-members-page",
    label: "ObjectSet member page",
    purpose: "test",
    expectedIndexes: ["platform_object_set_members_pkey"],
    watchedRelations: ["platform_object_set_members"]
  }, {
    "Node Type": "Seq Scan",
    "Relation Name": "platform_object_set_members"
  }, { allowSeqscan: true });

  assert.equal(result.status, "attention");
  assert.deepEqual(result.reasons, ["expected_index_not_used"]);
});

test("summarizeQueryPlanStatus aggregates attention checks", () => {
  assert.deepEqual(summarizeQueryPlanStatus([
    { status: "ok" },
    { status: "attention" }
  ]), {
    status: "attention",
    checkedQueries: 2,
    okQueries: 1,
    attentionQueries: 1
  });
});

test("summarizeHotQueryPlanProductionReview combines plan, table, and index pressure", () => {
  const review = summarizeHotQueryPlanProductionReview({
    checks: [{
      id: "project-resources-search",
      label: "Project resource search",
      purpose: "test",
      watchedRelations: ["platform_project_resource_search_projection"],
      expectedIndexes: ["platform_project_resource_search_text_gin_idx"]
    }],
    planStatus: {
      checks: [{
        id: "project-resources-search",
        status: "attention",
        reasons: ["expected_index_not_used"],
        expectedIndexes: ["platform_project_resource_search_text_gin_idx"],
        usedExpectedIndexes: [],
        indexNames: [],
        nodeTypes: ["Seq Scan"]
      }]
    },
    tableRows: [{
      table_name: "platform_project_resource_search_projection",
      present: true,
      live_tuples: 250000,
      modified_rows_since_analyze: 150000,
      sequential_scans: 600,
      index_scans: 10
    }],
    indexRows: [{
      table_name: "platform_project_resource_search_projection",
      index_name: "platform_project_resource_search_text_gin_idx",
      present: true,
      is_valid: true,
      is_ready: true,
      index_scans: 0,
      index_bytes: 1024
    }]
  });

  assert.equal(review.status, "attention");
  assert.equal(review.summary.productionSizedQueries, 1);
  assert.equal(review.summary.planAttentionQueries, 1);
  assert.equal(review.summary.staleProductionTableStatistics, 1);
  assert.equal(review.summary.sequentialScanPressureTables, 1);
  assert.equal(review.summary.unusedExpectedIndexesOnProductionTables, 1);
  assert.deepEqual(review.reviews[0]?.reasons, [
    "query_plan_attention",
    "production_table_stale_statistics",
    "production_table_sequential_scan_pressure",
    "expected_index_unused_on_production_table"
  ]);
});

test("summarizeHotQueryPlanProductionReview can isolate seeded plan evidence from historical usage counters", () => {
  const review = summarizeHotQueryPlanProductionReview({
    checks: [{
      id: "object-links-source-traversal",
      label: "Object link source traversal",
      purpose: "test",
      watchedRelations: ["platform_object_links"],
      expectedIndexes: ["platform_object_links_source_idx"]
    }],
    planStatus: {
      checks: [{
        id: "object-links-source-traversal",
        status: "ok",
        reasons: [],
        expectedIndexes: ["platform_object_links_source_idx"],
        usedExpectedIndexes: ["platform_object_links_source_idx"],
        indexNames: ["platform_object_links_source_idx"],
        nodeTypes: ["Index Scan"]
      }]
    },
    tableRows: [{
      table_name: "platform_object_links",
      present: true,
      live_tuples: 250000,
      modified_rows_since_analyze: 150000,
      sequential_scans: 600,
      index_scans: 10
    }],
    indexRows: [{
      table_name: "platform_object_links",
      index_name: "platform_object_links_source_idx",
      present: true,
      is_valid: true,
      is_ready: true,
      index_scans: 0
    }]
  }, { ignoreHistoricalUsageTelemetry: true });

  assert.equal(review.status, "ok");
  assert.equal(review.summary.staleProductionTableStatistics, 0);
  assert.equal(review.summary.sequentialScanPressureTables, 0);
  assert.equal(review.summary.unusedExpectedIndexesOnProductionTables, 0);
});

test("summarizeHotQueryPlanProductionReview treats expected indexes as alternatives once the current plan is covered", () => {
  const review = summarizeHotQueryPlanProductionReview({
    checks: [{
      id: "source-mirror-history",
      label: "Source mirror history",
      purpose: "test",
      watchedRelations: ["platform_executions"],
      expectedIndexes: ["platform_executions_metadata_gin_idx", "platform_executions_kind_started_idx"]
    }],
    planStatus: {
      checks: [{
        id: "source-mirror-history",
        status: "ok",
        reasons: [],
        expectedIndexes: ["platform_executions_metadata_gin_idx", "platform_executions_kind_started_idx"],
        usedExpectedIndexes: ["platform_executions_kind_started_idx"],
        usedSmallTableFallbackIndexes: [],
        indexNames: ["platform_executions_kind_started_idx"],
        nodeTypes: ["Index Scan"]
      }]
    },
    tableRows: [{
      table_name: "platform_executions",
      present: true,
      live_tuples: 250000,
      modified_rows_since_analyze: 0,
      sequential_scans: 0,
      index_scans: 50
    }],
    indexRows: [
      { table_name: "platform_executions", index_name: "platform_executions_metadata_gin_idx", present: true, is_valid: true, is_ready: true, index_scans: 0 },
      { table_name: "platform_executions", index_name: "platform_executions_kind_started_idx", present: true, is_valid: true, is_ready: true, index_scans: 50 }
    ]
  });

  assert.equal(review.status, "ok");
  assert.equal(review.summary.unusedExpectedIndexesOnProductionTables, 0);
  assert.equal(review.reviews[0]?.indexes.every((index) => index.satisfiedByPlan), true);
});

test("summarizeHotQueryPlanProductionReview trusts current plan evidence over unused index telemetry", () => {
  const review = summarizeHotQueryPlanProductionReview({
    checks: [{
      id: "object-set-members-object-lookup",
      label: "ObjectSet member lookup",
      purpose: "test",
      watchedRelations: ["platform_object_set_members"],
      expectedIndexes: ["platform_object_set_members_object_idx"]
    }],
    planStatus: {
      checks: [{
        id: "object-set-members-object-lookup",
        status: "ok",
        reasons: [],
        expectedIndexes: ["platform_object_set_members_object_idx"],
        usedExpectedIndexes: ["platform_object_set_members_object_idx"],
        indexNames: ["platform_object_set_members_object_idx"],
        nodeTypes: ["Index Only Scan"]
      }]
    },
    tableRows: [{
      table_name: "platform_object_set_members",
      present: true,
      live_tuples: 250000,
      modified_rows_since_analyze: 0,
      sequential_scans: 0,
      index_scans: 1
    }],
    indexRows: [{
      table_name: "platform_object_set_members",
      index_name: "platform_object_set_members_object_idx",
      present: true,
      is_valid: true,
      is_ready: true,
      index_scans: 0,
      index_bytes: 2048
    }]
  });

  assert.equal(review.status, "ok");
  assert.equal(review.summary.unusedExpectedIndexesOnProductionTables, 0);
  assert.equal(review.reviews[0]?.indexes[0]?.satisfiedByPlan, true);
  assert.deepEqual(review.reviews[0]?.indexes[0]?.reasons, []);
  assert.deepEqual(review.reviews[0]?.reasons, []);
});

test("summarizeHotQueryPlanProductionReview can require representative production-sized coverage", () => {
  const review = summarizeHotQueryPlanProductionReview({
    checks: [{
      id: "project-resources-status-page",
      label: "Project resource status page",
      purpose: "test",
      watchedRelations: ["platform_project_resource_search_projection"],
      expectedIndexes: ["platform_project_resource_search_project_status_idx"]
    }],
    planStatus: {
      checks: [{
        id: "project-resources-status-page",
        status: "ok",
        reasons: [],
        expectedIndexes: ["platform_project_resource_search_project_status_idx"],
        usedExpectedIndexes: ["platform_project_resource_search_project_status_idx"],
        indexNames: ["platform_project_resource_search_project_status_idx"]
      }]
    },
    tableRows: [{
      table_name: "platform_project_resource_search_projection",
      present: true,
      live_tuples: 100,
      modified_rows_since_analyze: 0,
      sequential_scans: 0,
      index_scans: 10
    }],
    indexRows: [{
      table_name: "platform_project_resource_search_projection",
      index_name: "platform_project_resource_search_project_status_idx",
      present: true,
      is_valid: true,
      is_ready: true,
      index_scans: 10
    }]
  }, {
    requiredProductionSizedQueries: 1
  });

  assert.equal(review.status, "critical");
  assert.equal(review.summary.status, "critical");
  assert.equal(review.summary.productionSizedQueries, 0);
  assert.equal(review.summary.requiredProductionSizedQueries, 1);
  assert.equal(review.summary.productionSizedCoverageSatisfied, false);
  assert.deepEqual(review.findings.map((finding) => finding.code), [
    "production_review_insufficient_production_sized_queries"
  ]);
});

test("summarizeHotQueryPlanProductionReview reports missing expected indexes and plan attention", () => {
  const review = summarizeHotQueryPlanProductionReview({
    checks: [{
      id: "object-links-source-traversal",
      label: "Object link source traversal",
      purpose: "test",
      watchedRelations: ["platform_object_links"],
      expectedIndexes: ["platform_object_links_source_idx"]
    }],
    planStatus: {
      checks: [{
        id: "object-links-source-traversal",
        status: "attention",
        reasons: ["expected_index_not_used"],
        expectedIndexes: ["platform_object_links_source_idx"],
        usedExpectedIndexes: [],
        indexNames: []
      }]
    },
    tableRows: [{
      table_name: "platform_object_links",
      present: true,
      live_tuples: 20,
      modified_rows_since_analyze: 0,
      sequential_scans: 0,
      index_scans: 0
    }],
    indexRows: [{
      index_name: "platform_object_links_source_idx",
      present: false
    }]
  });

  assert.equal(review.status, "critical");
  assert.equal(review.summary.planAttentionQueries, 1);
  assert.equal(review.summary.missingExpectedIndexes, 1);
  assert.deepEqual(review.reviews[0]?.reasons, [
    "query_plan_attention",
    "critical_expected_index_missing"
  ]);
});

test("summarizeHotQueryPlanProductionReview accepts partition-child plan evidence for parent index contracts", () => {
  const review = summarizeHotQueryPlanProductionReview({
    checks: [{
      id: "agent-job-terminal-history-agent",
      label: "Agent terminal job history",
      purpose: "test",
      watchedRelations: ["platform_agent_job_terminal_history"],
      expectedIndexes: ["platform_agent_job_terminal_history_agent_idx"]
    }],
    planStatus: {
      checks: [{
        id: "agent-job-terminal-history-agent",
        status: "ok",
        reasons: [],
        expectedIndexes: ["platform_agent_job_terminal_history_agent_idx"],
        usedExpectedIndexes: ["platform_agent_job_terminal_history_agent_idx"],
        indexNames: ["platform_agent_job_term_p_202606_organization_id_space_id_names_idx"],
        nodeTypes: ["Index Scan", "Merge Append"]
      }]
    },
    tableRows: [{
      table_name: "platform_agent_job_terminal_history",
      present: true,
      live_tuples: 0,
      modified_rows_since_analyze: 0,
      sequential_scans: 0,
      index_scans: 0
    }],
    indexRows: [{
      index_name: "platform_agent_job_terminal_history_agent_idx",
      present: false
    }]
  });

  assert.equal(review.status, "ok");
  assert.equal(review.summary.missingExpectedIndexes, 0);
  assert.equal(review.reviews[0]?.indexes[0]?.satisfiedByPlan, true);
  assert.deepEqual(review.reviews[0]?.reasons, []);
});

test("readPostgresQueryPlanStatus applies strict planner settings for reused callers", async () => {
  const queries = [];
  const client = {
    async query(sql, params = []) {
      queries.push({ sql, params });
      if (sql.startsWith("explain")) {
        return {
          rows: [{
            "QUERY PLAN": [{
              Plan: {
                "Node Type": "Index Scan",
                "Index Name": "example_expected_idx"
              }
            }]
          }]
        };
      }
      return { rows: [] };
    }
  };

  const status = await readPostgresQueryPlanStatus(client, {
    checks: [{
      id: "example",
      label: "Example",
      purpose: "test",
      expectedIndexes: ["example_expected_idx"],
      watchedRelations: ["example_table"],
      sql: "select 1",
      params: []
    }]
  });

  assert.equal(status.status, "ok");
  assert.equal(queries[0]?.sql, "set local enable_seqscan = off");
  assert.equal(queries[1]?.sql, "set local enable_sort = off");
  assert.equal(queries[2]?.sql, "savepoint query_plan_check_1");
  assert.match(queries[3]?.sql, /^explain \(format json/);
  assert.equal(queries[4]?.sql, "release savepoint query_plan_check_1");
});

test("readPostgresQueryPlanProductionReview reuses supplied executed plans", async () => {
  const client = {
    async query() {
      throw new Error("supplied plan evidence should avoid a second EXPLAIN");
    }
  };
  const checks = [{
    id: "executed-plan",
    label: "Executed plan",
    purpose: "test",
    expectedIndexes: ["executed_plan_idx"],
    watchedRelations: ["executed_plan_rows"],
    sql: "select 1",
    params: []
  }];
  const planStatus = {
    status: "ok",
    checks: [{
      id: "executed-plan",
      status: "ok",
      reasons: [],
      expectedIndexes: ["executed_plan_idx"],
      usedExpectedIndexes: ["executed_plan_idx"],
      indexNames: ["executed_plan_idx"],
      nodeTypes: ["Index Scan"],
      planRows: 100
    }]
  };

  const review = await readPostgresQueryPlanProductionReview(client, {
    checks,
    planStatus,
    tableRows: [{
      table_name: "executed_plan_rows",
      present: true,
      live_tuples: 1_000,
      modified_rows_since_analyze: 0,
      sequential_scans: 0,
      index_scans: 1,
      last_analyze: new Date().toISOString()
    }],
    indexRows: [{
      table_name: "executed_plan_rows",
      index_name: "executed_plan_idx",
      present: true,
      valid: true,
      ready: true,
      live_tuples: 1_000,
      index_scans: 1,
      tuples_read: 100,
      tuples_fetched: 100,
      index_bytes: 8_192
    }],
    thresholds: { minProductionRows: 100 },
    requiredProductionSizedQueries: 1
  });

  assert.equal(review.status, "ok");
  assert.equal(review.summary.productionSizedQueries, 1);
  assert.equal(review.reviews[0]?.plan.status, "ok");
});

test("readPostgresQueryPlanStatus reports missing relation checks without aborting the transaction", async () => {
  const queries = [];
  const client = {
    async query(sql, params = []) {
      queries.push({ sql, params });
      if (sql.startsWith("explain")) {
        const error = new Error('relation "missing_table" does not exist');
        error.code = "42P01";
        throw error;
      }
      return { rows: [] };
    }
  };

  const status = await readPostgresQueryPlanStatus(client, {
    checks: [{
      id: "missing",
      label: "Missing relation",
      purpose: "test",
      expectedIndexes: ["missing_idx"],
      watchedRelations: ["missing_table"],
      sql: "select * from missing_table",
      params: []
    }]
  });

  assert.equal(status.status, "attention");
  assert.equal(status.summary.checkedQueries, 1);
  assert.equal(status.checks[0]?.status, "attention");
  assert.deepEqual(status.checks[0]?.reasons, ["relation_missing"]);
  assert.equal(status.checks[0]?.error.code, "42P01");
  assert.ok(queries.some((query) => query.sql === "rollback to savepoint query_plan_check_1"));
  assert.ok(queries.some((query) => query.sql === "release savepoint query_plan_check_1"));
});
