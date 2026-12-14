import { singleUseConnectorRequestBody } from "#shared/data-connection";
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
  CONNECTOR_PAGE_RESPONSE_MAX_BYTES,
  readBoundedConnectorResponseJson
} from "../../bounded_http_response.js";

export const MATLAB_CONNECTOR_ID = "platform.matlab";
export const MATLAB_SOURCE_TYPE_ID = "matlab-engine";
export const MATLAB_SOURCE_ID = "source-matlab-engine";
export const MATLAB_WORKSPACE_SYNC_ID = "sync-matlab-workspace-snapshot";
export const MATLAB_RESULTS_SYNC_ID = "sync-matlab-results-snapshot";

const MATLAB_SYNC_IDS = new Set([
  MATLAB_WORKSPACE_SYNC_ID,
  MATLAB_RESULTS_SYNC_ID
]);

export interface MatlabConnectorServiceConfig {
  sessionName?: string;
  workspaceRoot?: string;
  scriptsRoot?: string;
  pythonBridgeUrl?: string;
  pythonBridgeTimeoutMs?: number;
  assumeRunning: boolean;
  previewLimit: number;
}

const DEFAULT_PREVIEW_LIMIT = 25;
const DEFAULT_PYTHON_BRIDGE_TIMEOUT_MS = 30_000;

const WORKSPACE_FIELDS: DataConnectionSchemaField[] = [
  { name: "Name", type: "CHAR", origin: "MATLAB workspace", linked: 4, sourceField: "name" },
  { name: "Class", type: "CHAR", origin: "MATLAB workspace", linked: 3, sourceField: "class" },
  { name: "Size", type: "CHAR", origin: "MATLAB workspace", linked: 2, sourceField: "size" },
  { name: "Bytes", type: "DOUBLE", origin: "MATLAB workspace", linked: 2, sourceField: "bytes" },
  { name: "Scope", type: "CHAR", origin: "MATLAB workspace", linked: 1, sourceField: "scope" }
];

const VARIABLE_PREVIEW_FIELDS: DataConnectionSchemaField[] = [
  { name: "Index", type: "CHAR", origin: "MATLAB variable preview", linked: 4, sourceField: "index" },
  { name: "Value", type: "CHAR", origin: "MATLAB variable preview", linked: 4, sourceField: "value" },
  { name: "Class", type: "CHAR", origin: "MATLAB variable preview", linked: 2, sourceField: "class" },
  { name: "Size", type: "CHAR", origin: "MATLAB variable preview", linked: 2, sourceField: "size" }
];

const SCRIPT_FIELDS: DataConnectionSchemaField[] = [
  { name: "Script", type: "CHAR", origin: "MATLAB script inventory", linked: 4, sourceField: "script" },
  { name: "Kind", type: "CHAR", origin: "MATLAB script inventory", linked: 2, sourceField: "kind" },
  { name: "Path", type: "CHAR", origin: "MATLAB script inventory", linked: 2, sourceField: "path" },
  { name: "Entrypoint", type: "BOOLEAN", origin: "MATLAB script inventory", linked: 1, sourceField: "entrypoint" }
];

const RESULT_FIELDS: DataConnectionSchemaField[] = [
  { name: "Result ID", type: "CHAR", origin: "MATLAB results", linked: 4, sourceField: "resultId" },
  { name: "Name", type: "CHAR", origin: "MATLAB results", linked: 3, sourceField: "name" },
  { name: "Kind", type: "CHAR", origin: "MATLAB results", linked: 2, sourceField: "kind" },
  { name: "Rows", type: "DOUBLE", origin: "MATLAB results", linked: 2, sourceField: "rows" },
  { name: "Generated At", type: "DATETIME", origin: "MATLAB results", linked: 1, sourceField: "generatedAt" }
];

const COMPUTATION_FIELDS: DataConnectionSchemaField[] = [
  { name: "Calculation", type: "CHAR", origin: "MATLAB controlled computations", linked: 4, sourceField: "calculation" },
  { name: "Name", type: "CHAR", origin: "MATLAB controlled computations", linked: 3, sourceField: "name" },
  { name: "Input Contract", type: "CHAR", origin: "MATLAB controlled computations", linked: 3, sourceField: "inputContract" },
  { name: "Output Contract", type: "CHAR", origin: "MATLAB controlled computations", linked: 2, sourceField: "outputContract" },
  { name: "Result Object Ref", type: "CHAR", origin: "MATLAB controlled computations", linked: 1, sourceField: "resultObjectRef" }
];

