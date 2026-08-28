import assert from "node:assert/strict";
import test from "node:test";

import {
  analyzeProbeTables,
  assertQueryPlanProbeMaintenanceTarget,
  buildQueryPlanProbeChecks,
  buildQueryPlanProbePlan,
  deleteQueryPlanProbeFixtures,
  insertQueryPlanProbeFixtures,
  parseQueryPlanProbeArgs,
  productionReviewProbeTableRows,
  queryPlanDiagnosticSqlPrefix,
  queryPlanProbeCheckIds,
  queryPlanProbeFixtureParams,
  queryPlanProbeFixtureRows,
  queryPlanProbeFixtureSql,
  queryPlanProbeFixtureTables,
  runPostgresQueryPlanProbe,
  summarizeProbeResult,
  vacuumAnalyzeProbeTables
} from "./run_foundry_platform_db_query_plan_probe.mjs";

const expectedProbeCheckIds = [
  "object-index-type-page",
  "object-index-search-text",
  "object-links-source-traversal",
  "object-links-target-traversal",
  "object-set-members-page",
  "object-set-materialization-search",
  "object-set-members-object-lookup",
  "projects-status-page",
  "project-resources-status-page",
  "project-resources-type-status-page",
  "project-resources-search",
  "auth-sessions-active-count",
  "auth-session-last-seen-throttled-update",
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
  "data-connection-sync-snapshots-project-history",
  "data-connection-source-mirror-runs-project-history",
  "data-connection-source-mirrors-source-status-mode-page",
  "data-connection-source-mirrors-target-schema-page",
  "data-connection-source-mirror-checkpoints-source-status-mode-due",
  "data-connection-source-mirror-checkpoints-expired-lease",
  "data-connection-mirror-schema-snapshots-source-change-history",
  "data-connection-mirror-schema-snapshots-target-fingerprint-history",
  "data-connection-writeback-terminal-retention-page",
  "data-connection-source-mirror-resolved-alert-retention-page",
  "data-connection-stream-resolved-alert-retention-page",
  "data-connection-stale-source-access-retention-page",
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
];

test("parseQueryPlanProbeArgs defaults to dry-run with bounded fixture size", () => {
  assert.deepEqual(parseQueryPlanProbeArgs([]), {
    execute: false,
    strict: false,
    allowSeqscan: false,
    rows: 2_000,
    minActualRows: 1,
    includeProductionReview: false,
    productionMinRows: 100_000,
    requiredProductionSizedQueries: 0
  });
});

test("parseQueryPlanProbeArgs accepts explicit execution, strictness, and row thresholds", () => {
  assert.deepEqual(
    parseQueryPlanProbeArgs([
      "--yes",
      "--strict",
      "--allow-seqscan",
      "--rows",
      "5000",
      "--min-actual-rows",
      "10",
      "--include-production-review",
      "--production-min-rows",
      "2000",
      "--require-production-sized-queries",
      "3"
    ]),
    {
      execute: true,
      strict: true,
      allowSeqscan: true,
      rows: 5_000,
      minActualRows: 10,
      includeProductionReview: true,
      productionMinRows: 2_000,
      requiredProductionSizedQueries: 3
    }
  );
});

