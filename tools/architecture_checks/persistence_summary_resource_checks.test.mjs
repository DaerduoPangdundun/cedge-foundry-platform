import assert from "node:assert/strict";
import test from "node:test";

import { checkPersistenceFallbackBoundary } from "./persistence_checks.mjs";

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

test("checkPersistenceFallbackBoundary rejects exact project-resource file metadata counts", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    `${postgresRoot}/domains/platform_persistence_postgres_project_file_reads.ts`,
    [
      "replacePostgresProjectResourceFiles",
      "appendPostgresProjectResourceFiles",
      "compactPostgresProjectResourceFiles",
      "deletePostgresProjectResourceFiles",
      "listBranches",
      "listTransactions",
      "PostgresPlatformProjectResourceFilePersistence",
      "platform_project_resource_files",
      "platform_project_resource_file_branches",
      "platform_project_resource_file_transaction_refs",
      "platform_project_resource_file_manifests",
      "listFilesAtBranch",
      "listFilesAtTransaction",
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
      "transaction_committed_at",
      "selected_transaction",
      "project-resource-files.compact",
      "transaction_id <> $6",
      "jsonb_to_recordset",
      "content_base64",
      "decode(rows.content_base64, 'base64')",
      "totalMode: \"lower_bound\"",
      "1000))",
      "select count(*)::integer as total",
      "from platform_project_resource_files"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must not run exact count\(\*\) scans/);
});

test("checkPersistenceFallbackBoundary rejects generic record summary scans", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    `${postgresRoot}/platform_persistence_postgres_summary.ts`,
    summaryBoundarySource(
      "select namespace, area, record_type, count(*)::int as records from platform_records group by namespace, area, record_type"
    ),
    errors
  );

  assert.match(errors.join("\n"), /must read generic record counts from platform_record_summary/);
});

test("checkPersistenceFallbackBoundary rejects generic event summary scans", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    `${postgresRoot}/platform_persistence_postgres_summary.ts`,
    summaryBoundarySource(
      "select namespace, area, event_type, count(*)::int as events from platform_events group by namespace, area, event_type"
    ),
    errors
  );

  assert.match(errors.join("\n"), /must read event counts from platform_event_summary/);
});

test("checkPersistenceFallbackBoundary rejects project-resource active-view summary scans", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    `${postgresRoot}/platform_persistence_postgres_summary.ts`,
    [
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
      "select namespace, count(*)::int as files from platform_project_resource_files group by namespace"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must read project-resource file counts from platform_project_resource_file_summary/);
});

test("checkPersistenceFallbackBoundary rejects project-resource summary scans", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    `${postgresRoot}/platform_persistence_postgres_summary.ts`,
    [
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
      "select namespace, project_id, resource_type, status, count(*)::int as resources from platform_project_resource_search_projection group by namespace, project_id, resource_type, status"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must read project-resource counts from platform_project_resource_summary/);
});

test("checkPersistenceFallbackBoundary rejects asset graph summary scans", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    `${postgresRoot}/platform_persistence_postgres_summary.ts`,
    [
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
      "select latest.namespace from platform_asset_graph_latest latest",
      "select count(*)::int from platform_asset_graph_snapshots snapshots",
      "select count(*)::int from platform_asset_nodes nodes",
      "select count(*)::int from platform_asset_edges edges"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must read asset graph counts from platform_asset_graph_summary/);
});

test("checkPersistenceFallbackBoundary rejects logic draft summary scans", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    `${postgresRoot}/platform_persistence_postgres_summary.ts`,
    [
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
      "select namespace, coalesce(project_id, '') as project_id, status, count(*)::int as drafts from platform_logic_drafts group by namespace, coalesce(project_id, ''), status"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must read logic draft counts from platform_logic_draft_summary/);
});

test("checkPersistenceFallbackBoundary rejects Resource Management summary rebuilds without batched projection search", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/platform/resource-management/resource_management_summary.ts",
    [
      "function resourceManagementSummaryForAccess(summary, access) { return summary; }",
      "function summaryProjectVisibleToAccess(project, access) { return true; }",
      "const projectsById = new Map();",
      "summarizeInventory(projects, rows);",
      "summarizeResourceTypes(rows);",
      "async function listResourceRows(projects, projectRecords, access) {",
      "  return Promise.all(projectRecords.map(async (project) => {",
      "    const current = await projects.listResources(project.projectId, { limit: 500, status: null, ...access });",
      "    const archived = await projects.listResources(project.projectId, { limit: 500, status: 'archived', ...access });",
      "    return [...current.resources, ...archived.resources];",
      "  }));",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Resource Management summary rebuilds must use batched project-resource projection search as the authoritative source/);
});

test("checkPersistenceFallbackBoundary rejects cross-tenant Resource Management memory reads", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/platform/resource-management/platform_resource_management.ts",
    [
      "if (!persistence) return Array.from(memoryUsage.values());",
      "if (!persistence) return Array.from(memoryUsageCost.values());",
      "if (!persistence) return Array.from(memoryBudgets.values());",
      "if (!persistence) return Array.from(memoryAnomalyDetectors.values());",
      "if (!persistence) return Array.from(memoryQueues.values());"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Resource Management in-memory reads must stay tenant-scoped/);
  assert.match(errors.join("\n"), /must not aggregate records across tenant maps/);
});

