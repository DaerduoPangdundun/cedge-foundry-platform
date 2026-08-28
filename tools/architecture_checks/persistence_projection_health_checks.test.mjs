import assert from "node:assert/strict";
import test from "node:test";

import { checkPersistenceFallbackBoundary } from "./persistence_checks.mjs";

const postgresRoot = "apps/api/src/core/persistence/postgres";

test("checkPersistenceFallbackBoundary rejects unbounded projection health routes", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/routes/persistence.ts",
    [
      "/api/runtime/persistence/project-resources/compact",
      "projectResourceCompactionMaterializationJob",
      "project_resource_compaction",
      "project_resource",
      "projectId is required",
      "resourceId is required",
      "if (request.method === \"GET\" && url.pathname === \"/api/runtime/persistence/projections\") {",
      "  const health = await context.persistence.projectionHealth();",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /projection health route must pass bounded scope filters/);
});

test("checkPersistenceFallbackBoundary rejects unbounded PostgreSQL projection health key reads", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    `${postgresRoot}/platform_persistence_postgres_projection.ts`,
    [
      "export async function readPostgresPlatformPersistenceProjectionHealth(pool, status) {",
      "  return client.query(`with projection_keys as (",
      "    select organization_id, space_id, namespace, area, projection_id, stream",
      "    from platform_projection_checkpoints",
      "    union",
      "    select organization_id, space_id, namespace, area, projection_id, stream",
      "    from platform_projection_leases",
      "  ) select * from projection_keys`);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /PostgreSQL projection health must keep scoped, bounded projection key reads/);
});

test("checkPersistenceFallbackBoundary rejects unbounded Data Connection source mirror summary routes", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/routes/data_connection_source_mirror_routes.ts",
    [
      "function dataConnectionSourceMirrorHealthScopeFromUrl(url, scope) {",
      "  return { ...scope, ...dataConnectionSourceMirrorFiltersFromUrl(url) };",
      "}",
      "function dataConnectionSourceMirrorGovernanceScopeFromUrl(url, scope) {",
      "  return dataConnectionSourceMirrorHealthScopeFromUrl(url, scope);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /source mirror summary routes must reject unbounded health\/governance scans/);
});

test("checkPersistenceFallbackBoundary rejects unbounded PostgreSQL Data Connection source mirror summaries", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    `${postgresRoot}/domains/platform_persistence_postgres_data_connection_audit.ts`,
    [
      "async summarizeSourceMirrorHealth(namespace, filters = {}) {",
      "  const result = await queryPostgresTenant(this.pool, tenant, `select count(*)::int as total_mirrors from platform_data_connection_source_mirrors`, params);",
      "}",
      "async summarizeSourceMirrorGovernance(namespace, filters = {}) {",
      "  const result = await queryPostgresTenant(this.pool, tenant, `select count(*)::int as total_schema_snapshots from platform_data_connection_mirror_schema_snapshots`, params);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /source mirror PostgreSQL summaries must require bounded scope/);
});

test("checkPersistenceFallbackBoundary rejects unbounded Data Connection source mirror store fallback summaries", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/storage/source_mirror_store.ts",
    [
      "export async function dataConnectionSourceMirrorHealth(storage, persistence, filters) {",
      "  const mirrors = await listStoredDataConnectionSourceMirrors(storage, persistence, 500, filters);",
      "}",
      "export async function dataConnectionSourceMirrorGovernance(storage, persistence, filters) {",
      "  const snapshots = await listStoredDataConnectionMirrorSchemaSnapshots(storage, persistence, 500, filters);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /source mirror store summaries must require bounded scope/);
});

test("checkPersistenceFallbackBoundary rejects project-only PostgreSQL sync snapshot artifact lookups", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_data_connection_audit.ts",
    [
      "async listSyncSnapshotsPage(namespace, options = {}) {",
      "  await this.ready();",
      "  return this.listPayloads<DataConnectionSyncSnapshot>(",
      "    \"platform_data_connection_sync_snapshots\",",
      "    namespace,",
      "    \"finished_at desc, snapshot_id desc\",",
      "    boundedLimit(options.limit, 30, 500),",
      "    options",
      "  );",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /sync snapshot PostgreSQL artifact lookups must push snapshot, source, and sync filters into SQL/);
  assert.match(errors.join("\n"), /must not use the generic project-only listPayloads reader/);
});

