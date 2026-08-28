import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  checkPersistenceArchitectureModuleSize,
  checkStorageTestModuleSize,
  checkDeveloperApplicationAtomicLifecycle,
  checkPersistenceFallbackBoundary,
  checkPostgresDataConnectionWriteModuleSize,
  checkPostgresDomainTransactionGuards,
  checkPostgresLogicDraftDomainModuleSize,
  checkPostgresObjectIndexDomainModuleSize,
  checkPostgresProjectResourceFileDomainModuleSize,
  checkPostgresPersistenceDirectoryLayout,
  checkPostgresPersistenceDocs,
  postgresDomainPersistenceFiles
} from "./persistence_checks.mjs";

test("checkDeveloperApplicationAtomicLifecycle rejects detached lifecycle audits", () => {
  const errors = [];
  checkDeveloperApplicationAtomicLifecycle(
    "apps/api/src/platform/developer-applications/developer_application_service.ts",
    'await store.saveApplication();\nawait appendAuditAfterCommit("developer-application.created");',
    errors
  );
  assert.match(errors.join("\n"), /state and audit must commit through the persistence aggregate/);
  assert.match(errors.join("\n"), /must use atomic persistence commits/);
});

test("checkDeveloperApplicationAtomicLifecycle accepts audit-coupled lifecycle persistence", () => {
  const errors = [];
  checkDeveloperApplicationAtomicLifecycle(
    "apps/api/src/platform/developer-applications/developer_application_service.ts",
    [
      "store.commitApplicationMutation(",
      "store.commitArchive(",
      "store.commitAuthorizationClientMutation(",
      "store.commitGenerationSuccess(",
      "store.commitGenerationFailure(",
      "store.commitCompatibilityAudit(",
      "store.commitVersionStatusMutation(",
      "store.commitBindingMutation(",
      "store.commitBindingRemoval("
    ].join("\n"),
    errors
  );
  checkDeveloperApplicationAtomicLifecycle(
    "apps/api/src/platform/developer-applications/developer_application_persistence.ts",
    [
      "commitApplicationMutation(",
      "commitAuthorizationClientMutation(",
      "commitGenerationFailure(",
      "commitCompatibilityAudit(",
      "commitVersionStatusMutation(",
      "commitBindingMutation(",
      "commitBindingRemoval(",
      "audit: DeveloperApplicationAuditEvent"
    ].join("\n"),
    errors
  );
  checkDeveloperApplicationAtomicLifecycle(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_developer_applications.ts",
    Array.from({ length: 9 }, () => "await appendPostgresEvent(client,").join("\n"),
    errors
  );
  assert.deepEqual(errors, []);
});

test("checkPostgresDomainTransactionGuards requires one local guard per domain transaction", () => {
  const file = "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_example.ts";
  const validErrors = [];
  checkPostgresDomainTransactionGuards(file, [
    'await client.query("begin");',
    "for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);"
  ].join("\n"), validErrors);
  assert.deepEqual(validErrors, []);

  const invalidErrors = [];
  checkPostgresDomainTransactionGuards(file, [
    'await client.query("begin");',
    'await client.query("begin");',
    "for (const statement of writeBatchTransactionGuardStatements()) await client.query(statement);"
  ].join("\n"), invalidErrors);
  assert.match(invalidErrors.join("\n"), /found 1 guards for 2 transactions/);
});

test("checkPostgresLogicDraftDomainModuleSize keeps split modules within 800 lines", () => {
  const file = "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_logic_draft_repository.ts";
  const validErrors = [];
  checkPostgresLogicDraftDomainModuleSize(file, "line\n".repeat(800), validErrors);
  assert.deepEqual(validErrors, []);

  const invalidErrors = [];
  checkPostgresLogicDraftDomainModuleSize(file, "line\n".repeat(801), invalidErrors);
  assert.match(invalidErrors.join("\n"), /must stay within 800 lines \(found 801\)/);
});

test("checkPostgresProjectResourceFileDomainModuleSize keeps split modules within 800 lines", () => {
  for (const file of [
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_project_files.ts",
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_project_file_reads.ts"
  ]) {
    const validErrors = [];
    checkPostgresProjectResourceFileDomainModuleSize(file, "line\n".repeat(800), validErrors);
    assert.deepEqual(validErrors, []);
    const invalidErrors = [];
    checkPostgresProjectResourceFileDomainModuleSize(file, "line\n".repeat(801), invalidErrors);
    assert.match(invalidErrors.join("\n"), /must stay within 800 lines \(found 801\)/);
  }
});