test("checkPersistenceFallbackBoundary rejects Resource Management single-page project inventory", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/platform/resource-management/resource_management_summary.ts",
    [
      "function resourceManagementSummaryForAccess(summary, access) { return summary; }",
      "function summaryProjectVisibleToAccess(project, access) { return true; }",
      "const projectsById = new Map();",
      "summarizeInventory(projects, rows);",
      "summarizeResourceTypes(rows);",
      "const RESOURCE_MANAGEMENT_SUMMARY_PROJECT_PAGE_LIMIT = 500;",
      "const RESOURCE_MANAGEMENT_SUMMARY_MAX_RESOURCE_ROWS = 50000;",
      "const RESOURCE_MANAGEMENT_SUMMARY_RESOURCE_LIMIT_PER_PROJECT = 500;",
      "async function listResourceManagementProjects(projects, access) {",
      "  const nextCursor = 'missing';",
      "  const seenCursors = new Set();",
      "  if (seenCursors.has(nextCursor)) return [];",
      "  const projectResult = await options.projects.listProjects({ limit: 500, status: null, ...access });",
      "  return projectResult.projects;",
      "}",
      "async function listResourceRowsFromSearchProjection(projects, projectRecords, access) {",
      "  const projectIds = projectRecords.map((project) => project.projectId);",
      "  return projects.searchResources({",
      "    limit: Math.min(RESOURCE_MANAGEMENT_SUMMARY_MAX_RESOURCE_ROWS, projectIds.length * RESOURCE_MANAGEMENT_SUMMARY_RESOURCE_LIMIT_PER_PROJECT),",
      "    limitPerProject: RESOURCE_MANAGEMENT_SUMMARY_RESOURCE_LIMIT_PER_PROJECT,",
      "    projectIds",
      "  });",
      "}",
      "async function listResourceRows(projects, projectRecords, access) {",
      "  if (!projects.searchResources) throw new Error('project resource projection search is required for Resource Management summary');",
      "  return listResourceRowsFromSearchProjection(projects, projectRecords, access);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Resource Management summary rebuilds must page project inventory through project cursors/);
});

test("checkPersistenceFallbackBoundary rejects Resource Management projection failures that fan out to listResources", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/platform/resource-management/resource_management_summary.ts",
    [
      "function resourceManagementSummaryForAccess(summary, access) { return summary; }",
      "function summaryProjectVisibleToAccess(project, access) { return true; }",
      "const projectsById = new Map();",
      "summarizeInventory(projects, rows);",
      "summarizeResourceTypes(rows);",
      "const missingProjectionError = 'project resource projection search is required for Resource Management summary';",
      "async function listResourceRowsFromSearchProjection(projects, projectRecords, access) {",
      "  return projects.searchResources({ limitPerProject: 500, projectIds });",
      "}",
      "async function listResourceRows(projects, projectRecords, access) {",
      "  const rows = await listResourceRowsFromSearchProjection(projects, projectRecords, access).catch(() => null);",
      "  if (rows) return rows;",
      "  return Promise.all(projectRecords.map((project) => projects.listResources(project.projectId, { limit: 500, status: null, ...access })));",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Resource Management projection search errors must not fall back to per-project listResources fanout/);
  assert.match(errors.join("\n"), /Resource Management summary rebuilds must not fan out through per-project listResources/);
});

test("checkPersistenceFallbackBoundary rejects wide Resource Management summary projection pages", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/platform/resource-management/resource_management_summary.ts",
    [
      "function resourceManagementSummaryForAccess(summary, access) { return summary; }",
      "function summaryProjectVisibleToAccess(project, access) { return true; }",
      "const projectsById = new Map();",
      "summarizeInventory(projects, rows);",
      "summarizeResourceTypes(rows);",
      "const missingProjectionError = 'project resource projection search is required for Resource Management summary';",
      "async function listResourceRowsFromSearchProjection(projects, projectRecords, access) {",
      "  const projectIds = projectRecords.map((project) => project.projectId);",
      "  const limit = Math.min(250000, projectIds.length * 500);",
      "  return projects.searchResources({ limit, limitPerProject: 500, projectIds });",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Resource Management summary rebuilds must use batched project-resource projection search as the authoritative source/);
  assert.match(errors.join("\n"), /Resource Management summary rebuilds must not request 250000-row project-resource pages/);
});

test("checkPersistenceFallbackBoundary rejects project resource list scans for Logic binding lookups", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/platform/logic/platform_logic.ts",
    [
      "async function assertLogicProjectResource(projects, projectId, resourceId) {",
      "const listed = await projects.listResources(projectId, { limit: 500, status: null });",
      "return listed.resources.find((resource) => resource.resourceId === resourceId);",
      "}"
    ].join("\n"),
    errors
  );

  checkPersistenceFallbackBoundary(
    "apps/api/src/routes/projects.ts",
    [
      "async function getProjectLogicResource(projects, projectId, resourceId, accessOptions) {",
      "const listed = await projects.listResources(projectId, { limit: 500, status: null, ...accessOptions });",
      "return listed.resources.find((resource) => resource.resourceId === resourceId);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Logic project resource binding must use exact project resource lookup/);
  assert.match(errors.join("\n"), /Project Logic resource binding routes must use exact project resource lookup/);
});