test("checkPersistenceFallbackBoundary rejects unparameterized Data Connection Execution Kernel SQL", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_data_connection_audit.ts",
    [
      "function appendDataConnectionExecutionProjectFilters(where, params, filters) {",
      "  params.push(filters.projectId);",
      "  where.push(`project_id = ${params.length}`);",
      "}",
      "async function listOperationsPage() {",
      "  return query(`select body from platform_executions limit ${params.length}`, params);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Execution Kernel SQL must keep PostgreSQL dollar placeholders/);
});

test("checkPersistenceFallbackBoundary rejects fixed-page Data Connection source mirror aggregate reconstruction", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/storage/source_mirror_store.ts",
    [
      "async function dataConnectionSourceMirrorHealthSummaryForStore(storage, persistence, filters) {",
      "  const mirrors = await listStoredDataConnectionSourceMirrors(storage, persistence, 500, filters);",
      "  const checkpoints = await listStoredDataConnectionSourceMirrorCheckpoints(storage, persistence, 500, filters);",
      "  const reviews = await persistence.dataConnectionAudit.listMirrorSchemaReviews(namespace, 500, filters);",
      "}",
      "async function dataConnectionSourceMirrorGovernance(storage, persistence, filters) {",
      "  const snapshots = await listStoredDataConnectionMirrorSchemaSnapshots(storage, persistence, 500, filters);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /summaries must use fail-closed persistence aggregates/);
  assert.match(errors.join("\n"), /aggregate summaries must not reconstruct summaries from fixed record windows/);
});

test("checkPersistenceFallbackBoundary rejects Data Connection source mirror store list wrappers that bypass page persistence", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/storage/source_mirror_store.ts",
    [
      "export async function listStoredDataConnectionSourceMirrorCheckpoints(storage, persistence, limit, filters) {",
      "  const namespace = storage.namespace?.trim() || 'default';",
      "  return persistence.dataConnectionAudit.listSourceMirrorCheckpoints(namespace, limit, filters);",
      "}",
      "export async function listStoredDataConnectionMirrorSchemaSnapshots(storage, persistence, limit, filters) {",
      "  const namespace = storage.namespace?.trim() || 'default';",
      "  return persistence.dataConnectionAudit.listMirrorSchemaSnapshots(namespace, limit, filters);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /source mirror record reads must retain page and exact persistence contracts/);
  assert.match(errors.join("\n"), /checkpoint list wrappers must use page persistence/);
  assert.match(errors.join("\n"), /snapshot list wrappers must use page persistence/);
});

test("checkPersistenceFallbackBoundary rejects fixed-window source mirror checkpoint reads", () => {
  const persistenceErrors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/storage/data_connection_audit_persistence.ts",
    [
      "export interface DataConnectionAuditPersistence {",
      "  listSourceMirrorCheckpoints(namespace, limit, filters);",
      "}"
    ].join("\n"),
    persistenceErrors
  );
  assert.match(persistenceErrors.join("\n"), /must publish page and exact source mirror checkpoint reads/);
  assert.match(persistenceErrors.join("\n"), /must not publish a fixed-window source mirror checkpoint list contract/);

  const workerErrors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/sync/source_mirror_worker.ts",
    "const latest = (await sourceMirrorStore.listCheckpoints(1, filters))[0];",
    workerErrors
  );
  assert.match(workerErrors.join("\n"), /must not use fixed-window checkpoint lists for drains or exact reads/);

  const sqlStudioErrors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/platform/sql-studio/platform_sql_studio_mirror_tables.ts",
    "return audit.listSourceMirrorCheckpoints(namespace, 500, filters);",
    sqlStudioErrors
  );
  assert.match(sqlStudioErrors.join("\n"), /must consume every source mirror checkpoint page/);
  assert.match(sqlStudioErrors.join("\n"), /must not call the fixed-window source mirror checkpoint persistence method/);
});

