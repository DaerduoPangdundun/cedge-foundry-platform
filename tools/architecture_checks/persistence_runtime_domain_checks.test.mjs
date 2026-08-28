import assert from "node:assert/strict";
import test from "node:test";

import { checkPersistenceFallbackBoundary } from "./persistence_checks.mjs";

const postgresRoot = "apps/api/src/core/persistence/postgres";

test("checkPersistenceFallbackBoundary rejects governed write default-tenant inheritance", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/actions/proposals/write_proposal_service.ts",
    "const tenant = platformTenantScope(scope ?? {});",
    errors
  );

  assert.match(errors.join("\n"), /must fail closed instead of inheriting the platform default tenant/);
});

test("checkPersistenceFallbackBoundary rejects governed write outbox fixed-window retry and drain reads", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/actions/proposals/write_proposal_service.ts",
    [
      "async function drainExecutionOutbox(outboxRecords, options, request, filters) {",
      "  const limit = boundedLimit(request.limit ?? 20);",
      "  const now = new Date();",
      "  const visible = await listVisibleOutbox(outboxRecords, options, Math.max(limit, 50), filters);",
      "  const selected = visible.filter((outbox) => outboxEligibleForDrain(outbox, now, request.force === true)).slice(0, limit);",
      "}",
      "async function retryExecutionOutbox(outboxRecords, options, outboxId, request, filters) {",
      "  const visible = await listVisibleOutbox(outboxRecords, options, 200, filters);",
      "  const outbox = visible.find((record) => record.outboxId === outboxId);",
      "}",
      "async function listPersistedOutbox(options, limit, filters) {",
      "  return await options.persistence.listWriteExecutionOutbox(proposalNamespace(options), limit, filters);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /governed write outbox retry\/drain must use exact and eligible persistence reads/);
  assert.match(errors.join("\n"), /governed write outbox retry must not scan a fixed 200-record visible window/);
  assert.match(errors.join("\n"), /governed write outbox drain must not select eligible work from a fixed latest-record window/);
});

test("checkPersistenceFallbackBoundary rejects fixed-page Data Connection sync schedule audit lists", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/storage/audit_store.ts",
    [
      "export async function listPersistedDataConnectionAuditRecords({ recordType, dataConnectionAudit, namespace, bounded, filters }) {",
      "  if (recordType === 'sync-schedule') {",
      "    return await dataConnectionAudit.listSyncSchedules(namespace, bounded, filters);",
      "  }",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Data Connection audit listings with page APIs must page through dedicated persistence/);
  assert.match(errors.join("\n"), /sync schedule audit listing must not stop at a fixed bounded schedule page/);
});

test("checkPersistenceFallbackBoundary rejects fixed-page Data Connection sync run audit lists", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/storage/audit_store.ts",
    [
      "export async function listPersistedDataConnectionAuditRecords({ recordType, dataConnectionAudit, namespace, bounded, filters }) {",
      "  if (recordType === 'sync-run') {",
      "    return await dataConnectionAudit.listSyncRuns(namespace, bounded, filters);",
      "  }",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Data Connection audit listings with page APIs must page through dedicated persistence/);
  assert.match(errors.join("\n"), /sync run audit listing must not stop at a fixed bounded run page/);
});

test("checkPersistenceFallbackBoundary rejects fixed-page Data Connection sync snapshot audit lists", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/storage/audit_store.ts",
    [
      "export async function listPersistedDataConnectionAuditRecords({ recordType, dataConnectionAudit, namespace, bounded, filters }) {",
      "  if (recordType === 'sync-snapshot') {",
      "    return await dataConnectionAudit.listSyncSnapshots(namespace, bounded, filters);",
      "  }",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Data Connection audit listings with page APIs must page through dedicated persistence/);
  assert.match(errors.join("\n"), /sync snapshot audit listing must not stop at a fixed bounded snapshot page/);
});

test("checkPersistenceFallbackBoundary rejects fixed-page Data Connection source mirror audit lists", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/storage/audit_store.ts",
    [
      "export async function listPersistedDataConnectionAuditRecords({ recordType, dataConnectionAudit, namespace, bounded, filters }) {",
      "  if (recordType === 'source-mirror') {",
      "    return await dataConnectionAudit.listSourceMirrors(namespace, bounded, filters);",
      "  }",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Data Connection audit listings with page APIs must page through dedicated persistence/);
  assert.match(errors.join("\n"), /source mirror listing must not stop at a fixed bounded mirror page/);
});

test("checkPersistenceFallbackBoundary rejects fixed-page Data Connection source mirror checkpoint audit lists", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/storage/audit_store.ts",
    [
      "export async function listPersistedDataConnectionAuditRecords({ recordType, dataConnectionAudit, namespace, bounded, filters }) {",
      "  if (recordType === 'source-mirror-checkpoint') {",
      "    return await dataConnectionAudit.listSourceMirrorCheckpoints(namespace, bounded, filters);",
      "  }",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Data Connection audit listings with page APIs must page through dedicated persistence/);
  assert.match(errors.join("\n"), /source mirror checkpoint listing must not stop at a fixed bounded checkpoint page/);
});

test("checkPersistenceFallbackBoundary rejects fixed-page Data Connection mirror schema snapshot audit lists", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/storage/audit_store.ts",
    [
      "export async function listPersistedDataConnectionAuditRecords({ recordType, dataConnectionAudit, namespace, bounded, filters }) {",
      "  if (recordType === 'mirror-schema-snapshot') {",
      "    return await dataConnectionAudit.listMirrorSchemaSnapshots(namespace, bounded, filters);",
      "  }",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Data Connection audit listings with page APIs must page through dedicated persistence/);
  assert.match(errors.join("\n"), /mirror schema snapshot listing must not stop at a fixed bounded snapshot page/);
});

