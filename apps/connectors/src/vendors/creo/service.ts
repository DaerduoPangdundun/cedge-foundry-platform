import { execFile } from "node:child_process";
import type {
  DataConnectionConnectorDiagnostic,
  DataConnectionConnectorDiscoverSourcesRequest,
  DataConnectionConnectorDiscoverSourcesResponse,
  DataConnectionConnectorInspectSchemaRequest,
  DataConnectionConnectorInspectSchemaResponse,
  DataConnectionConnectorManifest,
  DataConnectionConnectorObjectRef,
  DataConnectionConnectorPlanSyncRequest,
  DataConnectionConnectorPlanSyncResponse,
  DataConnectionConnectorPreviewRecordsRequest,
  DataConnectionConnectorPreviewRecordsResponse,
  DataConnectionConnectorRunSyncRequest,
  DataConnectionConnectorRunSyncResponse,
  DataConnectionConnectorTestConnectionRequest,
  DataConnectionConnectorTestConnectionResponse,
  DataConnectionConnectorWriteBackRequest,
  DataConnectionConnectorWriteBackResponse,
  DataConnectionConnectorWriteBackResult,
  DataConnectionSchemaField,
  DataConnectionSyncArtifact,
  DataConnectionSyncRunRecord
} from "#shared/data-connection";
import type {
  DataConnectionConnectorRunSyncStreamArtifact,
  DataConnectionConnectorRunSyncStreamResult,
  DataConnectionConnectorRuntime
} from "../../connector_runtime.js";
import {
  createNativeBridgeDispatch,
  DEFAULT_NATIVE_BRIDGE_TIMEOUT_MS,
  type CreoConnectorRequest
} from "./native_bridge.js";

export { creoNativeBridgeRequestFor } from "./native_bridge.js";

export const CREO_CONNECTOR_ID = "platform.creo";
export const CREO_SOURCE_TYPE_ID = "ptc-creo";
export const CREO_SOURCE_ID = "source-ptc-creo-local-session";
export const CREO_MODEL_SYNC_ID = "sync-creo-model-structure";
export const CREO_PARAMETER_SYNC_ID = "sync-creo-parameters";
export const CREO_BOM_SYNC_ID = "sync-creo-bom";
export const CREO_RESULTS_SYNC_ID = "sync-creo-derived-results";

const CREO_SYNC_IDS = new Set([
  CREO_MODEL_SYNC_ID,
  CREO_PARAMETER_SYNC_ID,
  CREO_BOM_SYNC_ID,
  CREO_RESULTS_SYNC_ID
]);

export interface CreoConnectorServiceConfig {
  sessionName?: string;
  workspaceRoot?: string;
  nativeBridgePath?: string;
  nativeBridgeTimeoutMs?: number;
  assumeRunning: boolean;
  enableWriteback: boolean;
  previewLimit: number;
}

export interface CreoRuntimeProbeResult {
  running: boolean;
  processes: string[];
  diagnostics: string[];
}

export interface CreoRuntimeProbe {
  detect(): Promise<CreoRuntimeProbeResult> | CreoRuntimeProbeResult;
}

export interface CreoConnectorRuntimeOptions {
  probe?: CreoRuntimeProbe;
}

const DEFAULT_PREVIEW_LIMIT = 25;

const MODEL_FIELDS: DataConnectionSchemaField[] = [
  { name: "Model Name", type: "CHAR", origin: "Creo active model", linked: 4, sourceField: "modelName" },
  { name: "Model Type", type: "CHAR", origin: "Creo active model", linked: 3, sourceField: "modelType" },
  { name: "File Path", type: "CHAR", origin: "Creo active model", linked: 2, sourceField: "filePath" },
  { name: "Revision", type: "CHAR", origin: "Creo active model", linked: 2, sourceField: "revision" },
  { name: "Modified", type: "BOOLEAN", origin: "Creo active model", linked: 1, sourceField: "modified" }
];

const PARAMETER_FIELDS: DataConnectionSchemaField[] = [
  { name: "Name", type: "CHAR", origin: "Creo parameters", linked: 4, sourceField: "name" },
  { name: "Value", type: "CHAR", origin: "Creo parameters", linked: 4, sourceField: "value" },
  { name: "Type", type: "CHAR", origin: "Creo parameters", linked: 3, sourceField: "type" },
  { name: "Owner", type: "CHAR", origin: "Creo parameters", linked: 2, sourceField: "owner" },
  { name: "Writable", type: "BOOLEAN", origin: "Creo parameters", linked: 1, sourceField: "writable" }
];