test("checkPersistenceFallbackBoundary rejects read-only Project Logic mutation lookup", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/routes/project_logic_routes.ts",
    [
      "if (!projects.getResource) throw new Error('project resource lookup service is unavailable');",
      "await projects.getResource(projectId, resourceId, accessOptions);",
      "if (routeErrorStatus(error) === 404) return null;"
    ].join("\n"),
    errors
  );
  assert.match(errors.join("\n"), /must use exact update authorization/);
});

test("checkPersistenceFallbackBoundary rejects fixed-page Project Logic draft reuse by resource id", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/routes/projects.ts",
    [
      "async function getProjectLogicDraftId(logic, projectId, resourceId, accessOptions) {",
      "  const drafts = await logic.listDrafts(500, {",
      "    projectId,",
      "    resourceId,",
      "    ...accessOptions",
      "  });",
      "  return drafts[0]?.draftId ?? null;",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Project Logic draft reuse must read draft ids from exact project resource metadata/);
  assert.match(errors.join("\n"), /must not scan a fixed Logic draft page by resource id/);
});

test("checkPersistenceFallbackBoundary rejects fixed-page Logic published draft runtime caches", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/platform/logic/platform_logic.ts",
    [
      "async function assertLogicProjectResource(projects, projectId, resourceId) {",
      "const resource = await projects.getResource(projectId, resourceId);",
      "return readLogicProjectResourceById(projects, projectId, resourceId);",
      "throw new LogicServiceError('logic project resource lookup is unavailable', 503);",
      "}",
      "async function ensurePublishedDraftCache() {",
      "const drafts = await listPersistedLogicDrafts(options.appRoot, 500, storage, options.persistence);",
      "return drafts;",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Logic published draft runtime cache must use the all-pages Logic draft helper/);
  assert.match(errors.join("\n"), /Logic published draft runtime cache must page through all persisted drafts/);
});

test("checkPersistenceFallbackBoundary rejects project resource list scans for app resource id validation", () => {
  const errors = [];
  const staleLookup = [
    "async function readResource(projects, projectId, resourceId) {",
    "const listed = await projects.listResources(projectId, { limit: 500, status: null });",
    "return listed.resources.find((resource) => resource.resourceId === resourceId);",
    "}"
  ].join("\n");

  for (const file of [
    "apps/api/src/platform/agents/platform_agent_service_scope.ts",
    "apps/api/src/workshop/workshop.ts",
    "apps/api/src/pipeline/core/workspace.ts",
    "apps/api/src/routes/route_project_access.ts",
    "apps/api/src/routes/data_connection.ts"
  ]) {
    checkPersistenceFallbackBoundary(file, staleLookup, errors);
  }

  assert.match(errors.join("\n"), /project-resource id validation must use exact project resource lookup/);
});

test("checkPersistenceFallbackBoundary rejects Global Search projection paths without visible project filters", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/presets/core/platform_core_runtime_system.ts",
    [
      "async function persistedSearchResults(persistence, storage, query, limit, kind, scope = {}) {",
      "if (!scope.unrestricted || !persistence?.globalSearch) return null;",
      "const result = await persistence.globalSearch.queryLatestDocuments(namespace, { query, kind, limit });",
      "return { diagnostics: ['global search projection served results'], results: [] };",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /scoped and restricted account search must reuse the latest Global Search projection/);
});

test("checkPersistenceFallbackBoundary rejects system search fallback without batched project-resource projection search", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/presets/core/platform_core_runtime_system.ts",
    [
      "async function projectResourceCandidates(projects, query, scope = {}) {",
      "  const response = await projects.listProjects({ limit: 50, status: 'active', ...scope });",
      "  const resourceGroups = await Promise.all(response.projects.map(async (project) => {",
      "    const resources = await projects.listResources(project.projectId, { limit: 200, ...scope });",
      "    return { project, resources: resources.resources };",
      "  }));",
      "  return resourceGroups.flatMap((group) => projectResourceSearchCandidates(group.project, group.resources));",
      "}",
      "async function persistedSearchResults() { visibleProjectIdsForProjection(); persistence.globalSearch.queryLatestDocuments(); return 'global search projection'; }"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /system search fallback and Global Search rebuild candidates must prefer batched project-resource projection search/);
  assert.match(errors.join("\n"), /system search fallback must page account project inventory through project cursors/);
});

test("checkPersistenceFallbackBoundary rejects system search projection errors that fan out to listResources", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/presets/core/platform_core_runtime_system.ts",
    [
      "projectResourceCandidates",
      "projects.searchResources",
      "limitPerProject: 200",
      "projectIds.length * 200",
      "try {",
      "  await projects.searchResources({ projectIds, limitPerProject: 200 });",
      "} catch {",
      "  const resourceGroups = await Promise.all(projectRecords.map((project) =>",
      "    projects.listResources(project.projectId, { limit: 200 })",
      "  ));",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /projection search errors must not fall back/);
});