test("checkPersistenceFallbackBoundary rejects fixed-page Data Connection mirror schema review audit lists", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/storage/audit_store.ts",
    [
      "export async function listPersistedDataConnectionAuditRecords({ recordType, dataConnectionAudit, namespace, bounded, filters }) {",
      "  if (recordType === 'mirror-schema-review') {",
      "    return await dataConnectionAudit.listMirrorSchemaReviews(namespace, bounded, filters);",
      "  }",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Data Connection audit listings with page APIs must page through dedicated persistence/);
  assert.match(errors.join("\n"), /mirror schema review listing must not stop at a fixed bounded review page/);
});

test("checkPersistenceFallbackBoundary rejects fixed-page Data Connection source mirror checkpoint drains", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/sync/source_mirror_worker.ts",
    [
      "export async function drainDataConnectionSourceMirrorCheckpoints(sourceMirrorStore, filters) {",
      "  const checkpoints = (await sourceMirrorStore.listCheckpoints(500, filters))",
      "    .sort(compareSourceMirrorCheckpoints);",
      "  return checkpoints.filter((checkpoint) => sourceMirrorCheckpointIsDue(checkpoint, now));",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /source mirror checkpoint drains must request due runnable checkpoint pages from persistence/);
  assert.match(errors.join("\n"), /must not use fixed-window checkpoint lists for drains or exact reads/);
});

test("checkPersistenceFallbackBoundary rejects fixed-page Data Connection connector agent registry lists", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/storage/connector_agent_registry_store.ts",
    [
      "export function createPersistentConnectorAgentRegistryStore({ connectorAgents, namespace }) {",
      "  return {",
      "    async list() {",
      "      return await connectorAgents.listConnectorAgents(namespace, 500);",
      "    }",
      "  };",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /connector agent registry must use bounded pages, exact reads, and direct dispatch selection/);
  assert.match(errors.join("\n"), /connector agent registry must not rebuild or read the full registry/);
});

test("checkPersistenceFallbackBoundary rejects whole-view Data Connection mirror reconstruction", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/sync/mirror_projection.ts",
    [
      "async function currentMirroredDatasetRowsForProjection(namespace, events, persistence) {",
      "  const datasetPersistence = persistence.dataConnectionMirrorDataset;",
      "  const previousRows = await datasetPersistence.listRows(namespace, 1000, { mirrorId: 'mirror-one' });",
      "  return projectedDataConnectionMirroredDatasetRowsAfterWrite(previousRows, events);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /mirror projection must stream immutable generations through bounded staging/);
  assert.match(errors.join("\n"), /mirror projection must not restore whole-active-view reconstruction/);
});

test("checkPersistenceFallbackBoundary rejects exact-count Data Connection mirrored-row hot pages", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_data_connection_mirror_dataset.ts",
    [
      "async listRowsPage(namespace, options = {}) {",
      "  const summaryResult = await queryPostgresTenant(pool, tenant, `select count(*) from mirrored_rows`);",
      "  const result = await queryPostgresTenant(pool, tenant, `select * from mirrored_rows`);",
      "  return { rows: result.rows, summary: summaryResult.rows[0] };",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must preserve limit-plus-one keyset pagination and lower-bound totals/);
  assert.match(errors.join("\n"), /must not run exact total scans/);
  assert.match(errors.join("\n"), /must not use separate database snapshots/);
});

test("checkPersistenceFallbackBoundary rejects Data Connection mirrored dataset row APIs without cursor pages", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/connectors/service.ts",
    [
      "export function createDataConnectionService(mirrorDatasetStore) {",
      "  return {",
      "    listMirroredDatasetRows: async (limit, filters) => {",
      "      const rows = await mirrorDatasetStore.listRows(limit, filters);",
      "      return dataConnectionMirroredDatasetRowsResponse(rows);",
      "    }",
      "  };",
      "}"
    ].join("\n"),
    errors
  );

  checkPersistenceFallbackBoundary(
    "apps/api/src/routes/data_connection.ts",
    [
      "function dataConnectionMirroredDatasetRowScopeFromUrl(url, scope) {",
      "  return { ...scope, ...dataConnectionMirroredDatasetRowFiltersFromUrl(url) };",
      "}"
    ].join("\n"),
    errors
  );

  checkPersistenceFallbackBoundary(
    "packages/shared/src/data_connection_mirror.ts",
    [
      "export interface DataConnectionMirroredDatasetRowsResponse {",
      "  rows: DataConnectionMirroredDatasetRowRecord[];",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /mirrored dataset row service must expose cursor-paged row lists/);
  assert.match(errors.join("\n"), /row service must not call the bounded row list wrapper/);
  assert.match(errors.join("\n"), /row routes must parse cursor pairs/);
  assert.match(errors.join("\n"), /row responses must publish shared page cursors/);
});

test("checkPersistenceFallbackBoundary rejects Data Connection source mirror APIs without cursor pages", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/connectors/service.ts",
    [
      "export function createDataConnectionService(sourceMirrorStore) {",
      "  return {",
      "    listSourceMirrors: async (limit, filters) => {",
      "      const mirrors = await sourceMirrorStore.listMirrors(limit, filters);",
      "      return dataConnectionSourceMirrorsResponse(mirrors);",
      "    }",
      "  };",
      "}"
    ].join("\n"),
    errors
  );

  checkPersistenceFallbackBoundary(
    "apps/api/src/routes/data_connection_source_mirror_routes.ts",
    [
      "function dataConnectionSourceMirrorScopeFromUrl(url, scope) {",
      "  return { ...scope, ...dataConnectionSourceMirrorFiltersFromUrl(url) };",
      "}"
    ].join("\n"),
    errors
  );

  checkPersistenceFallbackBoundary(
    "packages/shared/src/data_connection_mirror.ts",
    [
      "export interface DataConnectionSourceMirrorsResponse {",
      "  mirrors: DataConnectionSourceMirrorRecord[];",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /source mirror services must expose cursor-paged mirror, checkpoint, and schema snapshot lists/);
  assert.match(errors.join("\n"), /source mirror service must not call the bounded mirror list wrapper/);
  assert.match(errors.join("\n"), /source mirror routes must parse cursor pairs/);
  assert.match(errors.join("\n"), /source mirror, checkpoint, and schema snapshot responses must publish shared page cursors/);
});