test("checkPersistenceFallbackBoundary rejects fixed-window mirror schema review contracts", () => {
  const storeErrors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/storage/mirror_schema_review_store.ts",
    "listReviews(limit, filters) { return listDataConnectionAuditRecords({ limit, filters }); }",
    storeErrors
  );
  assert.match(storeErrors.join("\n"), /must expose page and aggregate-summary contracts/);
  assert.match(storeErrors.join("\n"), /must use dedicated persistence without generic audit fallback reads/);

  const persistenceErrors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/storage/data_connection_audit_persistence.ts",
    "listMirrorSchemaReviews(namespace, limit, filters);",
    persistenceErrors
  );
  assert.match(persistenceErrors.join("\n"), /must publish page and exact mirror schema review reads/);
  assert.match(persistenceErrors.join("\n"), /must not publish a fixed-window mirror schema review list contract/);

  const serviceErrors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/connectors/service.ts",
    "return mirrorSchemaReviewStore.listReviews(limit, filters);",
    serviceErrors
  );
  assert.match(serviceErrors.join("\n"), /must pair product pages with aggregate summaries/);
  assert.match(serviceErrors.join("\n"), /must not call the fixed-window review list/);

  const governanceErrors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/sync/mirror_projection.ts",
    "return audit.listMirrorSchemaReviews(namespace, 1, filters);",
    governanceErrors
  );
  assert.match(governanceErrors.join("\n"), /generation governance must query one approved schema review through dedicated page persistence/);
  assert.match(governanceErrors.join("\n"), /generation governance must not use the fixed-window schema review list/);
});

test("checkPersistenceFallbackBoundary rejects Data Connection source mirror services that expose bounded checkpoint and snapshot lists", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/connectors/service.ts",
    [
      "export function createDataConnectionService(sourceMirrorStore) {",
      "  return {",
      "    listSourceMirrorCheckpoints: async (limit, filters) => dataConnectionSourceMirrorCheckpointsResponse(await sourceMirrorStore.listCheckpoints(limit, filters)),",
      "    listMirrorSchemaSnapshots: async (limit, filters) => dataConnectionMirrorSchemaSnapshotsResponse(await sourceMirrorStore.listSchemaSnapshots(limit, filters))",
      "  };",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /source mirror services must expose cursor-paged mirror, checkpoint, and schema snapshot lists/);
  assert.match(errors.join("\n"), /checkpoint service must not call the bounded checkpoint list wrapper/);
  assert.match(errors.join("\n"), /schema snapshot service must not call the bounded snapshot list wrapper/);
});

test("checkPersistenceFallbackBoundary rejects global-window Data Connection sync artifact fallbacks", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/connectors/service.ts",
    [
      "export function createDataConnectionService(syncRunStore) {",
      "  return {",
      "    sourcePreview: async (sourceId, request, filters) => {",
      "      const scopedRegistry = await registry(filters);",
      "      const snapshots = await syncRunStore.listSnapshots(scopedRegistry, 50, filters);",
      "      return sourcePreviewFromSyncArtifacts(scopedRegistry, sourceId, snapshots, request);",
      "    },",
      "    syncPreview: async (syncId, request, filters) => {",
      "      const scopedRegistry = await registry(filters);",
      "      const snapshots = await syncRunStore.listSnapshots(scopedRegistry, 50, filters);",
      "      return syncPreviewFromSyncArtifacts(scopedRegistry, syncId, snapshots, request);",
      "    }",
      "  };",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /sync artifact fallbacks must push sourceId or syncId into persistence/);
});

test("checkPersistenceFallbackBoundary rejects a fixed first page for Data Connection sync preview", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/connectors/service.ts",
    [
      "export function createDataConnectionService(syncRunStore) {",
      "  return {",
      "    syncPreview: async (syncId, request, filters) => {",
      "      const snapshots = (await syncRunStore.listSnapshotsPage({ ...filters, syncId, limit: 50 })).snapshots;",
      "      return syncPreviewFromSyncArtifacts(registry, syncId, snapshots, request);",
      "    }",
      "  };",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /sync preview must consume cursor pages until a matching governed snapshot is found/);
});

