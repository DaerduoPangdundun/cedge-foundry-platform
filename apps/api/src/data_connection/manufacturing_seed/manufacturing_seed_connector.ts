import type { DataConnectionConnectorAdapter } from "../connectors/adapter.js";
import type {
  DataConnectionConnectorDiscoverSourcesRequest,
  DataConnectionConnectorDiscoverSourcesResponse,
  DataConnectionConnectorManifest,
  DataConnectionConnectorPreviewRecordsRequest,
  DataConnectionConnectorPreviewRecordsResponse,
  DataConnectionConnectorInspectSchemaRequest,
  DataConnectionConnectorInspectSchemaResponse,
  DataConnectionConnectorTestConnectionRequest,
  DataConnectionConnectorTestConnectionResponse,
  DataConnectionSourcePreviewRequest
} from "#shared/data-connection";
import { discoveredSourceObjectRef } from "../connectors/discovery.js";
import {
  MANUFACTURING_SEED_AGENT_ID,
  manufacturingSeedOntologyDataSources,
  manufacturingSeedSourceType,
  manufacturingSourceDefinitions,
  type ManufacturingSeedConnectorOptions
} from "./manufacturing_seed_definitions.js";
import { manufacturingSeedDataConnectionConnectorCatalog } from "./manufacturing_seed_catalog.js";
import {
  manufacturingSeedFileExists,
  manufacturingSeedRoot,
  readManufacturingSeedSourceRows
} from "./manufacturing_seed_store.js";
import {
  manufacturingSeedSourcePreviewSnapshot,
  manufacturingSeedSourceSchemaSnapshot
} from "./manufacturing_seed_snapshots.js";

export { manufacturingSeedOntologyDataSources } from "./manufacturing_seed_definitions.js";

export function createManufacturingSeedDataConnectionConnectorAdapter(
  options: ManufacturingSeedConnectorOptions
): DataConnectionConnectorAdapter {
  const root = manufacturingSeedRoot(options.appRoot);
  const definitions = manufacturingSourceDefinitions();
  return {
    manifest: manufacturingSeedConnectorManifest(),
    catalog: (generatedAt) => manufacturingSeedDataConnectionConnectorCatalog(root, definitions, generatedAt),
    discoverSources: (request) => connectorDiscoverSourcesResponse(
      request,
      manufacturingSeedDataConnectionConnectorCatalog(root, definitions, new Date().toISOString()).sources
    ),
    testConnection: (request) => {
      const generated = definitions.some((definition) => manufacturingSeedFileExists(root, definition));
      return manufacturingSeedTestConnectionResponse(
        request,
        generated,
        generated
          ? "Manufacturing sample dataset is available locally."
          : "Manufacturing sample dataset is missing."
      );
    },
    sourceSchema: (sourceId) => {
      const definition = definitions.find((item) => item.sourceId === sourceId);
      return definition ? manufacturingSeedSourceSchemaSnapshot(readManufacturingSeedSourceRows(root, definition)) : null;
    },
    sourcePreview: (sourceId, request = {}) => {
      const definition = definitions.find((item) => item.sourceId === sourceId);
      return definition ? manufacturingSeedSourcePreviewSnapshot(readManufacturingSeedSourceRows(root, definition), request) : null;
    },
    inspectSchema: (request) => {
      const definition = definitions.find((item) => item.sourceId === request.objectRef);
      return manufacturingSeedInspectSchemaResponse(
        request,
        definition ? manufacturingSeedSourceSchemaSnapshot(readManufacturingSeedSourceRows(root, definition)) : null
      );
    },
    previewRecords: (request) => {
      const definition = definitions.find((item) => item.sourceId === request.objectRef);
      return manufacturingSeedPreviewRecordsResponse(
        request,
        definition ? manufacturingSeedSourcePreviewSnapshot(readManufacturingSeedSourceRows(root, definition), previewRequest(request)) : null
      );
    }
  };
}