test("checkPersistenceFallbackBoundary rejects Data Connection sync run APIs with fixed-window compatibility paths", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/storage/sync_run_store.ts",
    "export interface Store { listRuns(limit) }\nfunction listStoredDataConnectionSyncRuns() { const { cursor: _cursor } = options; return { runs }; }",
    errors
  );
  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/sync/runs.ts",
    "const runs = await store.listRuns(boundedLimit * 2, filters);",
    errors
  );
  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/storage/data_connection_audit_persistence.ts",
    "interface Audit { listSyncRuns(namespace, limit, filters); }",
    errors
  );
  checkPersistenceFallbackBoundary(
    "apps/api/src/routes/data_connection.ts",
    "controller.runs(limit, serviceScope);",
    errors
  );
  checkPersistenceFallbackBoundary(
    "packages/shared/src/data_connection_responses.ts",
    "export interface DataConnectionSyncRunsResponse { runs: DataConnectionSyncRunRecord[]; }",
    errors
  );

  assert.match(errors.join("\n"), /sync run storage must expose only the cursor-paged read contract/);
  assert.match(errors.join("\n"), /must not retain the fixed-window listRuns compatibility path/);
  assert.match(errors.join("\n"), /must not silently discard a requested cursor/);
  assert.match(errors.join("\n"), /sync run service must preserve stable cursor paging/);
  assert.match(errors.join("\n"), /must not rebuild pages from an oversized fixed window/);
  assert.match(errors.join("\n"), /must not publish a fixed-window sync run list contract/);
  assert.match(errors.join("\n"), /sync run routes must parse the complete shared cursor/);
  assert.match(errors.join("\n"), /sync run responses must publish the required shared page contract/);
});

test("checkPersistenceFallbackBoundary rejects Data Connection sync schedule APIs with fixed-window compatibility paths", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/storage/sync_schedule_store.ts",
    "interface Store { list(limit?: number) }\nreturn listStoredDataConnectionSyncSchedules(storage, persistence, 500, filters);",
    errors
  );
  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/storage/data_connection_audit_persistence.ts",
    "interface Audit { listSyncSchedules(namespace, limit, filters); }",
    errors
  );
  checkPersistenceFallbackBoundary(
    "apps/api/src/routes/data_connection.ts",
    "controller.syncSchedules(limit, serviceScope);",
    errors
  );
  checkPersistenceFallbackBoundary(
    "packages/shared/src/data_connection_operations.ts",
    "export interface DataConnectionSyncSchedulesResponse { schedules: DataConnectionSyncScheduleRecord[]; }",
    errors
  );

  assert.match(errors.join("\n"), /sync schedule storage must use page, aggregate-summary, health-summary, and exact-read contracts/);
  assert.match(errors.join("\n"), /must not retain the fixed-window list compatibility path/);
  assert.match(errors.join("\n"), /must not fall back to fixed-window inventory scans/);
  assert.match(errors.join("\n"), /must not publish a fixed-window sync schedule list contract/);
  assert.match(errors.join("\n"), /sync schedule routes must parse the complete shared cursor/);
  assert.match(errors.join("\n"), /sync schedule responses must publish the required shared page contract/);
});

test("checkPersistenceFallbackBoundary rejects Data Connection operation APIs with fixed-window compatibility paths", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/storage/operation_store.ts",
    "interface Store { list(limit?: number) }\nfunction listStoredDataConnectionOperations() {}",
    errors
  );
  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/operations/operations.ts",
    "const operations = await store.list(operationLimit * 2, filters);",
    errors
  );
  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/storage/data_connection_audit_persistence.ts",
    "interface Audit { listOperations(namespace, limit, filters); }",
    errors
  );
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_data_connection_audit.ts",
    "class Audit { async listOperations(namespace, limit, filters) {} }",
    errors
  );
  checkPersistenceFallbackBoundary(
    "apps/api/src/routes/data_connection.ts",
    "controller.operations(limit, serviceScope);",
    errors
  );
  checkPersistenceFallbackBoundary(
    "packages/shared/src/data_connection_responses.ts",
    "export interface DataConnectionOperationsResponse { operations: DataConnectionOperationRecord[]; }",
    errors
  );

  assert.match(errors.join("\n"), /operation storage must expose only the cursor-paged read contract/);
  assert.match(errors.join("\n"), /operation storage must not retain the fixed-window list compatibility path/);
  assert.match(errors.join("\n"), /operation service must preserve stable cursor paging/);
  assert.match(errors.join("\n"), /must not rebuild pages from an oversized fixed window/);
  assert.match(errors.join("\n"), /must not publish a fixed-window operation list contract/);
  assert.match(errors.join("\n"), /PostgreSQL Data Connection operation paging must keep stable keyset SQL/);
  assert.match(errors.join("\n"), /operation routes must parse the complete shared cursor/);
  assert.match(errors.join("\n"), /operation responses must publish the required shared page contract/);
});

test("checkPersistenceFallbackBoundary rejects Data Connection sync snapshot compatibility reads", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/storage/sync_run_store.ts",
    "async function listSnapshots(registry) { return listPersistedDataConnectionAuditRecords(); }\nconst seenRunCursors = new Set();",
    errors
  );
  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/sync/runs.ts",
    "const snapshots = await store.listAllSnapshots(registry, filters); const limitedSnapshots = snapshots.slice(0, limit);",
    errors
  );
  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/storage/data_connection_audit_persistence.ts",
    "interface Audit { listSyncSnapshots(namespace, limit, filters); }",
    errors
  );
  checkPersistenceFallbackBoundary(
    "apps/api/src/routes/data_connection.ts",
    "controller.snapshots(limit, serviceScope);",
    errors
  );
  checkPersistenceFallbackBoundary(
    "packages/shared/src/data_connection_responses.ts",
    "export interface DataConnectionSyncSnapshotsResponse { snapshots: DataConnectionSyncSnapshot[]; }",
    errors
  );

  assert.match(errors.join("\n"), /sync snapshot storage must use one persisted cursor-paged source/);
  assert.match(errors.join("\n"), /must not retain run-materialization or fixed-window compatibility reads/);
  assert.match(errors.join("\n"), /sync snapshot service must preserve product paging and full-inventory totals/);
  assert.match(errors.join("\n"), /must not deserialize a whole inventory to derive a page or total/);
  assert.match(errors.join("\n"), /must not publish a fixed-window sync snapshot list contract/);
  assert.match(errors.join("\n"), /sync snapshot routes must parse the complete shared cursor/);
  assert.match(errors.join("\n"), /sync snapshot responses must publish the required shared page contract/);
});