test("checkPersistenceFallbackBoundary rejects persisted artifacts in current source preview", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/connectors/service.ts",
    [
      "export function createDataConnectionService(syncRunStore) {",
      "  return {",
      "    sourcePreview: async (id, request, filters) => {",
      "      const snapshots = (await syncRunStore.listSnapshotsPage({ ...filters, sourceId: id, limit: 50 })).snapshots;",
      "      return sourcePreviewFromSyncArtifacts(registry, id, snapshots, request);",
      "    },",
      "    syncPreview: async (syncId, request, filters) => {",
      "      const snapshots = (await syncRunStore.listSnapshotsPage({ ...filters, syncId, limit: 50 })).snapshots;",
      "      return syncPreviewFromSyncArtifacts(registry, syncId, snapshots, request);",
      "    }",
      "  };",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /current source schema and preview must not substitute persisted sync artifacts/);
});

test("checkPersistenceFallbackBoundary rejects Data Connection source mirror routes without checkpoint and snapshot cursors", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/routes/data_connection_source_mirror_routes.ts",
    [
      "function dataConnectionSourceMirrorCheckpointScopeFromUrl(url, scope) {",
      "  return { ...scope, ...dataConnectionSourceMirrorFiltersFromUrl(url) };",
      "}",
      "function dataConnectionMirrorSchemaSnapshotScopeFromUrl(url, scope) {",
      "  return { ...scope, ...dataConnectionSourceMirrorFiltersFromUrl(url) };",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /routes must parse cursor pairs/);
});

test("checkPersistenceFallbackBoundary rejects Data Connection checkpoint and snapshot responses without shared page cursors", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "packages/shared/src/data_connection_mirror.ts",
    [
      "export interface DataConnectionSourceMirrorCheckpointsResponse {",
      "  checkpoints: DataConnectionSourceMirrorCheckpointRecord[];",
      "}",
      "export interface DataConnectionMirrorSchemaSnapshotsResponse {",
      "  snapshots: DataConnectionMirrorSchemaSnapshotRecord[];",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /responses must publish shared page cursors/);
});

test("checkPersistenceFallbackBoundary rejects whole-scope Data Connection writeback active-view rebuilds", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/writeback/writeback_proposal_store.ts",
    [
      "async function writeBackProposalActiveViewProposals(audit, namespace, proposal) {",
      "  const scoped = await listAllWriteBackProposalScope(audit, namespace, proposalScope(proposal));",
      "  const proposals = new Map(scoped.map((record) => [record.proposalId, record]));",
      "  return platformDatasetKernelWriteProjectionFromDataConnectionWriteBackProposals({ activeViewProposals: Array.from(proposals.values()) });",
      "  return Array.from(proposals.values());",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must not rebuild whole-scope DatasetKernel active views/);
  assert.match(errors.join("\n"), /must commit its dedicated proposal and audit event directly/);
});

test("checkPersistenceFallbackBoundary rejects display-limited Data Connection writeback proposal queue state", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/connectors/service.ts",
    [
      "export function createDataConnectionServiceFromConnectors(writeBackProposalStore) {",
      "  return {",
      "    listWriteBackProposals: async (limit = 30, filters = {}) => {",
      "      const proposals = await writeBackProposalStore.list(limit, filters);",
      "      return {",
      "        proposals,",
      "        summary: summarizeWriteBackProposals(proposals),",
      "        auditTrail: writeBackProposalAuditTrail(proposals)",
      "      };",
      "    },",
      "    drainWriteBackProposals: async (request, filters = {}) => {",
      "      const limit = Math.max(1, Math.min(Number.isFinite(request.limit) ? Math.floor(request.limit ?? 10) : 10, 50));",
      "      const proposals = await writeBackProposalStore.list(limit * 2, filters);",
      "      const runnable = proposals.filter((proposal) => proposal.status === \"approved\").slice(0, limit);",
      "      return { runnable };",
      "    }",
      "  };",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /writeback proposal lists and drains must use database aggregates, direct bounded candidate queries, and a scoped drain lock/);
  assert.match(errors.join("\n"), /drain must not select runnable proposals from a fixed display window/);
  assert.match(errors.join("\n"), /list summary must not be computed from returned proposal samples/);
});