const MATLAB_IDENTIFIER_RE = /^[A-Za-z]\w*$/;
const SUPPORTED_CALCULATIONS = new Set(["matrix_svd_summary", "linear_system_solve"]);

export function matlabConnectorManifest(): DataConnectionConnectorManifest {
  return {
    id: MATLAB_CONNECTOR_ID,
    sourceTypeId: MATLAB_SOURCE_TYPE_ID,
    name: "MATLAB Engine",
    vendor: "MathWorks",
    family: "Scientific computing",
    protocol: "MATLAB Engine / local service",
    version: "0.1.0",
    status: "experimental",
    capabilities: ["test_connection", "discover_sources", "inspect_schema", "preview_records", "plan_sync", "run_sync", "governed_writeback", "controlled_computation"],
    operations: ["testConnection", "discoverSources", "inspectSchema", "previewRecords", "planSync", "runSync", "writeBackRecords"],
    auth: {
      mode: "local_runtime",
      secretRefRequired: false,
      fields: [{
        name: "sessionName",
        label: "MATLAB session name",
        secret: false,
        required: false,
        description: "Optional shared MATLAB Engine session name or desktop session label."
      }]
    },
    runtime: {
      placement: "connector_service",
      adapterId: MATLAB_CONNECTOR_ID,
      serviceName: "matlab-connector-service",
      artifactTransport: "platform_blob_ndjson_v1",
      worker: { type: "agent_worker", isolation: "service_process" },
      network: { egress: ["direct_egress"], defaultEgress: "direct_egress" },
      notes: [
        "The service owns MATLAB Engine attachment and any licensed desktop/runtime dependency.",
        "This scaffold exposes governed discovery, schema, preview, dry-run sync, and dry-run writeback operations before live execution is enabled.",
        "Controlled MATLAB computations are whitelisted and executed only through the Python bridge with live execution explicitly enabled.",
        "Set MATLAB_CONNECTOR_ASSUME_RUNNING=true while developing against an already-open local MATLAB session."
      ]
    },
    tags: ["matlab", "simulation", "engineering", "scientific-computing"],
    governance: {
      dataClassification: ["engineering", "simulation", "scientific-computing"],
      networkPolicy: "Runtime should stay on the approved workstation or LAN segment that owns the MATLAB license/session.",
      writebackPolicy: "Dry-run MATLAB workspace variable writes are available. Live writes and controlled computations require the Python bridge and explicit bridge live-execution enablement.",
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

export function matlabServiceConfigFromEnv(env: NodeJS.ProcessEnv = process.env): MatlabConnectorServiceConfig {
  return {
    sessionName: firstEnv(env, "MATLAB_CONNECTOR_SESSION", "PLATFORM_MATLAB_CONNECTOR_SESSION"),
    workspaceRoot: firstEnv(env, "MATLAB_CONNECTOR_WORKSPACE_ROOT", "PLATFORM_MATLAB_CONNECTOR_WORKSPACE_ROOT"),
    scriptsRoot: firstEnv(env, "MATLAB_CONNECTOR_SCRIPTS_ROOT", "PLATFORM_MATLAB_CONNECTOR_SCRIPTS_ROOT"),
    pythonBridgeUrl: firstEnv(env, "MATLAB_PYTHON_BRIDGE_URL", "PLATFORM_MATLAB_PYTHON_BRIDGE_URL"),
    pythonBridgeTimeoutMs: Math.max(1_000, Math.min(
      positiveInt(firstEnv(env, "MATLAB_PYTHON_BRIDGE_TIMEOUT_MS", "PLATFORM_MATLAB_PYTHON_BRIDGE_TIMEOUT_MS"), DEFAULT_PYTHON_BRIDGE_TIMEOUT_MS),
      120_000
    )),
    assumeRunning: truthyEnv(firstEnv(env, "MATLAB_CONNECTOR_ASSUME_RUNNING", "PLATFORM_MATLAB_CONNECTOR_ASSUME_RUNNING")),
    previewLimit: positiveInt(firstEnv(env, "MATLAB_CONNECTOR_PREVIEW_LIMIT"), DEFAULT_PREVIEW_LIMIT)
  };
}

export function createMatlabConnectorServiceRuntime(
  config: MatlabConnectorServiceConfig = matlabServiceConfigFromEnv()
): DataConnectionConnectorRuntime {
  const manifest = matlabConnectorManifest();
  const bridgeDispatch = config.pythonBridgeUrl
    ? createPythonBridgeDispatch(config.pythonBridgeUrl, config.pythonBridgeTimeoutMs ?? DEFAULT_PYTHON_BRIDGE_TIMEOUT_MS)
    : undefined;
  return {
    manifest,
    testConnection: (request) => bridgeDispatch ? bridgeDispatch(request, () => testConnectionResponse(request, config)) : testConnectionResponse(request, config),
    discoverSources: (request) => bridgeDispatch ? bridgeDispatch(request, () => discoverSourcesResponse(request, config)) : discoverSourcesResponse(request, config),
    inspectSchema: (request) => bridgeDispatch ? bridgeDispatch(request, () => inspectSchemaResponse(request)) : inspectSchemaResponse(request),
    previewRecords: (request) => bridgeDispatch ? bridgeDispatch(request, () => previewRecordsResponse(request, config)) : previewRecordsResponse(request, config),
    planSync: (request) => bridgeDispatch ? bridgeDispatch(request, () => planSyncResponse(request)) : planSyncResponse(request),
    runSyncStream: (request) => runSyncStreamResult(request, config),
    writeBackRecords: (request) => bridgeDispatch ? bridgeDispatch(request, () => writeBackRecordsResponse(request, Boolean(config.pythonBridgeUrl))) : writeBackRecordsResponse(request, false)
  };
}

type MatlabConnectorRequest =
  | DataConnectionConnectorTestConnectionRequest
  | DataConnectionConnectorDiscoverSourcesRequest
  | DataConnectionConnectorInspectSchemaRequest
  | DataConnectionConnectorPreviewRecordsRequest
  | DataConnectionConnectorPlanSyncRequest
  | DataConnectionConnectorRunSyncRequest
  | DataConnectionConnectorWriteBackRequest;

type MatlabConnectorResponse =
  | DataConnectionConnectorTestConnectionResponse
  | DataConnectionConnectorDiscoverSourcesResponse
  | DataConnectionConnectorInspectSchemaResponse
  | DataConnectionConnectorPreviewRecordsResponse
  | DataConnectionConnectorPlanSyncResponse
  | DataConnectionConnectorRunSyncResponse
  | DataConnectionConnectorWriteBackResponse;

function createPythonBridgeDispatch(endpoint: string, timeoutMs: number) {
  const dispatchUrl = `${endpoint.trim().replace(/\/+$/, "")}/dispatch`;
  return async <T extends MatlabConnectorResponse>(
    request: MatlabConnectorRequest,
    fallback: () => T
  ): Promise<T> => {
    const liveWrite = request.operation === "writeBackRecords" && request.dryRun === false;
    let handedOff = false;
    let status: number | undefined;
    let message: string;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    timeout.unref?.();
    try {
      const url = new URL(dispatchUrl);
      if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("MATLAB Python bridge requires an HTTP or HTTPS URL.");
      const headers = { "content-type": "application/json" };
      const text = JSON.stringify(request);
      const bridgeRequest = new Request(url, {
        method: "POST",
        ...(liveWrite ? { ...singleUseConnectorRequestBody(text, headers), redirect: "error" } : { headers, body: text }),
        signal: controller.signal
      });
      handedOff = liveWrite;
      const response = await fetch(bridgeRequest);
      status = response.status;
      const body = await readBoundedConnectorResponseJson(
        response,
        CONNECTOR_PAGE_RESPONSE_MAX_BYTES,
        "MATLAB Python bridge"
      );
      if (response.ok && isMatlabConnectorResponse(body, request)) return body as T;
      message = `MATLAB Python bridge returned HTTP ${status} without a valid ${request.operation} response.`;
      const diagnostics = (body as Partial<MatlabConnectorResponse> | null)?.diagnostics;
      const bridgeError = Array.isArray(diagnostics)
        ? diagnostics.find((diagnostic) => diagnostic?.severity === "error" && typeof diagnostic.message === "string")
        : undefined;
      if (bridgeError) message += ` ${bridgeError.message}`;
    } catch (error) {
      const detail = error instanceof Error ? error.message : "MATLAB Python bridge request failed.";
      const cause = error instanceof Error && error.cause instanceof Error ? `: ${error.cause.message}` : "";
      message = status === undefined ? `${detail}${cause}` : `MATLAB Python bridge HTTP ${status}: ${detail}${cause}`;
    } finally {
      clearTimeout(timeout);
    }
    const code = status === undefined ? "matlab.python_bridge.request_failed" : "matlab.python_bridge.invalid_response";
    return bridgeFallbackResponse(request, fallback(), code, message, handedOff);
  };
}

function isMatlabConnectorResponse(value: unknown, request: MatlabConnectorRequest): boolean {
  if (!value || typeof value !== "object") return false;
  const response = value as Partial<MatlabConnectorResponse>;
  if (response.kind !== "data_connection_connector_response"
    || response.connectorId !== request.connectorId
    || response.sourceTypeId !== request.sourceTypeId
    || response.operation !== request.operation
    || typeof response.ok !== "boolean"
    || !Array.isArray(response.diagnostics)) return false;
  if (request.operation !== "writeBackRecords" || request.dryRun !== false) return true;

  const result = response as Partial<DataConnectionConnectorWriteBackResponse>;
  return result.action === request.action && result.dryRun === false
    && Array.isArray(result.writes) && result.writes.length === request.records.length
    && result.writes.every((write) => write && write.dryRun === false && typeof write.detail === "string" && Array.isArray(write.blockers)
      && ((write.status === "blocked" && (write.outcomeUncertain === undefined || write.outcomeUncertain === true))
        || (write.status === "completed" && write.blockers.length === 0 && write.outcomeUncertain === undefined)))
    && result.ok === (result.writes.length > 0 && result.writes.every((write) => write.status === "completed"));
}

function bridgeFallbackResponse<T extends MatlabConnectorResponse>(
  request: MatlabConnectorRequest,
  fallback: T,
  code: string,
  message: string,
  handedOff: boolean
): T {
  const response = {
    ...fallback,
    ok: false,
    diagnostics: [
      {
        severity: "warning",
        code,
        message
      },
      ...fallback.diagnostics
    ]
  } as T;
  if (request.operation === "testConnection") {
    const testConnection = response as DataConnectionConnectorTestConnectionResponse;
    testConnection.status = "blocked";
    testConnection.summary = "MATLAB Python bridge is configured but unavailable or returned an invalid response.";
  }
  if (request.operation === "writeBackRecords" && request.dryRun === false) {
    const writeback = response as DataConnectionConnectorWriteBackResponse;
    writeback.writes = writeback.writes.map((write) => ({
      ...write,
      status: "blocked",
      detail: !handedOff && write.status === "blocked" ? write.detail : message,
      blockers: handedOff ? [message] : [...write.blockers, message],
      ...(handedOff ? { outcomeUncertain: true } : {})
    }));
  }
  return response;
}

function testConnectionResponse(
  request: DataConnectionConnectorTestConnectionRequest,
  config: MatlabConnectorServiceConfig
): DataConnectionConnectorTestConnectionResponse {
  const diagnostics = matlabDiagnostics(config);
  return {
    ok: config.assumeRunning,
    kind: "data_connection_connector_response",
    generatedAt: new Date().toISOString(),
    connectorId: request.connectorId,
    sourceTypeId: request.sourceTypeId,
    operation: "testConnection",
    status: config.assumeRunning ? "ready" : "partial",
    summary: config.assumeRunning
      ? `MATLAB connector scaffold is attached to configured local session metadata${config.sessionName ? ` (${config.sessionName})` : ""}.`
      : "MATLAB connector scaffold is running; live MATLAB Engine attachment is not enabled yet.",
    diagnostics
  };
}

function discoverSourcesResponse(
  request: DataConnectionConnectorDiscoverSourcesRequest,
  config: MatlabConnectorServiceConfig
): DataConnectionConnectorDiscoverSourcesResponse {
  const query = request.query?.trim().toLowerCase();
  const limit = Math.max(1, Math.min(Math.floor(request.limit ?? 50), 200));
  const sources = matlabObjectRefs(config)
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
    diagnostics: matlabDiagnostics(config),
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
    diagnostics: schema.length ? [] : [diagnostic("error", "matlab.schema.not_found", `No MATLAB schema scaffold is available for ${request.objectRef}.`, request.objectRef)],
    schema,
    ...(schema.length ? { rowCount: previewRowsForObjectRef(request.objectRef).length } : {})
  };
}

function previewRecordsResponse(
  request: DataConnectionConnectorPreviewRecordsRequest,
  config: MatlabConnectorServiceConfig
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
    diagnostics: [
      ...matlabDiagnostics(config),
      ...(schema.length ? [] : [diagnostic("error", "matlab.preview.not_found", `No MATLAB preview scaffold is available for ${request.objectRef}.`, request.objectRef)])
    ],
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
    {
      syncId: MATLAB_WORKSPACE_SYNC_ID,
      sourceId: MATLAB_SOURCE_ID,
      name: "MATLAB workspace snapshot",
      mode: request.mode ?? "manual" as const,
      target: request.targetFolder ?? "MATLAB workspace variables",
      objectRefs: ["workspace:"],
      blockers: []
    },
    {
      syncId: MATLAB_RESULTS_SYNC_ID,
      sourceId: MATLAB_SOURCE_ID,
      name: "MATLAB result snapshot",
      mode: request.mode ?? "manual" as const,
      target: request.targetFolder ?? "MATLAB result tables",
      objectRefs: ["results:"],
      blockers: []
    }
  ].filter((plan) => !requestedRefs.size || plan.objectRefs.some((objectRef) => requestedRefs.has(objectRef)) || requestedRefs.has(plan.syncId));
  return {
    ok: plans.length > 0,
    kind: "data_connection_connector_response",
    generatedAt: new Date().toISOString(),
    connectorId: request.connectorId,
    sourceTypeId: request.sourceTypeId,
    operation: "planSync",
    diagnostics: plans.length ? [] : [diagnostic("warning", "matlab.sync.no_matching_plan", "No MATLAB sync plan matched the requested object refs.")],
    plans
  };
}

function runSyncStreamResult(
  request: DataConnectionConnectorRunSyncRequest,
  config: MatlabConnectorServiceConfig
): DataConnectionConnectorRunSyncStreamResult {
  const dryRun = request.dryRun ?? true;
  const requestedSyncIds = request.syncIds.length ? request.syncIds : [MATLAB_WORKSPACE_SYNC_ID];
  const selectedSyncIds = requestedSyncIds.filter((syncId) => MATLAB_SYNC_IDS.has(syncId));
  const unknownSyncIds = requestedSyncIds.filter((syncId) => !MATLAB_SYNC_IDS.has(syncId));
  const liveBlocked = !dryRun;
  const artifacts: DataConnectionConnectorRunSyncStreamArtifact[] = [];
  const runs = selectedSyncIds.map((syncId) => {
    const now = new Date().toISOString();
    const artifact = artifactForSync(syncId, now);
    const run = syncRunRecord(syncId, dryRun, config, request, artifact, now);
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
        ...matlabDiagnostics(config),
        ...unknownSyncIds.map((syncId) => diagnostic("warning", "matlab.sync.unknown_sync_id", `Unknown MATLAB sync id was ignored: ${syncId}.`, syncId)),
        ...(liveBlocked ? [diagnostic(
          "warning",
          "matlab.execution.streaming_required",
          "Live MATLAB sync is blocked until the Python bridge implements the backpressured NDJSON artifact stream."
        )] : [])
      ],
      runs
    }
  };
}