test("buildQueryPlanProbePlan covers every watched high-growth read family", () => {
  const plan = buildQueryPlanProbePlan({ execute: true, rows: 123, minActualRows: 2 });
  const ids = new Set(plan.probeChecks.map((check) => check.id));

  assert.equal(plan.status, "ready");
  assert.equal(plan.execute, true);
  assert.equal(plan.rows, 123);
  assert.equal(plan.minActualRows, 2);
  assert.equal(plan.tenant.namespace, "foundry-query-plan-probe");
  assert.deepEqual(plan.productionReview, {
    enabled: false,
    minProductionRows: 100_000,
    requiredProductionSizedQueries: 0
  });
  assert.deepEqual(plan.fixtureTables, queryPlanProbeFixtureTables);
  assert.equal(queryPlanProbeFixtureTables.includes("platform_indexed_objects"), true);
  assert.equal(queryPlanProbeFixtureTables.includes("platform_auth_identity_sources"), true);
  assert.equal(queryPlanProbeFixtureTables.includes("platform_auth_users"), true);
  assert.equal(queryPlanProbeFixtureTables.includes("platform_auth_sessions"), true);
  assert.equal(queryPlanProbeFixtureTables.includes("platform_active_indexed_objects"), true);
  assert.equal(queryPlanProbeFixtureTables.includes("platform_object_links"), true);
  assert.equal(queryPlanProbeFixtureTables.includes("platform_resource_kinds"), true);
  assert.equal(queryPlanProbeFixtureTables.includes("platform_resources"), true);
  assert.equal(queryPlanProbeFixtureTables.includes("platform_project_resource_file_transactions"), true);
  assert.equal(queryPlanProbeFixtureTables.includes("platform_project_resource_file_transaction_refs"), true);
  assert.equal(queryPlanProbeFixtureTables.includes("platform_project_resource_file_branches"), true);
  assert.equal(queryPlanProbeFixtureTables.includes("platform_data_connection_source_mirrors"), true);
  assert.equal(queryPlanProbeFixtureTables.includes("platform_data_connection_source_mirror_checkpoints"), true);
  assert.equal(queryPlanProbeFixtureTables.includes("platform_data_connection_mirror_schema_snapshots"), true);
  assert.equal(queryPlanProbeFixtureTables.includes("platform_execution_kinds"), true);
  assert.equal(queryPlanProbeFixtureTables.includes("platform_executions"), true);
  assert.equal(queryPlanProbeFixtureTables.includes("platform_data_connection_mirror_schema_reviews"), true);
  assert.equal(queryPlanProbeFixtureTables.includes("platform_data_connection_writeback_proposals"), true);
  assert.equal(queryPlanProbeFixtureTables.includes("platform_data_connection_source_mirror_alerts"), true);
  assert.equal(queryPlanProbeFixtureTables.includes("platform_data_connection_stream_alerts"), true);
  assert.equal(queryPlanProbeFixtureTables.includes("platform_data_connection_source_accesses"), true);
  assert.equal(queryPlanProbeFixtureTables.includes("platform_data_connection_mirror_generations"), true);
  assert.equal(queryPlanProbeFixtureTables.includes("platform_data_connection_mirror_generation_rows"), true);
  assert.equal(queryPlanProbeFixtureTables.includes("platform_data_connection_mirror_generation_events"), true);
  assert.equal(queryPlanProbeFixtureTables.includes("platform_data_connection_mirror_heads"), true);
  assert.equal(queryPlanProbeFixtureTables.includes("platform_workflow_lineage_relationships"), true);
  assert.equal(queryPlanProbeFixtureRows("platform_indexed_objects", 100), 2_000);
  assert.equal(queryPlanProbeFixtureRows("platform_auth_identity_sources", 100), 1);
  assert.equal(queryPlanProbeFixtureRows("platform_auth_users", 100), 1);
  assert.equal(queryPlanProbeFixtureRows("platform_auth_sessions", 100), 100);
  assert.equal(queryPlanProbeFixtureRows("platform_active_indexed_objects", 100), 2_000);
  assert.equal(queryPlanProbeFixtureRows("platform_projects", 100), 2_000);
  assert.equal(queryPlanProbeFixtureRows("platform_resource_kinds", 100), 1);
  assert.equal(queryPlanProbeFixtureRows("platform_resources", 100), 20_000);
  assert.equal(queryPlanProbeFixtureRows("platform_project_resource_search_projection", 100), 20_000);
  assert.equal(queryPlanProbeFixtureRows("platform_project_resource_files", 100), 2_000);
  assert.equal(queryPlanProbeFixtureRows("platform_global_search_documents", 100), 20_000);
  assert.equal(queryPlanProbeFixtureRows("platform_data_connection_source_mirrors", 100), 2_000);
  assert.equal(queryPlanProbeFixtureRows("platform_data_connection_source_mirror_checkpoints", 100), 2_000);
  assert.equal(queryPlanProbeFixtureRows("platform_data_connection_mirror_schema_snapshots", 100), 2_000);
  assert.equal(queryPlanProbeFixtureRows("platform_execution_kinds", 100), 8);
  assert.equal(queryPlanProbeFixtureRows("platform_executions", 100), 2_000);
  assert.equal(queryPlanProbeFixtureRows("platform_data_connection_mirror_schema_reviews", 100), 2_000);
  assert.equal(queryPlanProbeFixtureRows("platform_data_connection_writeback_proposals", 100), 2_000);
  assert.equal(queryPlanProbeFixtureRows("platform_data_connection_source_mirror_alerts", 100), 2_000);
  assert.equal(queryPlanProbeFixtureRows("platform_data_connection_stream_alerts", 100), 2_000);
  assert.equal(queryPlanProbeFixtureRows("platform_data_connection_source_accesses", 100), 2_000);
  assert.deepEqual(queryPlanProbeCheckIds, expectedProbeCheckIds);
  assert.equal(plan.probeChecks.length, expectedProbeCheckIds.length);
  for (const id of expectedProbeCheckIds) {
    assert.equal(ids.has(id), true, `${id} should be part of the high-cardinality probe`);
  }
});

