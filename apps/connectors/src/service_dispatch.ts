import type {
  DataConnectionConnectorRequest,
  DataConnectionConnectorResponse,
  DataConnectionConnectorRuntime
} from "./connector_runtime.js";
import type { DataConnectionConnectorRunSyncRequest } from "./connector_runtime.js";
import type { DataConnectionConnectorRunSyncStreamResult } from "./connector_runtime.js";
import {
  validateConnectorRuntimeContract
} from "./connector_runtime.js";

export interface ConnectorServiceRuntime {
  runtime: DataConnectionConnectorRuntime;
  dispatch(request: DataConnectionConnectorRequest): Promise<DataConnectionConnectorResponse>;
  dispatchRunSyncStream?(request: DataConnectionConnectorRunSyncRequest, signal?: AbortSignal): Promise<DataConnectionConnectorRunSyncStreamResult>;
  validate(): ReturnType<typeof validateConnectorRuntimeContract>;
}

export function createConnectorServiceRuntime(
  runtime: DataConnectionConnectorRuntime
): ConnectorServiceRuntime {
  return {
    runtime,
    dispatch: (request) => dispatchConnectorRuntimeRequest(runtime, request),
    ...(runtime.runSyncStream
      ? { dispatchRunSyncStream: async (request: DataConnectionConnectorRunSyncRequest, signal?: AbortSignal) => {
        if (request.connectorId !== runtime.manifest.id || request.sourceTypeId !== runtime.manifest.sourceTypeId) {
          throw new Error("Streaming request does not target this connector runtime.");
        }
        signal?.throwIfAborted();
        return await runtime.runSyncStream!(request, signal);
      } }
      : {}),
    validate: () => validateConnectorRuntimeContract(runtime, {
      allowedPlacements: ["connector_service", "external_runtime"]
    })
  };
}

export async function dispatchConnectorRuntimeRequest(
  runtime: DataConnectionConnectorRuntime,
  request: DataConnectionConnectorRequest
): Promise<DataConnectionConnectorResponse> {
  if (request.connectorId !== runtime.manifest.id || request.sourceTypeId !== runtime.manifest.sourceTypeId) {
    return unsupportedRequestResponse(request, "connector.request.mismatch", "Request does not target this connector runtime.");
  }

  switch (request.operation) {
    case "testConnection":
      return runtime.testConnection
        ? runtime.testConnection(request)
        : unsupportedRequestResponse(request, "connector.operation.unsupported", "Connector runtime does not implement testConnection.");
    case "discoverSources":
      return runtime.discoverSources
        ? runtime.discoverSources(request)
        : unsupportedRequestResponse(request, "connector.operation.unsupported", "Connector runtime does not implement discoverSources.");
    case "inspectSchema":
      return runtime.inspectSchema
        ? runtime.inspectSchema(request)
        : unsupportedRequestResponse(request, "connector.operation.unsupported", "Connector runtime does not implement inspectSchema.");
    case "previewRecords":
      return runtime.previewRecords
        ? runtime.previewRecords(request)
        : unsupportedRequestResponse(request, "connector.operation.unsupported", "Connector runtime does not implement previewRecords.");
    case "planSync":
      return runtime.planSync
        ? runtime.planSync(request)
        : unsupportedRequestResponse(request, "connector.operation.unsupported", "Connector runtime does not implement planSync.");
    case "runSync":
      return unsupportedRequestResponse(
        request,
        "connector.operation.streaming_required",
        "Connector runSync must use the backpressured artifact stream endpoint."
      );
    case "writeBackRecords":
      return runtime.writeBackRecords
        ? runtime.writeBackRecords(request)
        : unsupportedRequestResponse(request, "connector.operation.unsupported", "Connector runtime does not implement writeBackRecords.");
  }
}

function unsupportedRequestResponse(
  request: DataConnectionConnectorRequest,
  code: string,
  message: string
): DataConnectionConnectorResponse {
  const base = {
    ok: false,
    kind: "data_connection_connector_response" as const,
    generatedAt: new Date().toISOString(),
    connectorId: request.connectorId,
    sourceTypeId: request.sourceTypeId,
    diagnostics: [{
      severity: "error" as const,
      code,
      message
    }]
  };

  switch (request.operation) {
    case "testConnection":
      return {
        ...base,
        operation: "testConnection",
        status: "blocked",
        summary: message
      };
    case "discoverSources":
      return {
        ...base,
        operation: "discoverSources",
        sources: []
      };
    case "inspectSchema":
      return {
        ...base,
        operation: "inspectSchema",
        schema: []
      };
    case "previewRecords":
      return {
        ...base,
        operation: "previewRecords",
        fields: [],
        rows: [],
        rowCount: 0,
        masked: true
      };
    case "planSync":
      return {
        ...base,
        operation: "planSync",
        plans: []
      };
    case "runSync":
      return {
        ...base,
        operation: "runSync",
        runs: []
      };
    case "writeBackRecords":
      return {
        ...base,
        operation: "writeBackRecords",
        action: request.action,
        dryRun: request.dryRun ?? true,
        writes: []
      };
  }
}
