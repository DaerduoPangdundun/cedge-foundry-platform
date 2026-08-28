import {
  isPlatformRouteContributionSource,
  requireProjectScopedRouteAccess,
  sourceContainsToken
} from './platform_feature_check_helpers.mjs';

export function checkDataConnectionCoreBoundaries(file, source, errors) {
  if (file === "packages/shared/src/data_connection_core.ts") {
    for (const token of ["DataConnectionSourceAccessPolicy", "DataConnectionSecurityMarkings", "security?: DataConnectionSourceAccessPolicy"]) {
      if (!source.includes(token)) errors.push(`${file}: Source, SyncRun, and SyncSnapshot must retain the shared access-policy and marking contract (${token})`);
    }
  }
  if (file === "apps/api/src/data_connection/scope/scope.ts") {
    for (const token of ["dataConnectionSourceAccessAllowed", 'sourceAccessMode === "manage"', 'sourceAccessMode === "operate"']) {
      if (!source.includes(token)) errors.push(`${file}: Data Connection scope must enforce read, operate, and manage source principals (${token})`);
    }
  }
  if (file === "apps/api/src/data_connection/routes/route_controller.ts") {
    for (const token of [
      "buildDataConnectionSourceInstancesFallbackRouteResponse",
      "buildDataConnectionSourceHealthRecordsUnavailableRouteResponse",
      "buildDataConnectionOperationsUnavailableRouteResponse",
      "buildDataConnectionSyncSnapshotsUnavailableRouteResponse"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: unavailable Data Connection capabilities must return unavailable instead of successful empty responses (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/resources/project_source_resources.ts" && source.includes("fallbackDataConnectionSource")) {
    errors.push(`${file}: saved project sources must resolve an authoritative connector definition instead of synthesizing one`);
  }
  if (file === "apps/api/src/data_connection/resources/project_source_resources.ts" && source.includes("savedSourceRuntimeConfigured")) {
    errors.push(`${file}: saved source identity syntax must not override connector runtime readiness`);
  }
  if (file === "apps/api/src/data_connection/resources/project_source_resources.ts") {
    for (const token of ["dataConnectionSourceSecurityResourceUpdateRequest", "dataConnectionSourceSecurityPolicyFromResource", "mergeDataConnectionSourceSecurity"]) {
      if (!source.includes(token)) errors.push(`${file}: project Source resources must own policy updates and merge connector data classifications (${token})`);
    }
    for (const token of ["connectorSyncId: sync.id", "connectorSourceId: metadata.sourceId", "virtualSyncStateForObjectRef(sync, metadata.objectRef)"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: project Sync projections must preserve explicit connector execution identity (${token})`);
      }
    }
    if (!source.includes("status: scopedState.status") || !source.includes("objectRefs: scopedState.objectRefs")) {
      errors.push(`${file}: project Sync projections must derive status and executable scope from saved-object readiness evidence`);
    }
  }
  if (file === "apps/api/src/routes/data_connection.ts") {
    requireProjectScopedRouteAccess(file, source, errors, "Data Connection", [
      "dataConnectionProjectAccessMode"
    ]);
  }
  if (file === "apps/api/src/routes/data_connection_route_modes.ts") {
    for (const token of [
      "DATA_CONNECTION_ROUTE_MODE_RULES",
      'projectMode: "write"',
      'path: "/api/data-connection/sources"',
      'path: "/api/data-connection/syncs/run"',
      'path: "/api/data-connection/writeback"',
      'path: "/api/data-connection/agents/register"'
    ]) {
      if (!source.includes(token)) errors.push(`${file}: Data Connection route mode registry must classify mutating routes as project writes (${token})`);
    }
  }
  if (file === "apps/api/src/routes/data_connection_source_routes.ts") {
    for (const token of ["/api/data-connection/sources/:resourceId/security", "requireDataConnectionSourcePolicyAccess"]) {
      if (!source.includes(token)) errors.push(`${file}: Source policy mutation and resource lifecycle routes must enforce manage access (${token})`);
    }
  }
  if (file === "apps/api/src/routes/data_connection.ts") {
    for (const token of [
      "createDataConnectionRouteController",
      "sendDataConnectionControllerJson",
      "./data_connection_http_result.js"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection routes must expose schema/preview through the route controller (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/data_connection_catalog_routes.ts") {
    for (const token of [
      "controller.sourceSchema",
      "controller.sourcePreview",
      "/schema",
      "/preview"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection routes must expose schema/preview through the route controller (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/data_connection_sync_routes.ts") {
    for (const token of [
      "controller.snapshots",
      "/snapshots"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection routes must expose SourceInstance, source health, and SyncSnapshot APIs through the route controller (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/data_connection_catalog_routes.ts") {
    for (const token of [
      "controller.sourceInstances",
      "controller.sourceHealthRecords",
      "/source-instances",
      "/health-records"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection routes must expose SourceInstance, source health, and SyncSnapshot APIs through the route controller (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/data_connection_sync_routes.ts") {
    for (const token of ["controller.operations", "controller.runOperation", "/operations"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection routes must expose backend-owned operation audit APIs through the route controller (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/data_connection.ts") {
    for (const token of [
      "controller.agents",
      "controller.registerAgent",
      "controller.recordAgentHeartbeat",
      "/agents/register",
      "/agents/heartbeat",
      "DataConnectionConnectorAgentRegistrationRequest",
      "DataConnectionConnectorAgentHeartbeatRequest"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection routes must expose connector agent registration and heartbeat through the route controller (${token})`);
      }
    }
    for (const token of [
      "../data_connection/registry_route_model.js",
      "buildDataConnection",
      "buildDataConnectionConfigHealthRouteResponse",
      "buildDataConnectionValidationRouteResponse",
      "buildDataConnectionSourcesRouteResponse",
      "buildDataConnectionSourceInstancesFallbackRouteResponse",
      "buildDataConnectionSourceHealthRecordsUnavailableRouteResponse",
      "buildDataConnectionSyncsRouteResponse",
      "buildDataConnectionOperationsUnavailableRouteResponse",
      "buildDataConnectionSyncSnapshotsUnavailableRouteResponse",
      "buildDataConnectionAgentsRouteResponse",
      "buildDataConnectionWebhooksRouteResponse"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection routes must not import registry route-model shaping directly (${token})`);
      }
    }
    for (const token of [
      "context.dataConnection.registry",
      "context.dataConnection.listSourceInstances",
      "context.dataConnection.listSourceHealthRecords",
      "context.dataConnection.sourceSchema",
      "context.dataConnection.sourcePreview",
      "context.dataConnection.listRuns",
      "context.dataConnection.listOperations",
      "context.dataConnection.listSyncSnapshots",
      "context.dataConnection.runOperation",
      "context.dataConnection.runSyncs",
      "configuration: registry.configuration",
      "validation: registry.configuration.validation",
      "sources: registry.sources",
      "sourceInstances: registry.sourceInstances",
      "syncs: registry.syncs",
      "agents: registry.agents",
      "webhooks: registry.webhooks",
      "kind: \"data_connection_config_health\"",
      "kind: \"data_connection_validation\"",
      "kind: \"data_connection_source_health_records\"",
      "kind: \"data_connection_operations\"",
      "kind: \"data_connection_sync_snapshots\""
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection registry routes must not inline registry response shaping (${token})`);
      }
    }
    for (const token of [
      "../data_connection/scope.js",
      "scopeDataConnectionRegistry",
      "dataConnectionSourceVisibleInScope",
      "sourceHealthRecordsResponse"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection routes must delegate scope and visibility through PlatformDataConnectionService (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/sync/lineage.ts") {
    for (const token of ["source.security", "run.security", "artifact.security"]) {
      if (!source.includes(token)) errors.push(`${file}: security markings must propagate from Source through SyncRun, SyncSnapshot, and artifacts (${token})`);
    }
  }
  if (file === "apps/api/src/data_connection/connectors/service.ts") {
    for (const token of ["authorizedDataConnectionRecords", "authorizedMirroredDatasetRowPage", "dataConnectionSourceAccessAllowed(existing.security"]) {
      if (!source.includes(token)) errors.push(`${file}: Data Connection read and schema-review surfaces must filter policy-protected records (${token})`);
    }
  }
  if (file === "apps/api/src/data_connection/route_controller.ts") {
    for (const token of [
      "createDataConnectionRouteController",
      "DataConnectionService",
      "./service_contract.js",
      "./registry_route_model.js",
      "buildDataConnectionConfigHealthRouteResponse",
      "buildDataConnectionSourceInstancesFallbackRouteResponse",
      "buildDataConnectionOperationsUnavailableRouteResponse",
      "buildDataConnectionSyncSnapshotsUnavailableRouteResponse",
      "registerConnectorAgent",
      "recordConnectorAgentHeartbeat",
      "foundOrMissing",
      "{ ...request, ...scope }"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection route controller must own service dispatch, fallbacks, and controller outcome projection (${token})`);
      }
    }
    for (const token of [
      "readBody",
      "readJsonBody",
      "sendJson",
      "sendRouteError",
      "../route_helpers",
      "../http",
      "IncomingMessage",
      "ServerResponse",
      "status:",
      "status =",
      "status: 404",
      "status: 501",
      "../core/runtime/platform_runtime_services.js",
      "PlatformDataConnectionService"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection route controller must stay independent from HTTP route handling (${token})`);
      }
    }
  }
  if (file === "apps/api/src/routes/data_connection_http_result.ts") {
    for (const token of [
      "DataConnectionRouteControllerOutcome",
      "DataConnectionRouteControllerResult",
      "dataConnectionRouteControllerHttpStatus",
      "sendDataConnectionControllerJson",
      "sendJson",
      "not_found",
      "unavailable",
      "404",
      "501"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection HTTP result adapter must own controller outcome to HTTP status projection (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/registry_route_model.ts") {
    for (const token of [
      "#shared/data-connection",
      "buildDataConnectionConfigHealthRouteResponse",
      "buildDataConnectionValidationRouteResponse",
      "buildDataConnectionSourcesRouteResponse",
      "buildDataConnectionSourceInstancesFallbackRouteResponse",
      "buildDataConnectionSourceHealthRecordsUnavailableRouteResponse",
      "buildDataConnectionSyncsRouteResponse",
      "buildDataConnectionOperationsUnavailableRouteResponse",
      "buildDataConnectionSyncSnapshotsUnavailableRouteResponse",
      "buildDataConnectionAgentsRouteResponse",
      "buildDataConnectionWebhooksRouteResponse"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection registry route model must own API response projection helpers (${token})`);
      }
    }
    for (const token of ["readBody", "readJsonBody", "sendJson", "sendRouteError", "../route_helpers", "../http", "IncomingMessage", "ServerResponse"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection registry route model must stay independent from HTTP route handling (${token})`);
      }
    }
  }
  if (file === "apps/api/src/core/runtime/platform_runtime_services.ts") {
    for (const token of [
      "../../data_connection/service_contract.js",
      "DataConnectionService",
      "export type PlatformDataConnectionService = DataConnectionService"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PlatformDataConnectionService must alias the local Data Connection service contract (${token})`);
      }
    }
    for (const token of [
      "../../data_connection/scope/project_scope.js",
      "#shared/data-connection",
      "DataConnectionProjectScope",
      "DataConnectionOperationRequest",
      "DataConnectionRegistryResponse",
      "export interface PlatformDataConnectionService"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Platform runtime services must not duplicate Data Connection contracts from the feature boundary (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/service_contract.ts") {
    for (const token of [
      "#shared/data-connection",
      "./scope/project_scope.js",
      "export interface DataConnectionService",
      "registry(filters?: DataConnectionProjectScope)",
      "listSourceInstances?",
      "listSourceHealthRecords?",
      "sourceSchema(sourceId: string, filters?: DataConnectionProjectScope)",
      "sourcePreview(",
      "listRuns(limit: number, filters?: DataConnectionSyncRunListScope)",
      "listSyncSnapshots?(limit: number, filters?: DataConnectionSyncSnapshotListScope)",
      "listOperations?(limit: number, filters?: DataConnectionOperationListScope)",
      "runOperation?",
      "listConnectorAgents?",
      "registerConnectorAgent?",
      "recordConnectorAgentHeartbeat?",
      "runSyncs(request: DataConnectionSyncRunRequest)"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection service contract must own the feature-local runtime facade (${token})`);
      }
    }
    for (const token of ["PlatformDataConnectionService", "platform_runtime_services", "PlatformPersistenceService", "createDataConnectionServiceFromConnectors"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection service contract must stay independent from core runtime and implementation details (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/sync/schedules.ts") {
    for (const token of [
      "const [page, summary] = await Promise.all([",
      "store.listPage({",
      "store.summarize({ ...scope, dueAtOrBefore: generatedAt })",
      "page.nextCursor",
      "summary"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection sync schedule list must pair a bounded page with a persistence aggregate (${token})`);
      }
    }
    const listFunction = source.match(/export async function listDataConnectionSyncSchedules[\s\S]*?\n}\n/)?.[0] ?? "";
    if (listFunction.includes("store.listAll(")) {
      errors.push(`${file}: Data Connection sync schedule list must not load full schedule history for summaries`);
    }
    for (const token of [
      "loadDataConnectionSyncScheduleDrainCandidates(",
      "status: \"active\"",
      "dueAtOrBefore: now",
      "scanDataConnectionSyncSchedules(store",
      "for await (const schedule of scanDataConnectionSyncSchedules"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection sync schedule maintenance must use bounded candidate pages (${token})`);
      }
    }
    if (source.includes("store.listAll(")) {
      errors.push(`${file}: Data Connection sync schedule maintenance must not load full schedule history`);
    }
    if (!source.includes("return await store.get(scheduleId, scope);")) {
      errors.push(`${file}: Data Connection sync schedule upsert must use exact schedule lookup instead of bounded list scans`);
    }
    if (source.includes("store.list(500, scope)).find((schedule) => schedule.scheduleId === scheduleId)")) {
      errors.push(`${file}: Data Connection sync schedule upsert must not scan a fixed 500 schedule window`);
    }
    if (source.includes("store.list(500, filters)")) {
      errors.push(`${file}: Data Connection sync schedule drain must not scan a fixed 500 schedule window`);
    }
    if (/listDataConnectionSyncSchedules[\s\S]{0,700}store\.list\(boundedLimit\s*\*\s*2,\s*filters\)/.test(source)) {
      errors.push(`${file}: Data Connection sync schedule list must not compute summary state from a bounded display window`);
    }
    if (/listDataConnectionSyncSchedules[\s\S]{0,900}store\.list\s*\(/.test(source)) {
      errors.push(`${file}: Data Connection sync schedule list must not use the removed fixed-window store contract`);
    }
    if (/listDataConnectionSyncSchedules[\s\S]{0,900}summary:\s*summarizeSchedules\(schedules,\s*new Date\(\)\)/.test(source)) {
      errors.push(`${file}: Data Connection sync schedule list summary must be computed from all schedules, not returned samples`);
    }
  }
  if (file === "apps/api/src/data_connection/connectors/service.ts") {
    if (!source.includes("loadDataConnectionSyncScheduleDrainCandidates(")) {
      errors.push(`${file}: Data Connection connector service drains must preload only bounded due schedule candidates`);
    }
    if (source.includes("syncScheduleStore.listAll(") || source.includes("syncScheduleStore.list(500,")) {
      errors.push(`${file}: Data Connection connector service drains must not preload full or fixed-window schedule history`);
    }
    for (const token of ["sourcePreviewFromSyncArtifacts", "sourceSchemaFromSyncArtifacts"]) {
      if (source.includes(token)) {
        errors.push(`${file}: source schema and preview must not substitute persisted sync artifacts for current connector snapshots (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/sync/source_snapshot_resolution.ts") {
    for (const token of ["registry_fallback", "buildDataConnectionSourceSchema", "buildDataConnectionSourcePreview", "withFallbackDiagnostic"]) {
      if (source.includes(token)) {
        errors.push(`${file}: source snapshot resolution must not synthesize registry fallback schema or preview data (${token})`);
      }
    }
    for (const token of [
      "return snapshot ? normalizeSchemaSnapshot",
      "return snapshot ? normalizePreviewSnapshot",
      "requiredRows(snapshot.rows)",
      "validRowCount(snapshot.rowCount"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: source snapshot resolution must return complete connector evidence or null and preserve connector-confirmed empty previews (${token})`);
      }
    }
  }
  if (file === "packages/shared/src/data_connection_operations.ts") {
    for (const token of ["connector_snapshot", "snapshotId?: string", "diagnostics?: string[]", "actionable: boolean"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection schema/preview provenance must expose connector snapshot metadata (${token})`);
      }
    }
    for (const token of ["registry_fallback", "non_actionable_registry_fallback"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection source snapshot contracts must not allow registry fallback data (${token})`);
      }
    }
    for (const token of [
      "DataConnectionOperationRequest",
      "DataConnectionOperationRecord",
      "data_connection_operation",
      "operationType: DataConnectionOperationType"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection shared contract must model backend-owned operation audit records (${token})`);
      }
    }
  }
  if (file === "packages/shared/src/data_connection_core.ts") {
    for (const token of [
      "DataConnectionSourceInstance",
      "DataConnectionSyncSnapshot",
      "sourceInstanceId?: string"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection shared contract must model SourceInstance and SyncSnapshot lineage (${token})`);
      }
    }
  }
  if (file === "packages/shared/src/data_connection_responses.ts") {
    for (const token of [
      "DataConnectionOperationResponse",
      "DataConnectionOperationsResponse",
      "DataConnectionSourceHealthRecordsResponse",
      "snapshots?: DataConnectionSyncSnapshot[]",
      "sourceInstances: DataConnectionSourceInstance[]"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection shared responses must expose operation audit and lineage records (${token})`);
      }
    }
  }
  if (file === "apps/foundry-web/src/types.ts") {
    if (!source.includes("#shared/data-connection")) {
      errors.push(`${file}: Foundry web Data Connection API DTOs must come from the shared data-connection contract`);
    }
    for (const token of [
      "export type DataConnectionRegistryResponse = {",
      "export type DataConnectionStatus = ",
      "export type DataConnectionSyncRunRecord = {",
      "export type DataConnectionSyncRunResponse = {"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Foundry web must not duplicate Data Connection shared DTOs (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/lineage.ts") {
    for (const token of [
      "buildDataConnectionSourceInstance",
      "buildDataConnectionSyncSnapshot",
      "dataConnectionSourceInstanceId",
      "dataConnectionSyncSnapshotId",
      "schemaDigest",
      "contentDigest"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection lineage kernel must materialize SourceInstance and SyncSnapshot projections (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/health.ts") {
    for (const token of [
      "buildDataConnectionSourceHealthRecord",
      "dataConnectionSourceHealthRecordId",
      "sourceHealthRecordsResponse",
      "source_health_record",
      "connector_health",
      "registry_health"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection health kernel must materialize source-scoped health records (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/config.ts") {
    for (const token of [
      "./config_loader.js",
      "./config_overlay.js",
      "./config_types.js",
      "loadDataConnectionConfig",
      "applyDataConnectionConfig",
      "platformDataConnectionConfig",
      "LoadedDataConnectionConfig"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection config must stay a compatibility barrel over split loader, overlay, and type modules (${token})`);
      }
    }
    for (const token of ["node:fs", "scopedFirstExistingStoragePath", "validateDataConnectionDefinitions", "legacyStorageRoot", "LEGACY_REAL_WRITE_ENV_FLAG"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection config barrel must not own loading, overlay, or validation logic (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/config_loader.ts") {
    for (const token of [
      "loadDataConnectionConfig",
      "readFileSync",
      "statSync",
      "dataConnectionConfigRoot",
      "DATA_CONNECTION_CONFIG_AREA",
      "DATA_CONNECTION_REGISTRY_CONFIG_FILE",
      "dataConnectionConfigPath",
      "LoadedDataConnectionConfig"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection config loader must own filesystem discovery and JSON loading (${token})`);
      }
    }
    for (const token of ["applyDataConnectionConfig", "validateDataConnectionDefinitions", "legacyStorageRoot", "LEGACY_REAL_WRITE_ENV_FLAG"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection config loader must stay independent from overlay application and validation (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/config_overlay.ts") {
    for (const token of [
      "applyDataConnectionConfig",
      "ApplyDataConnectionConfigOptions",
      "./config_patch_model.js",
      "./config_governance_sanitizer.js",
      "dataConnectionSourceIdAliases",
      "sanitizeDataConnectionGovernanceConfig",
      "validateDataConnectionDefinitions",
      "configGaps",
      "nextActions"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection config overlay must coordinate split patch, governance, and validation modules (${token})`);
      }
    }
    for (const token of ["node:fs", "readFileSync", "statSync", "scopedFirstExistingStoragePath", "dataConnectionConfigPath", "legacyStorageRoot", "LEGACY_REAL_WRITE_ENV_FLAG"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection config overlay must stay independent from filesystem loading and legacy governance sanitization (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/config_patch_model.ts") {
    for (const token of [
      "DEFAULT_SOURCE_ID_ALIASES",
      "dataConnectionSourceIdAliases",
      "normalizeSourcePatch",
      "normalizeSourceTypePatch",
      "normalizeSyncPatch",
      "normalizeAgentPatch",
      "normalizeWebhookPatch",
      "mergeSource",
      "applyPatchesById"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection config patch model must own pure patch normalization and id merge semantics (${token})`);
      }
    }
    for (const token of ["node:fs", "readFileSync", "statSync", "scopedFirstExistingStoragePath", "validateDataConnectionDefinitions", "legacyStorageRoot", "LEGACY_REAL_WRITE_ENV_FLAG"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection config patch model must stay pure and independent from IO, validation, and governance compatibility (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/config_governance_sanitizer.ts") {
    for (const token of [
      "sanitizeDataConnectionGovernanceConfig",
      "legacyStorageRoot",
      "REAL_WRITE_ENV_FLAG",
      "DataConnectionGovernanceConfig"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection governance sanitizer must isolate legacy governance compatibility checks (${token})`);
      }
    }
    for (const token of ["node:fs", "readFileSync", "statSync", "scopedFirstExistingStoragePath", "validateDataConnectionDefinitions", "applyPatchesById"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection governance sanitizer must stay independent from filesystem loading, validation, and patch application (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/config_validation.ts") {
    for (const token of [
      "validateDataConnectionDefinitions",
      "duplicateIds",
      "Source type",
      "references unknown sync",
      "references unknown source"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection config validation must own definition consistency checks (${token})`);
      }
    }
    for (const token of ["node:fs", "readFileSync", "statSync", "legacyStorageRoot", "LEGACY_REAL_WRITE_ENV_FLAG", "applyDataConnectionConfig"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection config validation must stay independent from loading and overlay application (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/registry.ts") {
    for (const token of [
      "LoadedDataConnectionConfig",
      "loadedConfig: LoadedDataConnectionConfig",
      "applyDataConnectionConfig(",
      "buildDataConnectionRegistryFromCatalog"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection registry builder must consume an injected loaded config (${token})`);
      }
    }
    for (const token of ["node:fs", "PlatformStorageOptions", "loadDataConnectionConfig", "dataConnectionConfigPath", "scopedFirstExistingStoragePath", "appRoot"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection registry builder must stay independent from runtime config IO (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/registry_builder.ts") {
    for (const token of [
      "DataConnectionConnectorRegistryBuildOptions",
      "LoadedDataConnectionConfig",
      "./catalog_composer.js",
      "mergeDataConnectionConnectorCatalogs",
      "createDataConnectionRegistryFromConnectors",
      "buildDataConnectionRegistryFromCatalog",
      "duplicateDataConnectionConnectorSourceTypeGaps",
      "extraNextActions"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection connector registry composer must orchestrate connector catalogs with an injected loaded config (${token})`);
      }
    }
    for (const token of ["loadDataConnectionConfig", "PlatformStorageOptions", "appRoot", "scopedFirstExistingStoragePath", "orderedSourceTypes", "uniqueStrings"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection connector registry composer must not own config IO or low-level catalog merge helpers (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/catalog_composer.ts") {
    for (const token of [
      "mergeDataConnectionConnectorCatalogs",
      "duplicateDataConnectionConnectorSourceTypeGaps",
      "orderedSourceTypes",
      "uniqueStrings",
      "DataConnectionConnectorCatalog"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection connector catalog composer must own pure catalog merge and duplicate diagnostics (${token})`);
      }
    }
    for (const token of ["loadDataConnectionConfig", "buildDataConnectionRegistryFromCatalog", "PlatformStorageOptions", "appRoot", "readFileSync"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection connector catalog composer must stay independent from config IO and registry materialization (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/registry_materialization_service.ts") {
    for (const token of [
      "DataConnectionConnectorRegistryMaterializer",
      "DataConnectionConnectorRegistryMaterializerOptions",
      "createDataConnectionConnectorRegistryMaterializer",
      "createDataConnectionRegistryFromConnectors",
      "platformDataConnectionConfig",
      "scopeDataConnectionRegistry",
      "loadFullRegistry",
      "loadScopedRegistry",
      "registryCacheTtlMs",
      "inFlight",
      "invalidate"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection registry materializer must own cached full-registry materialization and per-request scope projection (${token})`);
      }
    }
    for (const token of ["loadDataConnectionConfig", "readJsonBody", "sendJson", "IncomingMessage", "ServerResponse", "createDataConnectionSyncRunStore", "createDataConnectionOperationStore"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection registry materializer must stay independent from filesystem config loading, HTTP routes, and audit stores (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/adapter.ts") {
    for (const token of [
      "DataConnectionConnectorSyncRuntime",
      "DataConnectionConnectorWritebackRuntime",
      "sync?: DataConnectionConnectorSyncRuntime",
      "writeback?: DataConnectionConnectorWritebackRuntime",
      "adapter.sync?.plan",
      "adapter.sync?.run",
      "adapter.writeback?.execute"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: connector catalog/read adapters must expose sync and writeback through explicit runtime ports (${token})`);
      }
    }
    for (const token of ["planSync?(\n", "runSync?(\n", "writeBackRecords?(\n"]) {
      if (source.includes(token)) {
        errors.push(`${file}: connector adapter must not restore flat sync or writeback execution members (${token.trim()})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/snapshots.ts") {
    for (const token of [
      "DataConnectionConnectorAdapter",
      "dataConnectionSourceSchemaSnapshotFromConnectors",
      "dataConnectionSourcePreviewSnapshotFromConnectors",
      "adapter.inspectSchema",
      "adapter.previewRecords",
      "adapter.sourceSchema",
      "adapter.sourcePreview"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection connector snapshot gateway must own connector schema/preview snapshot loading (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/sync_executor.ts") {
    for (const token of [
      "runConnectorBackedDataConnectionSyncs",
      "createDataConnectionConnectorRegistry",
      "adapter.sync?.run",
      "adapter.sync?.plan",
      "adapter.sync.run",
      "adapter.sync.plan",
      "DataConnectionConnectorRunSyncResponse",
      "DataConnectionConnectorSyncPlan",
      "PlannedDataConnectionSyncRuns",
      "dataConnectionSyncSnapshotId"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection connector sync executor must own connector runSync/planSync dispatch with registry-compatible run records (${token})`);
      }
    }
    for (const token of ["createDataConnectionSyncRunStore", "writeDataConnectionAuditBatch", "IncomingMessage", "ServerResponse", "readJsonBody"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection connector sync executor must stay independent from persistence and HTTP route handling (${token})`);
      }
    }
    for (const token of [
      "registryFallbackSyncRun",
      "return null",
      "syncRunFromPlan(fallbackPlan(sync",
      "...(source.objectRefs ?? [])",
      "sync.id, source.id"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection run execution must fail closed and must not expand sync object scope with source or identity refs (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/writeback/writeback.ts") {
    for (const token of [
      "executeDataConnectionWriteBackForRegistry",
      "executeApprovedDataConnectionWriteBackProposal",
      "adapter?.writeback",
      "adapter.writeback.execute"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: governed writeback must dispatch only through the dedicated connector writeback runtime (${token})`);
      }
    }
    for (const token of ["adapter?.writeBackRecords", "adapter.writeBackRecords"]) {
      if (source.includes(token)) {
        errors.push(`${file}: governed writeback must not call a flat connector adapter writeback member (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/sync/runs.ts") {
    for (const token of [
      "?? planDataConnectionSyncRunsForRegistry",
      ": planDataConnectionSyncRunsForRegistry(registry, request)"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection run persistence must not replace missing connector execution with registry planning (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/discovery.ts") {
    for (const token of [
      "discoverDataConnectionSourcesFromConnectors",
      "DataConnectionConnectorDiscoverSourcesRequest",
      "DataConnectionConnectorDiscoverSourcesResponse",
      "adapter.discoverSources",
      "sourceTypeId",
      "query",
      "limit"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection connector discovery must own discoverSources aggregation and filtering (${token})`);
      }
    }
    for (const token of ["IncomingMessage", "ServerResponse", "readJsonBody", "createDataConnectionSyncRunStore", "writeDataConnectionAuditBatch"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection connector discovery must stay independent from HTTP routes and persistence (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/service_client_adapter.ts") {
    for (const token of [
      "createConnectorServiceClientAdapter",
      "ConnectorServiceDispatch",
      "DataConnectionConnectorRequest",
      "DataConnectionConnectorResponse",
      "materializeCatalog",
      "emptyConnectorServiceCatalog",
      "sourceTypeFromManifest",
      "agentFromManifest"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection service client adapter must bridge service-hosted connector runtimes through the shared connector protocol (${token})`);
      }
    }
    for (const token of ["apps/connectors", "vendors/dassault", "IncomingMessage", "ServerResponse", "readJsonBody", "writeDataConnectionAuditBatch"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection service client adapter must not import service runtime implementations or own HTTP/persistence concerns (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/connector_service_transport.ts") {
    for (const token of [
      "createConnectorServiceHttpClient",
      "createConnectorServiceHttpDispatch",
      "connectorServiceUrl",
      "connectorDispatchUrl",
      "ConnectorServiceHttpClient",
      "ConnectorServiceHttpTransportOptions",
      "ConnectorServiceDispatch",
      "DataConnectionConnectorRequest",
      "DataConnectionConnectorResponse",
      "expectedManifest",
      "connector.service.manifest_mismatch",
      "health()",
      "manifest()",
      "transportFailureResponse",
      "fetchImpl"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection connector service transport must own HTTP dispatch over the shared connector protocol (${token})`);
      }
    }
    for (const token of ["apps/connectors", "vendors/dassault", "createDassaultConnectorServiceRuntime", "IncomingMessage", "ServerResponse", "readJsonBody", "writeDataConnectionAuditBatch"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection connector service transport must not import service runtime implementations or own route/persistence concerns (${token})`);
      }
    }
  }
  if (file === "apps/api/src/plugins/dassault_connector.ts") {
    for (const token of [
      "dassaultConnectorPlugin",
      "createConnectorServiceClientAdapter",
      "createConnectorServiceHttpDispatch",
      "DataConnectionConnectorManifest",
      "connector_service",
      "configuredDassaultConnectorServiceDispatch",
      "dassaultConnectorServiceDispatch",
      "dataConnectionConnectorAdapters",
      "expectedManifest",
      "DASSAULT_CONNECTOR_SERVICE_URL",
      "PLATFORM_DASSAULT_CONNECTOR_SERVICE_URL"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Dassault connector plugin must register a service-hosted connector adapter through the platform plugin boundary (${token})`);
      }
    }
    for (const token of ["apps/connectors", "vendors/dassault", "createDassaultConnectorServiceRuntime", "fetch(", "node:fs"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Dassault connector plugin must not import service runtime implementations or own vendor SDK/runtime work (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/source_type_catalog.ts") {
    for (const token of [
      "./source_type_definitions.js",
      "PLATFORM_DATA_CONNECTION_SOURCE_TYPE_DEFINITIONS",
      "PLATFORM_SOURCE_TYPE_DISPLAY_PRIORITY",
      "platformDataConnectionSourceTypes",
      "sourceTypeDisplayRank",
      "cloneSourceTypeWithDisplayOrder"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection source type catalog must own ordering and defensive cloning over split source type definitions (${token})`);
      }
    }
    for (const token of ["id: \"abfs-gen2\"", "id: \"postgresql\"", "name: \"ABFS", "name: \"PostgreSQL\""]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection source type catalog must not inline source type definitions (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/source_type_definitions.ts") {
    for (const token of [
      "PLATFORM_DATA_CONNECTION_SOURCE_TYPE_DEFINITIONS",
      "abfs-gen2",
      "postgresql",
      "codebeamer-rest",
      "windchill-wrs",
      "rest-api"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection source type definitions must own the built-in source type data (${token})`);
      }
    }
    for (const token of ["platformDataConnectionSourceTypes", "PLATFORM_SOURCE_TYPE_DISPLAY_PRIORITY", "sourceTypeDisplayRank", ".sort("]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection source type definitions must stay independent from ordering and catalog projection logic (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/redis_connector.ts") {
    for (const token of [
      "createRedisDataConnectionConnectorAdapter",
      "./redis_connector_client.js",
      "./redis_connector_config.js",
      "./redis_connector_catalog.js",
      "./redis_connector_snapshots.js",
      "redisSourceConfig",
      "redisHealth",
      "redisDataConnectionConnectorCatalog",
      "redisSourceSchemaSnapshot",
      "redisSourcePreviewSnapshot"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Redis Data Connection connector must stay a thin factory over split config, client, catalog, and snapshot modules (${token})`);
      }
    }
    for (const token of ["createClient", "envValue", "REDIS_FIELDS", "withRedisClient", "scanIterator", "sendCommand"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Redis Data Connection connector must not inline config, Redis client, or snapshot mechanics (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/redis_connector_config.ts") {
    for (const token of [
      "envValue",
      "REDIS_SOURCE_ID",
      "REDIS_SYNC_ID",
      "REDIS_AGENT_ID",
      "REDIS_ICON_URL",
      "RedisSourceConfig",
      "redisSourceConfig",
      "publicRedisEndpoint",
      "databaseFromUrl"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Redis connector config must own environment normalization and public endpoint masking (${token})`);
      }
    }
    for (const token of ["createClient", "DataConnectionConnectorCatalog", "sourceSchema", "sourcePreview", "withRedisClient"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Redis connector config must stay independent from Redis clients, catalogs, and snapshots (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/redis_connector_client.ts") {
    for (const token of [
      "createClient",
      "RedisHealthProbe",
      "withRedisClient",
      "redisHealth",
      "redisKeyPreviewRow",
      "scanRedisKeys",
      "sendCommand",
      "scanIterator"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Redis connector client must own Redis connection, health probe, and key sampling mechanics (${token})`);
      }
    }
    for (const token of ["DataConnectionConnectorCatalog", "redisDataConnectionConnectorCatalog", "DataConnectionSourcePreviewResponse", "DataConnectionSourceSchemaResponse"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Redis connector client must stay independent from catalog and snapshot response shaping (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/redis_connector_catalog.ts") {
    for (const token of [
      "redisDataConnectionConnectorCatalog",
      "DataConnectionConnectorCatalog",
      "RedisHealthProbe",
      "RedisSourceConfig",
      "REDIS_SOURCE_ID",
      "REDIS_SYNC_ID",
      "REDIS_AGENT_ID",
      "REDIS_ICON_URL"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Redis connector catalog must own catalog assembly from normalized config and health probe results (${token})`);
      }
    }
    for (const token of ["createClient", "envValue", "withRedisClient", "DataConnectionSourcePreviewResponse", "DataConnectionSourceSchemaResponse"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Redis connector catalog must stay independent from env loading, Redis clients, and snapshots (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/redis_connector_snapshots.ts") {
    for (const token of [
      "REDIS_FIELDS",
      "redisSourceSchemaSnapshot",
      "redisSourcePreviewSnapshot",
      "withRedisClient",
      "scanRedisKeys",
      "redisKeyPreviewRow",
      "connector_snapshot",
      "actionable_snapshot"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Redis connector snapshots must own schema/preview response shaping over Redis sampled rows (${token})`);
      }
    }
    for (const token of ["envValue", "createClient", "DataConnectionConnectorCatalog", "redisDataConnectionConnectorCatalog"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Redis connector snapshots must stay independent from env loading, raw Redis client construction, and catalog assembly (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/postgres_connector.ts") {
    for (const token of [
      "createPostgresDataConnectionConnectorAdapter",
      "./postgres_connector_client.js",
      "./postgres_connector_config.js",
      "./postgres_connector_catalog.js",
      "./postgres_connector_snapshots.js",
      "postgresSourceConfig",
      "postgresHealth",
      "postgresDataConnectionConnectorCatalog",
      "postgresSourceSchemaSnapshot",
      "postgresSourcePreviewSnapshot"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL Data Connection connector must stay a thin factory over split config, client, catalog, and snapshot modules (${token})`);
      }
    }
    for (const token of ["envValue", "Pool", "withPostgresClient", "loadColumns", "schemaFields", "qualifiedTable", "client.query"]) {
      if (source.includes(token)) {
        errors.push(`${file}: PostgreSQL Data Connection connector must not inline config, PostgreSQL client, SQL, or snapshot mechanics (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/postgres_connector_config.ts") {
    for (const token of [
      "envValue",
      "POSTGRES_SOURCE_ID",
      "POSTGRES_SYNC_ID",
      "POSTGRES_AGENT_ID",
      "POSTGRES_ICON_URL",
      "PostgresSourceConfig",
      "postgresSourceConfig",
      "publicPostgresEndpoint",
      "validIdentifier"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL connector config must own environment normalization, identifier validation, and public endpoint masking (${token})`);
      }
    }
    for (const token of ["Pool", "DataConnectionConnectorCatalog", "sourceSchema", "sourcePreview", "withPostgresClient"]) {
      if (source.includes(token)) {
        errors.push(`${file}: PostgreSQL connector config must stay independent from PostgreSQL clients, catalogs, and snapshots (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/postgres_connector_client.ts") {
    for (const token of [
      "Pool",
      "PoolClient",
      "PostgresHealthProbe",
      "withPostgresClient",
      "postgresHealth",
      "loadColumns",
      "loadPreviewRows",
      "countRows",
      "qualifiedTable"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL connector client must own PostgreSQL connection, health probe, and SQL sampling mechanics (${token})`);
      }
    }
    for (const token of ["DataConnectionConnectorCatalog", "postgresDataConnectionConnectorCatalog", "DataConnectionSourcePreviewResponse", "DataConnectionSourceSchemaResponse"]) {
      if (source.includes(token)) {
        errors.push(`${file}: PostgreSQL connector client must stay independent from catalog and snapshot response shaping (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/postgres_connector_catalog.ts") {
    for (const token of [
      "postgresDataConnectionConnectorCatalog",
      "DataConnectionConnectorCatalog",
      "PostgresHealthProbe",
      "PostgresSourceConfig",
      "POSTGRES_SOURCE_ID",
      "POSTGRES_SYNC_ID",
      "POSTGRES_AGENT_ID",
      "POSTGRES_ICON_URL"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL connector catalog must own catalog assembly from normalized config and health probe results (${token})`);
      }
    }
    for (const token of ["envValue", "Pool", "withPostgresClient", "DataConnectionSourcePreviewResponse", "DataConnectionSourceSchemaResponse"]) {
      if (source.includes(token)) {
        errors.push(`${file}: PostgreSQL connector catalog must stay independent from env loading, PostgreSQL clients, and snapshots (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/postgres_connector_snapshots.ts") {
    for (const token of [
      "postgresSourceSchemaSnapshot",
      "postgresSourcePreviewSnapshot",
      "withPostgresClient",
      "loadColumns",
      "loadPreviewRows",
      "schemaFields",
      "connector_snapshot",
      "actionable_snapshot"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: PostgreSQL connector snapshots must own schema/preview response shaping over PostgreSQL sampled rows (${token})`);
      }
    }
    for (const token of ["envValue", "Pool", "DataConnectionConnectorCatalog", "postgresDataConnectionConnectorCatalog"]) {
      if (source.includes(token)) {
        errors.push(`${file}: PostgreSQL connector snapshots must stay independent from env loading, raw PostgreSQL pool construction, and catalog assembly (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/s3_connector.ts") {
    for (const token of [
      "createS3DataConnectionConnectorAdapter",
      "./s3_connector_client.js",
      "./s3_connector_config.js",
      "./s3_connector_catalog.js",
      "./s3_connector_snapshots.js",
      "s3SourceConfig",
      "s3Health",
      "s3DataConnectionConnectorCatalog",
      "s3SourceSchemaSnapshot",
      "s3SourcePreviewSnapshot"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: S3 Data Connection connector must stay a thin factory over split config, client, catalog, and snapshot modules (${token})`);
      }
    }
    for (const token of ["envValue", "S3Client", "withS3Client", "listObjects", "S3_FIELDS", "GetObjectCommand", "HeadBucketCommand", "ListObjectsV2Command"]) {
      if (source.includes(token)) {
        errors.push(`${file}: S3 Data Connection connector must not inline config, AWS client, object sampling, or snapshot mechanics (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/s3_connector_config.ts") {
    for (const token of [
      "envValue",
      "S3_SOURCE_ID",
      "S3_SYNC_ID",
      "S3_AGENT_ID",
      "S3_ICON_URL",
      "S3SourceConfig",
      "s3SourceConfig",
      "publicS3Endpoint",
      "boolSetting"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: S3 connector config must own environment normalization, endpoint projection, and client option defaults (${token})`);
      }
    }
    for (const token of ["S3Client", "DataConnectionConnectorCatalog", "sourceSchema", "sourcePreview", "withS3Client"]) {
      if (source.includes(token)) {
        errors.push(`${file}: S3 connector config must stay independent from S3 clients, catalogs, and snapshots (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/s3_connector_client.ts") {
    for (const token of [
      "S3Client",
      "GetObjectCommand",
      "HeadBucketCommand",
      "ListObjectsV2Command",
      "S3HealthProbe",
      "createS3Client",
      "withS3Client",
      "s3Health",
      "listObjects",
      "objectPreviewSample",
      "bodyToString"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: S3 connector client must own AWS client construction, health probe, object listing, and range-preview sampling (${token})`);
      }
    }
    for (const token of ["DataConnectionConnectorCatalog", "s3DataConnectionConnectorCatalog", "DataConnectionSourcePreviewResponse", "DataConnectionSourceSchemaResponse"]) {
      if (source.includes(token)) {
        errors.push(`${file}: S3 connector client must stay independent from catalog and snapshot response shaping (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/s3_connector_catalog.ts") {
    for (const token of [
      "s3DataConnectionConnectorCatalog",
      "DataConnectionConnectorCatalog",
      "S3HealthProbe",
      "S3SourceConfig",
      "S3_SOURCE_ID",
      "S3_SYNC_ID",
      "S3_AGENT_ID",
      "S3_ICON_URL"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: S3 connector catalog must own catalog assembly from normalized config and health probe results (${token})`);
      }
    }
    for (const token of ["envValue", "S3Client", "withS3Client", "DataConnectionSourcePreviewResponse", "DataConnectionSourceSchemaResponse"]) {
      if (source.includes(token)) {
        errors.push(`${file}: S3 connector catalog must stay independent from env loading, S3 clients, and snapshots (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/s3_connector_snapshots.ts") {
    for (const token of [
      "S3_FIELDS",
      "s3SourceSchemaSnapshot",
      "s3SourcePreviewSnapshot",
      "withS3Client",
      "listObjects",
      "objectPreviewSample",
      "connector_snapshot",
      "actionable_snapshot"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: S3 connector snapshots must own schema/preview response shaping over S3 sampled objects (${token})`);
      }
    }
    for (const token of ["envValue", "new S3Client", "GetObjectCommand", "HeadBucketCommand", "ListObjectsV2Command", "DataConnectionConnectorCatalog", "s3DataConnectionConnectorCatalog"]) {
      if (source.includes(token)) {
        errors.push(`${file}: S3 connector snapshots must stay independent from env loading, raw S3 client construction, and catalog assembly (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/sync/mirror_projection.ts") {
    for (const token of [
      "dataConnectionMirrorProjectionSlices(run, snapshot)",
      "groupedArtifacts.set(key",
      "outputObjectTypeId"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: multi-object sync artifacts must retain entity-scoped mirror runs and output dataset identities (${token})`);
      }
    }
    if (source.includes('outputObjectTypeId ?? ""')) {
      errors.push(`${file}: single-object mirror resource identities must not drift through an empty object-type identity segment`);
    }
    for (const token of [
      "atomicOperations?: PlatformPersistenceWriteOperation[]",
      "platformDatasetKernelStreamingProjectionPublishWriteOperations",
      "...(options.atomicOperations ?? [])",
      "...finalOperations"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: sync audit, mirror rows, and DatasetKernel publication must share one atomic persistence batch (${token})`);
      }
    }
    if (source.includes("commitPlatformDatasetKernelProjectionWriteBatch")) {
      errors.push(`${file}: Data Connection mirror publication must return write operations to the owning sync transaction instead of committing independently`);
    }
  }
  if (file === "apps/api/src/data_connection/sync/materialization_identity.ts") {
    if (!source.includes("...(outputObjectTypeId ? [outputObjectTypeId] : [])")) {
      errors.push(`${file}: multi-object sync materialization identities must retain the entity object-type segment`);
    }
  }
  if (file === "apps/api/src/data_connection/sync/runs.ts") {
    for (const token of [
      "store.prepareWrite(registry, run, request)",
      "atomicOperations: preparedWrites.flatMap"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: completed sync history must be committed atomically with mirror publication (${token})`);
      }
    }
    if (source.includes("store.write(registry, run)")) {
      errors.push(`${file}: sync execution must not persist a completed run before mirror publication succeeds`);
    }
  }
  if (file === "apps/api/src/platform/sql-studio/platform_sql_studio_mirror_tables.ts") {
    for (const token of ["dataConnectionMirrorTableIsNewer", "candidate.updatedAt", "candidate.lastRunId"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: SQL Studio must resolve duplicate mirror table resources by current mirror evidence (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/windchill/adapter.ts") {
    for (const token of [
      "await windchillCatalogProbe(config",
      "windchill.wrs.coverage_unavailable",
      "artifacts: []",
      "coverageHealth"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Windchill coverage syncs must require live metadata evidence and fail closed without artifacts (${token})`);
      }
    }
    if (source.includes('status: config.baseUrl ? "ready" : "blocked"')) {
      errors.push(`${file}: Windchill coverage artifacts must not synthesize readiness from configuration presence`);
    }
    for (const token of [
      "FALLBACK_ENTITY_SETS_BY_DOMAIN",
      "profile_fallback",
      "live metadata was unavailable",
      "catch {\n    return [];",
      "cachedHealth",
      "using the last successful WRS metadata coverage",
      "WINDCHILL_CATALOG_HEALTH_CACHE_TTL_MS"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Windchill discovery and preview must fail through live WRS evidence instead of configured or empty-data fallbacks (${token})`);
      }
    }
    for (const token of [
      "await fetchMetadataEntitySets(config, domain, executionOptions)",
      "Windchill WRS metadata did not expose any entity sets",
      "const records = await fetchEntitySetRecords"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Windchill discovery and preview must require live metadata and entity-read evidence (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/windchill/windchill_connector_snapshots.ts") {
    for (const token of ["Configured profile:", "entity sets show the configured connector profile"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Windchill source snapshots must not substitute configured profiles for live metadata (${token})`);
      }
    }
  }
}