test("checkPersistenceFallbackBoundary rejects Data Connection source mirror run fixed windows", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/storage/source_mirror_store.ts",
    "interface Store { listRuns(limit?: number) }\nfunction listStoredDataConnectionSourceMirrorRuns() {}",
    errors
  );
  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/connectors/service.ts",
    "return dataConnectionSourceMirrorRunsResponse(await sourceMirrorStore.listRuns(limit, filters));",
    errors
  );
  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/storage/data_connection_audit_persistence.ts",
    "interface Audit { listSourceMirrorRuns(namespace, limit, filters); }",
    errors
  );
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_data_connection_audit.ts",
    "class Audit { async listSourceMirrorRuns(namespace, limit, filters) {} }",
    errors
  );
  checkPersistenceFallbackBoundary(
    "apps/api/src/routes/data_connection_source_mirror_routes.ts",
    "return { ...scope, ...dataConnectionSourceMirrorFiltersFromUrl(url) };",
    errors
  );
  checkPersistenceFallbackBoundary(
    "packages/shared/src/data_connection_mirror.ts",
    "export interface DataConnectionSourceMirrorRunsResponse { runs: DataConnectionSourceMirrorRunRecord[]; }",
    errors
  );

  assert.match(errors.join("\n"), /source mirror run storage must expose page and aggregate-summary contracts/);
  assert.match(errors.join("\n"), /must not retain the fixed-window list compatibility path/);
  assert.match(errors.join("\n"), /source mirror run service must pair product pages with aggregate summaries/);
  assert.match(errors.join("\n"), /must not call the fixed-window run list/);
  assert.match(errors.join("\n"), /must not publish a fixed-window source mirror run list contract/);
  assert.match(errors.join("\n"), /PostgreSQL Data Connection source mirror run paging must keep stable keyset SQL/);
  assert.match(errors.join("\n"), /source mirror run routes must parse the complete shared cursor/);
  assert.match(errors.join("\n"), /source mirror run responses must publish the required shared page contract/);
});

test("checkPersistenceFallbackBoundary rejects a restored mirrored dataset write surface", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/storage/mirror_dataset_store.ts",
    [
      "async function writeDataConnectionMirroredDatasetRows(storage, persistence, events) {",
      "  const previousRows = await listStoredDataConnectionMirroredDatasetRows(storage, persistence, 1000, filters);",
      "  return projectedDataConnectionMirroredDatasetRowsAfterWrite(previousRows, events);",
      "}",
      "export function projectedDataConnectionMirroredDatasetRowsAfterWrite(previousRows, events) {",
      "  return Array.from(currentRows.values()).slice(0, 1000);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /mirror dataset store must remain a generation-backed read-only surface/);
});

test("checkPersistenceFallbackBoundary rejects fixed-page Model Studio persistent workspace lists", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/platform/models/platform_model_studio_store.ts",
    [
      "export function createPersistentModelStudioStore(options) {",
      "  return {",
      "    listModels: async (scope) => {",
      "      const records = await persistence.listModels(namespace, 500, scope);",
      "      return uniqueModels(records);",
      "    },",
      "    listTrainingJobs: async (scope) => {",
      "      const records = await persistence.listTrainingJobs(namespace, 500, scope);",
      "      return uniqueTrainingJobs(records);",
      "    }",
      "  };",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Model Studio persistent store must page through all model and training-job records/);
  assert.match(errors.join("\n"), /must not list models from a fixed 500-record window/);
  assert.match(errors.join("\n"), /must not list training jobs from a fixed 500-record window/);
});

test("checkPersistenceFallbackBoundary rejects Object Index replacement cleanup offset pagination", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_objects.ts",
    [
      "async function pruneObjectIndexSnapshots(client, tenant, namespace, latestSnapshotId) {",
      "  return client.query(`select snapshot_id",
      "    from platform_object_index_snapshots",
      "    where organization_id = $1 and space_id = $2 and namespace = $3",
      "    order by indexed_at desc, snapshot_id desc",
      "    offset $5",
      "    limit $6`);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Object Index replacement writes must not use offset pagination/);
});

test("checkPersistenceFallbackBoundary allows bounded in-memory chunk offsets in Object Index replacement", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_objects.ts",
    [
      "for (let offset = 0; offset < records.length; offset += 1000) {",
      "  const chunk = records.slice(offset, offset + 1000);",
      "  await writeChunk(chunk);",
      "}"
    ].join("\n"),
    errors
  );

  assert.doesNotMatch(
    errors.join("\n"),
    /Object Index replacement writes must not use offset pagination/
  );
});

test("checkPersistenceFallbackBoundary rejects text search on the active security-barrier view", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_object_index.ts",
    "select object_key from platform_active_indexed_objects_view where search_text like $1",
    errors
  );

  assert.match(errors.join("\n"), /must use tenant-safe physical candidates/);
});

test("checkPersistenceFallbackBoundary rejects Ontology overlay generic record scans", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/ontology/storage/platform_ontology_overlays.ts",
    [
      "async function loadPublishedOntologyOverlays(persistence) {",
      "  const records = await listAllPersistenceRecords(persistence, {",
      "    namespace: 'foundry', area: 'foundry-config', recordType: 'published'",
      "  });",
      "  return records.map((record) => record.payload);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Ontology overlay loading must use ontology projections or Foundry Config published-draft persistence/);
  assert.match(errors.join("\n"), /Ontology overlay loading must not scan generic persistence records/);
});

