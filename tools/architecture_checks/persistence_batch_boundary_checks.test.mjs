import assert from "node:assert/strict";
import test from "node:test";

import { checkPersistenceFallbackBoundary } from "./persistence_checks.mjs";

test("Object Index publication rejects inline retained-snapshot deletion", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_objects.ts",
    [
      "export async function replacePostgresObjectIndex() {}",
      "async function pruneObjectIndexSnapshots() {",
      "  await client.query('delete from platform_object_index_snapshots');",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must queue bounded compaction instead of deleting retained snapshots inline/);
});

test("project Object Index rebuilds reject conditional compaction scheduling", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/platform/objects/platform_object_index_materialization.ts",
    [
      "atomicOperations: [{",
      "automaticObjectIndexCompactionJob(job, result.snapshotId",
      "kind: \"object_index_compaction\"",
      "materializationId: \"object-index:retention\"",
      "...(!job.target.projectId ?"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /project Object Index rebuilds must not skip tenant snapshot compaction scheduling/);
});

test("Pipeline Version Control replacement rejects whole-state JSONB parameters", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_pipeline_version_control.ts",
    [
      "async function replacePostgresPipelineVersionControlState() {",
      "  await client.query(sql, [JSON.stringify(projection.workspaces.map(mapWorkspace))]);",
      "  const fallbackRows = state.fallbackBranches.flatMap(mapFallbacks);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must use bounded JSONB batches/);
  assert.match(errors.join("\n"), /must not materialize whole transformed state arrays/);
});

test("Pipeline Version Control fallback validation rejects unbounded rules", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/pipeline/versioning/version_control_persistence.ts",
    "for (const rule of state.fallbackBranches) validate(rule);",
    errors
  );

  assert.match(errors.join("\n"), /fallback rules must remain bounded, unique, and branch-scoped/);
});

test("Agent dynamic-node projection rejects whole expanded arrays", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_agents_writes.ts",
    [
      "async function replacePostgresAgentRuntimeDynamicNodeRows() {",
      "  const rows = batch.flatMap(postgresAgentRuntimeDynamicNodeRows);",
      "  await client.query(sql, [JSON.stringify(activeRows)]);",
      "  await client.query(sql, [JSON.stringify(terminalRows)]);",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must use bounded JSONB batches/);
  assert.match(errors.join("\n"), /must not materialize whole transformed arrays or unmeasured JSONB batches/);
});

test("Execution Kernel rejects row-only bulk chunking", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_execution_kernel.ts",
    [
      "async function upsertPostgresPlatformExecutions(inputs) {",
      "  for (const batch of chunks(group.map(platformExecutionBulkRow), 5000)) {",
      "    await client.query(sql, [JSON.stringify(batch)]);",
      "  }",
      "}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must use bounded JSONB batches/);
  assert.match(errors.join("\n"), /must not materialize whole transformed tenant groups/);
});

test("Resource Kernel rejects row-only tenant group chunks", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_resource_kernel.ts",
    "for (const batch of chunks(group.map(mapResource), 5000)) await query(JSON.stringify(batch));",
    errors
  );

  assert.match(errors.join("\n"), /must use tenant-grouped bounded JSONB batches/);
  assert.match(errors.join("\n"), /must not materialize whole transformed tenant groups or use row-only batches/);
});

test("Connector Agent persistence rejects row-only operation chunks", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_connector_agents.ts",
    "for (const batch of chunks(operations.map(mapAgent), 5000)) await query(JSON.stringify(batch));",
    errors
  );

  assert.match(errors.join("\n"), /must stay in the dedicated helper while preserving bulk upsert paths/);
  assert.match(errors.join("\n"), /must not materialize whole transformed arrays or use row-only batches/);
});

test("Memory persistence rejects row-only operation chunks", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_memory.ts",
    "for (const batch of chunks(operations.map(mapMemory), 5000)) await query(JSON.stringify(batch));",
    errors
  );

  assert.match(errors.join("\n"), /must stay in the dedicated helper while preserving bulk upsert paths/);
  assert.match(errors.join("\n"), /must not materialize whole transformed arrays or use row-only batches/);
});