function manufacturingSeedConnectorManifest(): DataConnectionConnectorManifest {
  const sourceType = manufacturingSeedSourceType();
  return {
    id: "platform.manufacturing-seed",
    sourceTypeId: sourceType.id,
    name: "Manufacturing seed data",
    vendor: "Foundry Platform",
    family: sourceType.family,
    protocol: sourceType.protocol ?? "local-file",
    version: "0.1.0",
    status: sourceType.status,
    capabilities: ["test_connection", "discover_sources", "inspect_schema", "preview_records"],
    operations: ["testConnection", "discoverSources", "inspectSchema", "previewRecords"],
    auth: {
      mode: "none",
      secretRefRequired: false,
      fields: []
    },
    runtime: {
      placement: "api_adapter",
      adapterId: "platform.manufacturing-seed",
      notes: [`Reads curated sample files through ${MANUFACTURING_SEED_AGENT_ID}.`]
    },
    tags: ["manufacturing", "sample-data", "local-file"],
    governance: {
      dataClassification: ["synthetic-manufacturing"],
      networkPolicy: "No external network access; local curated sample dataset only.",
      writebackPolicy: "Read-only synthetic seed. Downstream actions must use governed proposals.",
      auditEvents: ["connector.testConnection", "connector.discoverSources", "connector.inspectSchema", "connector.previewRecords"]
    }
  };
}

function connectorDiscoverSourcesResponse(
  request: DataConnectionConnectorDiscoverSourcesRequest,
  sources: ReturnType<typeof manufacturingSeedDataConnectionConnectorCatalog>["sources"]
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
      .map(discoveredSourceObjectRef)
      .filter((source) => !query || [
        source.objectRef,
        source.name,
        source.type,
        source.description,
        ...Object.values(source.metadata ?? {})
      ].some((value) => value?.toLowerCase().includes(query)))
      .slice(0, limit)
  };
}

function manufacturingSeedTestConnectionResponse(
  request: DataConnectionConnectorTestConnectionRequest,
  generated: boolean,
  summary: string
): DataConnectionConnectorTestConnectionResponse {
  return {
    ok: generated,
    kind: "data_connection_connector_response",
    generatedAt: new Date().toISOString(),
    connectorId: request.connectorId,
    sourceTypeId: request.sourceTypeId,
    operation: "testConnection",
    status: generated ? "ready" : "partial",
    summary,
    diagnostics: [{
      severity: generated ? "info" : "warning",
      code: "connector.test_connection",
      message: generated
        ? "Synthetic sample data only; do not treat as customer production evidence."
        : "Regenerate the manufacturing sample dataset before using previews."
    }]
  };
}

function previewRequest(request: DataConnectionConnectorPreviewRecordsRequest): DataConnectionSourcePreviewRequest {
  return {
    ...(request.fieldNames ? { fieldNames: request.fieldNames } : {}),
    ...(typeof request.limit === "number" ? { limit: request.limit } : {})
  };
}

function manufacturingSeedInspectSchemaResponse(
  request: DataConnectionConnectorInspectSchemaRequest,
  snapshot: ReturnType<typeof manufacturingSeedSourceSchemaSnapshot> | null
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
      message: `No manufacturing seed schema is available for ${request.objectRef}.`,
      target: request.objectRef
    }],
    schema: snapshot?.fields ?? [],
    ...(typeof snapshot?.rowCount === "number" ? { rowCount: snapshot.rowCount } : {})
  };
}

function manufacturingSeedPreviewRecordsResponse(
  request: DataConnectionConnectorPreviewRecordsRequest,
  preview: ReturnType<typeof manufacturingSeedSourcePreviewSnapshot> | null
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
      message: `No manufacturing seed preview is available for ${request.objectRef}.`,
      target: request.objectRef
    }],
    fields: preview?.fields ?? [],
    rows: preview?.rows ?? [],
    rowCount: preview?.rowCount ?? 0,
    masked: preview?.masked ?? true
  };
}