test("checkPostgresDataConnectionWriteModuleSize keeps split write modules within 800 lines", () => {
  for (const file of [
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_data_connection_writes.ts",
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_data_connection_mirror_generations.ts"
  ]) {
    const validErrors = [];
    checkPostgresDataConnectionWriteModuleSize(file, "line\n".repeat(800), validErrors);
    assert.deepEqual(validErrors, []);
    const invalidErrors = [];
    checkPostgresDataConnectionWriteModuleSize(file, "line\n".repeat(801), invalidErrors);
    assert.match(invalidErrors.join("\n"), /must stay within 800 lines \(found 801\)/);
  }
});

test("checkPostgresObjectIndexDomainModuleSize keeps split modules within 1000 lines", () => {
  for (const file of [
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_objects.ts",
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_object_sets.ts",
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_object_index.ts",
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_object_index_history.ts",
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_object_index_compaction.ts",
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_object_index_copy.ts",
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_object_index_text.ts"
  ]) {
    const validErrors = [];
    checkPostgresObjectIndexDomainModuleSize(file, "line\n".repeat(1_000), validErrors);
    assert.deepEqual(validErrors, []);
    const invalidErrors = [];
    checkPostgresObjectIndexDomainModuleSize(file, "line\n".repeat(1_001), invalidErrors);
    assert.match(invalidErrors.join("\n"), /must stay within 1000 lines \(found 1001\)/);
  }
});

test("checkPersistenceArchitectureModuleSize keeps split checkers within 1000 lines", () => {
  for (const file of [
    "tools/architecture_checks/persistence_fallback_domain_checks.mjs",
    "tools/architecture_checks/persistence_fallback_projection_domain_checks.mjs",
    "tools/architecture_checks/persistence_fallback_kernel_domain_checks.mjs"
  ]) {
    const validErrors = [];
    checkPersistenceArchitectureModuleSize(file, "line\n".repeat(1_000), validErrors);
    assert.deepEqual(validErrors, []);
    const invalidErrors = [];
    checkPersistenceArchitectureModuleSize(file, "line\n".repeat(1_001), invalidErrors);
    assert.match(invalidErrors.join("\n"), /must stay within 1000 lines \(found 1001\)/);
  }
});

test("checkStorageTestModuleSize keeps storage test modules within 1500 lines", () => {
  const file = "apps/api/src/core/persistence/postgres/tests/platform_persistence_postgres_data_connection_audit.test.ts";
  const validErrors = [];
  checkStorageTestModuleSize(file, "line\n".repeat(1_500), validErrors);
  assert.deepEqual(validErrors, []);
  const invalidErrors = [];
  checkStorageTestModuleSize(file, "line\n".repeat(1_501), invalidErrors);
  assert.match(invalidErrors.join("\n"), /must stay within 1500 lines \(found 1501\)/);
  for (const storageFile of [
    "tools/database/run_foundry_platform_db_scale_evidence.test.mjs",
    "tools/storage/run_storage_readiness_monitor_gate.test.mjs",
    "tools/architecture_checks/persistence_runtime_domain_checks.test.mjs"
  ]) {
    const errors = [];
    checkStorageTestModuleSize(storageFile, "line\n".repeat(1_501), errors);
    assert.equal(errors.length, 1, storageFile);
  }
});

test("checkPersistenceFallbackBoundary rejects request-path runtime DDL", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/routes/support.ts",
    "await pool.query(`create table if not exists platform_runtime_table (id text)`);",
    errors
  );
  assert.match(errors.join("\n"), /runtime code must not execute table DDL/);
});

const postgresRoot = "apps/api/src/core/persistence/postgres";

function summaryBoundarySource(...lines) {
  return [
    "readPostgresPlatformPersistenceSummary",
    "platform_record_summary",
    "platform_key_value_summary",
    "platform_event_summary",
    "platform_asset_graph_summary",
    "platform_ontology_definition_summary",
    "platform_project_resource_summary",
    "platform_logic_draft_summary",
    "platform_workflow_lineage_runtime_summary",
    "platform_project_resource_file_summary",
    "resources",
    "coalesce(sum(files), 0)::int as files",
    "coalesce(sum(bytes), 0)::bigint as bytes",
    ...lines
  ].join("\n");
}

function validPostgresLayoutFiles() {
  return [
    `${postgresRoot}/platform_persistence_postgres.ts`,
    ...postgresDomainPersistenceFiles.map((name) => `${postgresRoot}/domains/${name}`)
  ];
}

test("checkPostgresPersistenceDirectoryLayout accepts the expected postgres layout", () => {
  const errors = [];

  checkPostgresPersistenceDirectoryLayout(validPostgresLayoutFiles(), errors);

  assert.deepEqual(errors, []);
});