const FEATURE_FIELDS: DataConnectionSchemaField[] = [
  { name: "Feature ID", type: "CHAR", origin: "Creo feature tree", linked: 4, sourceField: "featureId" },
  { name: "Name", type: "CHAR", origin: "Creo feature tree", linked: 4, sourceField: "name" },
  { name: "Type", type: "CHAR", origin: "Creo feature tree", linked: 3, sourceField: "type" },
  { name: "Suppressed", type: "BOOLEAN", origin: "Creo feature tree", linked: 2, sourceField: "suppressed" },
  { name: "Path", type: "CHAR", origin: "Creo feature tree", linked: 1, sourceField: "path" }
];

const BOM_FIELDS: DataConnectionSchemaField[] = [
  { name: "Item", type: "CHAR", origin: "Creo BOM", linked: 4, sourceField: "item" },
  { name: "Component", type: "CHAR", origin: "Creo BOM", linked: 4, sourceField: "component" },
  { name: "Quantity", type: "DOUBLE", origin: "Creo BOM", linked: 3, sourceField: "quantity" },
  { name: "Material", type: "CHAR", origin: "Creo BOM", linked: 2, sourceField: "material" },
  { name: "Path", type: "CHAR", origin: "Creo BOM", linked: 1, sourceField: "path" }
];

const MASS_FIELDS: DataConnectionSchemaField[] = [
  { name: "Property", type: "CHAR", origin: "Creo mass properties", linked: 4, sourceField: "property" },
  { name: "Value", type: "DOUBLE", origin: "Creo mass properties", linked: 4, sourceField: "value" },
  { name: "Unit", type: "CHAR", origin: "Creo mass properties", linked: 3, sourceField: "unit" },
  { name: "Source", type: "CHAR", origin: "Creo mass properties", linked: 2, sourceField: "source" }
];

const RESULT_FIELDS: DataConnectionSchemaField[] = [
  { name: "Result ID", type: "CHAR", origin: "Creo derived results", linked: 4, sourceField: "resultId" },
  { name: "Name", type: "CHAR", origin: "Creo derived results", linked: 3, sourceField: "name" },
  { name: "Kind", type: "CHAR", origin: "Creo derived results", linked: 2, sourceField: "kind" },
  { name: "Rows", type: "DOUBLE", origin: "Creo derived results", linked: 2, sourceField: "rows" },
  { name: "Generated At", type: "DATETIME", origin: "Creo derived results", linked: 1, sourceField: "generatedAt" }
];

export function creoConnectorManifest(): DataConnectionConnectorManifest {
  return {
    id: CREO_CONNECTOR_ID,
    sourceTypeId: CREO_SOURCE_TYPE_ID,
    name: "PTC Creo Parametric",
    vendor: "PTC",
    family: "CAD / PLM",
    protocol: "Creo TOOLKIT / C++ native bridge",
    version: "0.1.0",
    status: "experimental",
    capabilities: ["test_connection", "discover_sources", "inspect_schema", "preview_records", "plan_sync", "run_sync", "governed_writeback", "native_cad_bridge", "artifact_export"],
    operations: ["testConnection", "discoverSources", "inspectSchema", "previewRecords", "planSync", "runSync", "writeBackRecords"],
    auth: {
      mode: "local_runtime",
      secretRefRequired: false,
      fields: [{
        name: "sessionName",
        label: "Creo session name",
        secret: false,
        required: false,
        description: "Optional Creo session label used by the local connector service."
      }]
    },
    runtime: {
      placement: "connector_service",
      adapterId: CREO_CONNECTOR_ID,
      serviceName: "creo-connector-service",
      artifactTransport: "platform_blob_ndjson_v1",
      worker: { type: "agent_worker", isolation: "service_process" },
      network: { egress: ["direct_egress"], defaultEgress: "direct_egress" },
      notes: [
        "The TS service owns the platform connector protocol and calls an isolated C++ native bridge for Creo-specific work.",
        "The C++ bridge hosts the PTC TOOLKIT boundary for session attachment, model reads, parameter writes, regeneration, and export.",
        "Live writeback requires CREO_NATIVE_BRIDGE_PATH and CREO_CONNECTOR_ENABLE_WRITEBACK=true."
      ]
    },
    tags: ["creo", "ptc", "cad", "plm", "engineering"],
    governance: {
      dataClassification: ["engineering", "cad", "plm"],
      networkPolicy: "Runtime should stay on the approved Windows workstation or LAN segment that owns the licensed Creo session.",
      writebackPolicy: "Dry-run model writeback is available. Live parameter updates, regeneration, and exports require the C++ bridge plus explicit writeback enablement.",
      auditEvents: [
        "connector.testConnection",
        "connector.discoverSources",
        "connector.inspectSchema",
        "connector.previewRecords",
        "connector.planSync",
        "connector.runSync",
        "connector.writeBackRecords"
      ]
    }
  };
}