test("checkPersistenceFallbackBoundary rejects Resource Management PostgreSQL generic record routing", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_resource_management.ts",
    [
      "import { createPlatformResourceManagementRecordPersistence } from '../../platform_resource_management_record_persistence.js';",
      "export function createPostgresPlatformResourceManagementPersistence(store) {",
      "  return createPlatformResourceManagementRecordPersistence(store);",
      "}",
      "async function listRecords() {",
      "  return listAllPersistenceRecords(store, { area: 'resource-management' });",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Resource Management PostgreSQL persistence must use dedicated Resource Management tables/);
  assert.match(errors.join("\n"), /Resource Management PostgreSQL persistence must not route records through generic platform_records/);
});

test("checkPersistenceFallbackBoundary rejects Data Connection proposal and schedule generic record routing", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_data_connection_writes.ts",
    [
      "import { getPostgresRecord, listPostgresRecords, upsertPostgresRecord } from '../platform_persistence_postgres_core_store.js';",
      "const WRITEBACK_PROPOSAL_RECORD_TYPE = 'writeback-proposal';",
      "const SYNC_SCHEDULE_RECORD_TYPE = 'sync-schedule';",
      "export async function upsertPostgresDataConnectionOperation() {}",
      "export async function upsertPostgresDataConnectionOperations() {}",
      "export async function upsertPostgresDataConnectionSyncRun() {}",
      "export async function upsertPostgresDataConnectionSyncRuns() {}",
      "export async function upsertPostgresDataConnectionSyncSnapshot() {}",
      "export async function upsertPostgresDataConnectionSyncSnapshots() {}",
      "export async function upsertPostgresDataConnectionWriteBackProposal(client, operation) {",
      "  return upsertPostgresRecord(client, { recordType: WRITEBACK_PROPOSAL_RECORD_TYPE, payload: operation.proposal });",
      "}",
      "export async function upsertPostgresDataConnectionSyncSchedule(client, operation) {",
      "  return upsertPostgresRecord(client, { recordType: SYNC_SCHEDULE_RECORD_TYPE, payload: operation.schedule });",
      "}",
      "async function listQueues(pool) { return listPostgresRecords(pool); }",
      "async function getQueue(pool) { return getPostgresRecord(pool); }",
      "platform_data_connection_operations",
      "platform_data_connection_operation_refs",
      "platform_data_connection_sync_runs",
      "platform_data_connection_sync_run_refs",
      "platform_data_connection_sync_snapshots",
      "platform_data_connection_sync_snapshot_refs",
      "jsonb_to_recordset",
      "selected_operation",
      "selected_run",
      "selected_snapshot",
      "chunks(operations.map",
      "rows.finished_at::timestamptz",
      "row_state.content_digest",
      "platform_data_connection_mirrored_dataset_row_tombstones",
      "pg_advisory_xact_lock",
      "select distinct organization_id, space_id, namespace, mirror_id"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Data Connection audit PostgreSQL writes must stay in the dedicated helper/);
  assert.match(errors.join("\n"), /Data Connection writeback proposals and sync schedules must use dedicated tables/);
});

test("checkPersistenceFallbackBoundary rejects Memory ingest generic record routing", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_memory.ts",
    [
      "import { getPostgresRecord, listPostgresRecords, upsertPostgresRecord } from '../platform_persistence_postgres_core_store.js';",
      "const LONG_TURN_INGEST_JOB_RECORD_TYPE = 'long-turn-ingest-job';",
      "const LONG_TURN_INGEST_JOB_QUEUE_RECORD_TYPE = 'long-turn-ingest-job-queue-pointer';",
      "export async function upsertPostgresMemoryEntry() {}",
      "export async function upsertPostgresMemoryEntries() {}",
      "export async function upsertPostgresMemoryProposal() {}",
      "export async function upsertPostgresMemoryProposals() {}",
      "export async function upsertPostgresMemorySettings() {}",
      "export async function upsertPostgresMemorySkill() {}",
      "export async function upsertPostgresMemorySkills() {}",
      "MEMORY_SETTINGS_RESOURCE_KIND",
      "registerPostgresPlatformResourceKind",
      "upsertPostgresPlatformResource",
      "PostgresPlatformResourceKernelPersistence",
      "export class PostgresPlatformMemoryPersistence {",
      "  async upsertLongTurnIngestJob(client, job) { return upsertPostgresRecord(client, { recordType: LONG_TURN_INGEST_JOB_RECORD_TYPE, payload: job }); }",
      "  async getLongTurnIngestJob(pool) { return getPostgresRecord(pool); }",
      "  async listLongTurnIngestJobs(pool) { return listPostgresRecords(pool); }",
      "  async listLongTurnIngestJobQueuePointers(pool) { return pool.query('select payload from platform_records'); }",
      "}",
      "platform_memory_entries",
      "platform_memory_proposals",
      "platform_memory_skills",
      "jsonb_to_recordset",
      "chunks(operations.map",
      "proposedEntry.scope"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Memory PostgreSQL reads and writes must stay in the dedicated helper/);
  assert.match(errors.join("\n"), /Memory long-turn ingest jobs must use dedicated Memory tables/);
});