test("checkPersistenceFallbackBoundary rejects system search fallback without required projection capability", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/presets/core/platform_core_runtime_system.ts",
    [
      "async function projectResourceCandidates(projects, query, scope) {",
      "  const response = await projects.listProjects({ limit: 50, status: 'active', ...scope });",
      "  const projectRecords = response.projects;",
      "  if (projects.searchResources) {",
      "    const projectIds = projectRecords.map((project) => project.projectId);",
      "    return projects.searchResources({ limit: Math.min(250000, projectIds.length * 200), limitPerProject: 200, projectIds });",
      "  }",
      "  return Promise.all(projectRecords.map((project) => projects.listResources(project.projectId, { limit: 200, ...scope })));",
      "}",
      "const persistedSearchResults = await persistence.globalSearch.queryLatestDocuments(namespace, { projectIds });",
      "const visibleProjectIdsForProjection = projectIds;",
      "\"global search projection\""
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /system search fallback and Global Search rebuild candidates must prefer batched project-resource projection search/);
  assert.match(errors.join("\n"), /system search fallback must not fan out through per-project listResources/);
  assert.match(errors.join("\n"), /system search fallback must page account project inventory through project cursors/);
  assert.match(errors.join("\n"), /system search fallback must not keep wide legacy project-resource projection limits/);
});

test("checkPersistenceFallbackBoundary rejects account project resource tools without batched projection search", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/presets/core/platform_core_runtime_project_resource_tools.ts",
    [
      "const resourceResults = await Promise.allSettled(projectRecords.map(async (project) => {",
      "  return projects.listResources(project.projectId, { limit: resourceLimit });",
      "}));"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /account-scoped project resource tools must prefer batched project-resource projection search/);
});

test("checkPersistenceFallbackBoundary rejects project resource tool projection errors that fan out to listResources", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/presets/core/platform_core_runtime_project_resource_tools.ts",
    [
      "projects.searchResources",
      "projectIds: projectRecords.map((project) => project.projectId)",
      "Project resource inventory failed",
      "try {",
      "  await projects.searchResources({ projectIds: projectRecords.map((project) => project.projectId) });",
      "} catch {",
      "  await Promise.all(projectRecords.map((project) =>",
      "    projects.listResources(project.projectId, { limit: resourceLimit })",
      "  ));",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /projection search errors must not fall back/);
});

test("checkPersistenceFallbackBoundary rejects project resource tool missing projection fanout", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/presets/core/platform_core_runtime_project_resource_tools.ts",
    [
      "projects.searchResources",
      "projectIds: projectRecords.map((project) => project.projectId)",
      "Project resource projection search unavailable",
      "if (accountScope) {",
      "  if (projects.searchResources) {",
      "    await projects.searchResources({ projectIds: projectRecords.map((project) => project.projectId) });",
      "  } else {",
      "    const resourceResults = await Promise.allSettled(projectRecords.map((project) =>",
      "      projects.listResources(project.projectId, { limit: resourceLimit })",
      "    ));",
      "  }",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /account-scoped project resource tools must not fan out through per-project listResources when project-resource projection search is unavailable/);
});

test("checkPersistenceFallbackBoundary accepts project resource tool project-scope fanout after account projection guard", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/presets/core/platform_core_runtime_project_resource_tools.ts",
    [
      "projects.searchResources",
      "projectIds: projectRecords.map((project) => project.projectId)",
      "Project resource projection search unavailable",
      "if (accountScope) {",
      "  if (projects.searchResources) {",
      "    await projects.searchResources({ projectIds: projectRecords.map((project) => project.projectId) });",
      "  } else {",
      "    notes.push(\"Project resource projection search unavailable\");",
      "  }",
      "  loadedResources = true;",
      "}",
      "if (!loadedResources) {",
      "  const resourceResults = await Promise.allSettled(projectRecords.map((project) =>",
      "    projects.listResources(project.projectId, { limit: resourceLimit })",
      "  ));",
      "}",
      "const RESOURCE_FILE_RESOLUTION_RESOURCE_PAGE_LIMIT = 100;",
      "const RESOURCE_FILE_RESOLUTION_FILE_PAGE_LIMIT = 50;",
      "async function resolveProjectResourceFileByFileId() {",
      "  const resourcePage = await projects.searchResources({",
      "    limit: RESOURCE_FILE_RESOLUTION_RESOURCE_PAGE_LIMIT,",
      "    ...(resourceCursor ? { cursor: resourceCursor } : {})",
      "  });",
      "  const nextResourceCursor = response.page.nextCursor;",
      "  await resolveFileFromResource();",
      "}",
      "async function resolveFileFromResource() {",
      "  const filePage = await projects.listResourceFiles(projectId, resource.resourceId, {",
      "    limit: RESOURCE_FILE_RESOLUTION_FILE_PAGE_LIMIT,",
      "    ...(fileCursor ? { cursor: fileCursor } : {})",
      "  });",
      "  const nextFileCursor = response.page.nextCursor;",
      "}"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkPersistenceFallbackBoundary rejects file-only project resource reads that stop at first pages", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/presets/core/platform_core_runtime_project_resource_tools.ts",
    [
      "projects.searchResources",
      "projectIds: projectRecords.map((project) => project.projectId)",
      "Project resource projection search unavailable",
      "async function resolveProjectResourceFileByFileId(projects, projectId, fileId) {",
      "  const response = await projects.searchResources({ projectId, limit: 100, status: \"active\" });",
      "  resources = response.resources;",
      "  for (const resource of resources) {",
      "    const response = await projects.listResourceFiles(projectId, resource.resourceId, { limit: 50 });",
      "    const file = response.files.find((candidate) => candidate.fileId === fileId);",
      "  }",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /file-only project resource reads must resolve files across resource and file cursor pages/);
  assert.match(errors.join("\n"), /file-only project resource reads must not resolve against only the first resource page/);
  assert.match(errors.join("\n"), /file-only project resource reads must not resolve against only the first file page/);
});

