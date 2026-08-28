import assert from "node:assert/strict";
import test from "node:test";
import { checkDataConnectionConnectorBoundaries } from "./platform_feature_data_connection_connector_checks.mjs";

const ROUTE_FILE = "apps/api/src/routes/data_connection_source_routes.ts";
const SCHEDULE_FILE = "apps/api/src/data_connection/sync/schedules.ts";

test("immutable mirror generation rejects legacy writes and requires byte-bounded stages", () => {
  const storeErrors = [];
  checkDataConnectionConnectorBoundaries(
    "apps/api/src/data_connection/storage/mirror_dataset_store.ts",
    "writeDataConnectionMirroredDatasetRows(events)",
    storeErrors
  );
  assert.equal(storeErrors.some((error) => error.includes("retired direct-write surface")), true);

  const projectionErrors = [];
  checkDataConnectionConnectorBoundaries(
    "apps/api/src/data_connection/sync/mirror_projection.ts",
    "batch.push(event)",
    projectionErrors
  );
  assert.equal(projectionErrors.some((error) => error.includes("bounded by rows, bytes, and single-record size")), true);

  const objectProjectionErrors = [];
  checkDataConnectionConnectorBoundaries(
    "apps/api/src/data_connection/storage/mirror_dataset_object_projection.ts",
    "async function materializeDataConnectionMirroredDatasetObjectRecords() { records.push(...page); }",
    objectProjectionErrors
  );
  assert.equal(objectProjectionErrors.some((error) => error.includes("whole-dataset accumulation")), true);
});

test("REST snapshots reject whole-response buffering and require reference-backed streaming", () => {
  const clientErrors = [];
  checkDataConnectionConnectorBoundaries(
    "apps/api/src/data_connection/connectors/rest/rest_connector_client.ts",
    "const bytes = await response.arrayBuffer(); const records = []; records.push(...page);",
    clientErrors
  );
  assert.equal(clientErrors.some((error) => error.includes("whole-page or whole-snapshot buffering")), true);
  assert.equal(clientErrors.some((error) => error.includes("record-streamed")), true);

  const parserErrors = [];
  checkDataConnectionConnectorBoundaries(
    "apps/api/src/data_connection/connectors/rest/rest_response_stream.ts",
    "const body = Buffer.concat(chunks);",
    parserErrors
  );
  assert.equal(parserErrors.some((error) => error.includes("full response buffer")), true);
  assert.equal(parserErrors.some((error) => error.includes("chunk, record, and cancellation bounds")), true);

  const artifactErrors = [];
  checkDataConnectionConnectorBoundaries(
    "apps/api/src/data_connection/connectors/rest/rest_bulk_snapshot.ts",
    "return { rows: loaded.records };",
    artifactErrors
  );
  assert.equal(artifactErrors.some((error) => error.includes("reference-backed artifact store")), true);
});

test("sync schedule orchestration delegates fail-closed operational policy", () => {
  const orchestrationErrors = [];
  checkDataConnectionConnectorBoundaries(
    SCHEDULE_FILE,
    "lastRunAt: now; failedOperationalOutcome(schedule, nowDate, diagnostics)",
    orchestrationErrors
  );
  assert.equal(orchestrationErrors.some((error) => error.includes("delegate operational policy")), true);

  const policyErrors = [];
  checkDataConnectionConnectorBoundaries(
    "apps/api/src/data_connection/sync/schedule_operational_policy.ts",
    'status: circuitOpen ? "blocked" : "active"',
    policyErrors
  );
  assert.equal(policyErrors.some((error) => error.includes("fail-closed retention declarations")), true);
});

test("Data Connection production modules reject renewed god-module growth", () => {
  const errors = [];
  checkDataConnectionConnectorBoundaries(
    "apps/api/src/data_connection/sync/schedules.ts",
    Array.from({ length: 851 }, () => "// line").join("\n"),
    errors
  );
  assert.equal(errors.some((error) => error.includes("must stay within 850 lines")), true);
});

test("PostgreSQL CDC cannot be promoted by wiring the diagnostic slot reader", () => {
  const errors = [];
  checkDataConnectionConnectorBoundaries(
    "apps/api/src/data_connection/connectors/postgres/postgres_instance_adapter.ts",
    'import { postgresCdcArtifacts } from "./postgres_cdc.js";',
    errors
  );
  assert.equal(errors.some((error) => error.includes("must not dispatch the diagnostic logical-slot reader")), true);

  const contractErrors = [];
  checkDataConnectionConnectorBoundaries(
    "apps/api/src/data_connection/connectors/configured_source_runtime.ts",
    'kind: "cdc_sync", availability: "available"',
    contractErrors
  );
  assert.equal(contractErrors.some((error) => error.includes("must remain explicitly planned")), true);
});