test("Code persistence rejects row-only operation chunks", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_code.ts",
    "for (const batch of chunks(operations.map(mapCodeFile), 1000)) await query(JSON.stringify(batch));",
    errors
  );

  assert.match(errors.join("\n"), /must stay in the dedicated helper while preserving bulk upsert paths/);
  assert.match(errors.join("\n"), /must not materialize whole transformed arrays or use row-only batches/);
});

test("Core Audit persistence rejects row-only operation chunks", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_core_audit.ts",
    "for (const batch of chunks(operations.map(mapToolResult), 1000)) await query(JSON.stringify(batch));",
    errors
  );

  assert.match(errors.join("\n"), /must stay in the dedicated helper while preserving bulk upsert paths/);
  assert.match(errors.join("\n"), /must not materialize whole transformed arrays or use row-only batches/);
});

test("Materialization persistence rejects row-only operation chunks", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_materializations.ts",
    "for (const batch of chunks(operations.map(materializationJobRow), 5000)) await query(JSON.stringify(batch));",
    errors
  );

  assert.match(errors.join("\n"), /must use tenant-grouped bounded JSONB batches/);
  assert.match(errors.join("\n"), /must not materialize whole transformed arrays or use row-only batches/);
});

test("Workflow Lineage persistence rejects row-only operation chunks", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_workflow_lineage.ts",
    "for (const batch of chunks(operations.map(mapRelationship), 5000)) await query(JSON.stringify(batch));",
    errors
  );

  assert.match(errors.join("\n"), /must stay in the dedicated helper while preserving bulk upsert paths/);
  assert.match(errors.join("\n"), /must not materialize whole transformed arrays or use row-only batches/);
});

test("Workflow Lineage rejects whole-graph snapshot serialization and mutation expansion", () => {
  const snapshotErrors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_workflow_lineage.ts",
    "await query(serializedPostgresJsonbValue(snapshot).json);",
    snapshotErrors
  );
  assert.match(snapshotErrors.join("\n"), /must not materialize whole transformed arrays or use row-only batches/);

  const mutationErrors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/workflow_lineage/relationships/relationship_operations.ts",
    "const operations = relationships.relationships.map(write); for (const removedEdgeId of relationships.removedEdgeIds) operations.push(write(removedEdgeId));",
    mutationErrors
  );
  assert.match(mutationErrors.join("\n"), /must not expand one change into whole-graph write operations/);
});

test("Workflow Lineage Dataset Kernel projections reject whole-graph digests and mutation snapshots", () => {
  const digestErrors = [];
  checkPersistenceFallbackBoundary(
    "packages/shared/src/platform_dataset_kernel_workflow_lineage.ts",
    'return relationships.relationships.map((relationship) => relationship.id).sort().join(",");',
    digestErrors
  );
  assert.match(digestErrors.join("\n"), /must not concatenate whole graph identities/);

  const mutationErrors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/workflow_lineage/relationships/relationships.ts",
    "platformDatasetKernelWriteProjectionFromWorkflowLineageRebuild({}); platformDatasetKernelWriteProjectionFromWorkflowLineageRebuild({});",
    mutationErrors
  );
  assert.match(mutationErrors.join("\n"), /full Workflow Lineage Dataset Kernel projections must remain exclusive to explicit rebuilds/);
});

test("Dataset Kernel ledger rejects shallow whole-projection serialization", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/platform_dataset_kernel_projection_transaction.ts",
    "const projectionWithoutRows = { ...writeProjection, rowEvents: [] }; JSON.stringify(projectionWithoutRows);",
    errors
  );
  assert.match(errors.join("\n"), /must not stringify a shallow whole-projection copy/);
});

test("Dataset Kernel ledger rejects embedding the full write projection", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/platform_dataset_kernel_projection_transaction.ts",
    "const transaction = { payload: { writeProjection: projection } };",
    errors
  );
  assert.match(errors.join("\n"), /must not embed or serialize the full write projection/);
});