test("buildQueryPlanProbeChecks scopes persistent reviews to the seeded tenant and covered checks", () => {
  const checks = buildQueryPlanProbeChecks();
  const productionChecks = buildQueryPlanProbeChecks({ useProductionExpectedIndexes: true });

  assert.deepEqual(checks.map((check) => check.id), expectedProbeCheckIds);
  assert.equal(checks.filter((check) => !check.id.startsWith("auth-session"))
    .every((check) => check.params[2] === "foundry-query-plan-probe"), true);
  assert.deepEqual(
    checks.find((check) => check.id === "auth-sessions-active-count")?.params,
    ["platform", "platform-default"]
  );
  assert.deepEqual(
    checks.find((check) => check.id === "auth-session-last-seen-throttled-update")?.params,
    ["query-plan-probe-session-1", "9999-12-31T23:59:59.999Z", "platform", "platform-default", 60_000]
  );
  assert.equal(checks.some((check) => check.id === "auth-events-exact-summary"), false);
  assert.equal(
    checks.find((check) => check.id === "data-connection-source-mirror-runs-source-status-mode-history")
      ?.expectedIndexes.includes("platform_executions_kind_updated_idx"),
    true
  );
  assert.equal(
    productionChecks.find((check) => check.id === "data-connection-source-mirror-runs-source-status-mode-history")
      ?.expectedIndexes.includes("platform_executions_kind_updated_idx"),
    false
  );
  assert.deepEqual(
    productionChecks.find((check) => check.id === "project-resources-type-status-page")?.expectedIndexes,
    [
      "platform_project_resource_search_project_status_idx",
      "platform_project_resource_search_project_type_status_idx"
    ]
  );
});

test("buildQueryPlanProbePlan can require production review coverage over rollback-scoped fixtures", () => {
  const plan = buildQueryPlanProbePlan({
    execute: true,
    rows: 5_000,
    includeProductionReview: true,
    productionMinRows: 2_000,
    requiredProductionSizedQueries: 4
  });

  assert.equal(plan.productionReview.enabled, true);
  assert.equal(plan.productionReview.minProductionRows, 2_000);
  assert.equal(plan.productionReview.requiredProductionSizedQueries, 4);
  assert.equal(plan.probeChecks.length, expectedProbeCheckIds.length);
});