test("checkPostgresPersistenceDirectoryLayout rejects root postgres files, misplaced tests, and misplaced domain helpers", () => {
  const errors = [];

  checkPostgresPersistenceDirectoryLayout([
    ...validPostgresLayoutFiles().filter((file) => !file.endsWith("/platform_persistence_postgres_agents.ts")),
    "apps/api/src/core/persistence/platform_persistence_postgres_new_domain.ts",
    `${postgresRoot}/platform_persistence_postgres_agents.ts`,
    `${postgresRoot}/platform_persistence_postgres_new.test.ts`
  ], errors);

  assert.match(errors.join("\n"), /must live under apps\/api\/src\/core\/persistence\/postgres\//);
  assert.match(errors.join("\n"), /tests must live under apps\/api\/src\/core\/persistence\/postgres\/tests\//);
  assert.match(errors.join("\n"), /domain persistence helpers must live under apps\/api\/src\/core\/persistence\/postgres\/domains\//);
  assert.match(errors.join("\n"), /expected PostgreSQL domain persistence helper is missing/);
});

test("checkPersistenceFallbackBoundary rejects object-index exact count scans", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    `${postgresRoot}/domains/platform_persistence_postgres_object_index.ts`,
    [
      "select object_id, count(*) over() as total from platform_indexed_objects",
      "offset $7",
      "limit + 1",
      "totalMode: \"lower_bound\"",
      "hasMore",
      "indexedObjectPageTotal",
      "nextObjectIdCursor(result.rows, limit)",
      "decodePlatformObjectIndexCursor"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must not use count\(\*\) over/);
  assert.match(errors.join("\n"), /must not use offset pagination/);
});

test("checkPersistenceFallbackBoundary accepts AIP Control persistence on the governed resource kernel", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    `${postgresRoot}/domains/platform_persistence_postgres_aip_control.ts`,
    [
      "upsertPostgresAipControlSettings",
      "PostgresPlatformAipControlPersistence",
      "AIP_CONTROL_SETTINGS_RESOURCE_KIND",
      "registerPostgresPlatformResourceKind",
      "upsertPostgresPlatformResource",
      "PostgresPlatformResourceKernelPersistence",
      "registeredModels.length"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkPersistenceFallbackBoundary rejects restoration of the legacy AIP Control settings table", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    `${postgresRoot}/domains/platform_persistence_postgres_aip_control.ts`,
    [
      "upsertPostgresAipControlSettings",
      "PostgresPlatformAipControlPersistence",
      "AIP_CONTROL_SETTINGS_RESOURCE_KIND",
      "registerPostgresPlatformResourceKind",
      "upsertPostgresPlatformResource",
      "PostgresPlatformResourceKernelPersistence",
      "registeredModels.length",
      "select * from platform_aip_control_settings"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must not restore the legacy dedicated settings table/);
});

test("checkPersistenceFallbackBoundary accepts Logic run and eval persistence on the execution kernel", () => {
  const errors = [];
  const domains = `${postgresRoot}/domains`;
  for (const [file, tokens] of [
    [`${domains}/platform_persistence_postgres_logic_drafts.ts`, [
      "platform_persistence_postgres_logic_draft_writes.js",
      "platform_persistence_postgres_logic_draft_repository.js",
      "platform_persistence_postgres_logic_monitoring_writes.js",
      "upsertPostgresLogicDrafts",
      "PostgresPlatformLogicDraftPersistence",
      "publishPostgresLogicFunctionVersion"
    ]],
    [`${domains}/platform_persistence_postgres_logic_draft_writes.ts`, [
      "upsertPostgresLogicDraft",
      "upsertPostgresLogicDrafts",
      "upsertPostgresLogicRun",
      "upsertPostgresLogicRuns",
      "upsertPostgresLogicEvalRun",
      "upsertPostgresLogicEvalRuns",
      "upsertPostgresLogicEvalComparison",
      "upsertPostgresLogicEvalComparisons",
      "platform_logic_drafts",
      "platform_logic_draft_summary",
      "readPostgresLogicDraftSummaryScopes",
      "refreshPostgresLogicDraftSummaries",
      "LOGIC_RUN_EXECUTION_KIND",
      "LOGIC_EVAL_RUN_EXECUTION_KIND",
      "logicRunExecutionId",
      "logicEvalRunExecutionId",
      "registerPostgresPlatformExecutionKind",
      "upsertPostgresPlatformExecution",
      "upsertPostgresPlatformExecutions",
      "platform_logic_eval_comparisons",
      "jsonb_to_recordset",
      "serializedPostgresJsonbBatches",
      "serializedPostgresJsonbValue",
      "logicOperationTenantGroups",
      "batch.json",
      "logicDraftTitleText",
      "\"zh-CN\"",
      "pass_rate_delta"
    ]],
    [`${domains}/platform_persistence_postgres_logic_draft_repository.ts`, [
      "PostgresPlatformLogicDraftPersistence",
      "PostgresPlatformExecutionKernelPersistence",
      "platform_execution_records",
      "kind_id = $4",
      "kind_id = any($4::text[])",
      "logicHistoryDigestEntry",
      "summarizePostgresLogicRunHistory",
      "queryPostgresTenant"
    ]],
    [`${domains}/platform_persistence_postgres_logic_history_summary.ts`, [
      "POSTGRES_LOGIC_HISTORY_SUMMARY_PAGE_SIZE",
      "begin transaction isolation level repeatable read read only",
      "(kind_id, execution_id) >",
      "order by kind_id, execution_id",
      "metadata ->> 'logicHistoryRecordId'",
      "metadata ->> 'logicHistoryDigestEntry'",
      "createPlatformDatasetKernelLogicRunHistoryDigestAccumulator"
    ]],
    [`${domains}/platform_persistence_postgres_logic_monitoring_writes.ts`, [
      "publishPostgresLogicFunctionVersion",
      "upsertPostgresLogicFunctionVersionConfiguration",
      "upsertPostgresLogicFunctionMonitor",
      "upsertPostgresLogicFunctionMonitoringAlert",
      "upsertPostgresLogicFunctionAlertSubscription",
      "upsertPostgresLogicFunctionAlertNotification",
      "platform_logic_function_versions",
      "platform_logic_function_monitors"
    ]]
  ]) {
    checkPersistenceFallbackBoundary(file, tokens.join("\n"), errors);
  }

  assert.deepEqual(errors, []);
});

test("checkPersistenceFallbackBoundary rejects legacy Logic run and eval history tables", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    `${postgresRoot}/domains/platform_persistence_postgres_logic_draft_writes.ts`,
    [
      "platform_logic_run_refs",
      "platform_logic_runs",
      "platform_logic_eval_run_refs",
      "platform_logic_eval_runs"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must not restore legacy dedicated history storage/);
});

test("checkPersistenceFallbackBoundary accepts Simulation runs on the execution kernel cursor projection", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/platform/simulation/postgres_simulation_store.ts",
    [
      "platform_simulation_run_cursors",
      "platform_execution_records",
      "SIMULATION_RUN_EXECUTION_KIND",
      "simulationRunExecutionId",
      "registerPostgresSimulationRunKind",
      "upsertPostgresSimulationRunExecution",
      "for update"
    ].join("\n"),
    errors
  );
  checkPersistenceFallbackBoundary(
    "apps/api/src/platform/simulation/postgres_simulation_executions.ts",
    [
      "SIMULATION_RUN_EXECUTION_KIND",
      "platform.simulation.run",
      "simulation/run/",
      "registerPostgresPlatformExecutionKind",
      "upsertPostgresPlatformExecution",
      "attempt: 1",
      "owner: \"simulation\"",
      "projection: \"platform_simulation_run_cursors\""
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkPersistenceFallbackBoundary rejects the legacy Simulation run table", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/platform/simulation/postgres_simulation_store.ts",
    "platform_simulation_runs",
    errors
  );

  assert.match(errors.join("\n"), /must not restore the legacy dedicated run table/);
});