test("checkPersistenceFallbackBoundary rejects governed-write generic record routing", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_write_proposals.ts",
    [
      "import { getPostgresRecord, listPostgresRecords, upsertPostgresRecord } from '../platform_persistence_postgres_core_store.js';",
      "const WRITE_PROPOSAL_RECORD_TYPE = 'write-proposal';",
      "const WRITE_EXECUTION_OUTBOX_RECORD_TYPE = 'write-execution-outbox';",
      "export class PostgresPlatformWriteProposalPersistence {",
      "  async getWriteProposal(pool) { return getPostgresRecord(pool); }",
      "  async listWriteProposals(pool) { return listPostgresRecords(pool); }",
      "  async upsertWriteProposal(client, proposal) { return upsertPostgresRecord(client, { recordType: WRITE_PROPOSAL_RECORD_TYPE, payload: proposal }); }",
      "  async listWriteExecutionOutbox(pool) { return listPostgresRecords(pool); }",
      "  async upsertWriteExecutionOutbox(client, outbox) { return upsertPostgresRecord(client, { recordType: WRITE_EXECUTION_OUTBOX_RECORD_TYPE, payload: outbox }); }",
      "}",
      "appendPostgresEvent",
      "governedWriteEvent"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Governed write proposal PostgreSQL persistence must use dedicated governed-write tables/);
  assert.match(errors.join("\n"), /Governed write proposals and execution outbox must not route through generic platform_records/);
});

test("checkPersistenceFallbackBoundary rejects governed-write outbox persistence without exact and drain queries", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_write_proposals.ts",
    [
      "export class PostgresPlatformWriteProposalPersistence {",
      "  async getWriteProposal(pool) { return queryPostgresTenant(pool, 'select payload from platform_governed_write_proposals limit 1'); }",
      "  async listWriteProposals(pool) { return queryPostgresTenant(pool, 'select payload from platform_governed_write_proposals order by created_at desc limit $4'); }",
      "  async upsertWriteProposal(client, proposal) { return client.query('insert into platform_governed_write_proposals values (...)'); }",
      "  async listWriteExecutionOutbox(pool) { return queryPostgresTenant(pool, 'select payload from platform_governed_write_execution_outbox order by updated_at desc limit $4'); }",
      "  async upsertWriteExecutionOutbox(client, outbox) { return client.query('insert into platform_governed_write_execution_outbox values (...)'); }",
      "}",
      "pushGovernedWriteScopeFilters",
      "appendPostgresEvent",
      "governedWriteEvent"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Governed write proposal PostgreSQL persistence must use dedicated governed-write tables/);
});

test("checkPersistenceFallbackBoundary rejects governed external tasks on generic PostgreSQL records", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_governed_external_tasks.ts",
    [
      "import { createPlatformGovernedExternalTaskPersistence } from '../../platform_governed_external_task_persistence.js';",
      "export const persistence = createPlatformGovernedExternalTaskPersistence({",
      "  getRecord: getPostgresRecord,",
      "  listRecords: listPostgresRecords,",
      "  upsertRecord: upsertPostgresRecord",
      "});",
      "select payload from platform_records"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /governed external task PostgreSQL persistence must keep dedicated tables/);
  assert.match(errors.join("\n"), /governed external task PostgreSQL persistence must not route state through generic platform_records/);
});

test("checkPersistenceFallbackBoundary rejects governed-task all-capability lock convoys", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_governed_external_tasks.ts",
    [
      "PostgresPlatformGovernedExternalTaskPersistence",
      "platform_governed_external_task_runs",
      "platform_governed_external_task_workers",
      "platform_governed_external_task_alerts",
      "for update of runs skip locked",
      "governedTaskCandidateTasksSql",
      "join lateral",
      "pg_try_advisory_xact_lock",
      "!row && !acquiredTaskLock && fallback",
      "appendPostgresEvent",
      "PlatformPersistenceConflictError",
      "select pg_advisory_xact_lock(...) from unnest($4::text[]) as task_ids(task_id)"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must not lock every supported task/);
});

test("checkPersistenceFallbackBoundary rejects governed tasks without immutable approval and command-input binding", () => {
  const serviceErrors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/platform/governed-tasks/governed_external_task_service.ts",
    "export function createGovernedExternalTaskService() { return {}; }",
    serviceErrors
  );
  assert.match(serviceErrors.join("\n"), /bind consumed approval, immutable request digest, and server-owned task registration/);

  const routeErrors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/routes/governed_tasks.ts",
    "sendJson(response, await context.tasks.enqueue(body, { approval }));",
    routeErrors
  );
  assert.match(routeErrors.join("\n"), /reserve the approval for one immutable request/);

  const workerErrors = [];
  checkPersistenceFallbackBoundary(
    "tools/maintenance/run_governed_external_task_worker.mjs",
    "spawn(command, args, { env: process.env }); const input = { leaseToken: run.leaseToken };",
    workerErrors
  );
  assert.match(workerErrors.join("\n"), /bounded read-only-compatible immutable request file/);
  assert.match(workerErrors.join("\n"), /must not expose the platform lease fencing token/);
});

test("checkPersistenceFallbackBoundary rejects Agent runtime state generic key-value routing", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_agents_repository.ts",
    [
      "platform_agent_context_compactions",
      "platform_agent_scheduler_fairness",
      "platform_agent_provider_usage_state",
      "insert into platform_agent_context_compactions",
      "insert into platform_agent_scheduler_fairness",
      "insert into platform_agent_provider_usage_state",
      "async saveAgentContextCompaction(record) {",
      "  await client.query(`insert into platform_key_values (organization_id, space_id, namespace, area, key, payload, updated_at) values (...)`);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Agent runtime state must use dedicated Agent tables instead of generic platform_key_values/);
});

test("checkPersistenceFallbackBoundary rejects subscription generic record routing", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_subscriptions.ts",
    [
      "PostgresPlatformSubscriptionPersistence",
      "platform_subscriptions",
      "platform_subscription_checkout_intents",
      "insert into platform_subscriptions",
      "insert into platform_subscription_checkout_intents",
      "queryPostgresTenant",
      "withPostgresTenantClient",
      "async upsertSubscription(namespace, record) {",
      "  await upsertPostgresRecord(client, { recordType: SUBSCRIPTION_RECORD_TYPE, payload: record });",
      "}",
      "async upsertCheckoutIntent(namespace, record) {",
      "  await upsertPostgresRecord(client, { recordType: CHECKOUT_INTENT_RECORD_TYPE, payload: record });",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Subscription and checkout intent state must not route through generic platform_records/);
});