test("Projection workers reject configured runtime tenant loss", () => {
  const workerErrors = [];
  checkDataConnectionConnectorBoundaries(
    "apps/api/src/data_connection/writeback/writeback_proposal_projection_worker.ts",
    "drainWriteBackProposals(request)",
    workerErrors
  );
  assert.equal(workerErrors.some((error) => error.includes("preserve configured tenant scope")), true);

  const runtimeErrors = [];
  checkDataConnectionConnectorBoundaries(
    "apps/api/src/presets/core/platform_core_runtime_services.ts",
    "createDataConnectionSourceMirrorProjectionWorker createDataConnectionWriteBackProposalProjectionWorker",
    runtimeErrors
  );
  assert.equal(runtimeErrors.some((error) => error.includes("runtime tenant")), true);
});

test("Connector Agent boundaries reject tenant scope loss", () => {
  const registryErrors = [];
  checkDataConnectionConnectorBoundaries(
    "apps/api/src/data_connection/agents/connector_agent_registry.ts",
    `
      dataConnectionConnectorUsesLegacyAgentWorker
      code: "connector.agent.worker_boundary"
      must execute in a Foundry worker and use Agent proxy for network egress
      const records = new Map()
      records.set(record.agentId, record)
    `,
    registryErrors
  );
  assert.equal(registryErrors.some((error) => error.includes("must preserve tenant scope")), true);

  const dispatchErrors = [];
  checkDataConnectionConnectorBoundaries(
    "apps/api/src/data_connection/connectors/connector_agent_dispatch.ts",
    "createLegacyAgentWorkerDispatchAdapters dataConnectionConnectorUsesLegacyAgentWorker(adapter.manifest) connectorAgentRegistry.listAgents()",
    dispatchErrors
  );
  assert.equal(dispatchErrors.some((error) => error.includes("request tenant")), true);
});

test("Windchill sync rejects retired inline whole-dataset artifacts", () => {
  const errors = [];
  checkDataConnectionConnectorBoundaries(
    "apps/api/src/data_connection/connectors/windchill/adapter.ts",
    `
      type: "foundry_worker"
      agentProxyRole: "network_only"
      windchillFoundryWorkerRuntime
      async function fetchAllEntitySetRecords() { records.push(...page); }
      createConnectorServiceClientAdapter(WINDCHILL_CONNECTOR_SERVICE_URL)
    `,
    errors
  );
  assert.equal(errors.some((error) => error.includes("retired inline whole-dataset path")), true);
  assert.equal(errors.some((error) => error.includes("reference-streamed")), true);
});

test("Windchill sync contract requires bounded reference-backed streaming", () => {
  const errors = [];
  checkDataConnectionConnectorBoundaries(
    "apps/api/src/data_connection/connectors/windchill/adapter.ts",
    `
      type: "foundry_worker"
      agentProxyRole: "network_only"
      windchillFoundryWorkerRuntime
      requiredWindchillArtifactStore
      streamEntitySetArtifactRows
      rowDataReference
      assertRetiredWindchillConnectorServiceIsNotConfigured
      WINDCHILL_INCREMENTAL_UNAVAILABLE_MESSAGE
      transactionTypes: ["snapshot"]
      (request.transactionType ?? "snapshot") !== "snapshot"
      incremental changes require the dedicated immutable append log
      windchillIncrementalCapabilityFromMetadata
      config.syncMaxRows
      page.nextLink
      kind: "snapshot_table"
      :snapshot\`
      requiredHealthCheckedAt(health)
      connectorSourceId: WINDCHILL_SOURCE_ID
    `,
    errors
  );

  assert.equal(errors.some((error) => error.includes("Windchill APPEND must be rejected")), false);
  assert.equal(errors.some((error) => error.includes("Windchill SNAPSHOT syncs must")), false);
  assert.equal(errors.some((error) => error.includes("retired inline whole-dataset path")), false);
});