test("checkPersistenceFallbackBoundary accepts Workshop experience persistence on the resource kernel", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    `${postgresRoot}/domains/platform_persistence_postgres_experience.ts`,
    [
      "upsertPostgresMarketplaceInstallation",
      "upsertPostgresMarketplaceInstallations",
      "upsertPostgresControlPanelApproval",
      "upsertPostgresWorkshopDraft",
      "upsertPostgresWorkshopDrafts",
      "upsertPostgresWorkshopPublishedApp",
      "upsertPostgresWorkshopPublishedApps",
      "PostgresPlatformExperiencePersistence",
      "platform_marketplace_installations",
      "platform_control_panel_approvals",
      "WORKSHOP_DRAFT_RESOURCE_KIND",
      "WORKSHOP_PUBLISHED_APP_RESOURCE_KIND",
      "WORKSHOP_PUBLISHED_FROM_RELATION_KIND",
      "PostgresPlatformResourceKernelPersistence",
      "registerPostgresPlatformResourceKind",
      "upsertPostgresPlatformResource",
      "upsertPostgresPlatformResources",
      "upsertPostgresPlatformResourceRelations",
      "workshopDraftOperationGroups",
      "workshopPublishedAppOperationGroups",
      "workshopPublishedFromRelationInput",
      "jsonb_to_recordset",
      "serializedPostgresJsonbBatches",
      "experienceOperationTenantGroups",
      "batch.json",
      "resourceId ?? \"\"",
      "draftVersion",
      "installed_by",
      "PlatformPersistenceConflictError"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkPersistenceFallbackBoundary rejects legacy Workshop experience tables", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    `${postgresRoot}/domains/platform_persistence_postgres_experience.ts`,
    [
      "platform_workshop_drafts",
      "platform_workshop_published_apps",
      "draft_version"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must use the resource kernel instead of restoring legacy storage/);
});