export function creoServiceConfigFromEnv(env: NodeJS.ProcessEnv = process.env): CreoConnectorServiceConfig {
  return {
    sessionName: firstEnv(env, "CREO_CONNECTOR_SESSION", "PLATFORM_CREO_CONNECTOR_SESSION"),
    workspaceRoot: firstEnv(env, "CREO_CONNECTOR_WORKSPACE_ROOT", "PLATFORM_CREO_CONNECTOR_WORKSPACE_ROOT"),
    nativeBridgePath: firstEnv(env, "CREO_NATIVE_BRIDGE_PATH", "PLATFORM_CREO_NATIVE_BRIDGE_PATH"),
    nativeBridgeTimeoutMs: positiveInt(firstEnv(env, "CREO_NATIVE_BRIDGE_TIMEOUT_MS", "PLATFORM_CREO_NATIVE_BRIDGE_TIMEOUT_MS"), DEFAULT_NATIVE_BRIDGE_TIMEOUT_MS),
    assumeRunning: truthyEnv(firstEnv(env, "CREO_CONNECTOR_ASSUME_RUNNING", "PLATFORM_CREO_CONNECTOR_ASSUME_RUNNING")),
    enableWriteback: truthyEnv(firstEnv(env, "CREO_CONNECTOR_ENABLE_WRITEBACK", "PLATFORM_CREO_CONNECTOR_ENABLE_WRITEBACK")),
    previewLimit: positiveInt(firstEnv(env, "CREO_CONNECTOR_PREVIEW_LIMIT"), DEFAULT_PREVIEW_LIMIT)
  };
}

export function createCreoConnectorServiceRuntime(
  config: CreoConnectorServiceConfig = creoServiceConfigFromEnv(),
  options: CreoConnectorRuntimeOptions = {}
): DataConnectionConnectorRuntime {
  const manifest = creoConnectorManifest();
  const probe = options.probe ?? windowsCreoProcessProbe();
  const bridgeDispatch = config.nativeBridgePath ? createNativeBridgeDispatch(config.nativeBridgePath, config.nativeBridgeTimeoutMs ?? DEFAULT_NATIVE_BRIDGE_TIMEOUT_MS) : undefined;
  return {
    manifest,
    testConnection: (request) => bridgeDispatch ? bridgeDispatch(request, () => testConnectionResponse(request, config, probe)) : testConnectionResponse(request, config, probe),
    discoverSources: (request) => bridgeDispatch ? bridgeDispatch(request, () => discoverSourcesResponse(request, config, probe)) : discoverSourcesResponse(request, config, probe),
    inspectSchema: (request) => bridgeDispatch ? bridgeDispatch(request, () => inspectSchemaResponse(request)) : inspectSchemaResponse(request),
    previewRecords: (request) => bridgeDispatch ? bridgeDispatch(request, () => previewRecordsResponse(request, config)) : previewRecordsResponse(request, config),
    planSync: (request) => bridgeDispatch ? bridgeDispatch(request, () => planSyncResponse(request)) : planSyncResponse(request),
    runSyncStream: (request) => runSyncStreamResult(request, config),
    writeBackRecords: (request) => {
      const fallback = () => writeBackRecordsResponse(request, config);
      return bridgeDispatch && (request.dryRun !== false || config.enableWriteback) ? bridgeDispatch(request, fallback) : fallback();
    }
  };
}

async function testConnectionResponse(
  request: DataConnectionConnectorTestConnectionRequest,
  config: CreoConnectorServiceConfig,
  probe: CreoRuntimeProbe
): Promise<DataConnectionConnectorTestConnectionResponse> {
  const detected = await probe.detect();
  const ready = config.assumeRunning || detected.running;
  return {
    ok: ready,
    kind: "data_connection_connector_response",
    generatedAt: new Date().toISOString(),
    connectorId: request.connectorId,
    sourceTypeId: request.sourceTypeId,
    operation: "testConnection",
    status: ready ? "ready" : "partial",
    summary: ready
      ? `Creo connector service detected a local Creo runtime${detected.processes.length ? ` (${detected.processes.join(", ")})` : ""}.`
      : "Creo connector service is running; no local Creo process was detected yet.",
    diagnostics: creoDiagnostics(config, detected)
  };
}

