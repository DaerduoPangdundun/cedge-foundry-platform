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
import { CREO_RUNTIME_ONTOLOGY_DATA_SOURCE_ID } from "../runtime_ontology_data_sources.js";
import { creoDataConnectionConnectorCatalog } from "./creo_connector_catalog.js";
import {
  CREO_CONNECTOR_ID,
  CREO_SOURCE_ID,
  CREO_SOURCE_TYPE_ID,
  creoConnectorConfig
} from "./creo_connector_config.js";

export function createCreoConnectorAdapter(): DataConnectionConnectorAdapter {
  const config = creoConnectorConfig();
  const manifest = creoConnectorManifest();
  if (config.serviceEndpoint?.trim()) {
    return createConnectorServiceClientAdapter({
      manifest,
      dispatch: createConnectorServiceHttpDispatch({
        endpoint: config.serviceEndpoint,
        expectedManifest: manifest
      }),
      catalog: () => creoDataConnectionConnectorCatalog(new Date().toISOString(), config)
    });
  }

  return {
    manifest,
    catalog: (generatedAt) => creoDataConnectionConnectorCatalog(generatedAt, config),
    testConnection: (request) => connectorTestConnectionResponse(
      request,
      "planned",
      "Creo connector service is not configured.",
      ["Start the Creo connector service and set CREO_CONNECTOR_SERVICE_URL."]
    ),
    discoverSources: (request) => connectorDiscoverObjectRefsResponse(request, CREO_SCAFFOLD_OBJECT_REFS),
    inspectSchema: (request) => connectorInspectSchemaResponse(request, creoScaffoldSchema(request.objectRef)),
    previewRecords: (request) => connectorPreviewRecordsResponse(request, creoScaffoldPreview(request.objectRef, request.fieldNames, request.limit)),
    sync: {
      plan: async (request) => {
        const catalog = creoDataConnectionConnectorCatalog(new Date().toISOString(), config);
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
          code: "creo.service.not_configured",
          message: "Creo connector service is not configured; runSync is unavailable."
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
          code: "creo.service.not_configured",
          message: "Creo connector service is not configured; writeBackRecords is unavailable."
        }],
        action: request.action,
        dryRun: request.dryRun ?? true,
        writes: request.records.map((record) => ({
          ...(record.recordId ? { recordId: record.recordId } : {}),
          objectRef: request.objectRef,
          status: "blocked",
          dryRun: request.dryRun ?? true,
          detail: "Creo connector service is not configured; writeback is unavailable.",
          blockers: ["Start the Creo connector service and set CREO_CONNECTOR_SERVICE_URL."]
        }))
      })
    }
  };
}

const CREO_MODEL_FIELDS: DataConnectionSchemaField[] = [
  { name: "Model Name", type: "CHAR", origin: "Creo active model", linked: 4, sourceField: "modelName" },
  { name: "Model Type", type: "CHAR", origin: "Creo active model", linked: 3, sourceField: "modelType" },
  { name: "File Path", type: "CHAR", origin: "Creo active model", linked: 2, sourceField: "filePath" },
  { name: "Revision", type: "CHAR", origin: "Creo active model", linked: 2, sourceField: "revision" },
  { name: "Modified", type: "BOOLEAN", origin: "Creo active model", linked: 1, sourceField: "modified" }
];

const CREO_PARAMETER_FIELDS: DataConnectionSchemaField[] = [
  { name: "Name", type: "CHAR", origin: "Creo parameters", linked: 4, sourceField: "name" },
  { name: "Value", type: "CHAR", origin: "Creo parameters", linked: 4, sourceField: "value" },
  { name: "Type", type: "CHAR", origin: "Creo parameters", linked: 3, sourceField: "type" },
  { name: "Owner", type: "CHAR", origin: "Creo parameters", linked: 2, sourceField: "owner" },
  { name: "Writable", type: "BOOLEAN", origin: "Creo parameters", linked: 1, sourceField: "writable" }
];

const CREO_BOM_FIELDS: DataConnectionSchemaField[] = [
  { name: "Item", type: "CHAR", origin: "Creo BOM", linked: 4, sourceField: "item" },
  { name: "Component", type: "CHAR", origin: "Creo BOM", linked: 4, sourceField: "component" },
  { name: "Quantity", type: "DOUBLE", origin: "Creo BOM", linked: 3, sourceField: "quantity" },
  { name: "Material", type: "CHAR", origin: "Creo BOM", linked: 2, sourceField: "material" },
  { name: "Path", type: "CHAR", origin: "Creo BOM", linked: 1, sourceField: "path" }
];

const CREO_FEATURE_FIELDS: DataConnectionSchemaField[] = [
  { name: "Feature ID", type: "CHAR", origin: "Creo feature tree", linked: 4, sourceField: "featureId" },
  { name: "Name", type: "CHAR", origin: "Creo feature tree", linked: 4, sourceField: "name" },
  { name: "Type", type: "CHAR", origin: "Creo feature tree", linked: 3, sourceField: "type" },
  { name: "Suppressed", type: "BOOLEAN", origin: "Creo feature tree", linked: 2, sourceField: "suppressed" },
  { name: "Path", type: "CHAR", origin: "Creo feature tree", linked: 1, sourceField: "path" }
];