test("summarizeProbeResult accepts an indexed rollback fallback but never a watched sequential scan", () => {
  const check = {
    id: "rollback-index-variance",
    label: "Rollback index variance",
    purpose: "test",
    expectedIndexes: ["target_idx"],
    watchedRelations: ["probe_rows"]
  };
  const indexed = summarizeProbeResult(check, {
    "Node Type": "Limit",
    "Actual Rows": 100,
    Plans: [{
      "Node Type": "Index Scan",
      "Relation Name": "probe_rows",
      "Index Name": "probe_rows_pkey"
    }]
  }, { allowSeqscan: false, minActualRows: 1 });
  const sequential = summarizeProbeResult(check, {
    "Node Type": "Limit",
    "Actual Rows": 100,
    Plans: [{
      "Node Type": "Seq Scan",
      "Relation Name": "probe_rows"
    }]
  }, { allowSeqscan: false, minActualRows: 1 });

  assert.equal(indexed.status, "ok");
  assert.equal(indexed.acceptedProbeIndexedFallback, true);
  assert.deepEqual(indexed.reasons, []);
  assert.equal(sequential.status, "attention");
  assert.equal(sequential.acceptedProbeIndexedFallback, false);
  assert.deepEqual(sequential.reasons, ["expected_index_not_used", "watched_relation_seq_scan"]);

  const pointUpdate = summarizeProbeResult({
    id: "auth-session-last-seen-throttled-update",
    label: "Auth session update",
    purpose: "test",
    expectedIndexes: ["platform_auth_sessions_pkey"],
    watchedRelations: ["platform_auth_sessions"]
  }, {
    "Node Type": "ModifyTable",
    "Actual Rows": 0,
    "Actual Loops": 1,
    Plans: [{
      "Node Type": "Index Scan",
      "Relation Name": "platform_auth_sessions",
      "Index Name": "platform_auth_sessions_pkey",
      "Actual Rows": 1,
      "Actual Loops": 1
    }]
  }, { allowSeqscan: false, minActualRows: 10 });
  assert.equal(pointUpdate.status, "ok");
  assert.equal(pointUpdate.actualRows, 1);
  assert.equal(pointUpdate.minActualRows, 1);
});

test("productionReviewProbeTableRows uses fixture insert counts for watched table estimates", () => {
  const rows = productionReviewProbeTableRows(
    [
      {
        watchedRelations: [
          "platform_project_resource_search_projection",
          "platform_project_resource_files"
        ]
      },
      {
        watchedRelations: [
          "platform_project_resource_search_projection",
          "platform_missing_probe_table"
        ]
      }
    ],
    [
      { table: "platform_project_resource_search_projection", rows: 20_000 },
      { table: "platform_project_resource_files", rows: 2_000 }
    ]
  );

  assert.deepEqual(rows.map((row) => [row.table_name, row.present, row.live_tuples]), [
    ["platform_missing_probe_table", true, 0],
    ["platform_project_resource_files", true, 2_000],
    ["platform_project_resource_search_projection", true, 20_000]
  ]);
  assert.equal(rows.every((row) => row.modified_rows_since_analyze === 0), true);
});

test("fixture SQL parameter counts match fixture parameter builders", () => {
  for (const table of queryPlanProbeFixtureTables) {
    const sql = queryPlanProbeFixtureSql(table);
    const maxParam = Math.max(
      0,
      ...[...sql.matchAll(/\$(\d+)/g)].map((match) => Number(match[1]))
    );
    assert.equal(
      queryPlanProbeFixtureParams(table, 123).length,
      maxParam,
      `${table} fixture parameter count should match the highest SQL placeholder`
    );
  }
});

test("fixture mutations are tagged as database diagnostics", async () => {
  const statements = [];
  const client = {
    async query(sql) {
      statements.push(sql);
      return { rowCount: 1 };
    }
  };

  await insertQueryPlanProbeFixtures(client, 1);
  await deleteQueryPlanProbeFixtures(client);

  assert.ok(statements.length > 0);
  assert.equal(statements.every((sql) => sql.startsWith(queryPlanDiagnosticSqlPrefix)), true);
});