async function discoverSourcesResponse(
  request: DataConnectionConnectorDiscoverSourcesRequest,
  config: CreoConnectorServiceConfig,
  probe: CreoRuntimeProbe
): Promise<DataConnectionConnectorDiscoverSourcesResponse> {
  const detected = await probe.detect();
  const query = request.query?.trim().toLowerCase();
  const limit = Math.max(1, Math.min(Math.floor(request.limit ?? 50), 200));
  const sources = creoObjectRefs(config, detected)
    .filter((source) => !query || [
      source.objectRef,
      source.name,
      source.type,
      source.path,
      source.description,
      ...Object.values(source.metadata ?? {})
    ].some((value) => value?.toLowerCase().includes(query)))
    .slice(0, limit);
  return {
    ok: true,
    kind: "data_connection_connector_response",
    generatedAt: new Date().toISOString(),
    connectorId: request.connectorId,
    sourceTypeId: request.sourceTypeId,
    operation: "discoverSources",
    diagnostics: creoDiagnostics(config, detected),
    sources
  };
}

function inspectSchemaResponse(
  request: DataConnectionConnectorInspectSchemaRequest
): DataConnectionConnectorInspectSchemaResponse {
  const schema = schemaForObjectRef(request.objectRef);
  return {
    ok: schema.length > 0,
    kind: "data_connection_connector_response",
    generatedAt: new Date().toISOString(),
    connectorId: request.connectorId,
    sourceTypeId: request.sourceTypeId,
    operation: "inspectSchema",
    diagnostics: schema.length ? [] : [diagnostic("error", "creo.schema.not_found", `No Creo schema scaffold is available for ${request.objectRef}.`, request.objectRef)],
    schema,
    ...(schema.length ? { rowCount: previewRowsForObjectRef(request.objectRef).length } : {})
  };
}

function previewRecordsResponse(
  request: DataConnectionConnectorPreviewRecordsRequest,
  config: CreoConnectorServiceConfig
): DataConnectionConnectorPreviewRecordsResponse {
  const schema = schemaForObjectRef(request.objectRef);
  const selected = selectedFields(schema, request.fieldNames);
  const limit = Math.max(1, Math.min(Math.floor(request.limit ?? config.previewLimit), 100));
  const rows = previewRowsForObjectRef(request.objectRef)
    .slice(0, limit)
    .map((row) => selected.map((field) => row[field.sourceField ?? field.name] ?? ""));
  return {
    ok: schema.length > 0,
    kind: "data_connection_connector_response",
    generatedAt: new Date().toISOString(),
    connectorId: request.connectorId,
    sourceTypeId: request.sourceTypeId,
    operation: "previewRecords",
    diagnostics: schema.length ? [] : [diagnostic("error", "creo.preview.not_found", `No Creo preview scaffold is available for ${request.objectRef}.`, request.objectRef)],
    fields: selected,
    rows,
    rowCount: previewRowsForObjectRef(request.objectRef).length,
    masked: true
  };
}

function planSyncResponse(
  request: DataConnectionConnectorPlanSyncRequest
): DataConnectionConnectorPlanSyncResponse {
  const requestedRefs = new Set(request.objectRefs.map((value) => value.trim()).filter(Boolean));
  const plans = [
    syncPlan(CREO_MODEL_SYNC_ID, "Creo model structure snapshot", "Creo model tree", ["model:active", "features:active"], request),
    syncPlan(CREO_PARAMETER_SYNC_ID, "Creo parameter snapshot", "Creo model parameters", ["parameters:active"], request),
    syncPlan(CREO_BOM_SYNC_ID, "Creo BOM snapshot", "Creo assembly BOM", ["bom:active"], request),
    syncPlan(CREO_RESULTS_SYNC_ID, "Creo derived result snapshot", "Creo derived results", ["mass-properties:active", "results:"], request)
  ].filter((plan) => !requestedRefs.size || requestedRefs.has(plan.syncId) || plan.objectRefs.some((objectRef) => requestedRefs.has(objectRef)));
  return {
    ok: plans.length > 0,
    kind: "data_connection_connector_response",
    generatedAt: new Date().toISOString(),
    connectorId: request.connectorId,
    sourceTypeId: request.sourceTypeId,
    operation: "planSync",
    diagnostics: plans.length ? [] : [diagnostic("warning", "creo.sync.no_matching_plan", "No Creo sync plan matched the requested object refs.")],
    plans
  };
}