test("checkPersistenceFallbackBoundary accepts Foundry Config persistence on the resource kernel", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    `${postgresRoot}/domains/platform_persistence_postgres_foundry_config.ts`,
    [
      "upsertPostgresFoundryConfigDraft",
      "upsertPostgresFoundryConfigPublishedDraft",
      "setPostgresFoundryConfigWorkspace",
      "PostgresFoundryConfigPersistence",
      "FOUNDRY_CONFIG_DRAFT_RESOURCE_KIND",
      "FOUNDRY_CONFIG_PUBLISHED_DRAFT_RESOURCE_KIND",
      "FOUNDRY_CONFIG_WORKSPACE_RESOURCE_KIND",
      "FOUNDRY_CONFIG_PUBLISHED_FROM_RELATION_KIND",
      "FOUNDRY_CONFIG_LATEST_PUBLISHED_RELATION_KIND",
      "foundryConfigDraftResourceId",
      "foundryConfigPublishedDraftResourceId",
      "PostgresPlatformResourceKernelPersistence",
      "registerPostgresPlatformResourceKind",
      "upsertPostgresPlatformResource",
      "upsertPostgresPlatformResourceRelation",
      "platform_resources",
      "platform_resource_relations",
      "appendPostgresFoundryConfigAudit",
      "upsertPostgresFoundryConfigOverlayApproval",
      "appendPostgresFoundryConfigTransaction",
      "foundryConfigTransactionId",
      "PlatformPersistenceConflictError",
      "platform_foundry_config_audit_events",
      "platform_foundry_config_overlay_approvals",
      "area: \"foundry-config\"",
      "stream: \"foundry-config\""
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkPersistenceFallbackBoundary rejects legacy Foundry Config storage", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    `${postgresRoot}/domains/platform_persistence_postgres_foundry_config.ts`,
    [
      "platform_foundry_config_drafts",
      "platform_foundry_config_published_drafts",
      "platform_foundry_config_workspace"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Foundry Config persistence must use the resource kernel instead of restoring legacy storage/);
});

test("checkPersistenceFallbackBoundary rejects Object Index search without an active-view candidate semi-join", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    `${postgresRoot}/domains/platform_persistence_postgres_object_index.ts`,
    [
      "decodePlatformObjectIndexCursor",
      "encodePlatformObjectIndexCursor",
      "decodePlatformObjectSetMemberCursor",
      "encodePlatformObjectSetMemberCursor",
      "updated_at <",
      "object_id <",
      "nextObjectIdCursor",
      "nextObjectSetMemberCursor",
      "const searchWhere = [\"organization_id = $1\"];",
      "where.push(predicate);",
      "addProjectScopeFilter(where, params, options);"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /text-search must apply scoped filters in the active-view candidate semi-join/);
});

test("checkPersistenceFallbackBoundary rejects direct Object Index text predicates behind runtime RLS", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    `${postgresRoot}/domains/platform_persistence_postgres_object_index.ts`,
    "postgresObjectSearchPredicate",
    errors
  );

  assert.match(errors.join("\n"), /must use tenant-safe candidate functions/);
});

test("checkPersistenceFallbackBoundary requires fixed Object Search set-function compilation", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    `${postgresRoot}/platform_object_search_sql.ts`,
    "postgresObjectSearchPredicate",
    errors
  );

  assert.match(errors.join("\n"), /fixed tenant-safe candidate set functions and boolean set algebra/);
});

test("checkPersistenceFallbackBoundary rejects ranked project-resource per-project searches", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    `${postgresRoot}/domains/platform_persistence_postgres_project_resources.ts`,
    [
      "upsertPostgresProject",
      "upsertPostgresProjects",
      "upsertPostgresProjectResource",
      "upsertPostgresProjectResources",
      "PostgresPlatformProjectResourcePersistence",
      "platform_projects",
      "platform_project_resource_read_model",
      "platform_project_resource_summary",
      "refreshPostgresProjectResourceSummaries",
      "search_text",
      "searchResources",
      "jsonb_to_recordset",
      "chunks(operations.map",
      "members jsonb",
      "file_names jsonb",
      "projectResourceSearchLateralSql",
      "cross join lateral",
      "requested_project(project_id)",
      "inferredLimitPerProject",
      "row_number() over (partition by project_id order by updated_at desc, resource_id desc)"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /project-resource batched per-project searches must use project-id lateral limits/);
});