test("Project resource persistence rejects whole transformed batches", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_project_resources.ts",
    "for (const batch of chunks(operations.map(mapProject), 5000)) await query(JSON.stringify(batch));",
    errors
  );

  assert.match(errors.join("\n"), /must stay in the dedicated helper while preserving bulk upsert paths/);
  assert.match(errors.join("\n"), /must not materialize whole transformed arrays or use row-only JSONB batches/);
});

test("Project resource files reject whole transformed file arrays", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_project_files.ts",
    "for (const files of chunks(operation.files.map(mapFile), 1000)) await query(JSON.stringify(files));",
    errors
  );

  assert.match(errors.join("\n"), /must stay in the dedicated helper while preserving bulk base64 decode writes/);
  assert.match(errors.join("\n"), /must not materialize or serialize one whole file array/);
});

test("Staged project resource files reject whole transformed arrays", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_project_file_candidates.ts",
    "for (const files of chunks(operation.files.map(projectResourceFileWriteRow), 1000)) {}",
    errors
  );

  assert.match(errors.join("\n"), /must delegate lazy bounded manifest writes/);
  assert.match(errors.join("\n"), /must not materialize the whole transformed file array/);
});

test("Marketplace catalog rejects row-only projection chunks", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_marketplace_catalog.ts",
    "for (const batch of entries.slice(index, index + 1000)) await query(JSON.stringify(batch.map(mapEntry)));",
    errors
  );

  assert.match(errors.join("\n"), /must use bounded JSONB batches/);
  assert.match(errors.join("\n"), /must not use row-only chunks or whole-projection JSONB parameters/);
});

test("Marketplace catalog rejects eager whole-rebuild projection expansion", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_marketplace_catalog.ts",
    [
      "serializedPostgresJsonbBatches(entries, mapEntry, { maxRows: 1000 });",
      "query(batch.json);",
      "function* marketplaceCatalogProjectionEntriesFromRecords() {}",
      "async function writeMarketplaceCatalogProjectionEntries() {}",
      "const entries = options.records.flatMap(projectEntries);"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must not use row-only chunks or whole-projection JSONB parameters/);
});

test("Object link aggregation rejects an unbounded duplicated id parameter", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_object_link_aggregation.ts",
    "return [...new Set(values.map((value) => value.trim()).filter(Boolean))];",
    errors
  );

  assert.match(errors.join("\n"), /must enforce the shared object-id budget/);
  assert.match(errors.join("\n"), /must not materialize a second normalized object-id array/);
});

test("Asset Graph rejects a duplicated whole-graph snapshot parameter", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_asset_graph.ts",
    [
      "await query(JSON.stringify(graph));",
      "for (const batch of chunks(graph.nodes.map(mapNode), 5000)) {}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must store normalized metadata and use bounded node and edge batches/);
  assert.match(errors.join("\n"), /must not duplicate or materialize the whole graph in one JSONB parameter/);
});

test("Ontology health replacement rejects one whole active issue id array", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_ontology.ts",
    [
      "const activeIssueIds = observations.map((observation) => observation.issueId);",
      "for (const batch of chunks(observations.map(mapObservation), 1000)) {}"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must use bounded JSONB batches and staged active issue ids/);
  assert.match(errors.join("\n"), /must not materialize whole transformed arrays or one unbounded active-issue parameter/);
});

test("Pipeline event replay sweep helper rejects whole alert and status arrays", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_pipeline_event_replay_sweep.ts",
    "await query(JSON.stringify(record.alerts.map(mapAlert)));",
    errors
  );

  assert.match(errors.join("\n"), /must be staged, differential, byte bounded, and transaction guarded/);
  assert.match(errors.join("\n"), /sweep writes must not materialize whole transformed arrays or use row-only chunks/);
});

test("Pipeline event replay rejects whole-tenant scheduler snapshots", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/pipeline/scheduling/event_replay_governance_scheduler.ts",
    "const previous = statusMap(await options.evidence.loadStatuses()); const resources = await listPipelineResources(projects);",
    errors
  );

  assert.match(errors.join("\n"), /must stream resources and incrementally stage each resource/);
  assert.match(errors.join("\n"), /must not materialize all resources or tenant statuses/);
});