function runSyncStreamResult(
  request: DataConnectionConnectorRunSyncRequest,
  config: CreoConnectorServiceConfig
): DataConnectionConnectorRunSyncStreamResult {
  const dryRun = request.dryRun ?? true;
  const requestedSyncIds = request.syncIds.length ? request.syncIds : [CREO_MODEL_SYNC_ID];
  const selectedSyncIds = requestedSyncIds.filter((syncId) => CREO_SYNC_IDS.has(syncId));
  const unknownSyncIds = requestedSyncIds.filter((syncId) => !CREO_SYNC_IDS.has(syncId));
  const liveBlocked = !dryRun;
  const artifacts: DataConnectionConnectorRunSyncStreamArtifact[] = [];
  const runs = selectedSyncIds.map((syncId) => {
    const now = new Date().toISOString();
    const artifact = artifactForSync(syncId, now);
    const run = syncRunRecord(syncId, dryRun, config, request, liveBlocked, artifact, now);
    if (!liveBlocked) {
      artifacts.push({
        artifactId: artifact.artifactId,
        runId: run.runId,
        rows: artifactRowsForSync(syncId)
      });
    }
    return run;
  });
  return {
    artifacts,
    response: {
      ok: runs.length > 0 && !liveBlocked,
      kind: "data_connection_connector_response",
      generatedAt: new Date().toISOString(),
      connectorId: request.connectorId,
      sourceTypeId: request.sourceTypeId,
      operation: "runSync",
      diagnostics: [
        ...unknownSyncIds.map((syncId) => diagnostic("warning", "creo.sync.unknown_sync_id", `Unknown Creo sync id was ignored: ${syncId}.`, syncId)),
        ...(liveBlocked ? [diagnostic(
          "warning",
          "creo.native_bridge.streaming_required",
          "Live Creo sync is blocked until the native bridge implements the backpressured NDJSON artifact stream."
        )] : [])
      ],
      runs
    }
  };
}

function writeBackRecordsResponse(
  request: DataConnectionConnectorWriteBackRequest,
  config: CreoConnectorServiceConfig
): DataConnectionConnectorWriteBackResponse {
  const dryRun = request.dryRun ?? true;
  const writes = request.records.map((record) => creoWritebackResult(request, record, dryRun, config));
  return {
    ok: writes.length > 0 && writes.every((write) => write.status === "completed"),
    kind: "data_connection_connector_response",
    generatedAt: new Date().toISOString(),
    connectorId: request.connectorId,
    sourceTypeId: request.sourceTypeId,
    operation: "writeBackRecords",
    diagnostics: [],
    action: request.action,
    dryRun,
    writes
  };
}

function creoWritebackResult(
  request: DataConnectionConnectorWriteBackRequest,
  record: DataConnectionConnectorWriteBackRequest["records"][number],
  dryRun: boolean,
  config: CreoConnectorServiceConfig
): DataConnectionConnectorWriteBackResult {
  const operation = stringField(record.fields.operation) ?? "updateParameter";
  const parameterName = stringField(record.fields.parameterName) ?? stringField(record.fields.name) ?? record.recordId;
  const exportFormat = stringField(record.fields.format);
  const blockers = [
    ...(operation === "updateParameter" && !parameterName ? ["Creo parameter writeback requires parameterName/name or recordId."] : []),
    ...(operation === "export" && !exportFormat ? ["Creo export writeback requires a format field, such as STEP, IGES, or STL."] : []),
    ...(!["updateParameter", "export", "regenerate"].includes(operation) ? [`Unsupported Creo writeback operation: ${operation}.`] : []),
    ...(!dryRun && !config.nativeBridgePath ? ["Live Creo writeback requires CREO_NATIVE_BRIDGE_PATH."] : []),
    ...(!dryRun && !config.enableWriteback ? ["Live Creo writeback requires CREO_CONNECTOR_ENABLE_WRITEBACK=true."] : [])
  ];
  const target = operation === "updateParameter" && parameterName
    ? `parameters:active/${parameterName}`
    : operation === "export" && exportFormat
      ? `exports:${exportFormat.toLowerCase()}`
      : operation === "regenerate"
        ? "results:regenerate"
        : request.objectRef;
  return {
    ...(record.recordId ?? parameterName ? { recordId: record.recordId ?? parameterName } : {}),
    objectRef: target,
    ...(record.expectedRevision !== undefined ? { expectedRevision: record.expectedRevision } : {}),
    status: blockers.length ? "blocked" : "completed",
    dryRun,
    detail: blockers.length
      ? blockers[0] ?? "Creo writeback is blocked."
      : dryRun
        ? `Dry-run Creo ${operation} prepared for ${target}.`
        : `Creo ${operation} request accepted by the native bridge boundary.`,
    blockers
  };
}