test("checkPersistenceFallbackBoundary rejects wide project-resource projection search pages", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    `${postgresRoot}/domains/platform_persistence_postgres_project_resources.ts`,
    [
      "async function searchResources(namespace, filters) {",
      "  const limitPerProject = filters.limitPerProject === undefined ? undefined : boundedLimit(filters.limitPerProject, 500, 500);",
      "  const limit = boundedLimit(filters.limit ?? defaultLimit, defaultLimit, limitPerProject ? 250000 : 500);",
      "  return query(limit);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /project-resource projection search must keep bounded single-page limits/);
  assert.match(errors.join("\n"), /project-resource projection search must not expose 250000-row pages/);
});

test("checkPersistenceFallbackBoundary rejects source fallback for empty Object Index results", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/platform/objects/platform_object_service.ts",
    [
      "const indexed = await index.queryIndexedObjects(scopedRequest, access);",
      "if (indexed && indexed.total > 0) return indexed;",
      "return queryPlatformObjectRecords(await index.records(access), scopedRequest);"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Object Index empty results are authoritative/);
});

test("checkPersistenceFallbackBoundary rejects offset-only generic record scans", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/platform_persistence_helpers.ts",
    [
      "export async function listAllPersistenceRecords",
      "let offset = query.offset ?? 0",
      "limit: boundedPageSize",
      "offset",
      "offset += page.length"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must ignore legacy offset/);
});

test("checkPersistenceFallbackBoundary rejects PostgreSQL generic record offset pagination", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    `${postgresRoot}/platform_persistence_postgres_core_store.ts`,
    [
      "getPostgresRecord",
      "getPostgresValue",
      "listPostgresRecords",
      "listPostgresValues",
      "payloadTextFilterExpression",
      "decodePersistenceRecordCursor",
      "decodePersistenceValueCursor",
      "record_id <",
      "key <",
      "update platform_records",
      "payload->>'status'",
      "on conflict (organization_id, space_id, namespace, area, record_type, record_id)",
      "on conflict (organization_id, space_id, namespace, area, key)",
      "limit $6 offset $7"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /cursor-only keyset pagination/);
});

test("checkPersistenceFallbackBoundary rejects missing project-resource compaction materialization wiring", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/routes/persistence_materialization_routes.ts",
    [
      "handlePersistenceRoutes",
      "/api/runtime/persistence/materializations/worker/run",
      "project_resource_compaction"
    ].join("\n"),
    errors
  );
  checkPersistenceFallbackBoundary(
    "apps/api/src/http/platform_core_route_contributions.ts",
    [
      "createPlatformMaterializationWorkerService",
      "object_index_compaction"
    ].join("\n"),
    errors
  );
  checkPersistenceFallbackBoundary(
    "apps/api/src/presets/core/platform_core_runtime_materialization.ts",
    [
      "createPlatformCoreMaterializationWorkerService",
      "object_index_compaction"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /project resource file compaction must stay queued/);
  assert.match(errors.join("\n"), /must register project resource file compaction handler/);
});

test("checkPersistenceFallbackBoundary rejects governed Dataset Kernel row-event reads without a bounded cursor contract", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/platform_dataset_kernel_read_plan_row_events.ts",
    [
      "const records = await listPlatformDatasetKernelPrimitiveRecords(",
      "  { listRecords: persistence.listRecords.bind(persistence) },",
      "  \"row_event\",",
      "  {",
      "    ...query,",
      "    datasetId: dataset.datasetId,",
      "    provider: result.read.provider,",
      "    transactionId,",
      "    limit: query.limit ?? 500",
      "  }",
      ");"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /governed Dataset Kernel row-event reads must expose a hard-bounded cursor page/);
});

test("checkPersistenceFallbackBoundary rejects delegated Dataset Kernel row-event scans without a total ceiling", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/platform_dataset_kernel_read_plan_row_events.ts",
    [
      "const records = await listPlatformDatasetKernelPrimitiveRecordPages(",
      "  persistence,",
      "  \"row_event\",",
      "  query,",
      "  { pageSize: query.limit ?? 500 }",
      ");"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must not accumulate an unbounded transaction result/);
});