const CREO_MASS_FIELDS: DataConnectionSchemaField[] = [
  { name: "Property", type: "CHAR", origin: "Creo mass properties", linked: 4, sourceField: "property" },
  { name: "Value", type: "DOUBLE", origin: "Creo mass properties", linked: 4, sourceField: "value" },
  { name: "Unit", type: "CHAR", origin: "Creo mass properties", linked: 3, sourceField: "unit" },
  { name: "Source", type: "CHAR", origin: "Creo mass properties", linked: 2, sourceField: "source" }
];

const CREO_RESULTS_FIELDS: DataConnectionSchemaField[] = [
  { name: "Result ID", type: "CHAR", origin: "Creo derived results", linked: 4, sourceField: "resultId" },
  { name: "Name", type: "CHAR", origin: "Creo derived results", linked: 3, sourceField: "name" },
  { name: "Kind", type: "CHAR", origin: "Creo derived results", linked: 2, sourceField: "kind" },
  { name: "Rows", type: "DOUBLE", origin: "Creo derived results", linked: 2, sourceField: "rows" },
  { name: "Generated At", type: "DATETIME", origin: "Creo derived results", linked: 1, sourceField: "generatedAt" }
];

const CREO_SCAFFOLD_OBJECT_REFS: DataConnectionConnectorObjectRef[] = [
  {
    objectRef: "session:active",
    name: "Active Creo session",
    type: "creo_session",
    description: "Currently attached Creo 9.0 session once the connector service and native bridge are configured.",
    metadata: { runtime: "connector_service", bridge: "c++" }
  },
  {
    objectRef: "model:active",
    name: "Active model",
    type: "creo_model",
    description: "Active part, assembly, or drawing model in the attached Creo session.",
    metadata: { runtime: "connector_service" }
  },
  {
    objectRef: "parameters:active",
    name: "Model parameters",
    type: "creo_parameters",
    description: "Governed read/write parameter surface for the active model.",
    metadata: { writeback: "dry-run until native bridge writeback is enabled" }
  },
  {
    objectRef: "features:active",
    name: "Feature tree",
    type: "creo_features",
    description: "Active model feature outline and suppressed-state metadata.",
    metadata: { runtime: "connector_service" }
  },
  {
    objectRef: "bom:active",
    name: "Assembly BOM",
    type: "creo_bom",
    description: "Active assembly bill of materials and component paths.",
    metadata: { runtime: "connector_service" }
  },
  {
    objectRef: "mass-properties:active",
    name: "Mass properties",
    type: "creo_mass_properties",
    description: "Active model mass, volume, surface area, density, and center-of-gravity values.",
    metadata: { runtime: "connector_service" }
  },
  {
    objectRef: "exports:",
    name: "Governed exports",
    type: "creo_exports",
    description: "STEP, IGES, and STL export requests through the C++ native bridge.",
    metadata: { writeback: "dry-run until native bridge writeback is enabled" }
  },
  {
    objectRef: "results:",
    name: "Derived results",
    type: "creo_results",
    description: "Regeneration, export, mass-property, and external calculation result artifacts.",
    metadata: { runtime: "connector_service" }
  }
];

function creoScaffoldSchema(objectRef: string): DataConnectionSourceSchemaResponse | null {
  const fields = creoScaffoldFields(objectRef);
  if (!fields) return null;
  const generatedAt = new Date().toISOString();
  return {
    ok: true,
    kind: "data_connection_source_schema",
    generatedAt,
    sourceId: CREO_SOURCE_ID,
    sourceName: "Creo local session",
    sampledAt: generatedAt,
    fields,
    rowCount: creoScaffoldRows(objectRef).length,
    provenance: {
      provider: "connector_snapshot",
      actionable: false,
      actionability: "non_actionable_registry_projection",
      syncIds: [],
      ontologyDataSources: [CREO_RUNTIME_ONTOLOGY_DATA_SOURCE_ID],
      diagnostics: ["Creo connector service is not configured; this scaffold schema exposes static connector metadata only."]
    }
  };
}

function creoScaffoldPreview(
  objectRef: string,
  fieldNames: string[] = [],
  limit = 7
): DataConnectionSourcePreviewResponse | null {
  const fields = creoScaffoldFields(objectRef);
  if (!fields) return null;
  const indexes = fieldNames.length
    ? fieldNames.map((name) => fields.findIndex((field) => field.name === name)).filter((index) => index >= 0)
    : fields.map((_, index) => index);
  const selectedFields = indexes.map((index) => fields[index]).filter((field): field is DataConnectionSchemaField => Boolean(field));
  const sourceRows = creoScaffoldRows(objectRef);
  const rowLimit = Math.max(1, Math.min(Number.isFinite(limit) ? Math.floor(limit) : 7, 200));
  const generatedAt = new Date().toISOString();
  return {
    ok: true,
    kind: "data_connection_source_preview",
    generatedAt,
    sourceId: CREO_SOURCE_ID,
    sourceName: "Creo local session",
    sampledAt: generatedAt,
    fields: selectedFields,
    rows: sourceRows.slice(0, rowLimit).map((row) => indexes.map((index) => row[index] ?? "")),
    rowCount: sourceRows.length,
    masked: true,
    provenance: {
      provider: "connector_preview",
      actionable: false,
      actionability: "non_actionable_registry_projection",
      syncIds: [],
      ontologyDataSources: [CREO_RUNTIME_ONTOLOGY_DATA_SOURCE_ID],
      diagnostics: ["Creo connector service is not configured; this scaffold preview exposes static connector metadata only."]
    }
  };
}

