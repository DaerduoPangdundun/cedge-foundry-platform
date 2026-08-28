import {
  isPlatformRouteContributionSource,
  requireProjectScopedRouteAccess,
  sourceContainsToken
} from './platform_feature_check_helpers.mjs';

const DATA_CONNECTION_MODULE_LINE_BUDGETS = new Map([
  ["apps/api/src/data_connection/connectors/service.ts", 1_520],
  ["apps/api/src/data_connection/connectors/writeback_proposal_audit.ts", 250],
  ["apps/api/src/data_connection/sync/mirror_projection.ts", 1_250],
  ["apps/api/src/data_connection/sync/schedules.ts", 850],
  ["apps/api/src/data_connection/sync/schedule_operational_policy.ts", 350]
]);

export function checkDataConnectionConnectorBoundaries(file, source, errors) {
  const lineBudget = DATA_CONNECTION_MODULE_LINE_BUDGETS.get(file);
  if (lineBudget !== undefined) {
    const lineCount = source.split(/\r?\n/u).length;
    if (lineCount > lineBudget) {
      errors.push(`${file}: Data Connection production module must stay within ${lineBudget} lines (found ${lineCount})`);
    }
  }
  if (file === "apps/api/src/routes/data_connection.ts") {
    if (!source.includes("handleDataConnectionStreamRoutes(request, response, url")) {
      errors.push(`${file}: the Data Connection aggregate route must delegate Stream endpoints to the Stream domain route module`);
    }
    for (const token of [
      "context.streamKernel!.createProjectStream(",
      "const streamRecordsMatch =",
      'context.streamWorkers!.health('
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Stream endpoint implementation must remain outside the aggregate Data Connection route (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/data_connection_stream_routes.ts") {
    for (const token of [
      "handleDataConnectionStreamRoutes",
      '"/api/data-connection/streams/:streamId/records"',
      '"/api/data-connection/streams/:streamId/archives"',
      '"/api/data-connection/streams/:streamId/health"',
      '"/api/data-connection/streams/:streamId/alerts"',
      '"/api/data-connection/streams/:streamId/alert-subscription"',
      '"/api/data-connection/streams/:streamId/alerts/reconcile"',
      '"/api/data-connection/streams/:streamId/control"'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Stream route domain must own its complete endpoint surface (${token})`);
      }
    }
  }
  if (file === "apps/api/src/presets/core/platform_core_runtime_services.ts") {
    for (const token of [
      "const projectionTenant = platformTenantScope({",
      "...projectionTenant"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: projection workers must bind to the configured runtime tenant (${token})`);
      }
    }
    if ((source.match(/scope: projectionTenant/g)?.length ?? 0) < 2) {
      errors.push(`${file}: Data Connection projection workers must bind source mirror and writeback drains to the runtime tenant`);
    }
    if (!source.includes("createDataConnectionStreamAlertProjectionWorker")) {
      errors.push(`${file}: Data Connection Stream alert reconciliation must run in the managed projection scheduler`);
    }
    if (!source.includes("createDataConnectionStreamArchiveProjectionWorker")) {
      errors.push(`${file}: Data Connection Stream cold storage must run in the managed projection scheduler`);
    }
    if (!source.includes("createConfiguredRedisStreamUrlResolver")) {
      errors.push(`${file}: project Stream workers must resolve configured Redis credentials through the platform secret boundary`);
    }
  }
  if (file === "apps/api/src/data_connection/writeback/writeback_proposal_projection_worker.ts") {
    for (const token of [
      "scope?: DataConnectionProjectScope",
      "}, options.scope)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: writeback proposal projection drains must preserve configured tenant scope (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/storage/mirror_dataset_store.ts") {
    for (const retiredToken of ["writeRows(", "writeDataConnectionMirroredDatasetRows", "projectedDataConnectionMirroredDatasetRowsAfterWrite"]) {
      if (source.includes(retiredToken)) {
        errors.push(`${file}: immutable mirror reads must not retain the retired direct-write surface (${retiredToken})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/storage/mirror_dataset_object_projection.ts") {
    if (!source.includes("scanDataConnectionMirroredDatasetObjectRecordPages")) {
      errors.push(`${file}: mirrored object projection must expose the bounded page iterator`);
    }
    for (const retiredToken of [
      "materializeDataConnectionMirroredDatasetObjectRecords",
      "records.push(...page)"
    ]) {
      if (source.includes(retiredToken)) {
        errors.push(`${file}: mirrored object projection must not restore whole-dataset accumulation (${retiredToken})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/sync/mirror_projection.ts") {
    for (const token of [
      "DATA_CONNECTION_MIRROR_GENERATION_STAGE_MAX_EVENTS",
      "DATA_CONNECTION_MIRROR_GENERATION_STAGE_MAX_BYTES",
      "DATA_CONNECTION_MIRROR_GENERATION_RECORD_MAX_BYTES",
      "batchBytes + eventBytes",
      "options.artifactStore.readRows(",
      "inline full-row snapshots are no longer a production write path"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: immutable mirror generation staging must be bounded by rows, bytes, and single-record size (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/rest/rest_connector_client.ts") {
    for (const token of [
      "export async function* streamRestApiRecords",
      "streamRestApiPageRecords(",
      "config.maxTotalResponseBytes - totalResponseBytes",
      "REST_API_MAX_IN_MEMORY_SAMPLE_RECORDS"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: REST bulk reads must remain cumulative-byte-bounded and record-streamed (${token})`);
      }
    }
    for (const retiredToken of [
      "await response.arrayBuffer()",
      "await response.text()",
      "await response.json()",
      "records.push(...page"
    ]) {
      if (source.includes(retiredToken)) {
        errors.push(`${file}: REST bulk reads must not restore whole-page or whole-snapshot buffering (${retiredToken})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/rest/rest_response_stream.ts") {
    for (const token of [
      "REST_RESPONSE_STREAM_CHUNK_BYTES",
      "streamResponseBytes(",
      "maximumRecordBytes",
      "reader.cancel()"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: REST response parsing must retain chunk, record, and cancellation bounds (${token})`);
      }
    }
    for (const retiredToken of ["Buffer.concat(", "await response.arrayBuffer()", "await response.text()"]) {
      if (source.includes(retiredToken)) {
        errors.push(`${file}: REST response parsing must not reintroduce a full response buffer (${retiredToken})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/rest/rest_bulk_snapshot.ts") {
    for (const token of ["streamRestApiRecords(", "artifactStore.writeRows({", "rows: rows()", "rowDataReference: reference"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: REST snapshots must stream directly into the reference-backed artifact store (${token})`);
      }
    }
  }
  if (file === "packages/shared/src/data_connection_core.ts") {
    for (const token of ["DataConnectionEgressMode", "egressSupport?: DataConnectionEgressMode[]"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: source types must model network egress independently from worker execution (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/catalog/source_type_configuration.ts") {
    for (const token of ["sourceTypeEgressSupport(sourceType)", 'egressSupport.includes("direct_egress")', 'egressSupport.includes("agent_proxy")']) {
      if (!source.includes(token)) {
        errors.push(`${file}: source connection modes must derive from egress support, not Agent worker placement (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/catalog/source_type_definitions.ts") {
    for (const sourceTypeId of ["postgresql", "windchill-wrs"]) {
      const block = source.match(new RegExp(`id: "${sourceTypeId}"[\\s\\S]*?setupRequirements:`))?.[0] ?? "";
      for (const token of ['workerSupport: ["foundry_worker"]', 'egressSupport: ["direct_egress", "agent_proxy"]']) {
        if (!block.includes(token)) {
          errors.push(`${file}: ${sourceTypeId} must execute in a Foundry worker while supporting direct or Agent-proxy egress (${token})`);
        }
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/windchill/adapter.ts") {
    for (const token of [
      'type: "foundry_worker"',
      'agentProxyRole: "network_only"',
      "windchillFoundryWorkerRuntime",
      "requiredWindchillArtifactStore",
      "streamEntitySetArtifactRows",
      "rowDataReference",
      "assertRetiredWindchillConnectorServiceIsNotConfigured"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Windchill capability execution must remain Foundry-worker-owned and reference-streamed (${token})`);
      }
    }
    for (const retiredToken of [
      "fetchAllEntitySetRecords",
      "fetchAllIncrementalEntitySetRecords",
      "records.push(...page)",
      "createConnectorServiceClientAdapter",
      'placement: "connector_service"',
      "streamIncrementalEntitySetArtifactRows",
      "decodeWindchillIncrementalCursor"
    ]) {
      if (source.includes(retiredToken)) {
        errors.push(`${file}: Windchill sync must not restore the retired inline whole-dataset path (${retiredToken})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/postgres/postgres_instance_adapter.ts") {
    for (const token of [
      'type: "foundry_worker"',
      'agentProxyRole: "network_only"',
      'transactionType !== "snapshot"',
      "POSTGRES_INCREMENTAL_UNSUPPORTED_MESSAGE"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL instance execution must remain Foundry-worker-owned and reject unpublished incremental dispatch (${token})`);
      }
    }
    if (source.includes('from "./postgres_cdc.js"')) {
      errors.push(`${file}: PostgreSQL runtime must not dispatch the diagnostic logical-slot reader before an immutable append log exists`);
    }
  }
  if (file === "apps/api/src/data_connection/connectors/configured_source_runtime.ts") {
    for (const token of [
      'kind: "cdc_sync"',
      'availability: "planned"',
      "CDC dispatch is unavailable"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL CDC must remain explicitly planned and fail closed until append-log publication exists (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/connector_agent_dispatch.ts") {
    for (const token of ["createLegacyAgentWorkerDispatchAdapters", "dataConnectionConnectorUsesLegacyAgentWorker(adapter.manifest)"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: connector Agent dispatch must remain an explicit legacy Agent worker path (${token})`);
      }
    }
    if (!source.includes("connectorAgentRegistry.findDispatchableAgent(manifest.id, request)")) {
      errors.push(`${file}: connector Agent dispatch must use direct persistence-backed selection in the request tenant`);
    }
    if (source.includes("connectorAgentRegistry.listAgents(request)")) {
      errors.push(`${file}: connector Agent dispatch must not rebuild the tenant agent registry before dispatch`);
    }
  }
  if (file === "apps/api/src/data_connection/agents/connector_agent_registry.ts") {
    for (const token of ["dataConnectionConnectorUsesLegacyAgentWorker", 'code: "connector.agent.worker_boundary"', "must execute in a Foundry worker and use Agent proxy for network egress"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Agent registration must reject Foundry worker capability execution (${token})`);
      }
    }
    for (const token of [
      "listAgents(options?: ConnectorAgentRegistryListOptions)",
      "connectorAgentStoreKey(record.agentId, scope)",
      "store.listPage({ ...options, limit })",
      "store.findDispatchable(connectorId, generatedAt, scope)",
      "store.get(request.agentId, scope)",
      "}, scope)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: connector Agent registry operations and memory state must preserve tenant scope (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/storage/connector_agent_registry_store.ts") {
    for (const token of [
      "listConnectorAgentsPage(namespace",
      "findDispatchableConnectorAgent(",
      "getConnectorAgent(namespace, agentId, platformTenantScope(scope))",
      "platformTenantScope(options)",
      "platformTenantScope(scope)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: persistent connector Agent registry operations must preserve tenant scope (${token})`);
      }
    }
  }
  if (file === "apps/connectors/src/agent_supervisor.ts" && !source.includes("assertLegacyAgentWorkerManifests([options.runtime.manifest])")) {
    errors.push(`${file}: the Agent supervisor must fail before starting a Foundry worker connector runtime`);
  }
  if (file === "apps/foundry-web/src/features/data-connection/source-creation/sourceCreationModel.ts") {
    for (const token of ["Private network via Agent proxy", "Agent network proxy", "Agent proxy forwards network traffic only"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: source setup UX must present Agent as a network-only proxy (${token})`);
      }
    }
    if (source.includes("An Agent connector runs near your systems")) {
      errors.push(`${file}: source setup UX must not claim that Agent proxy executes connector capabilities`);
    }
  }
  if (file === "apps/api/src/data_connection/sync/schedules.ts") {
    for (const token of [
      'lastRunAt: now',
      'lastStatus: "blocked" as const',
      "failedOperationalOutcome(schedule, nowDate, diagnostics)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: failed scheduled executions must persist their blocked last result and delegate bounded retry policy (${token})`);
      }
    }
    for (const token of [
      "normalizeOperationalPolicy",
      "successfulOperationalOutcome",
      "dataConnectionScheduleCadenceOffsets",
      "withoutOperationalFailureState"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: schedule orchestration must delegate operational policy and cadence state (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/sync/schedule_operational_policy.ts") {
    for (const token of [
      'status: circuitOpen ? "blocked" : "active"',
      "nextScheduledRunAt(now, backoffMs)",
      'blockerKind: "operational_policy" as const',
      "activeGenerationProtection !== true",
      "archiveRequired !== true"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: operational policy must retain bounded backoff, circuit breaking, and fail-closed retention declarations (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/sync/schedules.ts") {
    for (const token of ["deleteDataConnectionSyncSchedule", "store.get(id, filters)", "store.remove(schedule, filters)", "data_connection_sync_schedule_deleted"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: schedule removal must resolve and delete the exact project-scoped schedule (${token})`);
      }
    }
    for (const token of [
      "Array.isArray(request.scheduleIds)",
      "uniqueScheduleIds(request.scheduleIds)",
      "store.get(scheduleId, filters)",
      "Unknown scoped Data Connection sync schedule id"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: manual due execution must remain restricted to explicitly requested scoped schedule ids (${token})`);
      }
    }
    for (const token of [
      "reconcileDataConnectionSyncScheduleHealth",
      'blockerKind: "source_health"',
      'schedule.blockerKind === "source_health"',
      'schedule.blockerKind === "kernel_read"',
      'blockerKind: "kernel_read"'
    ]) {
      const sourceHealthKindIsDerived = source.includes("scheduleDiagnosticBlockerKind(")
        && source.includes('?? "source_health"')
        && source.includes('schedule.status === "paused" || schedule.blockerKind === "kernel_read"')
        && source.includes('schedule.status === "blocked" && (schedule.blockerKind === "source_health" || schedule.blockerKind === "configuration")');
      const sourceHealthTokenIsSatisfiedByDerivedKind = (
        token === 'blockerKind: "source_health"'
        || token === 'schedule.blockerKind === "source_health"'
      ) && sourceHealthKindIsDerived;
      if (!source.includes(token) && !sourceHealthTokenIsSatisfiedByDerivedKind) {
        errors.push(`${file}: source-health schedule reconciliation must preserve paused and DatasetKernel-blocked operator intent (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/sync/authoritative_checkpoint.ts") {
    for (const token of [
      "store.resolveCheckpointCursor({",
      "targetObjectTypeIds: objectRefs",
      "if (resolution.ambiguous)",
      "normalizedCursor(resolution.cursor)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: authoritative source cursors must use the bounded distinct-cursor persistence aggregate (${token})`);
      }
    }
    for (const retiredToken of ["listAllSourceCheckpoints", "listCheckpointsPage", "checkpoints.push(...page.checkpoints)"]) {
      if (source.includes(retiredToken)) {
        errors.push(`${file}: authoritative source cursor resolution must not materialize the checkpoint inventory (${retiredToken})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/service.ts") {
    for (const token of [
      "connectorAgentRegistry.listAgents(filters)",
      "connectorAgentRegistry.registerAgent(request, filters)",
      "connectorAgentRegistry.recordHeartbeat(request, filters)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection service must propagate authenticated tenant scope to connector Agents (${token})`);
      }
    }
    for (const token of [
      "requireDataConnectionTenantScope(filters)",
      "options.persistence?.withAdvisoryLock",
      "syncScheduleDrainLockKey(scopedFilters)",
      '"data-connection-sync-schedule-drain"'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: due schedule drains must serialize by tenant and project through persistence advisory locks (${token})`);
      }
    }
    for (const token of ["listSyncSchedules: async", "listDataConnectionSyncSchedules(syncScheduleStore, limit, filters)"] ) {
      if (!source.includes(token)) {
        errors.push(`${file}: schedule listing must use the page-plus-aggregate read path (${token})`);
      }
    }
    const scheduleListStart = source.indexOf("listSyncSchedules: async");
    const scheduleListEnd = scheduleListStart >= 0 ? source.indexOf("upsertSyncSchedule: async", scheduleListStart) : -1;
    const scheduleListSource = scheduleListStart >= 0
      ? source.slice(scheduleListStart, scheduleListEnd >= 0 ? scheduleListEnd : undefined)
      : "";
    if (scheduleListSource.includes("reconcileDataConnectionSyncScheduleHealth(")
      || scheduleListSource.includes("registryForSchedules(")) {
      errors.push(`${file}: schedule listing must not mutate or full-scan persisted schedule inventory during a read`);
    }
    for (const token of [
      "const planSyncRequest = async",
      "dataConnectionSyncRequestForRegistry(request, currentRegistry)",
      "adapters: await runtimeAdaptersForSources(runtimeSourceIds, resolvedRequest, currentRegistry)",
      "planSyncRequest(request, executionOptions)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: sync planning and execution must resolve the same source-scoped runtime adapter (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/sync_executor.ts") {
    for (const token of ["sourceAclPublicationBlocker", "const sourceAclBlocker", "missingConnectorRuntimeSyncRun"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Windchill sync planning and execution must fail closed on missing source ACL parity (${token})`);
      }
    }
    for (const token of [
      "connectorRunObjectRefFields(context.request, sync)",
      "objectRefs: [...run.objectRefs]",
      "objectRefs: [...(run.objectRefs ?? [])].sort()"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: connector run and snapshot audit evidence must preserve the effective object scope (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/sync/lineage.ts") {
    for (const token of ["objectRefs: [...run.objectRefs]", "objectRefs: run.objectRefs"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: sync snapshot lineage and digest must include the exact object scope (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/storage/sync_run_store.ts") {
    if (!source.includes("objectRefs: snapshot.objectRefs")) {
      errors.push(`${file}: persisted sync audit events must retain snapshot object scope`);
    }
  }
  if (file === "apps/api/src/data_connection/sync/schedules.ts") {
    for (const token of [
      "deleteDataConnectionSourceSyncSchedules",
      "scanDataConnectionSyncSchedules(store, { ...filters, sourceId: id })",
      "syncScheduleMatchesPageFilters(candidate, filters)",
      "store.remove(schedule, filters)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: source deletion must remove every exactly scoped persisted sync schedule (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/data_connection_source_routes.ts") {
    const cleanupTokens = [
      "deleteSourceCredential(",
      "deleteSourceSyncSchedules(sourceResource.resourceId, context.serviceScope)",
      "context.projects.deleteResource("
    ];
    for (const token of cleanupTokens) {
      if (!source.includes(token)) {
        errors.push(`${file}: source deletion must retain its retry anchor until dependent cleanup succeeds (${token})`);
      }
    }
    const cleanupIndexes = cleanupTokens.map((token) => source.indexOf(token));
    if (cleanupIndexes.every((index) => index >= 0) && !(
      cleanupIndexes[0] < cleanupIndexes[1] && cleanupIndexes[1] < cleanupIndexes[2]
    )) {
      errors.push(`${file}: source deletion must clean credentials and schedules before deleting the project resource`);
    }
  }
  if (file === "apps/api/src/data_connection/resources/project_source_resources.ts") {
    for (const token of [
      "sourceUrl: dataConnectionConfiguredSourceUrl(projectId, resourceId)",
      "sourceUrl: dataConnectionConfiguredSourceUrl(existing.projectId, existing.resourceId)",
      "dataConnectionSourceResourceMetadata(existing)\n    ?? dataConnectionConfiguredSourceResourceMetadata(existing)",
      "configuredSavedSourceResource(resource, configuredMetadata!)",
      'syncIds: metadata.sourceTypeId === "postgresql"',
      '[configuredPostgresSyncId(resource.resourceId)]',
      'configurationOwner: "project"',
      'configurationOwner: "runtime"',
      'No source-specific connection test evidence is available for source type ${sourceType.id}.'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: configured source deep links and mutable display identity must preserve project-scoped runtime identity (${token})`);
      }
    }
    if (source.includes("baseSource?.health.configured") || source.includes("baseSource!.health")) {
      errors.push(`${file}: a configured project source must not inherit health from a different connector source instance`);
    }
  }
  if (file === "apps/api/src/data_connection/credentials/source_credentials.ts") {
    for (const token of [
      "deleteDataConnectionSourceCredential",
      "store.deleteSecret(ref, platformTenantScope(scope))",
      "platformTenantScope(scope)",
      "sourceCredentialValue(registry, source, request)",
      "binding.origin === \"configured_source\"",
      "configuration?.credentialModes.flatMap",
      "Unknown Data Connection credential field",
      "Data Connection credential field is required",
      "JSON.stringify(Object.fromEntries"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: configured source credential rotation must preserve the authoritative structured credential schema (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/codebeamer/adapter.ts") {
    for (const token of ["codebeamer_connector_config", "codebeamer_connector_client", "codebeamer_connector_catalog", "codebeamer_connector_fixtures", "codebeamer_connector_snapshots", "fallback", "fixture", "fetch(", "buffer"] ) {
      if (source.toLowerCase().includes(token)) {
        errors.push(`${file}: production Codebeamer adapter must remain connector-service-only (${token})`);
      }
    }
    for (const token of ["createConnectorServiceClientAdapter", "createConnectorServiceHttpDispatch", "connector service or registered connector agent is required"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: production Codebeamer adapter must require the registered connector-service boundary (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/service_client_adapter.ts") {
    for (const token of [
      "assertReferenceBackedConnectorServiceSync(response)",
      'artifactTransport !== "platform_blob_ndjson_v1"',
      "connectorServiceStreamingReadiness",
      'status: "blocked"',
      "artifact.rows !== undefined",
      "artifact.rowKeys !== undefined",
      "artifact.changeOperations !== undefined",
      "runSync artifacts must be reference-backed streams",
      "reference.rowCount !== artifact.rowCount"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: connector-service runSync must reject retired inline row artifacts and require complete reference evidence (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/connector_service_transport.ts") {
    for (const token of [
      "DATA_CONNECTION_CONNECTOR_SYNC_STREAM_MEDIA_TYPE",
      "platform_blob_ndjson_v1",
      "executionOptions.artifactStore",
      "readConnectorServiceSyncStream",
      "maxSyncStreamBytes"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: connector-service runSync transport must remain a manifest-gated, reference-backed stream (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/connector_service_sync_stream.ts") {
    for (const token of [
      "maxTotalBytes",
      "maxLineBytes",
      "readWithInactivityTimeout",
      "artifactStore.writeRows",
      "expectedRowCount",
      "data_connection_connector_sync_stream_complete"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: connector-service stream ingestion must preserve byte, line, liveness, integrity, and completion bounds (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/connector_agent_dispatch.ts" && source.includes("?? adapter.")) {
    errors.push(`${file}: connector-service execution must not fall back to in-process adapter methods`);
  }
  if (file === "apps/api/src/data_connection/connectors/sync_executor.ts") {
    for (const token of ["connectorSyncArtifacts(run.artifacts, sync.id)", "connectorSyncArtifacts(run.artifacts, run.syncId)", "metadata: {\n      ...artifact.metadata,\n      syncId"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: normalized runs and snapshots must share explicit canonical artifact ownership (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/sync/sync_artifact_snapshots.ts") {
    for (const token of ["legacyFallback", "artifactId.split", "artifact.artifactId.includes", "owned.length ? owned"] ) {
      if (source.includes(token)) {
        errors.push(`${file}: sync artifact previews must not infer ownership through legacy artifact identity (${token})`);
      }
    }
    if (!source.includes("artifact.metadata?.syncId?.trim()")) {
      errors.push(`${file}: sync artifact previews must require explicit metadata.syncId ownership`);
    }
  }
  if (file === "apps/foundry-web/src/features/data-connection/source-creation/useDataConnectionHomeController.ts") {
    for (const token of ["includeGlobalFallback", "globalSources(sources)"]) {
      if (source.includes(token)) {
        errors.push(`${file}: project Data Connection recents must not inject platform-global sources through an empty-state fallback (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/windchill/windchill_connector_catalog.ts") {
    const runnableObjectRefBindings = source.match(/objectRefs: windchillRunnableObjectRefs\(/g) ?? [];
    if (runnableObjectRefBindings.length !== 6) {
      errors.push(`${file}: every Windchill business sync must derive executable object refs from live readiness evidence (expected 6 bindings, found ${runnableObjectRefBindings.length})`);
    }
    for (const token of [
      "WINDCHILL_REQUIRED_OBJECT_REFS_BY_DOMAIN",
      "windchillSyncCatalogState",
      "windchillRunnableObjectRefs"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Windchill readiness and execution must share one canonical object-ref contract (${token})`);
      }
    }
    if (/WINDCHILL_REQUIRED_OBJECT_REFS_BY_DOMAIN[\s\S]*?navigation:/.test(source)) {
      errors.push(`${file}: executable Windchill sync requirements must name metadata-backed entity sets, not navigation properties`);
    }
    const snapshotContracts = source.match(/transactionType: "snapshot"/g) ?? [];
    if (snapshotContracts.length !== 7) {
      errors.push(`${file}: every Windchill sync, including metadata coverage, must remain SNAPSHOT until live WRS incremental ordering and cursor semantics are proven (expected 7 contracts, found ${snapshotContracts.length})`);
    }
    if (source.includes('transactionType: "append"')) {
      errors.push(`${file}: Windchill catalog must not advertise APPEND against a WRS runtime that does not honor LastModified cursor semantics`);
    }
  }
  if (file === "apps/api/src/data_connection/connectors/windchill/windchill_connector_snapshots.ts") {
    for (const token of [
      '!availability || metadataUnknown',
      'liveEntitySets.length ? "partial" : "blocked"'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Windchill coverage snapshots must distinguish unknown or empty coverage from verified mixed coverage (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/windchill/windchill_connector_catalog.ts") {
    for (const token of [
      'status: "partial"',
      'state.readiness?.availableObjectRefs'
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: mixed Windchill coverage must publish only verified available object refs as a runnable partial sync (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/windchill/adapter.ts") {
    for (const token of [
      "requiredHealthCheckedAt(health)",
      "connectorSourceId: WINDCHILL_SOURCE_ID"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: explicit Windchill health evidence must carry probe-owned time and canonical connector source identity (${token})`);
      }
    }
    if (source.includes("health.checkedAt ?? new Date")) {
      errors.push(`${file}: Windchill health evidence must not synthesize a probe timestamp`);
    }
    for (const token of [
      "WINDCHILL_INCREMENTAL_UNAVAILABLE_MESSAGE",
      'transactionTypes: ["snapshot"]',
      '(request.transactionType ?? "snapshot") !== "snapshot"',
      "incremental changes require the dedicated immutable append log"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Windchill APPEND must be rejected until a dedicated immutable append-log destination exists (${token})`);
      }
    }
    for (const token of [
      "WindchillRecordReadOptions",
      "LastModified gt",
      "$orderby=",
      'changeSemantics: "incremental_upsert_poll"',
      'insertUpdateAttribution: "unknown"',
      'deleteCapture: "none"'
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Windchill snapshot runtime must not retain unproven APPEND or CDC mechanics (${token})`);
      }
    }
    for (const token of [
      "streamEntitySetArtifactRows",
      "requiredWindchillArtifactStore",
      "config.syncMaxRows",
      "page.nextLink",
      'kind: "snapshot_table"',
      "rowDataReference",
      ":snapshot`"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Windchill SNAPSHOT syncs must stream bounded pages into reference-backed non-sample artifacts (${token})`);
      }
    }
    for (const token of [':sample`', 'kind: "sample_table"']) {
      if (source.includes(token)) {
        errors.push(`${file}: Windchill runSync must not materialize bounded preview artifacts as completed snapshots (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/connector_health_evidence_projection.ts") {
    for (const token of [
      "evidence.connectorSourceId",
      "sync.connectorSourceId",
      "latestConnectorHealthEvidence",
      "projectConnectorHealthEvidence"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: persisted connector health must be projected by canonical connector instance identity (${token})`);
      }
    }
    if (source.includes("evidenceBySourceType")) {
      errors.push(`${file}: connector health evidence must not be shared across all connections of one source type`);
    }
  }
  if (file === "apps/api/src/data_connection/connectors/operation_executor.ts") {
    if (!source.includes("connectorHealthEvidence: response.healthEvidence")) {
      errors.push(`${file}: explicit connector health evidence must be persisted with the operation audit record`);
    }
    for (const token of [
      'binding.origin === "configured_source"',
      "!source.health.configured",
      "runtimeUnboundConnectorOperationRecord",
      "The platform-level connector adapter was not used"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: source-scoped configured resources must not fall back to a platform-level connector adapter (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/service.ts") {
    for (const token of [
      "operationStore.listPage",
      'operationType: "test_source"',
      "createLatestConnectorHealthEvidenceAccumulator",
      "evidence.add(page.operations)",
      "projectConnectorHealthEvidence",
      "connectorHealthEvidenceCache.clear()"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: registry readiness must restore persisted connector health across process lifecycles (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/windchill_connector.ts") {
    for (const token of [
      "createWindchillDataConnectionConnectorAdapter",
      "./windchill_connector_client.js",
      "./windchill_connector_config.js",
      "./windchill_connector_catalog.js",
      "./windchill_connector_snapshots.js",
      "windchillSourceConfig",
      "windchillHealth",
      "windchillDataConnectionConnectorCatalog",
      "windchillSourceSchemaSnapshot",
      "windchillSourcePreviewSnapshot"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Windchill Data Connection connector must stay a thin factory over split config, client, catalog, and snapshot modules (${token})`);
      }
    }
    for (const token of ["envValue", "Buffer", "fetch", "AbortController", "WINDCHILL_FIELDS", "DEFAULT_DOMAIN_SURFACES", "windchillSurfaceRows"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Windchill Data Connection connector must not inline config, WRS client, domain surface, or snapshot mechanics (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/windchill_connector_config.ts") {
    for (const token of [
      "envValue",
      "WINDCHILL_SOURCE_ID",
      "WINDCHILL_SYNC_ID",
      "WINDCHILL_CONTENT_SYNC_ID",
      "WINDCHILL_AGENT_ID",
      "WINDCHILL_WEBHOOK_ID",
      "WINDCHILL_ICON_URL",
      "WINDCHILL_ONTOLOGY_DATA_SOURCES",
      "WindchillSourceConfig",
      "windchillSourceConfig",
      "windchillCredentialsConfigured",
      "normalizePath"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Windchill connector config must own environment normalization, WRS path defaults, and credential state (${token})`);
      }
    }
    for (const token of ["fetch", "AbortController", "DataConnectionConnectorCatalog", "sourceSchema", "sourcePreview"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Windchill connector config must stay independent from WRS probes, catalogs, and snapshots (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/windchill_connector_client.ts") {
    for (const token of [
      "Buffer",
      "fetch",
      "AbortController",
      "WindchillHealthProbe",
      "authHeader",
      "windchillProbe",
      "windchillHealth",
      "windchillCredentialsConfigured"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Windchill connector client must own WRS auth, health probe, timeout, and fetch mechanics (${token})`);
      }
    }
    for (const token of ["DataConnectionConnectorCatalog", "windchillDataConnectionConnectorCatalog", "DataConnectionSourcePreviewResponse", "DataConnectionSourceSchemaResponse"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Windchill connector client must stay independent from catalog and snapshot response shaping (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/windchill_connector_catalog.ts") {
    for (const token of [
      "windchillDataConnectionConnectorCatalog",
      "DataConnectionConnectorCatalog",
      "WindchillHealthProbe",
      "WindchillSourceConfig",
      "WINDCHILL_SOURCE_ID",
      "WINDCHILL_SYNC_ID",
      "WINDCHILL_CONTENT_SYNC_ID",
      "WINDCHILL_AGENT_ID",
      "WINDCHILL_WEBHOOK_ID",
      "WINDCHILL_ICON_URL"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Windchill connector catalog must own catalog assembly from normalized config and health probe results (${token})`);
      }
    }
    for (const token of ["envValue", "fetch", "AbortController", "DataConnectionSourcePreviewResponse", "DataConnectionSourceSchemaResponse"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Windchill connector catalog must stay independent from env loading, WRS probes, and snapshots (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/windchill_connector_snapshots.ts") {
    for (const token of [
      "WINDCHILL_FIELDS",
      "DEFAULT_DOMAIN_SURFACES",
      "windchillSourceSchemaSnapshot",
      "windchillSourcePreviewSnapshot",
      "windchillSurfaceRows",
      "connector_snapshot",
      "actionable_snapshot"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Windchill connector snapshots must own domain-surface schema/preview response shaping (${token})`);
      }
    }
    for (const token of ["envValue", "fetch", "AbortController", "DataConnectionConnectorCatalog", "windchillDataConnectionConnectorCatalog"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Windchill connector snapshots must stay independent from env loading, live WRS probes, and catalog assembly (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/codebeamer_connector.ts") {
    for (const token of [
      "createCodebeamerDataConnectionConnectorAdapter",
      "./codebeamer_connector_client.js",
      "./codebeamer_connector_config.js",
      "./codebeamer_connector_catalog.js",
      "./codebeamer_connector_snapshots.js",
      "codebeamerSourceConfig",
      "codebeamerHealth",
      "codebeamerDataConnectionConnectorCatalog",
      "codebeamerSourceSchemaSnapshot",
      "codebeamerSourcePreviewSnapshot"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Codebeamer Data Connection connector must stay a thin factory over split config, client, catalog, and snapshot modules (${token})`);
      }
    }
    for (const token of ["envValue", "Buffer", "fetch", "AbortController", "CODEBEAMER_FIELDS", "CODEBEAMER_DEMO_ITEMS", "codebeamerScenarioFiles"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Codebeamer Data Connection connector must not inline config, REST client, fixture, or snapshot mechanics (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/codebeamer_connector_config.ts") {
    for (const token of [
      "envValue",
      "codebeamerFixturePaths",
      "CODEBEAMER_SOURCE_ID",
      "CODEBEAMER_SYNC_ID",
      "CODEBEAMER_TRACE_SYNC_ID",
      "CODEBEAMER_AGENT_ID",
      "CODEBEAMER_WEBHOOK_ID",
      "CODEBEAMER_ICON_URL",
      "CODEBEAMER_ONTOLOGY_DATA_SOURCES",
      "CodebeamerSourceConfig",
      "CodebeamerDataConnectionConnectorOptions",
      "codebeamerCredentialsConfigured",
      "codebeamerSourceConfig",
      "codebeamerPublicEndpoint"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Codebeamer connector config must own env normalization, endpoint projection, and fixture path binding (${token})`);
      }
    }
    for (const token of ["fetch", "AbortController", "DataConnectionConnectorCatalog", "sourceSchema", "sourcePreview", "CODEBEAMER_DEMO_ITEMS"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Codebeamer connector config must stay independent from REST probes, catalogs, snapshots, and demo item data (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/codebeamer_connector_fixtures.ts") {
    for (const token of [
      "existsSync",
      "readdirSync",
      "CODEBEAMER_DEMO_ITEMS",
      "CodebeamerDemoItem",
      "codebeamerFixturePaths",
      "codebeamerScenarioFiles",
      "scenario-"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Codebeamer connector fixtures must own demo item data, fixture path discovery, and scenario file listing (${token})`);
      }
    }
    for (const token of ["envValue", "fetch", "AbortController", "DataConnectionConnectorCatalog", "DataConnectionSourcePreviewResponse", "DataConnectionSourceSchemaResponse"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Codebeamer connector fixtures must stay independent from env loading, REST probes, catalogs, and snapshot responses (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/codebeamer_connector_client.ts") {
    for (const token of [
      "Buffer",
      "fetch",
      "AbortController",
      "CodebeamerHealthProbe",
      "authHeader",
      "codebeamerProbe",
      "codebeamerHealth",
      "codebeamerCredentialsConfigured",
      "codebeamerScenarioFiles",
      "CODEBEAMER_DEMO_ITEMS"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Codebeamer connector client must own REST auth, live health probe, timeout, and local snapshot fallback decisions (${token})`);
      }
    }
    for (const token of ["DataConnectionConnectorCatalog", "codebeamerDataConnectionConnectorCatalog", "DataConnectionSourcePreviewResponse", "DataConnectionSourceSchemaResponse"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Codebeamer connector client must stay independent from catalog and snapshot response shaping (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/codebeamer_connector_catalog.ts") {
    for (const token of [
      "codebeamerDataConnectionConnectorCatalog",
      "DataConnectionConnectorCatalog",
      "CodebeamerHealthProbe",
      "CodebeamerSourceConfig",
      "CODEBEAMER_SOURCE_ID",
      "CODEBEAMER_SYNC_ID",
      "CODEBEAMER_TRACE_SYNC_ID",
      "CODEBEAMER_AGENT_ID",
      "CODEBEAMER_WEBHOOK_ID",
      "CODEBEAMER_ICON_URL"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Codebeamer connector catalog must own catalog assembly from normalized config and health probe results (${token})`);
      }
    }
    for (const token of ["envValue", "fetch", "AbortController", "DataConnectionSourcePreviewResponse", "DataConnectionSourceSchemaResponse", "CODEBEAMER_DEMO_ITEMS"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Codebeamer connector catalog must stay independent from env loading, REST probes, snapshots, and demo item data (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/codebeamer_connector_snapshots.ts") {
    for (const token of [
      "CODEBEAMER_FIELDS",
      "CODEBEAMER_DEMO_ITEMS",
      "codebeamerSourceSchemaSnapshot",
      "codebeamerSourcePreviewSnapshot",
      "itemValues",
      "codebeamerScenarioFiles",
      "connector_snapshot",
      "actionable_snapshot"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Codebeamer connector snapshots must own schema/preview response shaping over local demo tracker items (${token})`);
      }
    }
    for (const token of ["envValue", "fetch", "AbortController", "DataConnectionConnectorCatalog", "codebeamerDataConnectionConnectorCatalog"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Codebeamer connector snapshots must stay independent from env loading, live REST probes, and catalog assembly (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/manufacturing_seed_connector.ts") {
    for (const token of [
      "createManufacturingSeedDataConnectionConnectorAdapter",
      "./manufacturing_seed_definitions.js",
      "./manufacturing_seed_store.js",
      "./manufacturing_seed_catalog.js",
      "./manufacturing_seed_snapshots.js",
      "manufacturingSeedRoot",
      "manufacturingSourceDefinitions",
      "manufacturingSeedDataConnectionConnectorCatalog",
      "readManufacturingSeedSourceRows",
      "manufacturingSeedSourceSchemaSnapshot",
      "manufacturingSeedSourcePreviewSnapshot"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Manufacturing seed Data Connection connector must stay a thin factory over split definitions, store, catalog, and snapshot modules (${token})`);
      }
    }
    for (const token of ["node:fs", "readFileSync", "existsSync", "statSync", "DataConnectionSourceType", "DataConnectionSourcePreviewResponse", "selectedFields", "sourceRecord", "syncRecord", "recordId("]) {
      if (source.includes(token)) {
        errors.push(`${file}: Manufacturing seed connector must not inline seed definitions, filesystem reads, catalog assembly, or snapshot response mechanics (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/manufacturing_seed_definitions.ts") {
    for (const token of [
      "MANUFACTURING_SEED_AGENT_ID",
      "MANUFACTURING_SEED_SOURCE_TYPE_ID",
      "MANUFACTURING_SEED_CONNECTOR_VERSION",
      "ManufacturingSeedConnectorOptions",
      "ManufacturingSourceDefinition",
      "function field",
      "manufacturingSourceDefinitions",
      "manufacturingSeedOntologyDataSources",
      "manufacturingSeedSourceType"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Manufacturing seed definitions must own constants, source mappings, ontology datasource mappings, and source type metadata (${token})`);
      }
    }
    for (const token of ["node:fs", "readManufacturingSeedSourceRows", "DataConnectionConnectorCatalog", "DataConnectionSourcePreviewResponse", "DataConnectionSourceSchemaResponse", "SourceSnapshotContext"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Manufacturing seed definitions must stay independent from filesystem reads, catalog assembly, and snapshot responses (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/manufacturing_seed_store.ts") {
    for (const token of [
      "node:fs",
      "node:path",
      "SourceSnapshotContext",
      "manufacturingSeedRoot",
      "parseJson",
      "recordId",
      "readManufacturingSeedSourceRows",
      "manufacturingSeedFileExists"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Manufacturing seed store must own local JSON discovery, parsing, row materialization, and file existence checks (${token})`);
      }
    }
    for (const token of ["DataConnectionConnectorCatalog", "DataConnectionSourcePreviewResponse", "DataConnectionSourceSchemaResponse", "manufacturingSeedSourceType", "sourceHealth", "governance"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Manufacturing seed store must stay independent from catalog and snapshot response shaping (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/manufacturing_seed_catalog.ts") {
    for (const token of [
      "DataConnectionConnectorCatalog",
      "manufacturingSeedSourceType",
      "readManufacturingSeedSourceRows",
      "manufacturingSeedFileExists",
      "sourceHealth",
      "sourceRecord",
      "syncRecord",
      "agents",
      "governance",
      "manufacturingSeedDataConnectionConnectorCatalog"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Manufacturing seed catalog must own registry catalog assembly over definitions and store snapshots (${token})`);
      }
    }
    for (const token of ["node:fs", "readFileSync", "statSync", "DataConnectionSourcePreviewResponse", "DataConnectionSourceSchemaResponse", "selectedFields", "cellValue", "snapshotId"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Manufacturing seed catalog must stay independent from raw filesystem reads and source schema/preview response shaping (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/manufacturing_seed_snapshots.ts") {
    for (const token of [
      "MANUFACTURING_SEED_CONNECTOR_VERSION",
      "SourceSnapshotContext",
      "selectedFields",
      "requestLimit",
      "cellValue",
      "snapshotId",
      "manufacturingSeedSourceSchemaSnapshot",
      "manufacturingSeedSourcePreviewSnapshot",
      "connector_snapshot",
      "actionable_snapshot"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Manufacturing seed snapshots must own schema/preview response shaping over materialized source rows (${token})`);
      }
    }
    for (const token of ["node:fs", "readFileSync", "statSync", "DataConnectionConnectorCatalog", "manufacturingSeedSourceType", "sourceRecord", "syncRecord"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Manufacturing seed snapshots must stay independent from filesystem reads and catalog assembly (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/manufacturing_seed_objects.ts") {
    for (const token of [
      "#shared/objects",
      "./manufacturing_seed_object_model.js",
      "./manufacturing_seed_object_materialization.js",
      "./manufacturing_seed_object_providers.js",
      "platformObjectProviderRegistry",
      "manufacturingSeedObjectProviderRegistry"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Manufacturing seed object facade must only expose registry/materialization compatibility exports over split modules (${token})`);
      }
    }
    for (const token of [
      "node:fs",
      "readFileSync",
      "materializePlatformObjectRecords",
      "readManufacturingSeedDataset",
      "const erpCustomerProvider",
      "linkByField(",
      "../core/runtime/platform_runtime_services.js"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Manufacturing seed object facade must not own filesystem reads, materialization, provider definitions, or link mechanics (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/manufacturing_seed_object_store.ts") {
    for (const token of [
      "node:fs",
      "node:path",
      "ManufacturingSeedDataset",
      "manufacturingSeedObjectRoot",
      "readJsonFile",
      "seedFile",
      "generatedAt",
      "readManufacturingSeedDataset",
      "manufacturingSeedRows",
      "isRecord"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Manufacturing seed object store must own local seed dataset discovery and table row extraction (${token})`);
      }
    }
    for (const token of ["materializePlatformObjectRecords", "platformObjectProviderRegistry", "manufacturingSeedObjectProvider", "PlatformObjectProviderDefinition"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Manufacturing seed object store must stay independent from object provider definitions and record materialization (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/manufacturing_seed_object_model.ts") {
    for (const token of [
      "dataConnectionSourceInstanceId",
      "PlatformObjectProviderLinkResolver",
      "MANUFACTURING_DEMO_SENTINEL_OBJECT_TYPE",
      "MANUFACTURING_SEED_OBJECT_PROVIDER_VERSION",
      "MANUFACTURING_SEED_DATA_SOURCES",
      "MANUFACTURING_SEED_DATA_CONNECTION_SOURCES",
      "MANUFACTURING_SEED_SYNCS",
      "manufacturingSeedObjectProvider",
      "linkByField",
      "linkByScenarioTarget",
      "linkByProductionOrder",
      "relatedPlantId"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Manufacturing seed object model must own provider lineage, id/display helpers, and link resolver primitives (${token})`);
      }
    }
    for (const token of ["node:fs", "readManufacturingSeedDataset", "materializePlatformObjectRecords", "platformObjectProviderRegistry", "MANUFACTURING_SEED_OBJECT_PROVIDERS", "erpCustomerProvider"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Manufacturing seed object model must stay independent from filesystem reads, concrete provider lists, registry facade, and materialization (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/manufacturing_seed_object_providers.ts") {
    for (const token of [
      "manufacturingSeedObjectProvider as provider",
      "PlatformObjectProviderDefinition",
      "erpCustomerProvider",
      "mesProductionOrderProvider",
      "supplierAlternateProvider",
      "eventScenarioProvider",
      "MANUFACTURING_SEED_OBJECT_PROVIDERS"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Manufacturing seed object providers must own the concrete provider definition list (${token})`);
      }
    }
    for (const token of ["node:fs", "readManufacturingSeedDataset", "materializePlatformObjectRecords", "platformObjectProviderRegistry", "PlatformObjectProviderRegistryResponse"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Manufacturing seed object providers must stay independent from filesystem reads, registry facade, and record materialization (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/manufacturing_seed_object_materialization.ts") {
    for (const token of [
      "#shared/objects",
      "materializePlatformObjectRecords",
      "PlatformObjectProviderInput",
      "readManufacturingSeedDataset",
      "manufacturingSeedRows",
      "manufacturingSeedObjectProviderInputs",
      "withSyntheticId",
      "withProductionOrderObjectIds",
      "erpSalesOrderLineProvider",
      "eventScenarioProvider"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Manufacturing seed object materialization must own dataset-to-provider input mapping and record materialization (${token})`);
      }
    }
    for (const token of [
      "node:fs",
      "readFileSync",
      "platformObjectProviderRegistry",
      "PlatformObjectProviderRegistryResponse",
      "linkByField(",
      "../core/runtime/platform_runtime_services.js"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Manufacturing seed object materialization must stay independent from raw filesystem reads, registry facade, and link definition mechanics (${token})`);
      }
    }
  }
}
