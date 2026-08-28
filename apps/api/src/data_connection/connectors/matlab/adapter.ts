import type {
  DataConnectionConnectorManifest,
  DataConnectionConnectorObjectRef,
  DataConnectionSchemaField,
  DataConnectionSourcePreviewResponse,
  DataConnectionSourceSchemaResponse
} from "#shared/data-connection";
import type { DataConnectionConnectorAdapter } from "../adapter.js";
import { createConnectorServiceHttpDispatch } from "../connector_service_transport.js";
import { createConnectorServiceClientAdapter } from "../service_client_adapter.js";
import {
  connectorDiscoverObjectRefsResponse,
  connectorInspectSchemaResponse,
  connectorManifest,
  connectorPlanSyncResponse,
  connectorPreviewRecordsResponse,
  connectorTestConnectionResponse,
  sourceCapabilitiesWithSyncExecution,
  sourceOperationsWithSyncExecution
} from "../connector_adapter_helpers.js";
import { MATLAB_RUNTIME_ONTOLOGY_DATA_SOURCE_ID } from "../runtime_ontology_data_sources.js";
import { matlabDataConnectionConnectorCatalog } from "./matlab_connector_catalog.js";
import {
  MATLAB_CONNECTOR_ID,
  MATLAB_SOURCE_TYPE_ID,
  matlabConnectorConfig
} from "./matlab_connector_config.js";

export function createMatlabConnectorAdapter(): DataConnectionConnectorAdapter {
  const config = matlabConnectorConfig();
  const manifest = matlabConnectorManifest();
  if (config.serviceEndpoint?.trim()) {
    return createConnectorServiceClientAdapter({
      manifest,
      dispatch: createConnectorServiceHttpDispatch({
        endpoint: config.serviceEndpoint,
        expectedManifest: manifest
      }),
      catalog: () => matlabDataConnectionConnectorCatalog(new Date().toISOString(), config)
    });
  }

  return {
    manifest,
    catalog: (generatedAt) => matlabDataConnectionConnectorCatalog(generatedAt, config),
    testConnection: (request) => connectorTestConnectionResponse(
      request,
      "planned",
      "MATLAB connector service is not configured.",
      ["Start the MATLAB connector service and set MATLAB_CONNECTOR_SERVICE_URL."]
    ),
    discoverSources: (request) => connectorDiscoverObjectRefsResponse(request, MATLAB_SCAFFOLD_OBJECT_REFS),
    inspectSchema: (request) => connectorInspectSchemaResponse(request, matlabScaffoldSchema(request.objectRef)),
    previewRecords: (request) => connectorPreviewRecordsResponse(request, matlabScaffoldPreview(request.objectRef, request.fieldNames, request.limit)),
    sync: {
      plan: async (request) => {
        const catalog = matlabDataConnectionConnectorCatalog(new Date().toISOString(), config);
        return connectorPlanSyncResponse(request, catalog.sources, catalog.syncs);
      },
      run: (request) => ({
      ok: false,
      kind: "data_connection_connector_response",
      generatedAt: new Date().toISOString(),
      connectorId: request.connectorId,
      sourceTypeId: request.sourceTypeId,
      operation: "runSync",
      diagnostics: [{
        severity: "warning",
        code: "matlab.service.not_configured",
        message: "MATLAB connector service is not configured; runSync is unavailable."
      }],
        runs: []
      })
    },
    writeback: {
      execute: (request) => ({
      ok: false,
      kind: "data_connection_connector_response",
      generatedAt: new Date().toISOString(),
      connectorId: request.connectorId,
      sourceTypeId: request.sourceTypeId,
      operation: "writeBackRecords",
      diagnostics: [{
        severity: "warning",
        code: "matlab.service.not_configured",
        message: "MATLAB connector service is not configured; writeBackRecords is unavailable."
      }],
      action: request.action,
      dryRun: request.dryRun ?? true,
        writes: request.records.map((record) => ({
        ...(record.recordId ? { recordId: record.recordId } : {}),
        objectRef: request.objectRef,
        status: "blocked",
        dryRun: request.dryRun ?? true,
        detail: "MATLAB connector service is not configured; writeback is unavailable.",
        blockers: ["Start the MATLAB connector service and set MATLAB_CONNECTOR_SERVICE_URL."]
        }))
      })
    }
  };
}