test("checkPersistenceFallbackBoundary rejects display-limited Dataset Kernel repair inventory state", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/platform_dataset_kernel_repair_inventory.ts",
    [
      "export async function readPlatformDatasetKernelRepairDispatchReceiptInventory(persistence, query = {}) {",
      "  const receipts = (await persistence.listRecords<PlatformDatasetKernelRepairDispatchReceipt>({",
      "    namespace: query.namespace ?? \"foundry\",",
      "    area: \"dataset-kernel\",",
      "    recordType: PLATFORM_DATASET_KERNEL_REPAIR_DISPATCH_RECEIPT_RECORD_TYPE,",
      "    limit: query.limit ?? 20",
      "  })).map((record) => record.payload);",
      "  const reviewLifecycleRecords = (await persistence.listRecords<PlatformDatasetKernelRepairReviewLifecycleRecord>({",
      "    namespace: query.namespace ?? \"foundry\",",
      "    area: \"dataset-kernel\",",
      "    recordType: PLATFORM_DATASET_KERNEL_REPAIR_REVIEW_LIFECYCLE_RECORD_TYPE,",
      "    limit: query.limit ?? 20",
      "  })).map((record) => record.payload);",
      "  const reviewExternalReferenceRecords = (await persistence.listRecords<PlatformDatasetKernelRepairReviewExternalReferenceRecord>({",
      "    namespace: query.namespace ?? \"foundry\",",
      "    area: \"dataset-kernel\",",
      "    recordType: PLATFORM_DATASET_KERNEL_REPAIR_REVIEW_EXTERNAL_REFERENCE_RECORD_TYPE,",
      "    limit: query.limit ?? 20",
      "  })).map((record) => record.payload);",
      "  return { receipts, reviewLifecycleRecords, reviewExternalReferenceRecords };",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Dataset Kernel repair inventory must scan all repair records/);
  assert.match(errors.join("\n"), /must not compute repair state from the caller display limit/);
});

test("checkPersistenceFallbackBoundary rejects display-limited Dataset Kernel publish inventory state", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/platform_dataset_kernel_governed_inventory_reader.ts",
    [
      "export async function readPlatformDatasetKernelGovernedProjectionPublishInventory(persistence, query = {}) {",
      "  const entries = await listPlatformDatasetKernelProjectionLedgerEntries(persistence, {",
      "    namespace: query.namespace,",
      "    limit: query.publishLimit ?? 20",
      "  });",
      "  const items = await Promise.all(entries.map(async (entry) => entry));",
      "  return platformDatasetKernelProjectionPublishInventoryFromItems(items);",
      "}"
    ].join("\n"),
    errors
  );
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/platform_dataset_kernel_publish_inventory_reader.ts",
    [
      "export async function readPlatformDatasetKernelProjectionPublishInventory(persistence, query = {}) {",
      "  const entries = await listPlatformDatasetKernelProjectionLedgerEntries(persistence, query);",
      "  const items = entries.map(platformDatasetKernelProjectionPublishInventoryItem);",
      "  return { itemCount: items.length, repairIntentCount: 0, items };",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /governed Dataset Kernel publish inventory must stream all ledger pages/);
  assert.match(errors.join("\n"), /must not materialize or concurrently validate the complete ledger/);
  assert.match(errors.join("\n"), /Dataset Kernel publish inventory must stream all ledger pages/);
});