test("checkPersistenceFallbackBoundary rejects restored writeback history scans and application-side drain selection", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/writeback/writeback_proposal_store.ts",
    [
      "export function createDataConnectionWriteBackProposalStore() {",
      "  return { scan: (filters) => scanProposals(filters) };",
      "}",
      "async function* scanProposals() {}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must not expose a full-history proposal scan/);
  assert.match(errors.join("\n"), /must delegate bounded pages, summaries, and candidate selection to persistence/);
});

test("checkPersistenceFallbackBoundary rejects PostgreSQL writeback reads without aggregate and due-candidate SQL", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_data_connection_writeback_reads.ts",
    "export async function listCandidates() { return []; }",
    errors
  );

  assert.match(errors.join("\n"), /must aggregate queue state and select due candidates in bounded SQL/);
});

test("checkPersistenceFallbackBoundary rejects fixed-page ObjectSet policy registry reads", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/platform/objects/platform_object_index.ts",
    [
      "async listObjectSetPolicies() {",
      "  const savedObjectSets = await this.persistenceStore().listSavedObjectSets(objectPersistenceNamespace(this.storage), 500, this.tenantScope());",
      "  const policies = await this.persistenceStore().listObjectSetPolicies(objectPersistenceNamespace(this.storage), 500, this.tenantScope());",
      "  return objectSetPolicyRegistryResponse(savedObjectSetPolicyIds(savedObjectSets), policies);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /ObjectSet policy registry must drain cursor-paged saved ObjectSets and custom policies/);
  assert.match(errors.join("\n"), /fixed 500 saved-ObjectSet page/);
  assert.match(errors.join("\n"), /fixed 500 custom-policy page/);
});

test("checkPersistenceFallbackBoundary rejects fixed-page Foundry Config overlay approval resolution", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/platform/foundry-config/foundry_config_overlay_approvals.ts",
    [
      "async function resolveFoundryConfigOntologyOverlayImportApproval(appRoot, request, artifact, storage, persistence) {",
      "  const approval = approvalId",
      "    ? await getFoundryConfigOntologyOverlayApproval(appRoot, approvalId, storage, persistence)",
      "    : (await listFoundryConfigOntologyOverlayApprovals(appRoot, { limit: 100 }, storage, persistence))",
      "      .find((record) => record.status === \"approved\" && record.artifact.digest === artifact.digest);",
      "  return { approval, errors: [] };",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Foundry Config overlay approval resolution must drain cursor-paged approval history/);
  assert.match(errors.join("\n"), /fixed 100-approval page/);
});

test("checkPersistenceFallbackBoundary rejects fixed-page Application Workbench published record lists", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/platform/applications/platform_application_workbench.ts",
    [
      "export async function listApplicationWorkbenchRecords(appRoot, options, storage, persistence) {",
      "  const records = await requireApplicationWorkbenchStore(persistence).listWorkbenchApps(",
      "    workbenchNamespace(storage),",
      "    500,",
      "    { status: \"published\" }",
      "  );",
      "  return records.filter((record) => record.status === \"published\").slice(0, limit);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Application Workbench record listings must drain cursor-paged workbench apps/);
  assert.match(errors.join("\n"), /fixed 500-app page/);
});