const MATLAB_WORKSPACE_FIELDS: DataConnectionSchemaField[] = [
  { name: "Name", type: "CHAR", origin: "MATLAB workspace", linked: 4, sourceField: "name" },
  { name: "Class", type: "CHAR", origin: "MATLAB workspace", linked: 3, sourceField: "class" },
  { name: "Size", type: "CHAR", origin: "MATLAB workspace", linked: 2, sourceField: "size" },
  { name: "Bytes", type: "DOUBLE", origin: "MATLAB workspace", linked: 2, sourceField: "bytes" },
  { name: "Scope", type: "CHAR", origin: "MATLAB workspace", linked: 1, sourceField: "scope" }
];

const MATLAB_SCRIPT_FIELDS: DataConnectionSchemaField[] = [
  { name: "Script", type: "CHAR", origin: "MATLAB script inventory", linked: 4, sourceField: "script" },
  { name: "Kind", type: "CHAR", origin: "MATLAB script inventory", linked: 2, sourceField: "kind" },
  { name: "Path", type: "CHAR", origin: "MATLAB script inventory", linked: 2, sourceField: "path" },
  { name: "Entrypoint", type: "BOOLEAN", origin: "MATLAB script inventory", linked: 1, sourceField: "entrypoint" }
];

const MATLAB_RESULT_FIELDS: DataConnectionSchemaField[] = [
  { name: "Result ID", type: "CHAR", origin: "MATLAB results", linked: 4, sourceField: "resultId" },
  { name: "Name", type: "CHAR", origin: "MATLAB results", linked: 3, sourceField: "name" },
  { name: "Kind", type: "CHAR", origin: "MATLAB results", linked: 2, sourceField: "kind" },
  { name: "Rows", type: "DOUBLE", origin: "MATLAB results", linked: 2, sourceField: "rows" },
  { name: "Generated At", type: "DATETIME", origin: "MATLAB results", linked: 1, sourceField: "generatedAt" }
];

const MATLAB_COMPUTATION_FIELDS: DataConnectionSchemaField[] = [
  { name: "Calculation", type: "CHAR", origin: "MATLAB controlled computations", linked: 4, sourceField: "calculation" },
  { name: "Name", type: "CHAR", origin: "MATLAB controlled computations", linked: 3, sourceField: "name" },
  { name: "Input Contract", type: "CHAR", origin: "MATLAB controlled computations", linked: 3, sourceField: "inputContract" },
  { name: "Output Contract", type: "CHAR", origin: "MATLAB controlled computations", linked: 2, sourceField: "outputContract" },
  { name: "Result Object Ref", type: "CHAR", origin: "MATLAB controlled computations", linked: 1, sourceField: "resultObjectRef" }
];

const MATLAB_COMPUTATION_ROWS = [
  [
    "matrix_svd_summary",
    "Matrix SVD summary",
    "value: numeric matrix",
    "inputSize, rank, trace, determinant, singularValues, eigenValues.real/eigenValues.imag",
    "workspace:<resultVariableName>"
  ],
  [
    "linear_system_solve",
    "Linear system solve",
    "value: { A: numeric matrix, b: numeric vector }",
    "inputSize, rank, conditionNumber, solution, residualNorm",
    "workspace:<resultVariableName>"
  ]
];

const MATLAB_SCAFFOLD_OBJECT_REFS: DataConnectionConnectorObjectRef[] = [
  {
    objectRef: "workspace:",
    name: "MATLAB workspace",
    type: "workspace",
    description: "Variables visible in the attached MATLAB session once the connector service is configured.",
    metadata: { runtime: "connector_service" }
  },
  {
    objectRef: "computations:",
    name: "Controlled computations",
    type: "controlled_computation",
    description: "Whitelisted MATLAB calculations available through governed writeback records.",
    childCount: MATLAB_COMPUTATION_ROWS.length,
    metadata: { liveExecution: "requires MATLAB_BRIDGE_ENABLE_LIVE_EXECUTION=true" }
  },
  {
    objectRef: "scripts:",
    name: "MATLAB scripts",
    type: "script_inventory",
    description: "Script and function inventory under the configured MATLAB project path.",
    metadata: { runtime: "connector_service" }
  },
  {
    objectRef: "results:",
    name: "MATLAB result artifacts",
    type: "result_artifacts",
    description: "Exported MATLAB result tables and controlled-computation artifacts.",
    metadata: { runtime: "connector_service" }
  }
];