test("authoritative source cursors reject full checkpoint inventory reconstruction", () => {
  const errors = [];
  checkDataConnectionConnectorBoundaries(
    "apps/api/src/data_connection/sync/authoritative_checkpoint.ts",
    "async function listAllSourceCheckpoints() { checkpoints.push(...page.checkpoints); return store.listCheckpointsPage(); }",
    errors
  );
  assert.equal(errors.some((error) => error.includes("bounded distinct-cursor persistence aggregate")), true);
  assert.equal(errors.some((error) => error.includes("must not materialize the checkpoint inventory")), true);
});

const validScheduleSource = `
  lastRunAt: now
  lastStatus: "blocked" as const
  failedOperationalOutcome(schedule, nowDate, diagnostics)
  normalizeOperationalPolicy
  successfulOperationalOutcome
  dataConnectionScheduleCadenceOffsets
  withoutOperationalFailureState
  deleteDataConnectionSyncSchedule
  store.get(id, filters)
  store.remove(schedule, filters)
  data_connection_sync_schedule_deleted
  deleteDataConnectionSourceSyncSchedules
  scanDataConnectionSyncSchedules(store, { ...filters, sourceId: id })
  syncScheduleMatchesPageFilters(candidate, filters)
  Array.isArray(request.scheduleIds)
  uniqueScheduleIds(request.scheduleIds)
  store.get(scheduleId, filters)
  Unknown scoped Data Connection sync schedule id
  reconcileDataConnectionSyncScheduleHealth
  blockerKind: "source_health"
  schedule.blockerKind === "source_health"
  schedule.blockerKind === "kernel_read"
  blockerKind: "kernel_read"
`;

const validSchedulePolicySource = `
  status: circuitOpen ? "blocked" : "active"
  nextScheduledRunAt(now, backoffMs)
  blockerKind: "operational_policy" as const
  activeGenerationProtection !== true
  archiveRequired !== true
`;

test("Data Connection source deletion keeps its resource retry anchor until cleanup succeeds", () => {
  const errors = [];
  checkDataConnectionConnectorBoundaries(ROUTE_FILE, `
    await handleDataConnectionStreamRoutes(request, response, url, { serviceScope });
    await context.dataConnection.deleteSourceCredential(sourceResource.resourceId, serviceScope);
    await context.dataConnection.deleteSourceSyncSchedules(sourceResource.resourceId, context.serviceScope);
    await context.projects.deleteResource(projectId, sourceResource.resourceId);
  `, errors);

  assert.deepEqual(errors, []);
});

test("Data Connection source deletion rejects project-resource removal before dependent cleanup", () => {
  const errors = [];
  checkDataConnectionConnectorBoundaries(ROUTE_FILE, `
    await context.projects.deleteResource(projectId, sourceResource.resourceId);
    await context.dataConnection.deleteSourceCredential(sourceResource.resourceId, serviceScope);
    await context.dataConnection.deleteSourceSyncSchedules(sourceResource.resourceId, context.serviceScope);
  `, errors);

  assert.equal(errors.some((error) => error.includes("clean credentials and schedules before deleting")), true);
});

test("Data Connection schedule boundary accepts bounded retry and circuit-breaker semantics", () => {
  const errors = [];
  checkDataConnectionConnectorBoundaries(SCHEDULE_FILE, validScheduleSource, errors);

  assert.deepEqual(errors, []);
});

test("Data Connection schedule boundary rejects loss of backoff or circuit fail-closed semantics", () => {
  const errors = [];
  checkDataConnectionConnectorBoundaries(
    "apps/api/src/data_connection/sync/schedule_operational_policy.ts",
    validSchedulePolicySource
      .replace('status: circuitOpen ? "blocked" : "active"', 'status: "active"')
      .replace("nextScheduledRunAt(now, backoffMs)", "nextScheduledRunAt(now, schedule.intervalMs)"),
    errors
  );

  assert.equal(errors.some((error) => error.includes('status: circuitOpen ? "blocked" : "active"')), true);
  assert.equal(errors.some((error) => error.includes("nextScheduledRunAt(now, backoffMs)")), true);
});

test("connector sync audit preserves object scope in both snapshots and content digests", () => {
  const errors = [];
  checkDataConnectionConnectorBoundaries(
    "apps/api/src/data_connection/connectors/sync_executor.ts",
    [
      "sourceAclPublicationBlocker",
      "const sourceAclBlocker",
      "missingConnectorRuntimeSyncRun",
      "connectorRunObjectRefFields(context.request, sync)",
      "objectRefs: [...run.objectRefs]",
      "objectRefs: [...(run.objectRefs ?? [])].sort()"
    ].join("\n"),
    errors
  );
  assert.equal(errors.some((error) => error.includes("effective object scope")), false);
});