test("checkPersistenceFallbackBoundary rejects Pipeline discovery without batched data-pipeline projection search", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/presets/core/platform_core_runtime_catalog_tools.ts",
    [
      "async function visiblePipelineResources(projects, projectIds, access, resourceLimit) {",
      "  const results = await Promise.allSettled(projectIds.map(async (projectId) => {",
      "    const response = await projects.listResources(projectId, { limit: resourceLimit, status: null, ...access });",
      "    return response.resources.filter((resource) => resource.resourceType === 'data-pipeline');",
      "  }));",
      "  return results.flatMap((result) => result.status === 'fulfilled' ? result.value : []);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Pipeline discovery must prefer batched data-pipeline project-resource projection search/);
});

test("checkPersistenceFallbackBoundary rejects Pipeline projection errors that fan out to listResources", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/presets/core/platform_core_runtime_catalog_tools.ts",
    [
      "visiblePipelineResources",
      "projects.searchResources",
      "resourceType: \"data-pipeline\"",
      "projectIds,",
      "try {",
      "  await projects.searchResources({ projectIds, resourceType: \"data-pipeline\" });",
      "} catch {",
      "  await Promise.allSettled(projectIds.map((projectId) =>",
      "    projects.listResources(projectId, { limit: resourceLimit })",
      "  ));",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Pipeline projection search errors must not fall back/);
});

test("checkPersistenceFallbackBoundary rejects Pipeline discovery without projection capability that fans out to listResources", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/presets/core/platform_core_runtime_catalog_tools.ts",
    [
      "visiblePipelineResources",
      "projects.searchResources",
      "resourceType: \"data-pipeline\"",
      "projectIds,",
      "if (projects.searchResources) {",
      "  await projects.searchResources({ projectIds, resourceType: \"data-pipeline\" });",
      "} else {",
      "  await Promise.allSettled(projectIds.map((projectId) =>",
      "    projects.listResources(projectId, { limit: resourceLimit })",
      "  ));",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Pipeline discovery must not fan out through per-project listResources when project-resource projection search is unavailable/);
});

test("checkPersistenceFallbackBoundary rejects Agent awareness without batched project-resource projection search", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/platform/agents/platform_agent_awareness_provider.ts",
    [
      "const resourceGroups = await Promise.allSettled(projectIdsToLoad.map(async (visibleProjectId) => ({",
      "  projectId: visibleProjectId,",
      "  resources: (await options.projects?.listResources(visibleProjectId, { limit: 200 }))?.resources ?? []",
      "})));"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Agent awareness account context must prefer batched project-resource projection search/);
});

test("checkPersistenceFallbackBoundary rejects Agent awareness projection errors that fan out to listResources", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/platform/agents/platform_agent_awareness_provider.ts",
    [
      "options.projects.searchResources",
      "projectIds: projectIdsToLoad",
      "Project resource projection search unavailable",
      "try {",
      "  await options.projects.searchResources({ projectIds: projectIdsToLoad });",
      "} catch {",
      "  await Promise.allSettled(projectIdsToLoad.map((visibleProjectId) =>",
      "    options.projects?.listResources(visibleProjectId, { limit: 200 })",
      "  ));",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Agent awareness projection search errors must not fall back/);
});

test("checkPersistenceFallbackBoundary rejects Agent awareness missing projection fallback fanout", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/platform/agents/platform_agent_awareness_provider.ts",
    [
      "options.projects.searchResources",
      "projectIds: projectIdsToLoad",
      "Project resource projection search unavailable",
      "if (projectIdsToLoad.length && options.projects.searchResources) {",
      "  await options.projects.searchResources({ projectIds: projectIdsToLoad });",
      "} else if (projectIdsToLoad.length) {",
      "  const resourceGroups = await Promise.allSettled(projectIdsToLoad.map(async (visibleProjectId) => ({",
      "    projectId: visibleProjectId,",
      "    resources: (await options.projects?.listResources(visibleProjectId, { limit: 200, status: null }))?.resources ?? []",
      "  })));",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Agent awareness must not fan out through per-project listResources when project-resource projection search is unavailable/);
});