function matlabScaffoldSchema(objectRef: string): DataConnectionSourceSchemaResponse | null {
  const fields = matlabScaffoldFields(objectRef);
  if (!fields) return null;
  const generatedAt = new Date().toISOString();
  return {
    ok: true,
    kind: "data_connection_source_schema",
    generatedAt,
    sourceId: "source-matlab-engine",
    sourceName: "MATLAB Engine",
    sampledAt: generatedAt,
    fields,
    rowCount: objectRef.startsWith("computations:") ? MATLAB_COMPUTATION_ROWS.length : 0,
    provenance: {
      provider: "connector_snapshot",
      actionable: false,
      actionability: "non_actionable_registry_projection",
      syncIds: [],
      ontologyDataSources: [MATLAB_RUNTIME_ONTOLOGY_DATA_SOURCE_ID],
      diagnostics: ["MATLAB connector service is not configured; this scaffold schema exposes static connector metadata only."]
    }
  };
}

function matlabScaffoldPreview(
  objectRef: string,
  fieldNames: string[] = [],
  limit = 7
): DataConnectionSourcePreviewResponse | null {
  const fields = matlabScaffoldFields(objectRef);
  if (!fields) return null;
  const generatedAt = new Date().toISOString();
  const selectedFieldIndexes = fieldNames.length
    ? fieldNames
        .map((name) => fields.findIndex((field) => field.name === name))
        .filter((index) => index >= 0)
    : fields.map((_, index) => index);
  const selectedFields = selectedFieldIndexes.map((index) => fields[index]).filter((field): field is DataConnectionSchemaField => Boolean(field));
  const sourceRows = objectRef.startsWith("computations:") ? MATLAB_COMPUTATION_ROWS : [];
  const rowLimit = Math.max(1, Math.min(Number.isFinite(limit) ? Math.floor(limit) : 7, 200));
  const rows = sourceRows
    .slice(0, rowLimit)
    .map((row) => selectedFieldIndexes.map((index) => row[index] ?? ""));
  return {
    ok: true,
    kind: "data_connection_source_preview",
    generatedAt,
    sourceId: "source-matlab-engine",
    sourceName: "MATLAB Engine",
    sampledAt: generatedAt,
    fields: selectedFields,
    rows,
    rowCount: sourceRows.length,
    masked: true,
    provenance: {
      provider: "connector_preview",
      actionable: false,
      actionability: "non_actionable_registry_projection",
      syncIds: [],
      ontologyDataSources: [MATLAB_RUNTIME_ONTOLOGY_DATA_SOURCE_ID],
      diagnostics: ["MATLAB connector service is not configured; this scaffold preview exposes static connector metadata only."]
    }
  };
}

function matlabScaffoldFields(objectRef: string): DataConnectionSchemaField[] | null {
  if (objectRef.startsWith("workspace:")) return MATLAB_WORKSPACE_FIELDS;
  if (objectRef.startsWith("computations:")) return MATLAB_COMPUTATION_FIELDS;
  if (objectRef.startsWith("scripts:")) return MATLAB_SCRIPT_FIELDS;
  if (objectRef.startsWith("results:")) return MATLAB_RESULT_FIELDS;
  return null;
}

export function matlabConnectorManifest(): DataConnectionConnectorManifest {
  return connectorManifest({
    id: MATLAB_CONNECTOR_ID,
    sourceTypeId: MATLAB_SOURCE_TYPE_ID,
    name: "MATLAB Engine",
    vendor: "MathWorks",
    family: "Scientific computing",
    protocol: "MATLAB Engine / local service",
    status: "experimental",
    authMode: "local_runtime",
    tags: ["matlab", "simulation", "scientific-computing", "engineering"],
    networkPolicy: "Runtime must execute on an approved workstation or LAN service with access to a licensed MATLAB session.",
    writebackPolicy: "Dry-run MATLAB workspace writeback is available through the connector service. Live writes and controlled computations require the Python bridge and explicit bridge live-execution enablement.",
    operations: [...sourceOperationsWithSyncExecution(), "writeBackRecords"],
    capabilities: [...sourceCapabilitiesWithSyncExecution(), "governed_writeback", "controlled_computation"],
    runtime: {
      placement: "connector_service",
      adapterId: MATLAB_CONNECTOR_ID,
      serviceName: "matlab-connector-service",
      worker: { type: "agent_worker", isolation: "service_process" },
      network: { egress: ["direct_egress"], defaultEgress: "direct_egress" },
      notes: [
        "API stays thin: it registers and dispatches generic connector operations only.",
        "MATLAB Engine, desktop session attachment, script execution, and variable materialization belong inside the connector service.",
        "Set MATLAB_CONNECTOR_SERVICE_URL or PLATFORM_MATLAB_CONNECTOR_SERVICE_URL to route live operations."
      ]
    }
  });
}
