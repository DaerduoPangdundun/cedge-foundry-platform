import type {
  DataConnectionConnectorAuthMode,
  DataConnectionConnectorDiagnostic,
  DataConnectionConnectorDiscoverSourcesRequest,
  DataConnectionConnectorDiscoverSourcesResponse,
  DataConnectionConnectorInspectSchemaRequest,
  DataConnectionConnectorInspectSchemaResponse,
  DataConnectionConnectorManifest,
  DataConnectionConnectorObjectRef,
  DataConnectionConnectorOperation,
  DataConnectionConnectorPlanSyncRequest,
  DataConnectionConnectorPlanSyncResponse,
  DataConnectionConnectorPreviewRecordsRequest,
  DataConnectionConnectorPreviewRecordsResponse,
  DataConnectionConnectorTestConnectionRequest,
  DataConnectionConnectorTestConnectionResponse,
  DataConnectionSource,
  DataConnectionSourcePreviewResponse,
  DataConnectionSourceSchemaResponse,
  DataConnectionStatus,
  DataConnectionSourceType
} from "#shared/data-connection";
import type { DataConnectionConnectorCatalog } from "./adapter.js";
import { discoveredSourceObjectRef } from "./discovery.js";

export interface ConnectorManifestOptions {
  id: string;
  sourceTypeId: string;
  name: string;
  vendor: string;
  family: string;
  protocol: string;
  version?: string;
  status: DataConnectionSourceType["status"];
  authMode: DataConnectionConnectorAuthMode;
  tags: string[];
  networkPolicy: string;
  writebackPolicy: string;
  operations?: DataConnectionConnectorOperation[];
  capabilities?: DataConnectionConnectorManifest["capabilities"];
  runtime?: DataConnectionConnectorManifest["runtime"];
  dataClassification?: string[];
}

export function connectorManifest(options: ConnectorManifestOptions): DataConnectionConnectorManifest {
  const operations = options.operations ?? ["testConnection"];
  const runtime = options.runtime ?? {
    placement: "api_adapter" as const,
    adapterId: options.id
  };
  return {
    id: options.id,
    sourceTypeId: options.sourceTypeId,
    name: options.name,
    vendor: options.vendor,
    family: options.family,
    protocol: options.protocol,
    version: options.version ?? "0.1.0",
    status: options.status,
    capabilities: options.capabilities ?? ["test_connection"],
    operations,
    auth: {
      mode: options.authMode,
      secretRefRequired: options.authMode !== "none",
      fields: []
    },
    runtime: {
      ...runtime,
      worker: runtime.worker ?? {
        type: "foundry_worker",
        isolation: runtime.placement === "connector_service" ? "service_process" : "shared_process"
      },
      network: runtime.network ?? {
        egress: ["direct_egress"],
        defaultEgress: "direct_egress"
      }
    },
    tags: options.tags,
    governance: {
      dataClassification: options.dataClassification ?? ["operational"],
      networkPolicy: options.networkPolicy,
      writebackPolicy: options.writebackPolicy,
      auditEvents: operations.map((operation) => `connector.${operation}`)
    }
  };
}

export function connectorTestConnectionResponse(
  request: DataConnectionConnectorTestConnectionRequest,
  status: DataConnectionStatus,
  summary: string,
  diagnostics: string[]
): DataConnectionConnectorTestConnectionResponse {
  return {
    ok: status !== "blocked",
    kind: "data_connection_connector_response",
    generatedAt: new Date().toISOString(),
    connectorId: request.connectorId,
    sourceTypeId: request.sourceTypeId,
    operation: "testConnection",
    status,
    summary,
    diagnostics: diagnostics.map((message): DataConnectionConnectorDiagnostic => ({
      severity: status === "blocked" ? "error" : status === "partial" ? "warning" : "info",
      code: "connector.test_connection",
      message
    }))
  };
}

export function schemaPreviewOperations(): DataConnectionConnectorOperation[] {
  return ["testConnection", "inspectSchema", "previewRecords"];
}

export function schemaPreviewCapabilities(): DataConnectionConnectorManifest["capabilities"] {
  return ["test_connection", "inspect_schema", "preview_records"];
}

export function sourceOperations(): DataConnectionConnectorOperation[] {
  return ["testConnection", "discoverSources", "inspectSchema", "previewRecords"];
}

export function sourceCapabilities(): DataConnectionConnectorManifest["capabilities"] {
  return ["test_connection", "discover_sources", "inspect_schema", "preview_records"];
}

export function sourceOperationsWithSyncPlanning(): DataConnectionConnectorOperation[] {
  return [...sourceOperations(), "planSync"];
}

export function sourceCapabilitiesWithSyncPlanning(): DataConnectionConnectorManifest["capabilities"] {
  return [...sourceCapabilities(), "plan_sync"];
}

export function sourceOperationsWithSyncExecution(): DataConnectionConnectorOperation[] {
  return [...sourceOperationsWithSyncPlanning(), "runSync"];
}

export function sourceCapabilitiesWithSyncExecution(): DataConnectionConnectorManifest["capabilities"] {
  return [...sourceCapabilitiesWithSyncPlanning(), "run_sync"];
}

export function connectorDiscoverSourcesResponse(
  request: DataConnectionConnectorDiscoverSourcesRequest,
  sources: DataConnectionSource[]
): DataConnectionConnectorDiscoverSourcesResponse {
  return connectorDiscoverObjectRefsResponse(request, sources.map(discoveredSourceObjectRef));
}