function writeBackRecordsResponse(
  request: DataConnectionConnectorWriteBackRequest,
  bridgeConfigured: boolean
): DataConnectionConnectorWriteBackResponse {
  const dryRun = request.dryRun ?? true;
  const writes = request.records.map((record) => matlabWritebackResult(request, record, dryRun, bridgeConfigured));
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

function matlabWritebackResult(
  request: DataConnectionConnectorWriteBackRequest,
  record: DataConnectionConnectorWriteBackRequest["records"][number],
  dryRun: boolean,
  bridgeConfigured: boolean
): DataConnectionConnectorWriteBackResult {
  const variableName = matlabWritebackVariableName(request, record);
  const calculation = typeof record.fields.calculation === "string"
    ? record.fields.calculation.trim()
    : typeof record.fields.compute === "string"
      ? record.fields.compute.trim()
      : "";
  const resultVariableName = matlabWritebackResultVariableName(record, variableName);
  const isComputation = calculation.length > 0;
  const blockers = [
    ...(!variableName ? ["MATLAB workspace writeback requires a valid variableName/name field, recordId, or workspace:<name> objectRef."] : []),
    ...(isComputation && !SUPPORTED_CALCULATIONS.has(calculation) ? [`Unsupported MATLAB calculation: ${calculation}.`] : []),
    ...(isComputation && !resultVariableName ? ["MATLAB calculation writeback requires a valid resultVariableName/resultName field."] : []),
    ...(record.fields.value === undefined ? ["MATLAB workspace writeback requires a value field."] : []),
    ...(!dryRun && !bridgeConfigured ? ["Live MATLAB writeback requires MATLAB_PYTHON_BRIDGE_URL."] : [])
  ];
  const targetName = isComputation ? resultVariableName : variableName;
  const objectRef = targetName ? `workspace:${targetName}` : request.objectRef;
  return {
    ...(targetName ? { recordId: targetName } : {}),
    objectRef,
    ...(record.expectedRevision !== undefined ? { expectedRevision: record.expectedRevision } : {}),
    status: blockers.length ? "blocked" : "completed",
    dryRun,
    detail: blockers.length
      ? blockers[0] ?? "MATLAB writeback is blocked."
      : dryRun
        ? isComputation
          ? `Dry-run MATLAB ${calculation} prepared from workspace:${variableName} into ${objectRef}.`
          : `Dry-run MATLAB ${request.action} prepared for ${objectRef}.`
        : `MATLAB ${request.action} requires the Python bridge live write path.`,
    blockers
  };
}

function syncRunRecord(
  syncId: string,
  dryRun: boolean,
  config: MatlabConnectorServiceConfig,
  request: DataConnectionConnectorRunSyncRequest,
  artifact: DataConnectionSyncArtifact,
  now: string
): DataConnectionSyncRunRecord {
  const workspace = syncId === MATLAB_WORKSPACE_SYNC_ID;
  return {
    runId: `matlab-${workspace ? "workspace" : "results"}-${Date.now()}`,
    ...(request.projectId ? { projectId: request.projectId } : {}),
    ...(request.resourceId ? { resourceId: request.resourceId } : {}),
    ...(request.resourceType ? { resourceType: request.resourceType } : {}),
    syncId,
    syncName: workspace ? "MATLAB workspace snapshot" : "MATLAB result snapshot",
    sourceId: MATLAB_SOURCE_ID,
    sourceName: "MATLAB local session",
    status: dryRun ? "completed" : "blocked",
    mode: "manual",
    target: workspace ? "MATLAB workspace variables" : "MATLAB result tables",
    dryRun,
    rows: dryRun ? artifact.rowCount : 0,
    startedAt: now,
    finishedAt: now,
    detail: dryRun
      ? `MATLAB ${workspace ? "workspace" : "results"} scaffold sync produced a sample artifact.`
      : "Live MATLAB execution requires a governed execution proposal boundary.",
    blockers: dryRun ? [] : ["Governed MATLAB live execution is not implemented in this scaffold."],
    toolNames: workspace ? ["matlab.whos", "matlab.workspace.preview"] : ["matlab.results.preview"],
    artifacts: dryRun ? [artifact] : [],
    ...(config.sessionName ? { sourceInstanceId: `matlab-session:${config.sessionName}` } : {})
  };
}

function artifactForSync(syncId: string, generatedAt: string): DataConnectionSyncArtifact {
  return syncId === MATLAB_WORKSPACE_SYNC_ID
    ? workspaceArtifact(generatedAt)
    : resultsArtifact(generatedAt);
}

async function* artifactRowsForSync(syncId: string) {
  const objectRef = syncId === MATLAB_WORKSPACE_SYNC_ID ? "workspace:" : "results:";
  const fields = schemaForObjectRef(objectRef);
  for (const row of previewRowsForObjectRef(objectRef)) {
    yield { row: fields.map((field) => row[field.sourceField ?? field.name] ?? "") };
  }
}

function matlabObjectRefs(config: MatlabConnectorServiceConfig): DataConnectionConnectorObjectRef[] {
  const workspaceRows = previewRowsForObjectRef("workspace:");
  return [
    {
      objectRef: "workspace:",
      name: "Workspace variables",
      type: "matlab_workspace",
      description: "Variables visible in the attached MATLAB session.",
      childCount: workspaceRows.length,
      metadata: {
        session: config.sessionName ?? "default",
        runtime: config.assumeRunning ? "assumed-running" : "scaffold"
      }
    },
    ...workspaceRows.map((row) => ({
      objectRef: `workspace:${row.name}`,
      name: row.name,
      type: "matlab_workspace_variable",
      description: `Preview MATLAB workspace variable ${row.name}.`,
      childCount: 0,
      metadata: {
        class: row.class,
        size: row.size,
        session: config.sessionName ?? "default",
        runtime: config.assumeRunning ? "assumed-running" : "scaffold"
      }
    })),
    {
      objectRef: "computations:",
      name: "Controlled computations",
      type: "matlab_computations",
      description: "Whitelisted MATLAB calculations that can write bounded workspace results.",
      childCount: previewRowsForObjectRef("computations:").length,
      metadata: {
        governance: "whitelisted",
        liveExecution: "requires explicit bridge enablement"
      }
    },
    {
      objectRef: "scripts:",
      name: "MATLAB scripts",
      type: "matlab_scripts",
      path: config.scriptsRoot ?? "not configured",
      description: "Script and function inventory under the configured MATLAB project path.",
      childCount: 2,
      metadata: {
        root: config.scriptsRoot ?? "unset"
      }
    },
    {
      objectRef: "results:",
      name: "Result tables",
      type: "matlab_results",
      description: "Connector-produced result tables and simulation outputs.",
      childCount: 2,
      metadata: {
        workspaceRoot: config.workspaceRoot ?? "unset"
      }
    }
  ];
}

function schemaForObjectRef(objectRef: string): DataConnectionSchemaField[] {
  if (workspaceVariableName(objectRef)) return VARIABLE_PREVIEW_FIELDS;
  if (objectRef === "workspace:") return WORKSPACE_FIELDS;
  if (objectRef.startsWith("computations:")) return COMPUTATION_FIELDS;
  if (objectRef.startsWith("scripts:")) return SCRIPT_FIELDS;
  if (objectRef.startsWith("results:")) return RESULT_FIELDS;
  return [];
}

function previewRowsForObjectRef(objectRef: string): Array<Record<string, string>> {
  const variableName = workspaceVariableName(objectRef);
  if (variableName) return sampleVariableRows(variableName);
  if (objectRef === "workspace:") {
    return [
      { name: "simInput", class: "Simulink.SimulationInput", size: "1x1", bytes: "1840", scope: "base" },
      { name: "timetableResults", class: "timetable", size: "240x6", bytes: "11840", scope: "base" },
      { name: "controllerGain", class: "double", size: "1x3", bytes: "24", scope: "base" }
    ];
  }
  if (objectRef.startsWith("computations:")) return computationRows();
  if (objectRef.startsWith("scripts:")) {
    return [
      { script: "prepare_simulation.m", kind: "script", path: "scripts/prepare_simulation.m", entrypoint: "true" },
      { script: "postprocess_results.m", kind: "function", path: "scripts/postprocess_results.m", entrypoint: "false" }
    ];
  }
  if (objectRef.startsWith("results:")) {
    return [
      { resultId: "result:sim-run-latest", name: "Latest simulation run", kind: "timeseries", rows: "240", generatedAt: new Date().toISOString() },
      { resultId: "result:summary-table", name: "Summary table", kind: "table", rows: "12", generatedAt: new Date().toISOString() }
    ];
  }
  return [];
}

function computationRows(): Array<Record<string, string>> {
  return [
    {
      calculation: "matrix_svd_summary",
      name: "Matrix SVD summary",
      inputContract: "value: numeric matrix",
      outputContract: "inputSize, rank, trace, determinant, singularValues, eigenValues.real/eigenValues.imag",
      resultObjectRef: "workspace:<resultVariableName>"
    },
    {
      calculation: "linear_system_solve",
      name: "Linear system solve",
      inputContract: "value: { A: numeric matrix, b: numeric vector }",
      outputContract: "inputSize, rank, conditionNumber, solution, residualNorm",
      resultObjectRef: "workspace:<resultVariableName>"
    }
  ];
}

function workspaceVariableName(objectRef: string): string | undefined {
  if (!objectRef.startsWith("workspace:")) return undefined;
  const name = objectRef.slice("workspace:".length).trim();
  return MATLAB_IDENTIFIER_RE.test(name) ? name : undefined;
}

function matlabWritebackVariableName(
  request: DataConnectionConnectorWriteBackRequest,
  record: DataConnectionConnectorWriteBackRequest["records"][number]
): string | undefined {
  const fromFields = [record.fields.variableName, record.fields.name, record.fields.target]
    .map((value) => typeof value === "string" ? value.trim() : "")
    .find((value) => value.length > 0);
  const candidate = record.recordId?.trim()
    || fromFields
    || workspaceVariableName(request.objectRef);
  return candidate && MATLAB_IDENTIFIER_RE.test(candidate) ? candidate : undefined;
}

function matlabWritebackResultVariableName(
  record: DataConnectionConnectorWriteBackRequest["records"][number],
  inputVariableName: string | undefined
): string | undefined {
  const fromFields = [record.fields.resultVariableName, record.fields.resultName]
    .map((value) => typeof value === "string" ? value.trim() : "")
    .find((value) => value.length > 0);
  const candidate = fromFields || (inputVariableName ? `${inputVariableName}Result` : undefined);
  return candidate && MATLAB_IDENTIFIER_RE.test(candidate) ? candidate : undefined;
}

function sampleVariableRows(variableName: string): Array<Record<string, string>> {
  const samples: Record<string, Array<Record<string, string>>> = {
    simInput: [
      { index: "1", value: "Simulink.SimulationInput object", class: "Simulink.SimulationInput", size: "1x1" }
    ],
    timetableResults: [
      { index: "1", value: "time=0.00, output=0.00", class: "timetable", size: "240x6" },
      { index: "2", value: "time=0.05, output=0.12", class: "timetable", size: "240x6" },
      { index: "3", value: "time=0.10, output=0.24", class: "timetable", size: "240x6" }
    ],
    controllerGain: [
      { index: "1", value: "1.25", class: "double", size: "1x3" },
      { index: "2", value: "0.80", class: "double", size: "1x3" },
      { index: "3", value: "0.05", class: "double", size: "1x3" }
    ]
  };
  return samples[variableName] ?? [{
    index: "1",
    value: `Sample preview for ${variableName}`,
    class: "unknown",
    size: "1x1"
  }];
}

function workspaceArtifact(generatedAt: string): DataConnectionSyncArtifact {
  return {
    artifactId: `matlab:${MATLAB_WORKSPACE_SYNC_ID}:workspace:${generatedAt}`,
    kind: "sample_table",
    name: "MATLAB workspace variable sample",
    entityRef: "workspace:",
    fields: WORKSPACE_FIELDS,
    rowCount: previewRowsForObjectRef("workspace:").length,
    truncated: false,
    generatedAt,
    metadata: {
      source: "matlab-scaffold"
    }
  };
}

function resultsArtifact(generatedAt: string): DataConnectionSyncArtifact {
  return {
    artifactId: `matlab:${MATLAB_RESULTS_SYNC_ID}:results:${generatedAt}`,
    kind: "sample_table",
    name: "MATLAB result table sample",
    entityRef: "results:",
    fields: RESULT_FIELDS,
    rowCount: previewRowsForObjectRef("results:").length,
    truncated: false,
    generatedAt,
    metadata: {
      source: "matlab-scaffold"
    }
  };
}

function selectedFields(
  fields: DataConnectionSchemaField[],
  requested: string[] | undefined
): DataConnectionSchemaField[] {
  const names = new Set((requested ?? []).map((field) => field.trim()).filter(Boolean));
  if (!names.size) return fields;
  return fields.filter((field) => names.has(field.name) || (field.sourceField && names.has(field.sourceField)));
}

function matlabDiagnostics(config: MatlabConnectorServiceConfig): DataConnectionConnectorDiagnostic[] {
  return config.assumeRunning
    ? [diagnostic("info", "matlab.runtime.assumed_running", "MATLAB runtime is marked as running by connector configuration.")]
    : config.pythonBridgeUrl
      ? [diagnostic("info", "matlab.python_bridge.configured", "MATLAB Python bridge URL is configured; operations will dispatch through the Python data bridge.")]
    : [diagnostic("warning", "matlab.runtime.scaffold", "MATLAB Engine attachment is not implemented yet; this is a service protocol scaffold.")];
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
