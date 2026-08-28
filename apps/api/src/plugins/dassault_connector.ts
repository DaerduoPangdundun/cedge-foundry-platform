import type {
  DataConnectionConnectorManifest,
  DataConnectionConnectorRequest,
  DataConnectionConnectorResponse
} from "#shared/data-connection";
import type { PlatformPluginDescriptor } from "../core/plugins/platform_plugins.js";
import { createConnectorServiceHttpDispatch } from "../data_connection/connectors/connector_service_transport.js";
import { createConnectorServiceClientAdapter } from "../data_connection/connectors/service_client_adapter.js";

export const dassaultConnectorPlugin: PlatformPluginDescriptor = {
  id: "dassault-connector",
  title: {
    default: "Dassault connector",
    translations: {
      "zh-CN": "达索连接",
      "ja-JP": "Dassault 接続"
    }
  },
  description: {
    default: "Registers the service-hosted Dassault 3DEXPERIENCE Data Connection connector.",
    translations: {
      "zh-CN": "注册由独立服务承载的达索 3DEXPERIENCE 数据连接。",
      "ja-JP": "別サービスで稼働する Dassault 3DEXPERIENCE 外部情報接続を登録します。"
    }
  },
  sourceSystem: {
    id: "dassault-3dexperience",
    name: {
      default: "Dassault 3DEXPERIENCE",
      translations: {
        "zh-CN": "达索 3DEXPERIENCE",
        "ja-JP": "Dassault 3DEXPERIENCE"
      }
    }
  },
  dataConnectionConnectorAdapters: () => [
    createConnectorServiceClientAdapter({
      manifest: dassaultConnectorManifest(),
      dispatch: configuredDassaultConnectorServiceDispatch()
    })
  ]
};

export default dassaultConnectorPlugin;

function dassaultConnectorManifest(): DataConnectionConnectorManifest {
  return {
    id: "dassault.3dexperience",
    sourceTypeId: "dassault-3dexperience",
    name: "Dassault 3DEXPERIENCE",
    vendor: "Dassault Systemes",
    family: "PLM and manufacturing",
    protocol: "REST/native",
    version: "0.1.0",
    status: "planned",
    capabilities: ["test_connection", "discover_sources"],
    operations: ["testConnection", "discoverSources"],
    auth: {
      mode: "platform_secret",
      secretRefRequired: true,
      fields: [{
        name: "tenantUrl",
        label: "Tenant URL",
        secret: false,
        required: true,
        description: "3DEXPERIENCE tenant or service endpoint."
      }]
    },
    runtime: {
      placement: "connector_service",
      adapterId: "dassault.3dexperience",
      serviceName: "dassault-connector-service",
      notes: [
        "API registers this as a service-hosted connector.",
        "Native clients and licensed dependencies must stay behind the connector service boundary."
      ]
    },
    tags: ["plm", "cad", "manufacturing"],
    governance: {
      dataClassification: ["engineering", "plm"],
      networkPolicy: "Runtime must execute inside an approved network zone with vendor license access.",
      writebackPolicy: "Read-only until governed writeback proposals are separately approved.",
      auditEvents: ["connector.testConnection", "connector.discoverSources"]
    }
  };
}

function configuredDassaultConnectorServiceDispatch() {
  const endpoint = process.env.DASSAULT_CONNECTOR_SERVICE_URL
    ?? process.env.PLATFORM_DASSAULT_CONNECTOR_SERVICE_URL;
  return endpoint?.trim()
    ? createConnectorServiceHttpDispatch({ endpoint, expectedManifest: dassaultConnectorManifest() })
    : dassaultConnectorServiceDispatch;
}

function dassaultConnectorServiceDispatch(request: DataConnectionConnectorRequest): DataConnectionConnectorResponse {
  switch (request.operation) {
    case "testConnection":
      return {
        ok: false,
        kind: "data_connection_connector_response",
        generatedAt: new Date().toISOString(),
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "testConnection",
        diagnostics: [{
          severity: "warning",
          code: "dassault.runtime.scaffold",
          message: "Dassault connector service is registered; live vendor service dispatch is not configured."
        }],
        status: "planned",
        summary: "Dassault connector service registration is available, but no live service endpoint is configured."
      };
    case "discoverSources":
      return {
        ok: false,
        kind: "data_connection_connector_response",
        generatedAt: new Date().toISOString(),
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "discoverSources",
        diagnostics: [{
          severity: "warning",
          code: "dassault.discovery.scaffold",
          message: "Source discovery requires a configured Dassault connector service endpoint."
        }],
        sources: []
      };
    case "inspectSchema":
      return unsupportedResponse(request, "inspectSchema", "Dassault schema inspection is not implemented by this scaffold.");
    case "previewRecords":
      return unsupportedResponse(request, "previewRecords", "Dassault preview is not implemented by this scaffold.");
    case "planSync":
      return unsupportedResponse(request, "planSync", "Dassault sync planning is not implemented by this scaffold.");
    case "runSync":
      return unsupportedResponse(request, "runSync", "Dassault sync execution is not implemented by this scaffold.");
    case "writeBackRecords":
      return {
        ok: false,
        kind: "data_connection_connector_response",
        generatedAt: new Date().toISOString(),
        connectorId: request.connectorId,
        sourceTypeId: request.sourceTypeId,
        operation: "writeBackRecords",
        diagnostics: [{
          severity: "warning",
          code: "dassault.operation.scaffold",
          message: "Dassault writeback is not implemented by this scaffold."
        }],
        action: request.action,
        dryRun: request.dryRun ?? true,
        writes: []
      };
  }
}

function unsupportedResponse(
  request: DataConnectionConnectorRequest,
  operation: "inspectSchema" | "previewRecords" | "planSync" | "runSync",
  message: string
): DataConnectionConnectorResponse {
  const base = {
    ok: false,
    kind: "data_connection_connector_response" as const,
    generatedAt: new Date().toISOString(),
    connectorId: request.connectorId,
    sourceTypeId: request.sourceTypeId,
    diagnostics: [{
      severity: "warning" as const,
      code: "dassault.operation.scaffold",
      message
    }]
  };
  switch (operation) {
    case "inspectSchema":
      return { ...base, operation, schema: [] };
    case "previewRecords":
      return { ...base, operation, fields: [], rows: [], rowCount: 0, masked: true };
    case "planSync":
      return { ...base, operation, plans: [] };
    case "runSync":
      return { ...base, operation, runs: [] };
  }
}
