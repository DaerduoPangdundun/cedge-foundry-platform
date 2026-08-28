import type {
  DataConnectionConnectorManifest,
  DataConnectionConnectorRuntime
} from "../../connector_runtime.js";

export function dassaultConnectorManifest(): DataConnectionConnectorManifest {
  return {
    id: "dassault.3dexperience",
    sourceTypeId: "dassault-3dexperience",
    name: "Dassault 3DEXPERIENCE",
    vendor: "Dassault Systemes",
    family: "PLM and manufacturing",
    protocol: "REST/native",
    version: "0.1.0",
    status: "planned",
    capabilities: ["test_connection", "discover_sources", "inspect_schema", "preview_records", "plan_sync"],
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
      worker: { type: "agent_worker", isolation: "service_process" },
      network: { egress: ["direct_egress"], defaultEgress: "direct_egress" },
      notes: [
        "This scaffold intentionally contains no Dassault SDK dependency.",
        "Native clients and licensed runtime dependencies belong behind this service boundary."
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

export function createDassaultConnectorServiceRuntime(): DataConnectionConnectorRuntime {
  const manifest = dassaultConnectorManifest();
  return {
    manifest,
    testConnection: (request) => ({
      ok: false,
      kind: "data_connection_connector_response",
      generatedAt: new Date().toISOString(),
      connectorId: request.connectorId,
      sourceTypeId: request.sourceTypeId,
      operation: "testConnection",
      diagnostics: [{
        severity: "warning",
        code: "dassault.runtime.scaffold",
        message: "Dassault connector runtime scaffold is installed; live vendor client is not configured."
      }],
      status: "planned",
      summary: "Dassault runtime scaffold is available but not connected to a live tenant."
    }),
    discoverSources: (request) => ({
      ok: false,
      kind: "data_connection_connector_response",
      generatedAt: new Date().toISOString(),
      connectorId: request.connectorId,
      sourceTypeId: request.sourceTypeId,
      operation: "discoverSources",
      diagnostics: [{
        severity: "warning",
        code: "dassault.discovery.scaffold",
        message: "Source discovery requires a configured Dassault runtime client."
      }],
      sources: []
    })
  };
}