function syncRunRecord(
  syncId: string,
  dryRun: boolean,
  config: CreoConnectorServiceConfig,
  request: DataConnectionConnectorRunSyncRequest,
  liveBlocked: boolean,
  artifact: DataConnectionSyncArtifact,
  now: string
): DataConnectionSyncRunRecord {
  return {
    runId: `creo-${syncId.replace(/^sync-creo-/, "")}-${Date.now()}`,
    ...(request.projectId ? { projectId: request.projectId } : {}),
    ...(request.resourceId ? { resourceId: request.resourceId } : {}),
    ...(request.resourceType ? { resourceType: request.resourceType } : {}),
    syncId,
    syncName: syncName(syncId),
    sourceId: CREO_SOURCE_ID,
    sourceName: "Creo local session",
    status: liveBlocked ? "blocked" : "completed",
    mode: "manual",
    target: syncTarget(syncId),
    dryRun,
    rows: liveBlocked ? 0 : artifact.rowCount,
    startedAt: now,
    finishedAt: now,
    detail: liveBlocked
      ? "Live Creo sync requires the configured C++ native bridge."
      : `Creo ${dryRun ? "dry-run" : "native bridge"} sync produced a ${artifact.name} artifact.`,
    blockers: liveBlocked ? ["Configure CREO_NATIVE_BRIDGE_PATH before live Creo sync."] : [],
    toolNames: syncTools(syncId),
    artifacts: liveBlocked ? [] : [artifact],
    ...(config.sessionName ? { sourceInstanceId: `creo-session:${config.sessionName}` } : {})
  };
}

function artifactForSync(syncId: string, generatedAt: string): DataConnectionSyncArtifact {
  const objectRef = syncId === CREO_PARAMETER_SYNC_ID
    ? "parameters:active"
    : syncId === CREO_BOM_SYNC_ID
      ? "bom:active"
      : syncId === CREO_RESULTS_SYNC_ID
        ? "mass-properties:active"
        : "model:active";
  const fields = schemaForObjectRef(objectRef);
  const rowCount = previewRowsForObjectRef(objectRef).length;
  return {
    artifactId: `creo:${syncId}:${generatedAt}`,
    kind: syncId === CREO_RESULTS_SYNC_ID ? "profile_summary" : "sample_table",
    name: syncName(syncId),
    entityRef: objectRef,
    fields,
    rowCount,
    truncated: false,
    generatedAt,
    metadata: {
      source: "creo-scaffold",
      bridge: "c++"
    }
  };
}

async function* artifactRowsForSync(syncId: string) {
  const artifact = artifactForSync(syncId, "stream");
  const fields = artifact.fields ?? [];
  const objectRef = artifact.entityRef ?? "model:active";
  for (const row of previewRowsForObjectRef(objectRef)) {
    yield { row: fields.map((field) => row[field.sourceField ?? field.name] ?? "") };
  }
}

function creoObjectRefs(
  config: CreoConnectorServiceConfig,
  detected: CreoRuntimeProbeResult
): DataConnectionConnectorObjectRef[] {
  return [
    {
      objectRef: "session:active",
      name: "Active Creo session",
      type: "creo_session",
      description: "The local Creo session detected by process probe or native bridge.",
      childCount: detected.processes.length,
      metadata: {
        session: config.sessionName ?? "default",
        runtime: detected.running || config.assumeRunning ? "running" : "scaffold",
        processes: detected.processes.join(", ")
      }
    },
    {
      objectRef: "model:active",
      name: "Active model",
      type: "creo_model",
      description: "Active part, assembly, or drawing in the attached session.",
      childCount: 1,
      metadata: { bridge: config.nativeBridgePath ? "configured" : "scaffold" }
    },
    {
      objectRef: "parameters:active",
      name: "Model parameters",
      type: "creo_parameters",
      description: "Readable and governed writable model parameters.",
      childCount: previewRowsForObjectRef("parameters:active").length,
      metadata: { writeback: config.enableWriteback ? "enabled" : "dry-run" }
    },
    {
      objectRef: "features:active",
      name: "Feature tree",
      type: "creo_features",
      description: "Feature outline for the active model.",
      childCount: previewRowsForObjectRef("features:active").length
    },
    {
      objectRef: "bom:active",
      name: "Assembly BOM",
      type: "creo_bom",
      description: "Bill of materials for the active assembly.",
      childCount: previewRowsForObjectRef("bom:active").length
    },
    {
      objectRef: "mass-properties:active",
      name: "Mass properties",
      type: "creo_mass_properties",
      description: "Mass, volume, density, and center-of-gravity profile for the active model.",
      childCount: previewRowsForObjectRef("mass-properties:active").length
    },
    {
      objectRef: "exports:",
      name: "Export requests",
      type: "creo_exports",
      description: "Governed exports such as STEP, IGES, and STL files.",
      metadata: { liveExecution: "requires writeback enablement" }
    },
    {
      objectRef: "results:",
      name: "Derived results",
      type: "creo_results",
      description: "Regeneration, export, and external calculation result artifacts.",
      childCount: previewRowsForObjectRef("results:").length
    }
  ];
}