test("mirror head is created only after the generation is fully published", async () => {
  const statements = [];
  await insertQueryPlanProbeFixtures({
    async query(sql) {
      statements.push(sql);
      return { rowCount: 1 };
    }
  }, 1);

  const stagingIndex = statements.findIndex((sql) =>
    sql.includes("insert into platform_data_connection_mirror_generations") && sql.includes("'staging'")
  );
  const rowIndex = statements.findIndex((sql) => sql.includes("insert into platform_data_connection_mirror_generation_rows"));
  const eventIndex = statements.findIndex((sql) => sql.includes("insert into platform_data_connection_mirror_generation_events"));
  const sealIndex = statements.findIndex((sql) => sql.includes("set status = 'sealed'"));
  const digestIndex = statements.findIndex((sql) => sql.includes("set row_event_record_ids_digest"));
  const publishIndex = statements.findIndex((sql) => sql.includes("set status = 'published'"));
  const headIndex = statements.findIndex((sql) => sql.includes("insert into platform_data_connection_mirror_heads"));

  assert.ok(stagingIndex >= 0);
  assert.ok(rowIndex > stagingIndex);
  assert.ok(eventIndex > stagingIndex);
  assert.ok(sealIndex > rowIndex && sealIndex > eventIndex);
  assert.ok(digestIndex > sealIndex);
  assert.ok(publishIndex > digestIndex);
  assert.ok(headIndex > publishIndex);
});

test("mirror generation lifecycle fails closed when any transition misses its row", async () => {
  await assert.rejects(
    insertQueryPlanProbeFixtures({
      async query(sql) {
        return { rowCount: sql.includes("set status = 'sealed'") ? 0 : 1 };
      }
    }, 1),
    /staging-to-sealed transition affected 0 rows/
  );
});

test("fixture cleanup retires a sealed Object Index snapshot before deleting immutable children", async () => {
  const statements = [];
  const client = {
    async query(sql) {
      statements.push(sql);
      return { rows: [{ count: 3 }], rowCount: 0 };
    }
  };
  const deleted = await deleteQueryPlanProbeFixtures(client);
  const retirementIndex = statements.findIndex((sql) =>
    sql.includes("update platform_object_index_snapshots") && sql.includes("is_storage_segment = true")
  );
  const headDeleteIndex = statements.findIndex((sql) =>
    sql.includes("delete from platform_data_connection_mirror_heads")
  );
  const generationDeleteIndex = statements.findIndex((sql) =>
    sql.includes("delete from platform_data_connection_mirror_generations")
  );
  const linkDeleteIndex = statements.findIndex((sql) => sql.includes("delete from platform_object_links"));
  const objectDeleteIndex = statements.findIndex((sql) => sql.includes("delete from platform_indexed_objects"));
  assert.ok(retirementIndex >= 0);
  assert.ok(headDeleteIndex > retirementIndex);
  assert.ok(generationDeleteIndex > headDeleteIndex);
  assert.equal(
    statements.some((sql) => sql.includes("delete from platform_data_connection_mirror_generation_rows")),
    false
  );
  assert.equal(
    statements.some((sql) => sql.includes("delete from platform_data_connection_mirror_generation_events")),
    false
  );
  assert.equal(
    deleted.find((row) => row.table === "platform_data_connection_mirror_generation_rows")?.rows,
    3
  );
  assert.equal(
    deleted.find((row) => row.table === "platform_data_connection_mirror_generation_events")?.rows,
    3
  );
  assert.ok(linkDeleteIndex > retirementIndex);
  assert.ok(objectDeleteIndex > retirementIndex);
  assert.match(statements[retirementIndex], /sealed_at = null/);
  assert.match(statements[retirementIndex], /snapshot_id = \$4/);
});

test("maintenance work is rejected before a query-plan probe can cross database identities", async () => {
  const identityClient = (systemIdentifier, databaseName, databaseOid) => ({
    async query() {
      return { rows: [{
        system_identifier: systemIdentifier,
        database_name: databaseName,
        database_oid: databaseOid
      }] };
    }
  });

  await assert.doesNotReject(() => assertQueryPlanProbeMaintenanceTarget(
    identityClient("cluster-1", "foundry", "16384"),
    identityClient("cluster-1", "foundry", "16384")
  ));
  await assert.rejects(() => assertQueryPlanProbeMaintenanceTarget(
    identityClient("cluster-1", "isolated_scale", "16385"),
    identityClient("cluster-1", "foundry", "16384")
  ), (error) => error?.code === "PROBE_DATABASE_IDENTITY_MISMATCH");
});