export function connectorDiscoverObjectRefsResponse(
  request: DataConnectionConnectorDiscoverSourcesRequest,
  sources: DataConnectionConnectorObjectRef[]
): DataConnectionConnectorDiscoverSourcesResponse {
  const query = request.query?.trim().toLowerCase();
  const limit = Math.max(1, Math.min(Number.isFinite(request.limit) ? Math.floor(request.limit ?? 50) : 50, 200));
  return {
    ok: true,
    kind: "data_connection_connector_response",
    generatedAt: new Date().toISOString(),
    connectorId: request.connectorId,
    sourceTypeId: request.sourceTypeId,
    operation: "discoverSources",
    diagnostics: [],
    sources: sources
      .filter((source) => !query || [
        source.objectRef,
        source.name,
        source.type,
        source.path,
        source.description,
        ...Object.values(source.metadata ?? {})
      ].some((value) => value?.toLowerCase().includes(query)))
      .slice(0, limit)
  };
}

export function connectorInspectSchemaResponse(
  request: DataConnectionConnectorInspectSchemaRequest,
  snapshot: DataConnectionSourceSchemaResponse | null
): DataConnectionConnectorInspectSchemaResponse {
  return {
    ok: Boolean(snapshot),
    kind: "data_connection_connector_response",
    generatedAt: new Date().toISOString(),
    connectorId: request.connectorId,
    sourceTypeId: request.sourceTypeId,
    operation: "inspectSchema",
    diagnostics: snapshot ? [] : [{
      severity: "error",
      code: "connector.schema.not_found",
      message: `No schema snapshot is available for ${request.objectRef}.`,
      target: request.objectRef
    }],
    schema: snapshot?.fields ?? [],
    ...(typeof snapshot?.rowCount === "number" ? { rowCount: snapshot.rowCount } : {})
  };
}

export function connectorPreviewRecordsResponse(
  request: DataConnectionConnectorPreviewRecordsRequest,
  preview: DataConnectionSourcePreviewResponse | null
): DataConnectionConnectorPreviewRecordsResponse {
  return {
    ok: Boolean(preview),
    kind: "data_connection_connector_response",
    generatedAt: new Date().toISOString(),
    connectorId: request.connectorId,
    sourceTypeId: request.sourceTypeId,
    operation: "previewRecords",
    diagnostics: preview ? [] : [{
      severity: "error",
      code: "connector.preview.not_found",
      message: `No record preview is available for ${request.objectRef}.`,
      target: request.objectRef
    }],
    fields: preview?.fields ?? [],
    rows: preview?.rows ?? [],
    rowCount: preview?.rowCount ?? 0,
    masked: preview?.masked ?? true
  };
}

export type ConnectorCatalogHealth<T> = T & { connectivityDeferred?: boolean };

export function connectorCatalogSyncBlockers(health: ConnectorCatalogHealth<{
  status: DataConnectionStatus;
  configured: boolean;
  diagnostics: string[];
}>): string[] {
  // A configuration-only catalog has no probe result. Keep its notice on the
  // source, while a real partial or failed probe must still block the plan.
  if (health.status === "ready" || (health.status === "partial" && health.configured && health.connectivityDeferred)) {
    return [];
  }
  return health.diagnostics;
}

export function connectorPlanSyncResponse(
  request: DataConnectionConnectorPlanSyncRequest,
  sources: DataConnectionSource[],
  syncs: DataConnectionConnectorCatalog["syncs"]
): DataConnectionConnectorPlanSyncResponse {
  const requestedRefs = new Set(request.objectRefs.map((value) => String(value ?? "").trim()).filter(Boolean));
  const sourceMap = new Map(sources.map((source) => [source.id, source]));
  const transactionType = request.transactionType ?? "snapshot";
  const transactionBlocker = transactionType === "snapshot"
    ? undefined
    : `Connector ${request.connectorId} accepts SNAPSHOT transactions only; ${transactionType.toUpperCase()} requires an explicit executable transaction contract.`;
  const matchingSyncs = syncs.filter((sync) =>
    !requestedRefs.size
      || requestedRefs.has(sync.id)
      || requestedRefs.has(sync.sourceId)
  );
  const plans = matchingSyncs.map((sync) => {
    const source = sourceMap.get(sync.sourceId);
    return {
      syncId: sync.id,
      sourceId: sync.sourceId,
      name: sync.name,
      mode: request.mode ?? sync.mode,
      transactionType,
      target: request.targetFolder ?? sync.target,
      objectRefs: [sync.id, sync.sourceId].filter((value, index, values) => values.indexOf(value) === index),
      blockers: [
        ...sync.blockers,
        ...(transactionBlocker ? [transactionBlocker] : []),
        ...(source?.status === "blocked" ? source.health.diagnostics : [])
      ].filter((value, index, values) => Boolean(value) && values.indexOf(value) === index)
    };
  });
  return {
    ok: plans.length > 0 && plans.every((plan) => plan.blockers.length === 0),
    kind: "data_connection_connector_response",
    generatedAt: new Date().toISOString(),
    connectorId: request.connectorId,
    sourceTypeId: request.sourceTypeId,
    operation: "planSync",
    diagnostics: plans.length
      ? []
      : [{
          severity: "error",
          code: "connector.sync.not_found",
          message: `No sync plan is available for ${Array.from(requestedRefs).join(", ") || request.sourceId || request.sourceTypeId}.`
        }],
    plans
  };
}