function schemaForObjectRef(objectRef: string): DataConnectionSchemaField[] {
  if (objectRef.startsWith("session:") || objectRef.startsWith("model:")) return MODEL_FIELDS;
  if (objectRef.startsWith("parameters:")) return PARAMETER_FIELDS;
  if (objectRef.startsWith("features:")) return FEATURE_FIELDS;
  if (objectRef.startsWith("bom:")) return BOM_FIELDS;
  if (objectRef.startsWith("mass-properties:")) return MASS_FIELDS;
  if (objectRef.startsWith("results:") || objectRef.startsWith("exports:")) return RESULT_FIELDS;
  return [];
}

function previewRowsForObjectRef(objectRef: string): Array<Record<string, string>> {
  if (objectRef.startsWith("session:") || objectRef.startsWith("model:")) {
    return [{ modelName: "ACTIVE_MODEL", modelType: "assembly", filePath: "creo-session://active", revision: "working", modified: "false" }];
  }
  if (objectRef.startsWith("parameters:")) {
    return [
      { name: "MATERIAL", value: "AL6061", type: "string", owner: "model", writable: "true" },
      { name: "DESIGN_MASS_KG", value: "12.45", type: "double", owner: "derived", writable: "false" },
      { name: "FOUNDRY_RESULT_ID", value: "result:mass-properties", type: "string", owner: "connector", writable: "true" }
    ];
  }
  if (objectRef.startsWith("features:")) {
    return [
      { featureId: "1", name: "DEFAULT_CSYS", type: "coordinate_system", suppressed: "false", path: "/ACTIVE_MODEL/DEFAULT_CSYS" },
      { featureId: "2", name: "EXTRUDE_1", type: "extrude", suppressed: "false", path: "/ACTIVE_MODEL/EXTRUDE_1" }
    ];
  }
  if (objectRef.startsWith("bom:")) {
    return [
      { item: "1", component: "BASE_PLATE.PRT", quantity: "1", material: "AL6061", path: "/ACTIVE_ASM/BASE_PLATE.PRT" },
      { item: "2", component: "BRACKET.PRT", quantity: "4", material: "AL6061", path: "/ACTIVE_ASM/BRACKET.PRT" }
    ];
  }
  if (objectRef.startsWith("mass-properties:")) {
    return [
      { property: "mass", value: "12.45", unit: "kg", source: "dry-run" },
      { property: "volume", value: "0.0046", unit: "m^3", source: "dry-run" }
    ];
  }
  if (objectRef.startsWith("exports:")) {
    return [
      { resultId: "result:export-step", name: "STEP export", kind: "export_format", rows: "1", generatedAt: new Date().toISOString() },
      { resultId: "result:export-iges", name: "IGES export", kind: "export_format", rows: "1", generatedAt: new Date().toISOString() },
      { resultId: "result:export-stl", name: "STL export", kind: "export_format", rows: "1", generatedAt: new Date().toISOString() }
    ];
  }
  if (objectRef.startsWith("results:")) {
    return [
      { resultId: "result:mass-properties", name: "Mass properties", kind: "profile_summary", rows: "2", generatedAt: new Date().toISOString() },
      { resultId: "result:export-step", name: "STEP export request", kind: "manifest", rows: "1", generatedAt: new Date().toISOString() }
    ];
  }
  return [];
}

function syncPlan(
  syncId: string,
  name: string,
  target: string,
  objectRefs: string[],
  request: DataConnectionConnectorPlanSyncRequest
) {
  return {
    syncId,
    sourceId: CREO_SOURCE_ID,
    name,
    mode: request.mode ?? "manual" as const,
    target: request.targetFolder ?? target,
    objectRefs,
    blockers: []
  };
}