test("table maintenance fails closed without owner authority", async () => {
  const client = {
    async query() {
      return {
        rows: [{
          role_name: "foundry_platform_app",
          rolsuper: false,
          unauthorized_tables: ["platform_resources"]
        }]
      };
    }
  };

  await assert.rejects(() => analyzeProbeTables(client), /cannot ANALYZE: platform_resources/);
  await assert.rejects(() => vacuumAnalyzeProbeTables(client), /cannot VACUUM: platform_resources/);
});

test("fixture SQL creates high-cardinality scoped rows for all hot read surfaces", () => {
  const authSourcesSql = queryPlanProbeFixtureSql("platform_auth_identity_sources");
  const authUsersSql = queryPlanProbeFixtureSql("platform_auth_users");
  const authSessionsSql = queryPlanProbeFixtureSql("platform_auth_sessions");
  const objectIndexSnapshotsSql = queryPlanProbeFixtureSql("platform_object_index_snapshots");
  const indexedObjectsSql = queryPlanProbeFixtureSql("platform_indexed_objects");
  const activeIndexedObjectsSql = queryPlanProbeFixtureSql("platform_active_indexed_objects");
  const objectLinksSql = queryPlanProbeFixtureSql("platform_object_links");
  const projectsSql = queryPlanProbeFixtureSql("platform_projects");
  const resourceKindsSql = queryPlanProbeFixtureSql("platform_resource_kinds");
  const resourcesSql = queryPlanProbeFixtureSql("platform_resources");
  const projectResourcesSql = queryPlanProbeFixtureSql("platform_project_resource_search_projection");
  const projectFilesSql = queryPlanProbeFixtureSql("platform_project_resource_files");
  const projectFileTransactionRefsSql = queryPlanProbeFixtureSql("platform_project_resource_file_transaction_refs");
  const projectFileTransactionsSql = queryPlanProbeFixtureSql("platform_project_resource_file_transactions");
  const projectFileBranchesSql = queryPlanProbeFixtureSql("platform_project_resource_file_branches");
  const projectFileManifestsSql = queryPlanProbeFixtureSql("platform_project_resource_file_manifests");
  const materializationJobsSql = queryPlanProbeFixtureSql("platform_materialization_jobs");
  const globalSearchSnapshotsSql = queryPlanProbeFixtureSql("platform_global_search_snapshots");
  const globalSearchDocumentsSql = queryPlanProbeFixtureSql("platform_global_search_documents");
  const sourceMirrorCheckpointsSql = queryPlanProbeFixtureSql("platform_data_connection_source_mirror_checkpoints");
  const mirrorSchemaSnapshotsSql = queryPlanProbeFixtureSql("platform_data_connection_mirror_schema_snapshots");
  const mirrorSchemaReviewsSql = queryPlanProbeFixtureSql("platform_data_connection_mirror_schema_reviews");
  const mirrorGenerationsSql = queryPlanProbeFixtureSql("platform_data_connection_mirror_generations");
  const mirroredRowsSql = queryPlanProbeFixtureSql("platform_data_connection_mirror_generation_rows");
  const mirroredRowEventsSql = queryPlanProbeFixtureSql("platform_data_connection_mirror_generation_events");
  const mirrorHeadsSql = queryPlanProbeFixtureSql("platform_data_connection_mirror_heads");
  const agentNodeHistorySql = queryPlanProbeFixtureSql("platform_agent_runtime_dynamic_node_terminal_history");
  const executionKindsSql = queryPlanProbeFixtureSql("platform_execution_kinds");
  const executionsSql = queryPlanProbeFixtureSql("platform_executions");
  const ontologySql = queryPlanProbeFixtureSql("platform_ontology_definitions");
  const lineageSql = queryPlanProbeFixtureSql("platform_workflow_lineage_relationships");
  const tombstonesSql = queryPlanProbeFixtureSql("platform_workflow_lineage_removed_edge_tombstones");
  assert.match(authSourcesSql, /query plan probe/i);
  assert.match(authUsersSql, /not-a-login-credential/);
  assert.match(authSessionsSql, /generate_series\(1, \$4::int\)/);
  assert.match(authSessionsSql, /query-plan-probe-session-/);
  assert.match(objectIndexSnapshotsSql, /sealed_at/);
  assert.match(objectIndexSnapshotsSql, /false, now\(\), null/);

  assert.match(indexedObjectsSql, /platform_indexed_objects/);
  assert.match(indexedObjectsSql, /generate_series\(1, \$4::int\)/);
  assert.match(indexedObjectsSql, /needle query probe/);
  assert.match(indexedObjectsSql, /value % 100 = 0/);
  assert.match(activeIndexedObjectsSql, /platform_active_indexed_objects/);
  assert.match(activeIndexedObjectsSql, /from platform_indexed_objects/);
  assert.match(objectLinksSql, /platform_object_links/);
  assert.match(objectLinksSql, /union all/);
  assert.match(projectsSql, /platform_projects/);
  assert.match(projectsSql, /Query plan project/);
  assert.match(resourceKindsSql, /insert into platform_resource_kinds/);
  assert.doesNotMatch(resourceKindsSql, /with kind/i);
  assert.match(resourcesSql, /insert into platform_resources/);
  assert.match(resourcesSql, /Query plan resource/);
  assert.match(resourcesSql, /\$6::text/);
  assert.match(resourcesSql, /value % 5 in \(0, 1\)/);
  assert.match(resourcesSql, /value % 7 in \(0, 1, 2\)/);
  assert.match(projectResourcesSql, /platform_project_resource_search_projection/);
  assert.match(projectResourcesSql, /platform_resources/);
  assert.match(projectResourcesSql, /directory_payload/);
  assert.match(projectResourcesSql, /jsonb_strip_nulls/);
  assert.match(projectResourcesSql, /probeOrdinal.*% 1000 = 1/s);
  assert.match(projectResourcesSql, /needle project resource query plan/);
  assert.match(projectFilesSql, /blob-ref/);
  assert.match(projectFilesSql, /query-plan-probe/);
  assert.match(projectFileTransactionRefsSql, /platform_project_resource_file_transaction_refs/);
  assert.match(projectFileTransactionRefsSql, /manifest-transaction-/);
  assert.match(projectFileTransactionsSql, /platform_project_resource_file_transactions/);
  assert.match(projectFileTransactionsSql, /manifest-transaction-/);
  assert.match(projectFileTransactionsSql, /case when value = 1 then 'SNAPSHOT' else 'APPEND' end/);
  assert.match(projectFileTransactionsSql, /timestamptz '2026-06-20T00:00:00.000Z'/);
  assert.match(projectFileBranchesSql, /platform_project_resource_file_branches/);
  assert.match(projectFileBranchesSql, /feature\/query-plan|\$9::text/);
  assert.match(projectFileBranchesSql, /parent_branch_name/);
  assert.match(projectFileManifestsSql, /platform_project_resource_file_manifests/);
  assert.match(projectFileManifestsSql, /blob:query-plan-probe|\$7::text/);
  assert.match(projectFileManifestsSql, /transaction_committed_at/);
  assert.match(materializationJobsSql, /platform_materialization_jobs/);
  assert.match(materializationJobsSql, /project_resource_compaction/);
  assert.match(materializationJobsSql, /lease_token/);
  assert.match(materializationJobsSql, /query-plan-probe-worker/);
  assert.match(globalSearchSnapshotsSql, /platform_global_search_snapshots/);
  assert.match(globalSearchSnapshotsSql, /is_latest/);
  assert.match(globalSearchDocumentsSql, /platform_global_search_documents/);
  assert.match(globalSearchDocumentsSql, /needle global search query plan/);
  assert.match(globalSearchDocumentsSql, /value % 1000 = 0/);
  assert.match(globalSearchDocumentsSql, /\$8::text/);
  assert.match(sourceMirrorCheckpointsSql, /platform_data_connection_source_mirror_checkpoints/);
  assert.match(sourceMirrorCheckpointsSql, /replay_required/);
  assert.match(sourceMirrorCheckpointsSql, /lease_expires_at/);
  assert.match(sourceMirrorCheckpointsSql, /next_run_at/);
  assert.match(mirrorSchemaSnapshotsSql, /platform_data_connection_mirror_schema_snapshots/);
  assert.match(mirrorSchemaSnapshotsSql, /value % 10 = 1/);
  assert.match(mirrorSchemaSnapshotsSql, /field-fingerprint-1/);
  assert.match(mirrorSchemaSnapshotsSql, /change_status/);
  assert.match(mirrorSchemaSnapshotsSql, /recorded_at/);
  assert.match(mirrorSchemaReviewsSql, /platform_data_connection_mirror_schema_reviews/);
  assert.match(mirrorSchemaReviewsSql, /source-instance-1/);
  assert.match(mirrorSchemaReviewsSql, /pending/);
  assert.match(mirrorSchemaReviewsSql, /requested_at/);
  assert.match(mirrorGenerationsSql, /platform_data_connection_mirror_generations/);
  assert.match(mirrorGenerationsSql, /'staging'/);
  assert.match(mirroredRowsSql, /platform_data_connection_mirror_generation_rows/);
  assert.match(mirroredRowsSql, /updated_at/);
  assert.match(mirroredRowsSql, /source_primary_key/);
  assert.match(mirroredRowsSql, /provenance/);
  assert.match(mirroredRowsSql, /probe-generation-1/);
  assert.match(mirroredRowEventsSql, /platform_data_connection_mirror_generation_events/);
  assert.match(mirroredRowEventsSql, /event_payload/);
  assert.match(mirroredRowEventsSql, /committed_at/);
  assert.match(mirrorHeadsSql, /platform_data_connection_mirror_heads/);
  assert.match(mirrorHeadsSql, /probe-generation-1/);
  assert.match(agentNodeHistorySql, /platform_agent_runtime_dynamic_node_terminal_history/);
  assert.match(agentNodeHistorySql, /agent-node-item-/);
  assert.match(executionKindsSql, /insert into platform_execution_kinds/);
  assert.match(executionKindsSql, /Query-plan probe execution kind/);
  assert.match(executionKindsSql, /platform\.data-connection\.source-mirror-run/);
  assert.doesNotMatch(executionsSql, /insert into platform_execution_kinds/);
  assert.match(executionsSql, /platform_executions/);
  assert.match(executionsSql, /platform\.logic\.run/);
  assert.match(executionsSql, /platform\.logic\.eval-run/);
  assert.match(executionsSql, /platform\.agent\.run/);
  assert.match(executionsSql, /platform\.agent\.harness-run/);
  assert.match(executionsSql, /platform\.data-connection\.operation/);
  assert.match(executionsSql, /platform\.data-connection\.sync-run/);
  assert.match(executionsSql, /platform\.data-connection\.sync-snapshot/);
  assert.match(executionsSql, /platform\.data-connection\.source-mirror-run/);
  assert.match(executionsSql, /targetDatasetId/);
  assert.match(executionsSql, /value % 20 < 10/);
  assert.match(executionsSql, /value % 20 in \(0, 1\)/);
  assert.match(executionsSql, /execution-resource-noise-/);
  assert.match(executionsSql, /logic-function-1|\$7::text/);
  assert.match(ontologySql, /platform_ontology_definitions/);
  assert.match(ontologySql, /ontology-definition-/);
  assert.match(lineageSql, /platform_workflow_lineage_relationships/);
  assert.match(tombstonesSql, /platform_workflow_lineage_removed_edge_tombstones/);
});

test("runPostgresQueryPlanProbe reports missing fixture tables as structured attention", async () => {
  const queries = [];
  const client = {
    async query(sql, params = []) {
      queries.push({ sql, params });
      if (sql.includes("platform_project_resource_file_branches")) {
        const error = new Error('relation "platform_project_resource_file_branches" does not exist');
        error.code = "42P01";
        throw error;
      }
      return { rows: [], rowCount: 1 };
    }
  };

  const result = await runPostgresQueryPlanProbe(client, { execute: true, rows: 10, minActualRows: 1 });

  assert.equal(result.status, "attention");
  assert.equal(result.summary.status, "attention");
  assert.deepEqual(result.summary.findings, ["relation_missing"]);
  assert.equal(result.setupError.code, "42P01");
  assert.ok(queries.some((query) => query.sql === "rollback"));
});
