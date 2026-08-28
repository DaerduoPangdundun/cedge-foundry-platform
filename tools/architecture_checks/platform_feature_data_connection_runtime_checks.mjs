import {
  isPlatformRouteContributionSource,
  requireProjectScopedRouteAccess,
  sourceContainsToken
} from './platform_feature_check_helpers.mjs';

export function checkDataConnectionRuntimeBoundaries(file, source, errors) {
  if (file === "apps/api/src/data_connection/sync/source_snapshot_resolution.ts") {
    for (const token of [
      "snapshot.sampledAt || snapshot.generatedAt",
      "snapshot.generatedAt || new Date",
      "snapshot.rows ?? []",
      ": rows.length",
      "snapshot.masked !== false"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: connector snapshots must reject missing evidence instead of fabricating timestamps, rows, counts, or masking state (${token})`);
      }
    }
    for (const token of ["requiredTimestamp", "validRowCount", "requiredMasked", "requiredRows"]) {
      if (!source.includes(token)) {
        errors.push(`${file}: connector snapshot normalization must enforce the complete evidence contract (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/source_snapshot_use_cases.ts") {
    for (const token of [
      "loadVisibleDataConnectionSourceSchema",
      "loadVisibleDataConnectionSourcePreview",
      "dataConnectionSourceVisibleInScope",
      "resolveDataConnectionSourceSchema",
      "resolveDataConnectionSourcePreview",
      "DataConnectionSourceSchemaSnapshotLoader",
      "DataConnectionSourcePreviewSnapshotLoader"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection source snapshot use-cases must own visibility checks and resolver orchestration (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/scope.ts") {
    for (const token of [
      "DataConnectionProjectScope",
      "dataConnectionProjectScope",
      "dataConnectionProjectScopeMatches",
      "dataConnectionProjectScopeTargetsApplicationResource",
      "./project_scope.js"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection scope logic must depend on the local project scope contract (${token})`);
      }
    }
    for (const token of [
      "project_context_filtering",
      "PlatformProjectContextFilters",
      "projectContextMatches"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection scope logic must not depend directly on platform project filtering (${token})`);
      }
    }
    for (const token of ["data-pipeline", "runtime-agent", "runtime-analysis", "runtime-logic", "runtime-workshop"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection scope logic must not hard-code platform application resource types (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/project_scope.ts") {
    for (const token of [
      "export interface DataConnectionProjectScope",
      "export function dataConnectionProjectScope",
      "export function dataConnectionProjectScopeMatches",
      "export function dataConnectionProjectScopeTargetsApplicationResource"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection project scope contract must own scope normalization and record matching (${token})`);
      }
    }
    for (const token of [
      "PlatformPersistenceRecordPayloadTextFilter",
      "../core/persistence",
      "payloadTextFilters",
      "path: [\"projectId\"]",
      "path: [\"resourceId\"]",
      "path: [\"resourceType\"]"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection project scope contract must stay independent from persistence adapter filter shaping (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/project_scope_persistence.ts") {
    for (const token of [
      "PlatformPersistenceRecordPayloadTextFilter",
      "dataConnectionProjectScopePayloadTextFilters",
      "dataConnectionProjectScope",
      "./project_scope.js",
      "path: [\"projectId\"]",
      "path: [\"resourceId\"]",
      "path: [\"resourceType\"]"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection project scope persistence adapter must own payload text filter shaping (${token})`);
      }
    }
    for (const token of ["readFile", "writeFile", "writeBatch", "listRecords", "PlatformPersistenceService", "from \"node:fs"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection project scope persistence adapter must stay limited to filter shaping (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/runs.ts") {
    for (const token of [
      "DataConnectionSyncRunStore",
      "./sync_run_planner.js",
      "planDataConnectionSyncRunsForRegistry",
      "store.write",
      "store.listRuns",
      "store.listSnapshots",
      "listDataConnectionSyncSnapshots"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection sync run use-cases must delegate storage through DataConnectionSyncRunStore (${token})`);
      }
    }
    for (const token of ["node:crypto", "randomUUID", "buildDataConnectionSyncSnapshot", "dataConnectionSourceInstanceId", "dataConnectionSyncSnapshotId", "node:fs", "node:path", "PlatformPersistenceService", "writeBatch", "listRecords", "PlatformProjectContextFilters", "project_context_filtering"]) {
      if (sourceContainsToken(source, token)) {
        errors.push(`${file}: Data Connection sync run store facade must not own planning, filesystem, or persistence IO (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/sync_run_planner.ts") {
    for (const token of [
      "planDataConnectionSyncRunsForRegistry",
      "PlannedDataConnectionSyncRuns",
      "dataConnectionScopeFromRecord",
      "buildDataConnectionSyncSnapshot",
      "dataConnectionSourceInstanceId",
      "dataConnectionSyncSnapshotId",
      "randomUUID"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection sync run planner must own pure run planning and snapshot materialization (${token})`);
      }
    }
    for (const token of ["DataConnectionSyncRunStore", "store.write", "store.listRuns", "store.listSnapshots", "node:fs", "node:path", "PlatformPersistenceService", "writeBatch", "listRecords"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection sync run planner must stay independent from stores and persistence (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/sync_run_store.ts") {
    for (const token of [
      "DataConnectionSyncRunStore",
      "DATA_CONNECTION_SYNC_RUN_RECORD_TYPE",
      "DATA_CONNECTION_SYNC_SNAPSHOT_RECORD_TYPE",
      "data_connection.sync_snapshot.materialized",
      "buildDataConnectionSyncSnapshot",
      "./audit_store.js",
      "writeDataConnectionAuditBatch",
      "listDataConnectionAuditRecords",
      "listPersistedDataConnectionAuditRecords"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection sync run store must keep sync-run record semantics while delegating generic audit IO (${token})`);
      }
    }
    for (const token of ["node:fs", "node:path", "rethrowConfiguredPersistenceError", "writeBatch", "listRecords", "dataConnectionProjectScopePayloadTextFilters", "project_context_filtering", "PlatformProjectContextFilters", "projectContextPayloadTextFilters"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection sync run store must delegate generic persistence and filesystem fallback through audit_store.ts (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/operations.ts") {
    for (const token of [
      "DataConnectionOperationStore",
      "./operation_planner.js",
      "planDataConnectionOperationForRegistry",
      "executeDataConnectionOperationForRegistry",
      "listDataConnectionOperations",
      "store.write",
      "store.list"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection operation use-cases must delegate audit storage through DataConnectionOperationStore (${token})`);
      }
    }
    for (const token of [
      "node:crypto",
      "randomUUID",
      "registry.configuration.validation",
      "operationStatusFromDataConnectionStatus",
      "dataConnectionScopeFromRecord",
      "DataConnectionSource",
      "DataConnectionAgent",
      "DataConnectionWebhook",
      "DataConnectionOperationTargetKind",
      "node:fs",
      "node:path",
      "PlatformPersistenceService",
      "writeBatch",
      "listRecords",
      "PlatformProjectContextFilters",
      "project_context_filtering"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection operation store facade must not own planning, filesystem, or persistence IO (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/operation_planner.ts") {
    for (const token of [
      "planDataConnectionOperationForRegistry",
      "DataConnectionOperationPlannerOptions",
      "dataConnectionScopeFromRecord",
      "operationStatusFromDataConnectionStatus",
      "registry.configuration.validation",
      "data_connection_operation",
      "randomUUID"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection operation planner must own pure operation record planning (${token})`);
      }
    }
    for (const token of ["DataConnectionOperationStore", "store.write", "store.list", "node:fs", "node:path", "PlatformPersistenceService", "writeBatch", "listRecords"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection operation planner must stay independent from stores and persistence (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/operation_store.ts") {
    for (const token of [
      "DataConnectionOperationStore",
      "DATA_CONNECTION_OPERATION_RECORD_TYPE",
      "data_connection.operation.recorded",
      "./audit_store.js",
      "writeDataConnectionAuditBatch",
      "listDataConnectionAuditRecords"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection operation store must keep operation record semantics while delegating generic audit IO (${token})`);
      }
    }
    for (const token of ["node:fs", "node:path", "rethrowConfiguredPersistenceError", "writeBatch", "listRecords", "dataConnectionProjectScopePayloadTextFilters", "project_context_filtering", "PlatformProjectContextFilters", "projectContextPayloadTextFilters"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection operation store must delegate generic persistence and filesystem fallback through audit_store.ts (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/audit_store.ts") {
    for (const token of [
      "DATA_CONNECTION_AUDIT_AREA",
      "writeDataConnectionAuditBatch",
      "listDataConnectionAuditRecords",
      "listPersistedDataConnectionAuditRecords",
      "requireDataConnectionAuditPersistence",
      "requireDedicatedDataConnectionAuditPersistence",
      "rethrowConfiguredPersistenceError",
      "writeBatch",
      "dataConnectionAudit.listOperations",
      "dataConnectionAudit.listSyncRuns",
      "dataConnectionAudit.listSyncSnapshots",
      "Unsupported Data Connection audit record type",
      "persistenceNamespace"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection audit store must own dedicated persistence-first audit IO (${token})`);
      }
    }
    for (const token of [
      "project_context_filtering",
      "PlatformProjectContextFilters",
      "projectContextPayloadTextFilters",
      "dataConnectionProjectScopePayloadTextFilters",
      "./project_scope_persistence.js",
      "listRecords"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection audit store must use dedicated Data Connection audit persistence instead of generic payload filters (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/service.ts") {
    for (const token of [
      "createDataConnectionServiceFromConnectors",
      "../service_contract.js",
      "DataConnectionService",
      "./registry_materialization_service.js",
      "DataConnectionConnectorRegistryMaterializerOptions",
      "createDataConnectionConnectorRegistryMaterializer",
      "registryMaterializer.loadScopedRegistry",
      "./snapshots.js",
      "dataConnectionSourceSchemaSnapshotFromConnectors",
      "dataConnectionSourcePreviewSnapshotFromConnectors",
      "../sync/source_snapshot_use_cases.js",
      "loadVisibleDataConnectionSourceSchema",
      "loadVisibleDataConnectionSourcePreview",
      "createDataConnectionSyncRunStore",
      "createDataConnectionOperationStore",
      "executeDataConnectionOperationForRegistry",
      "listDataConnectionOperations",
      "listDataConnectionSyncSnapshots",
      "runDataConnectionSyncsForRegistry",
      "discoverDataConnectionSourcesFromConnectors",
      "createInMemoryConnectorAgentRegistry",
      "connectorAgentRegistry",
      "listConnectorAgents",
      "registerConnectorAgent",
      "recordConnectorAgentHeartbeat"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection connector service kernel must compose connector catalogs and route connector-backed operations (${token})`);
      }
    }
    for (const token of [
      "PlatformProjectContextFilters",
      "project_context_filtering",
      "createDataConnectionRegistryFromProviders",
      "createDataConnectionServiceFromProviders",
      "loadDataConnectionConfig",
      "duplicateSourceTypeGaps",
      "orderedSourceTypes",
      "DataConnectionConnectorCatalog",
      "adapter.sourceSchema",
      "adapter.sourcePreview",
      "dataConnectionSourceVisibleInScope",
      "resolveDataConnectionSourceSchema",
      "resolveDataConnectionSourcePreview",
      "../core/runtime/platform_runtime_services.js",
      "PlatformDataConnectionService"
    ]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection connector service kernel must consume connector abstractions and local Data Connection scope contracts (${token})`);
      }
    }
  }
  if (file === "apps/api/src/data_connection/connectors/registry_materialization_service.ts") {
    for (const token of [
      "createDataConnectionConnectorRegistryMaterializer",
      "DataConnectionConnectorRegistryMaterializerOptions",
      "createDataConnectionRegistryFromConnectors",
      "scopeDataConnectionRegistry",
      "platformDataConnectionConfig",
      "registryCacheTtlMs",
      "loadScopedRegistry",
      "invalidate()"
    ]) {
      if (!source.includes(token)) {
        errors.push(`${file}: Data Connection connector registry materializer must own cached connector registry loading and project scoping (${token})`);
      }
    }
    for (const token of ["createDataConnectionRegistryFromProviders", "DataConnectionRegistryMaterializerOptions", "../core/runtime/platform_runtime_services.js", "IncomingMessage", "ServerResponse"]) {
      if (source.includes(token)) {
        errors.push(`${file}: Data Connection connector registry materializer must not keep provider-era or HTTP/runtime concerns (${token})`);
      }
    }
  }
}