test("checkPersistenceFallbackBoundary rejects Code repository project-resource sync scans", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/code/providers/postgres_code.ts",
    [
      "async function findRepositoryResource(projectId, resourceId, repoId, actor) {",
      "  const listed = await this.projects.listResources(projectId, { limit: 500, status: null, actor, unrestricted: true });",
      "  return listed.resources.find((resource) => resource.metadata?.repoId === repoId) ?? null;",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Code repository project-resource sync must use exact\/projection resource lookups/);
  assert.match(errors.join("\n"), /Code repository project-resource sync must not scan project resource lists/);
});

test("checkPersistenceFallbackBoundary rejects split Code and project-resource commits with compensation", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/code/providers/postgres_code.ts",
    [
      "this.projects.getResource(projectId, resourceId, access)",
      "this.projects.searchResources",
      "resourceType: CODE_RESOURCE_TYPE",
      "isProjectResourceNotFound(error)",
      "const resource = await this.projects.createResource(projectId, request);",
      "await commitWithProjectResourceCompensation(() => commitPlatformDatasetKernelProjectionWriteBatch([]));",
      "await compensateProjectResourceSync(resource);",
      "await codeRepositoryCommitState(repo);"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must be prepared and committed in one persistence batch/);
  assert.match(errors.join("\n"), /must not use separate commits or compensation/);
});

test("checkPersistenceFallbackBoundary rejects fixed-width Code repository catalog reads", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/code/providers/postgres_code.ts",
    [
      "async function listRepositories(projectContext, options = {}) {",
      "  const records = await this.persistenceStore().listRepositories(this.namespace, 5000, {",
      "    projectId: projectContext?.projectId,",
      "    includeArchived: options.includeArchived",
      "  });",
      "  return records;",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Code repository provider must page repository lists/);
  assert.match(errors.join("\n"), /Code repository provider must not use fixed 5000 repository list reads/);
});

test("checkPersistenceFallbackBoundary rejects unbounded Code repository tree metadata reads", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/code/providers/postgres_code.ts",
    [
      "async function getTree(repoId, path) {",
      "  const files = await this.persistenceStore().listFileMetadata(this.namespace, repoId, {",
      "    pathPrefix: path,",
      "    includeDeleted: false,",
      "    limit: 100000",
      "  });",
      "  return this.directoryTreeItem(files, path, repoId, 8);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Code repository tree reads must stay bounded/);
  assert.match(errors.join("\n"), /Code repository tree reads must not request 100000 file metadata rows/);
});

test("checkPersistenceFallbackBoundary rejects Code repository SQL without keyset list pagination", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_code.ts",
    [
      "class PostgresPlatformCodePersistence {",
      "  async listRepositories(namespace, limit, filters = {}) {",
      "    values.push(boundedLimit(limit, 20, 5000));",
      "    return queryPostgresTenant(this.pool, tenant, `select payload from platform_code_repositories",
      "      where organization_id = $1 and space_id = $2 and namespace = $3",
      "      order by name asc, repo_id asc",
      "      limit $4`, values);",
      "  }",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /filters\.cursor/);
  assert.match(errors.join("\n"), /Code repository list reads must stay capped at 500 rows per keyset page/);
});

test("checkPersistenceFallbackBoundary rejects wide Code file metadata persistence pages", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_code.ts",
    [
      "class PostgresPlatformCodePersistence {",
      "  async listFileMetadata(namespace, repoId, options = {}) {",
      "    params.push(boundedLimit(options.limit ?? 10000, 1000, 100000));",
      "    return queryPostgresTenant(this.pool, tenant, `select repo_id, path from platform_code_files limit $5`, params);",
      "  }",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Code file metadata persistence reads must keep a bounded page cap/);
  assert.match(errors.join("\n"), /Code file metadata persistence reads must not expose 100000-row pages/);
});

test("checkPersistenceFallbackBoundary rejects Code repository filters without cursor contract", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/code/repositories/code_persistence.ts",
    [
      "export type PlatformCodePersistenceFilters = PlatformTenantScope & {",
      "  projectId?: string;",
      "  includeArchived?: boolean;",
      "};"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Code repository persistence filters must expose the name\/repoId keyset cursor/);
});

test("checkPersistenceFallbackBoundary rejects Foundry Code full payload scans for checks and changes", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/code/core/foundry_code.ts",
    [
      "export async function listFoundryCodeChecks(appRoot, repoId, storage, persistence) {",
      "  const analysis = analyzeFoundryCodeFiles(await listFoundryCodeFiles(appRoot, repoId, storage, persistence));",
      "  return [];",
      "}",
      "export async function getFoundryCodeChanges(appRoot, repoId, projectContext, storage, persistence) {",
      "  const files = (await listFoundryCodeFiles(appRoot, repoId, storage, persistence)).map((file) => file.path);",
      "  return { files };",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Foundry Code checks\/build\/changes must use bounded metadata-first repository reads/);
  assert.match(errors.join("\n"), /Foundry Code checks\/build\/changes must not enumerate full repository file payloads/);
});