function creoScaffoldFields(objectRef: string): DataConnectionSchemaField[] | null {
  if (objectRef.startsWith("model:") || objectRef.startsWith("session:")) return CREO_MODEL_FIELDS;
  if (objectRef.startsWith("parameters:")) return CREO_PARAMETER_FIELDS;
  if (objectRef.startsWith("features:")) return CREO_FEATURE_FIELDS;
  if (objectRef.startsWith("bom:")) return CREO_BOM_FIELDS;
  if (objectRef.startsWith("mass-properties:")) return CREO_MASS_FIELDS;
  if (objectRef.startsWith("exports:") || objectRef.startsWith("results:")) return CREO_RESULTS_FIELDS;
  return null;
}

function creoScaffoldRows(objectRef: string): string[][] {
  if (objectRef.startsWith("model:") || objectRef.startsWith("session:")) {
    return [["ACTIVE_MODEL", "assembly", "creo-session://active", "working", "false"]];
  }
  if (objectRef.startsWith("parameters:")) {
    return [
      ["MATERIAL", "AL6061", "string", "model", "true"],
      ["DESIGN_MASS_KG", "12.45", "double", "derived", "false"]
    ];
  }
  if (objectRef.startsWith("features:")) {
    return [
      ["1", "RIGHT", "datum_plane", "false", "/ACTIVE_MODEL/RIGHT"],
      ["3", "TOP", "datum_plane", "false", "/ACTIVE_MODEL/TOP"],
      ["5", "FRONT", "datum_plane", "false", "/ACTIVE_MODEL/FRONT"]
    ];
  }
  if (objectRef.startsWith("bom:")) {
    return [
      ["1", "BASE_PLATE.PRT", "1", "AL6061", "/ACTIVE_ASM/BASE_PLATE.PRT"],
      ["2", "BRACKET.PRT", "4", "AL6061", "/ACTIVE_ASM/BRACKET.PRT"]
    ];
  }
  if (objectRef.startsWith("mass-properties:")) {
    return [
      ["mass", "12.45", "kg", "creo-toolkit"],
      ["volume", "4611.11", "mm^3", "creo-toolkit"],
      ["surface_area", "2844.18", "mm^2", "creo-toolkit"]
    ];
  }
  if (objectRef.startsWith("exports:")) {
    return [
      ["result:export-step", "STEP export", "export_format", "1", new Date().toISOString()],
      ["result:export-iges", "IGES export", "export_format", "1", new Date().toISOString()],
      ["result:export-stl", "STL export", "export_format", "1", new Date().toISOString()]
    ];
  }
  if (objectRef.startsWith("results:")) {
    return [
      ["result:mass-properties", "Mass properties", "profile_summary", "1", new Date().toISOString()],
      ["result:regenerate", "Regeneration report", "compute_result", "1", new Date().toISOString()]
    ];
  }
  return [];
}

export function creoConnectorManifest(): DataConnectionConnectorManifest {
  return connectorManifest({
    id: CREO_CONNECTOR_ID,
    sourceTypeId: CREO_SOURCE_TYPE_ID,
    name: "PTC Creo Parametric",
    vendor: "PTC",
    family: "CAD / PLM",
    protocol: "Creo TOOLKIT / C++ native bridge",
    status: "experimental",
    authMode: "local_runtime",
    tags: ["creo", "ptc", "cad", "plm", "engineering"],
    networkPolicy: "Runtime must execute on an approved Windows engineering workstation or LAN service with access to a licensed Creo 9.0 session.",
    writebackPolicy: "Dry-run model writeback is available through the connector service. Live parameter updates, regeneration, and export require the C++ bridge plus explicit writeback enablement.",
    operations: [...sourceOperationsWithSyncExecution(), "writeBackRecords"],
    capabilities: [...sourceCapabilitiesWithSyncExecution(), "governed_writeback", "native_cad_bridge", "artifact_export"],
    runtime: {
      placement: "connector_service",
      adapterId: CREO_CONNECTOR_ID,
      serviceName: "creo-connector-service",
      worker: { type: "agent_worker", isolation: "service_process" },
      network: { egress: ["direct_egress"], defaultEgress: "direct_egress" },
      notes: [
        "API stays thin: it registers and dispatches generic connector operations only.",
        "Creo session attachment, PTC TOOLKIT calls, regeneration, exports, and model writes belong inside the C++ native bridge.",
        "Set CREO_CONNECTOR_SERVICE_URL or PLATFORM_CREO_CONNECTOR_SERVICE_URL to route live operations."
      ]
    }
  });
}