test("Logic Draft rejects whole transformed rows and unmeasured summary scopes", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_logic_draft_writes.ts",
    [
      "const rows = operations.map(mapDraft);",
      "for (const batch of chunks(rows, 5000)) await query(JSON.stringify(batch));",
      "await query(JSON.stringify(uniqueScopes));"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must not materialize whole transformed arrays or unmeasured summary parameters/);
});

test("ObjectSet bulk writes reject whole-operation mapped arrays", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_objects.ts",
    "for (const batch of chunks(operations.map(mapObjectSet), 5000)) await query(JSON.stringify(batch));",
    errors
  );

  assert.match(errors.join("\n"), /must not materialize whole transformed datasets/);
});

test("project Object Index scope validation rejects whole-object key sets", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_objects.ts",
    "const projectObjectKeys = new Set(operation.objects.map((record) => `${record.objectTypeId}:${record.objectId}`));",
    errors
  );

  assert.match(errors.join("\n"), /must not materialize whole transformed datasets/);
});

test("Object Index COPY rejects V8-wide key retention", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_object_index_copy.ts",
    "const seen = new Set<string>();",
    errors
  );

  assert.match(errors.join("\n"), /must stream rows without retaining every object key in V8/);
});

for (const [label, file, expected] of [
  ["Agent", "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_agents_writes.ts", /Agent bulk writes/],
  ["Experience", "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_experience.ts", /Experience bulk writes/],
  ["Model Studio", "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_model_studio.ts", /Model Studio bulk writes/],
  ["Secret", "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_secrets.ts", /Secret bulk writes/]
]) {
  test(`${label} bulk writes reject row-only whole-operation chunks`, () => {
    const errors = [];
    checkPersistenceFallbackBoundary(
      file,
      "for (const batch of chunks(operations.map(mapRow), 5000)) await query(JSON.stringify(batch));",
      errors
    );

    assert.match(errors.join("\n"), expected);
  });
}

test("Dataset Kernel summary writes reject one whole transformed summary array", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/platform_persistence_postgres_core_store.ts",
    "await query(JSON.stringify([...summary.values()].map(mapSummary)));",
    errors
  );

  assert.match(errors.join("\n"), /must not serialize one whole transformed summary array/);
});

test("event summary writes reject one whole transformed increment array", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/platform_persistence_postgres_generic_summary.ts",
    "await query(JSON.stringify(increments.map(mapIncrement)));",
    errors
  );

  assert.match(errors.join("\n"), /must not materialize one whole transformed array/);
});

test("Global Search document writes reject row-only transformed chunks", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_global_search.ts",
    [
      "const batch = snapshot.documents.slice(start, start + options.batchSize);",
      "const rows = batch.map(mapDocument);",
      "await query(JSON.stringify(rows));"
    ].join("\n"),
    errors
  );

  assert.match(errors.join("\n"), /must not use row-only chunks or whole transformed batches/);
});

test("Execution Kernel adapters reject eager whole-operation payload mapping", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_code_executions.ts",
    "await upsertPostgresPlatformExecutions(client, operations.map(codeBuildExecutionInput));",
    errors
  );

  assert.match(errors.join("\n"), /must map execution payloads lazily/);
});

test("Resource Kernel adapters reject eager whole-group payload mapping", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_application_workbench.ts",
    "await upsertPostgresPlatformResources(client, group.map(applicationWorkbenchResourceInput));",
    errors
  );

  assert.match(errors.join("\n"), /must map tenant-group payloads lazily/);
});

test("atomic JSONB domains reject direct unmeasured serialization", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_sql_studio.ts",
    "await query(JSON.stringify(operation.item));",
    errors
  );

  assert.match(errors.join("\n"), /must use the shared encoded-byte guard/);
  assert.match(errors.join("\n"), /must not bypass the shared encoded-byte guard/);
});

test("PostgreSQL domains reject new direct JSONB serialization", () => {
  const errors = [];
  checkPersistenceFallbackBoundary(
    "apps/api/src/core/persistence/postgres/domains/platform_persistence_postgres_new_domain.ts",
    "await query('insert', [JSON.stringify(record)]);",
    errors
  );

  assert.match(errors.join("\n"), /must use shared row-and-byte bounded serializers/);
});