test("checkPersistenceFallbackBoundary rejects Foundry Code build lists that filter after a fixed global page", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/code/core/foundry_code_storage.ts",
    [
      "export async function listBuildsFromPersistence(options, storage, persistence) {",
      "  const records = await metadata.code!.listBuilds(codePersistenceNamespace(storage), 500);",
      "  return records",
      "    .filter((build) => !options.repoId || build.repoId === options.repoId)",
      "    .slice(0, options.limit ?? 20);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Foundry Code build history must push repoId filters into persistence/);
  assert.match(errors.join("\n"), /Foundry Code build history must not fetch a fixed global build page/);
});

test("checkPersistenceFallbackBoundary rejects fixed-page Memory skill lists", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/memory/memory_skills.ts",
    [
      "export async function listMemorySkills(appRoot, storage, persistence) {",
      "  const skills = await requireDedicatedMemoryPersistence(persistence)",
      "    .listSkills(memoryPersistenceNamespace(storage), 500);",
      "  return skills.map((skill) => skill);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Memory skill listing must page through dedicated persistence/);
  assert.match(errors.join("\n"), /Memory skill listing must not stop at a fixed 500-skill persistence page/);
});

test("checkPersistenceFallbackBoundary rejects fixed-page Memory proposal lists", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/memory/memory_proposals.ts",
    [
      "export async function listMemoryProposalRecords(appRoot, limit, storage, persistence) {",
      "  return (await requireDedicatedMemoryPersistence(persistence)",
      "    .listProposals(memoryPersistenceNamespace(storage), Math.max(1, Math.min(500, limit))))",
      "    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))",
      "    .slice(0, limit);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Memory proposal listing must page through dedicated persistence/);
  assert.match(errors.join("\n"), /Memory proposal listing must not stop at a fixed 500-proposal persistence page/);
});

test("checkPersistenceFallbackBoundary rejects fixed-page Memory snapshot proposal counts", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/memory/memory.ts",
    [
      "export async function getMemorySnapshot(appRoot, storage, persistence) {",
      "  const proposals = await listMemoryProposals(appRoot, 500, storage, persistence);",
      "  return { proposals: { draft: proposals.filter((proposal) => proposal.status === 'draft').length } };",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Memory snapshots must count proposals by draining all proposal pages/);
  assert.match(errors.join("\n"), /Memory snapshots must not count proposals from a fixed 500-proposal page/);
});

test("checkPersistenceFallbackBoundary rejects fixed-page Memory search proposal scoring", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/memory/memory.ts",
    [
      "export async function searchMemory(appRoot, query, storage, persistence) {",
      "  const snapshot = await getMemorySnapshot(appRoot, storage, persistence);",
      "  const proposals = await listMemoryProposals(appRoot, 200, storage, persistence);",
      "  return { ok: true, query, results: proposals.map((proposal) => proposal.proposalId) };",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Memory snapshots must count proposals by draining all proposal pages/);
  assert.match(errors.join("\n"), /Memory search must not score proposals from a fixed 200-proposal page/);
});

test("checkPersistenceFallbackBoundary rejects fixed-page Long Turn Memory ingest inventory", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/memory/memory_core.ts",
    [
      "export async function findLongTurnIngestJobByIdempotencyKey(storage, persistence, scope, idempotencyKey) {",
      "  const memoryPersistence = requireDedicatedMemoryPersistence(persistence);",
      "  const jobs = await memoryPersistence.listLongTurnIngestJobs<LongTurnMemoryIngestJobState>(",
      "    memoryPersistenceNamespace(storage),",
      "    100,",
      "    memoryRecordTenant(scope)",
      "  );",
      "  return jobs.find((job) => job.idempotencyKey === idempotencyKey);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Long-turn memory ingest job inventory must drain cursor pages/);
  assert.match(errors.join("\n"), /idempotency lookup must not stop at a fixed 100-job page/);
});

test("checkPersistenceFallbackBoundary rejects fixed-window Long Turn Memory ingest drain paths", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/memory/memory_long_turn.ts",
    [
      "export async function runQueuedLongTurnMemoryIngestJobs(storage, persistence, accessScope, limit) {",
      "  await recoverExpiredLongTurnIngestJobLeases(storage, persistence, accessScope, boundedLimit * 2);",
      "}",
      "async function listQueuedLongTurnIngestJobsForScope(storage, persistence, accessScope, limit) {",
      "  return memoryPersistence.listLongTurnIngestJobs<LongTurnMemoryIngestJobState>(namespace, limit * 4, memoryRecordTenant(accessScope));",
      "}",
      "async function listQueuedLongTurnIngestJobsForWorker(storage, persistence, limit) {",
      "  return memoryPersistence.listLongTurnIngestJobQueuePointers<LongTurnMemoryIngestJobQueuePointer>(namespace, limit * 8);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Long-turn memory ingest list, metrics, recovery, and drain paths must read across all cursor pages/);
  assert.match(errors.join("\n"), /Long-turn memory ingest state must not be selected from fixed-width job or queue windows/);
});