test("checkPersistenceFallbackBoundary rejects fixed-page Platform Secret metadata lists", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/platform/secrets/platform_secret_store.ts",
    [
      "async function listPersistedPlatformSecretMetadata(options, storage, persistence) {",
      "  const secretPersistence = requirePlatformSecretPersistence(persistence);",
      "  return await secretPersistence.listSecrets(platformSecretNamespace(storage), 500, {",
      "    scope: options.scope,",
      "    purpose: options.purpose,",
      "    owner: options.owner",
      "  }).then((secrets) => secrets.filter((secret) => !isPlatformSecretRootKeyRef(secret.ref)));",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Platform Secret metadata listings must drain cursor-paged secret persistence/);
  assert.match(errors.join("\n"), /fixed 500-secret page/);
});

test("checkPersistenceFallbackBoundary rejects unscoped access to search-optimized tables", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    `${postgresRoot}/domains/platform_persistence_postgres_search_guard.ts`,
    [
      "select object_id, updated_at",
      "from platform_indexed_objects",
      "where search_text <> ''",
      "  and search_text like $1 escape '\\\\'"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /every search-optimized read\/update\/delete statement/);
});

test("checkPersistenceFallbackBoundary accepts explicitly tenant-scoped access to search-optimized tables", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    `${postgresRoot}/domains/platform_persistence_postgres_search_guard.ts`,
    [
      "select object_id, updated_at",
      "from platform_indexed_objects",
      "where organization_id = $1",
      "  and space_id = $2",
      "  and namespace = $3",
      "  and search_text <> ''",
      "  and search_text like $4 escape '\\\\'"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkPersistenceFallbackBoundary accepts tenant-scoped dynamic where builders", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    `${postgresRoot}/domains/platform_persistence_postgres_search_guard.ts`,
    [
      "const where = [",
      "  \"organization_id = $1\",",
      "  \"space_id = $2\",",
      "  \"namespace = $3\"",
      "];",
      "const result = await queryPostgresTenant(",
      "  pool,",
      "  tenant,",
      "  `select payload",
      "   from platform_project_resource_read_model",
      "   where ${where.join(\" and \")}",
      "   limit $4`,",
      "  params",
      ");"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("Dataset Kernel projection-head proof keeps event count independent from active-view rows", () => {
  const invalidErrors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/platform_dataset_kernel_read_planner.ts",
    [
      'export type PlatformDatasetKernelReadPlanProofMode = "full" | "projection_head";',
      'plan.proofMode === "projection_head";',
      "persistence.datasetKernelProjectionHeads?.getLatest",
      'head.projectionStatus !== "ready"',
      "activeView.transactionId !== head.datasetTransactionId",
      "activeView.rowCount !== head.rowEventCount",
      "projectionHeadRead ?? await readPlatformDatasetKernelGovernedActiveViewPlan"
    ].join("\n"),
    invalidErrors
  );
  assert.match(invalidErrors.join("\n"), /must not equate emitted event count/);

  const validErrors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/platform_dataset_kernel_read_planner.ts",
    [
      'export type PlatformDatasetKernelReadPlanProofMode = "full" | "projection_head";',
      'plan.proofMode === "projection_head";',
      "persistence.datasetKernelProjectionHeads?.getLatest",
      'head.projectionStatus !== "ready"',
      "activeView.transactionId !== head.datasetTransactionId",
      "projectionHeadRead ?? await readPlatformDatasetKernelGovernedActiveViewPlan"
    ].join("\n"),
    validErrors
  );
  assert.deepEqual(validErrors, []);
});

test("Dataset Kernel projections do not duplicate dedicated search documents", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "packages/shared/src/platform_dataset_kernel_metadata.ts",
    [
      "objectIndexTypeSummaryRowEvents",
      "Object.entries(snapshot.objectTypes)",
      "object-index-object-type-row",
      "const rowEvents = documents.map((document) => document);"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must not duplicate every search document/);
});

test("Dataset Kernel projections do not duplicate dedicated Asset Graph rows", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "packages/shared/src/platform_dataset_kernel_asset_graph.ts",
    [
      "const rowEvents = [",
      "...graph.nodes.map((node) => assetGraphNodeRowEvent(node)),",
      "...graph.edges.map((edge) => assetGraphEdgeRowEvent(edge))",
      "]"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must not duplicate every dedicated node or edge/);
});