test("checkPersistenceFallbackBoundary rejects Data Connection scoped registry resource scans", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/connectors/registry_materialization_service.ts",
    [
      "async function loadScopedRegistry(filters) {",
      "  const resources = await options.persistence.projectResources.listResources(namespace, filters.projectId, {",
      "    status: 'active',",
      "    resourceType: DATA_CONNECTION_SOURCE_RESOURCE_TYPE,",
      "    limit: 500",
      "  });",
      "  return scopeDataConnectionRegistry(registry, filters);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Data Connection scoped registry materialization must use project-resource projection search/);
  assert.match(errors.join("\n"), /Data Connection scoped registry materialization must not scan project resource lists/);
});

test("checkPersistenceFallbackBoundary rejects Data Connection scoped registry single-page projection reads", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/connectors/registry_materialization_service.ts",
    [
      "async function loadScopedRegistry(filters) {",
      "  const resources = await options.persistence.projectResources.searchResources(namespace, {",
      "    projectId: filters.projectId,",
      "    status: 'active',",
      "    resourceType: DATA_CONNECTION_SOURCE_RESOURCE_TYPE,",
      "    limit: 500",
      "  });",
      "  return scopeDataConnectionRegistry(registry, filters);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Data Connection scoped registry materialization must not stop at a fixed single project-resource projection page/);
});

test("checkPersistenceFallbackBoundary rejects detached Data Connection project resource searches", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/data_connection/connectors/registry_materialization_service.ts",
    [
      "const searchResources = options.persistence?.projectResources?.searchResources;",
      "projectId: filters.projectId,",
      "resourceType: DATA_CONNECTION_SOURCE_RESOURCE_TYPE,",
      "limit: DATA_CONNECTION_SCOPED_REGISTRY_RESOURCE_PAGE_SIZE + 1,",
      "encodeProjectResourceCursor(lastResource);",
      "...(cursor ? { cursor } : {})"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Data Connection scoped registry materialization must preserve project-resource persistence method context/);
});

test("checkPersistenceFallbackBoundary rejects fixed project resource list pages without cursor support", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/platform/projects/platform_projects_helpers.ts",
    [
      "export async function listPersistedResourceRecords(",
      "  persistence,",
      "  projectId,",
      "  status,",
      "  storage = {},",
      "  tenantScope = {}",
      ") {",
      "  const projectPersistence = requireProjectResourcePersistence(persistence);",
      "  return projectPersistence.listResources(projectNamespace(storage), projectId, { status, limit: 500 }, tenant);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /project resource list reads must pass caller-bounded cursor page limits into persistence/);
  assert.match(errors.join("\n"), /project resource list reads must not replace caller-bounded page limits with fixed 500-row reads/);
});

test("checkPersistenceFallbackBoundary rejects fixed project list pages without cursor support", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/platform/projects/platform_projects.ts",
    [
      "listProjects: async (options = {}) => {",
      "  const projectPersistence = requireProjectResourcePersistence(persistenceService);",
      "  projects = await projectPersistence.listProjects(projectNamespace(storage), { status, limit: 500 }, tenant);",
      "  return projectListResponse(projects.slice(0, limit));",
      "}",
      "searchResources: async (options = {}) => {",
      "  try {",
      "    const projectPersistence = requireProjectResourcePersistence(persistenceService);",
      "    const visibleProjects = await projectPersistence.listProjects(projectNamespace(storage), { status: 'active', limit: 500 }, tenant);",
      "  } catch (error) {",
      "    rethrowConfiguredPersistenceError(persistenceService, error, \"Resolve visible project resource search scope\");",
      "  }",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /project list reads must use cursor-paged persistence/);
  assert.match(errors.join("\n"), /project list reads must not stop at a fixed 500-row persistence page/);
  assert.match(errors.join("\n"), /requested project resource searches must not rebuild visibility by scanning the account project list/);
});

test("checkPersistenceFallbackBoundary rejects fixed deleted-resource tombstone pages for built-in resources", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/platform/projects/platform_projects.ts",
    [
      "listResources: async (projectId, options = {}) => {",
      "  const builtInResources = builtInProjectResourceRecords(projectId);",
      "  const deletedTombstones = builtInResources.length",
      "    ? await listPersistedResourceRecords(persistenceService, projectId, \"deleted\", storage, tenant, 500)",
      "    : [];",
      "  return mergeProjectResources(builtInResources, [...resources, ...deletedTombstones]);",
      "},",
      "searchResources: async (options = {}) => {",
      "  const deletedTombstones = builtInResources.length",
      "    ? (await Promise.all(projectIdsForSearch.map((searchProjectId) =>",
      "      listPersistedResourceRecords(persistenceService, searchProjectId, \"deleted\", storage, tenant, 500)",
      "    ))).flat()",
      "    : [];",
      "  return mergeProjectResources(builtInResources, [...resources, ...deletedTombstones]);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /built-in project resource tombstones must use exact resource reads/);
  assert.match(errors.join("\n"), /built-in project resource tombstones must not scan a fixed 500 deleted-resource page/);
});

test("checkPersistenceFallbackBoundary rejects project resource search list fallbacks", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/platform/projects/platform_projects_helpers.ts",
    [
      "export async function listPersistedResourceRecords(",
      "  const projectPersistence = requireProjectResourcePersistence(persistence);",
      "  return projectPersistence.listResources(projectNamespace(storage), projectId, { status, limit }, tenant);",
      "}",
      "export async function searchPersistedResourceRecords(persistence, filters, storage = {}, tenantScope = {}) {",
      "  const projectPersistence = requireProjectResourcePersistence(persistence);",
      "  if (projectPersistence.searchResources) {",
      "    return projectPersistence.searchResources(projectNamespace(storage), filters, tenant);",
      "  }",
      "  return projectPersistence.listResources(projectNamespace(storage), filters.projectId, {",
      "    limit: 500,",
      "    resourceType: filters.resourceType,",
      "    status: filters.status",
      "  }, tenant);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /project resource projection search must not fall back to fixed-width listResources scans/);
});