test("checkPersistenceFallbackBoundary accepts hard-bounded governed Dataset Kernel row-event pages", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/platform_dataset_kernel_read_plan_row_events.ts",
    [
      "export const PLATFORM_DATASET_KERNEL_ROW_EVENT_PAGE_MAX = 500;",
      "nextCursor?: string;",
      "const limit = governedRowEventPageLimit(requestedLimit);",
      "const records = await listPlatformDatasetKernelPrimitiveRecordPages(",
      "  persistence,",
      '  "row_event",',
      "  { ...(cursor ? { cursor } : {}) },",
      "  { pageSize: limit, maxRecords: limit + 1 }",
      ");",
      "const hasMore = records.length > limit;",
      "const visibleRecords = hasMore ? records.slice(0, limit) : records;",
      "const nextCursor = encodePersistenceRecordCursor(visibleRecords[visibleRecords.length - 1]);"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkPersistenceFallbackBoundary accepts shared cursor-paged Dataset Kernel row-event reads", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/platform_dataset_kernel_read_plan_row_events.ts",
    [
      "export const PLATFORM_DATASET_KERNEL_ROW_EVENT_PAGE_MAX = 500;",
      "nextCursor?: string;",
      "const limit = governedRowEventPageLimit(requestedLimit);",
      "const records = await listPlatformDatasetKernelPrimitiveRecordPages(",
      "  persistence,",
      '  "row_event",',
      "  { ...(cursor ? { cursor } : {}) },",
      "  { pageSize: limit, maxRecords: limit + 1 }",
      ");",
      "const hasMore = records.length > limit;",
      "const visibleRecords = hasMore ? records.slice(0, limit) : records;",
      "const nextCursor = encodePersistenceRecordCursor(visibleRecords[visibleRecords.length - 1]);"
    ].join("\n"),
    errors
  );
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/platform_dataset_kernel_primitive_reader.ts",
    [
      "export async function listPlatformDatasetKernelPrimitiveRecordPages() {",
      "  maxRecords: number;",
      "  const seenCursors = new Set();",
      "  const page = await listPlatformDatasetKernelPrimitiveRecords({ ...(cursor ? { cursor } : {}) });",
      "  if (page.length < Math.min(pageSize, remaining)) break;",
      "  const nextCursor = encodePersistenceRecordCursor(page[page.length - 1]);",
      "  if (seenCursors.has(nextCursor) || nextCursor === cursor) throw new Error();",
      "}"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkPersistenceFallbackBoundary allows non-SQL batch offset variables", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    `${postgresRoot}/platform_persistence_postgres_core_store.ts`,
    [
      "upsertPostgresRecord getPostgresRecord listPostgresRecords setPostgresValue getPostgresValue listPostgresValues",
      "PlatformPersistenceConflictError platform_dataset_kernel_primitives platform.materialization.failure-review",
      "PostgreSQL generic key-value persistence has been removed payloadTextFilterExpression",
      "decodePersistenceRecordCursor primitive_id < update platform_dataset_kernel_primitives payload->>'status'",
      "on conflict (organization_id, space_id, namespace, primitive_type, primitive_id)",
      "platform_resource_versions",
      "serializedPostgresJsonbBatches(recordsByKey.values() serializedPostgresJsonbBatches(summary.values() batch.json",
      "for (let offset = 0; offset < records.length; offset += 5000) records.slice(offset, offset + 5000);"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkPersistenceFallbackBoundary rejects fixed-window project release execution history", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/platform/projects/platform_projects.ts",
    [
      "listResourceReleaseExecutions",
      "const transactions = await persistence.listTransactions({ stream, limit: 1000 });",
      "return transactions.filter((candidate) => candidate.subjectId === releaseId);"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /subject-scoped transaction keyset pages/);
});

test("checkPersistenceFallbackBoundary rejects Marketplace current-state row-event reconstruction", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/marketplace/core/marketplace_installation_repository.ts",
    [
      "async function listInstallationsInternal(storage, persistence, filters) {",
      "  const read = await listPlatformDatasetKernelGovernedRowEventsViaPlan(persistence, dataset, { limit: 500 });",
      "  return marketplaceInstallationsFromRowEvents(read.rowEvents);",
      "}",
      "function marketplaceInstallationFromRowEvent(event) { return event.payload.installation; }",
      "writeMarketplaceResourceInstallationTransaction"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /dedicated persistence and paged cursors/);
  assert.match(errors.join("\n"), /must not be rebuilt from Dataset Kernel row events/);
  assert.match(errors.join("\n"), /must not keep row-event reconstruction helpers/);
});

test("checkPersistenceFallbackBoundary rejects fixed-page Marketplace installation current-state reads", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/marketplace/core/marketplace_installation_repository.ts",
    [
      "requireMarketplaceExperiencePersistence",
      "MarketplaceInstallationCursor",
      "seenCursors.has(cursorKey)",
      "cursor = nextCursor",
      "marketplaceInstallationViewLockKey",
      "writeMarketplaceResourceInstallationTransaction",
      "async function listInstallationsInternal(storage, persistence, filters) {",
      "  return persistence.experience.listMarketplaceInstallations(namespace, 500, filters);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Marketplace installation current-state reads must use dedicated persistence and paged cursors/);
  assert.match(errors.join("\n"), /must not stop at fixed-size installation lists/);
});

test("checkPersistenceFallbackBoundary rejects whole-project Marketplace active-view rebuilds", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/marketplace/core/marketplace_installation_repository.ts",
    [
      "requireMarketplaceExperiencePersistence",
      "listMarketplaceInstallationsPage",
      "MarketplaceInstallationCursor",
      "seenCursors.has(cursorKey)",
      "cursor = nextCursor",
      "marketplaceInstallationViewLockKey",
      "writeMarketplaceResourceInstallationTransaction",
      "async function listMarketplaceInstallationProjectionView() {}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must not rebuild active views from whole-project arrays/);
});

test("checkPersistenceFallbackBoundary rejects Marketplace reconciliation polling without a no-op path", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/marketplace/core/marketplace_installation_reconciliation_scheduler.ts",
    [
      "const result = await this.marketplace.reconcileInstallation(",
      "this.state.pendingInstallations += 1"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must skip unchanged Dataset Kernel writes/);
  assert.match(errors.join("\n"), /reconcileInstallationIfChanged/);
});