test("checkPersistenceFallbackBoundary rejects Simulation list limits that stop above the store", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/platform/simulation/platform_simulation.ts",
    [
      "export function createPlatformSimulationService() {",
      "  return {",
      "    async listScenarios(limit, scope) {",
      "      const effectiveLimit = clampLimit(limit, limits);",
      "      const matched = (await store.listScenarios(scope))",
      "        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))",
      "        .slice(0, effectiveLimit);",
      "      return { scenarios: matched };",
      "    },",
      "    async listRuns(scenarioId, limit, scope) {",
      "      const effectiveLimit = clampLimit(limit, limits);",
      "      const matched = (await store.listRuns(scenarioId, scope))",
      "        .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))",
      "        .slice(0, effectiveLimit);",
      "      return { runs: matched };",
      "    }",
      "  };",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Simulation scenario\/run lists must push route limits into the SimulationStore boundary/);
  assert.match(errors.join("\n"), /Simulation scenario\/run lists must not fetch all records from the store before slicing/);
});

test("checkPersistenceFallbackBoundary rejects globally keyed Simulation memory state", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/platform/simulation/memory_simulation_store.ts",
    [
      "const scenarios = new Map<SimulationScenarioId, SimulationScenario>();",
      "const runs = new Map<SimulationRunId, SimulationRun>();",
      "const ledgers = new Map<SimulationRunId, SimulationRunLedger>();",
      "scenarios.set(scenario.scenarioId, clone(scenario));",
      "runs.set(run.runId, clone(run));",
      "ledgerForRun(commit.run.runId);"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Simulation memory state must key scenarios, runs, and ledgers by tenant/);
  assert.match(errors.join("\n"), /must not use globally colliding scenario or run ids/);
});

test("checkPersistenceFallbackBoundary rejects unscoped Simulation Worker memory stores", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/platform/simulation/memory_simulation_worker_store.ts",
    [
      "const jobs = new Map();",
      "const results = new Map();",
      "jobs.set(saved.jobId, saved);",
      "results.set(saved.resultId, saved);",
      "Array.from(jobs.values());",
      "Array.from(results.values());"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Simulation Worker memory stores must key and list state by tenant/);
  assert.match(errors.join("\n"), /must not key state by globally colliding ids/);
});

test("checkPersistenceFallbackBoundary rejects unscoped Simulation pending recovery retry state", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/platform/simulation/simulation_worker_pending_commit_retry_state.ts",
    [
      "const states = new Map();",
      "states.set(stored.resultId, stored);",
      "return [...states.values()];"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /retry state must be tenant scoped/);
  assert.match(errors.join("\n"), /must not use globally colliding result ids/);
});

test("checkPersistenceFallbackBoundary rejects a shadow-disabled Simulation recovery lifecycle gate", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/core/runtime/platform_runtime_scheduler_lifecycle.ts",
    [
      "const DEFAULT_SIMULATION_PENDING_RECOVERY_CONFIG = { enabled: false };",
      "if (simulationPendingRecoveryConfig.enabled) scheduler.start();"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /single enablement and shutdown authority/);
  assert.match(errors.join("\n"), /must not shadow.*second default-disabled config/);
});

test("checkPersistenceFallbackBoundary rejects a database-coupled standalone Simulation Worker", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/platform/simulation/http_simulation_worker_process_client.ts",
    "const database = new PostgresPlatformPersistenceService(platformDatabaseUrl);",
    errors
  );
  assert.match(errors.join("\n"), /must not depend on administrator credentials or Foundry database internals/);
  assert.match(errors.join("\n"), /must use the governed API and preflight an API-key machine identity/);
});

test("checkPersistenceFallbackBoundary rejects cloning the runtime service registry after closures capture it", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/presets/core/platform_core_runtime_services.ts",
    "return { ...services, persistence, projections };",
    errors
  );

  assert.match(errors.join("\n"), /preserve one service registry identity/);
});

test("checkPersistenceFallbackBoundary rejects globally keyed governed write caches", () => {
  const cleanErrors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/actions/proposals/write_proposal_service.ts",
    [
      "const tenantFilters = requiredActionWriteTenantScope(filters);",
      "const tenant = requiredActionWriteTenantScope(scope);",
      "actionWriteCacheKey(proposal.proposalId, proposal);",
      "actionWriteCacheKey(proposalId, tenantFilters);",
      "actionWriteCacheKey(outbox.outboxId, outbox);",
      "actionWriteCacheKey(outboxId, tenantFilters);",
      "claimOutboxForDrain(outboxRecords, options, limit, now, request.force === true, tenantFilters);",
      "getVisibleOutbox(outboxRecords, options, outboxId, filters);",
      "getPersistedOutbox(options, outboxId, tenantFilters);",
      "listPersistedOutboxForDrain(options, bounded, query);",
      "options.persistence.claimWriteExecutionOutbox;",
      "options.persistence.getWriteExecutionOutbox;",
      "options.persistence.listWriteExecutionOutboxForDrain;"
    ].join("\n"),
    cleanErrors
  );
  assert.deepEqual(cleanErrors, []);

  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/actions/proposals/write_proposal_service.ts",
    [
      "const records = new Map();",
      "const outboxRecords = new Map();",
      "const proposal = records.get(proposalId);",
      "const outbox = outboxRecords.get(outboxId);",
      "withCachedRecordRollback(records, proposal.proposalId, proposal, persist);"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /memory caches must be tenant keyed/);
  assert.match(errors.join("\n"), /must not use globally colliding proposal or outbox ids/);
});