test("checkPersistenceFallbackBoundary rejects repeated-cursor project resource file full scans", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/platform/projects/platform_projects_helpers.ts",
    [
      "export async function cleanupProjectResourceFileOrphanBlobs() {",
      "  do {",
      "    const page = await filePersistence.listFiles(namespace, projectId, resourceId, { limit: 500 });",
      "    cursor = page.nextCursor;",
      "  } while (cursor);",
      "}",
      "export async function listAllResourceFileRecords() {",
      "  do {",
      "    const page = await listResourceFileRecords(appRoot, projectId, resourceId, storage, persistence, { limit: 500 });",
      "    files.push(...page.files);",
      "    cursor = page.nextCursor;",
      "  } while (cursor);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /project resource file full-page scans must guard repeated cursors/);
  assert.match(errors.join("\n"), /listAllResourceFileRecords must not trust repeated nextCursor values indefinitely/);
  assert.match(errors.join("\n"), /project resource blob cleanup must not trust repeated nextCursor values indefinitely/);
});

test("checkPersistenceFallbackBoundary rejects project resource type route list fallback", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/routes/projects.ts",
    [
      "const resourceType = textValue(url.searchParams.get(\"resourceType\"));",
      "project resource projection search is required for resourceType filters",
      "sendJson(response, resourceType && context.projects.searchResources",
      "  ? await context.projects.searchResources({ projectId, resourceType })",
      "  : await context.projects.listResources(projectId, { limit, status }));"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /project resource resourceType route filters must not fall back to listResources/);
  assert.match(errors.join("\n"), /project resource resourceType route filters must preserve cursor paging through projection search/);
});

test("checkPersistenceFallbackBoundary rejects project Logic list resource scans", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/routes/projects.ts",
    [
      "PROJECT_LOGIC_RESOURCE_TYPE",
      "project logic resource projection search is required",
      "if (projectLogicRoute && request.method === \"GET\") {",
      "  const [resourceResult, drafts] = await Promise.all([",
      "    context.projects.listResources(projectId, { limit, status }),",
      "    context.logic.listDrafts(limit, { projectId })",
      "  ]);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /project Logic list routes must use runtime-logic projection search/);
  assert.match(errors.join("\n"), /project Logic list routes must not scan project resource lists/);
});

test("checkPersistenceFallbackBoundary accepts project Logic projection search lists", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/routes/projects.ts",
    [
      "const resourceType = textValue(url.searchParams.get(\"resourceType\"));",
      "project resource projection search is required for resourceType filters",
      "PROJECT_LOGIC_RESOURCE_TYPE",
      "project logic resource projection search is required",
      "if (projectLogicRoute && request.method === \"GET\") {",
      "  const [resourceResult, drafts] = await Promise.all([",
      "    context.projects.searchResources({",
      "      projectId,",
      "      resourceType: PROJECT_LOGIC_RESOURCE_TYPE",
      "      ...(cursor ? { cursor } : {}),",
      "      limit",
      "    }),",
      "    context.logic.listDrafts(limit, { projectId })",
      "  ]);",
      "}",
      "if (!context.projects.getResource) sendJson(response, { error: \"project resource lookup service is unavailable\" });",
      "await context.projects.getResource(projectId, resourceId, accessOptions);",
      "if (routeErrorStatus(error) === 404) return null;",
      "function projectLogicDraftIdFromResource(resource) {",
      "  return textValue(resource.metadata?.draftId) ?? null;",
      "}"
    ].join("\n"),
    errors
  );

  assert.deepEqual(errors, []);
});

test("checkPersistenceFallbackBoundary rejects wide Workflow Lineage projection rebuild pages", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_workflow_lineage.ts",
    [
      "upsertPostgresWorkflowLineageRelationship",
      "upsertPostgresWorkflowLineageRelationships",
      "upsertPostgresWorkflowLineageRemovedEdge",
      "upsertPostgresWorkflowLineageRemovedEdges",
      "upsertPostgresWorkflowLineageSettings",
      "upsertPostgresWorkflowLineageSnapshot",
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
      "chunks(operations.map",
      "5000))",
      "listRelationshipStatesPage",
      "listRemovedEdgeStatesPage",
      "boundedLimit(options.limit ?? 1000, 1000, 5000)",
      "updated_at < $",
      "relationship_id < $",
      "edge_id < $",
      "limit + 1",
      "order by updated_at desc, relationship_id desc",
      "order by updated_at desc, edge_id desc"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /Workflow Lineage projection rebuild pages must stay capped at 1000 rows per keyset page/);
});

test("checkPersistenceFallbackBoundary rejects wide memory Workflow Lineage pages", () => {
  const errors = [];

  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/platform_persistence_memory_logic.test_support.ts",
    [
      "listRelationshipStatesPage: async (namespace, runtimeId, tenant = {}, options = {}) => {",
      "  const limit = Math.max(1, Math.min(Math.floor(options.limit ?? 1000), 5000));",
      "  return { states: page, nextCursor };",
      "},",
      "listRemovedEdgeStatesPage: async (namespace, runtimeId, tenant = {}, options = {}) => {",
      "  const limit = Math.max(1, Math.min(Math.floor(options.limit ?? 1000), 5000));",
      "  return { states: page, nextCursor };",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /memory Workflow Lineage paged reads must mirror the 1000-row production keyset page contract/);
  assert.match(errors.join("\n"), /memory Workflow Lineage paged reads must not allow 5000-row test-only pages/);
});

test("checkPersistenceFallbackBoundary rejects workflow lineage summary scans", () => {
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
      "select namespace, runtime_id, count(*)::int as relationship_rows from platform_workflow_lineage_relationships group by namespace, runtime_id",
      "select namespace, runtime_id, count(*)::int as removed_edge_rows from platform_workflow_lineage_removed_edges group by namespace, runtime_id"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must read workflow lineage runtime counts from platform_workflow_lineage_runtime_summary/);
});