function syncName(syncId: string): string {
  if (syncId === CREO_PARAMETER_SYNC_ID) return "Creo parameter snapshot";
  if (syncId === CREO_BOM_SYNC_ID) return "Creo BOM snapshot";
  if (syncId === CREO_RESULTS_SYNC_ID) return "Creo derived result snapshot";
  return "Creo model structure snapshot";
}

function syncTarget(syncId: string): string {
  if (syncId === CREO_PARAMETER_SYNC_ID) return "Creo model parameters";
  if (syncId === CREO_BOM_SYNC_ID) return "Creo assembly BOM";
  if (syncId === CREO_RESULTS_SYNC_ID) return "Creo derived artifacts";
  return "Creo model tree";
}

function syncTools(syncId: string): string[] {
  if (syncId === CREO_PARAMETER_SYNC_ID) return ["creo.parameters"];
  if (syncId === CREO_BOM_SYNC_ID) return ["creo.assembly.bom"];
  if (syncId === CREO_RESULTS_SYNC_ID) return ["creo.mass_properties", "creo.export", "creo.regenerate"];
  return ["creo.session", "creo.model.tree", "creo.features"];
}

function selectedFields(
  fields: DataConnectionSchemaField[],
  requested: string[] | undefined
): DataConnectionSchemaField[] {
  const names = new Set((requested ?? []).map((field) => field.trim()).filter(Boolean));
  if (!names.size) return fields;
  return fields.filter((field) => names.has(field.name) || (field.sourceField && names.has(field.sourceField)));
}

function creoDiagnostics(
  config: CreoConnectorServiceConfig,
  detected: CreoRuntimeProbeResult
): DataConnectionConnectorDiagnostic[] {
  return [
    ...(detected.running || config.assumeRunning
      ? [diagnostic("info", "creo.runtime.detected", `Creo runtime is available${detected.processes.length ? `: ${detected.processes.join(", ")}` : "."}`)]
      : [diagnostic("warning", "creo.runtime.not_detected", "No local Creo process was detected; native bridge operations will stay scaffolded.")]),
    ...(config.nativeBridgePath
      ? [diagnostic("info", "creo.native_bridge.configured", "Creo C++ native bridge path is configured.")]
      : [diagnostic("warning", "creo.native_bridge.not_configured", "Set CREO_NATIVE_BRIDGE_PATH to dispatch live Creo operations to the C++ bridge.")]),
    ...detected.diagnostics.map((message) => diagnostic("warning", "creo.runtime.probe", message))
  ];
}

function diagnostic(
  severity: DataConnectionConnectorDiagnostic["severity"],
  code: string,
  message: string,
  target?: string
): DataConnectionConnectorDiagnostic {
  return {
    severity,
    code,
    message,
    ...(target ? { target } : {})
  };
}

function windowsCreoProcessProbe(): CreoRuntimeProbe {
  return {
    detect: async () => {
      if (process.platform !== "win32") {
        return {
          running: false,
          processes: [],
          diagnostics: ["Automatic Creo process probing is currently implemented for Windows hosts."]
        };
      }
      try {
        const { stdout } = await execFilePromise("tasklist", ["/FO", "CSV", "/NH"]);
        const processes = parseTasklist(stdout)
          .filter((name) => /^(creoagent|parametric|pro_comm_msg|xtop)\.exe$/i.test(name));
        return {
          running: processes.length > 0,
          processes: Array.from(new Set(processes.map((name) => name.replace(/\.exe$/i, "")))),
          diagnostics: []
        };
      } catch (error) {
        return {
          running: false,
          processes: [],
          diagnostics: [error instanceof Error ? error.message : "Failed to inspect Windows process list."]
        };
      }
    }
  };
}

function execFilePromise(command: string, args: string[]): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(command, args, { windowsHide: true }, (error, stdout, stderr) => {
      if (error) {
        reject(error);
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

function parseTasklist(stdout: string): string[] {
  return stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const match = line.match(/^"([^"]+)"/);
      return match?.[1] ?? line.split(/\s+/)[0] ?? "";
    })
    .filter(Boolean);
}

function stringField(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function firstEnv(env: NodeJS.ProcessEnv, ...names: string[]): string | undefined {
  for (const name of names) {
    const value = env[name]?.trim();
    if (value) return value;
  }
  return undefined;
}

function truthyEnv(value: string | undefined): boolean {
  return ["1", "true", "yes", "on"].includes(value?.toLowerCase() ?? "");
}

function positiveInt(value: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(value ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}
