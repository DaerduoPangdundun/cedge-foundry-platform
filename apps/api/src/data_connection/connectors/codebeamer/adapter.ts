import type { DataConnectionConnectorManifest } from "#shared/data-connection";
import type { DataConnectionConnectorAdapter } from "../adapter.js";
import {
  connectorManifest,
  sourceCapabilitiesWithSyncExecution,
  sourceOperationsWithSyncExecution
} from "../connector_adapter_helpers.js";
import { createConnectorServiceHttpDispatch } from "../connector_service_transport.js";
import { createConnectorServiceClientAdapter } from "../service_client_adapter.js";
export function createCodebeamerConnectorAdapter(
  options: { appRoot: string }
): DataConnectionConnectorAdapter {
  void options;
  const serviceEndpoint = process.env.CODEBEAMER_CONNECTOR_SERVICE_URL
    ?? process.env.PLATFORM_CODEBEAMER_CONNECTOR_SERVICE_URL;
  const manifest = codebeamerConnectorManifest();
  return createConnectorServiceClientAdapter({
    manifest,
    dispatch: serviceEndpoint?.trim()
      ? createConnectorServiceHttpDispatch({ endpoint: serviceEndpoint, expectedManifest: manifest })
      : async () => {
          throw new Error("Codebeamer connector service or registered connector agent is required");
        }
  });
}

function codebeamerConnectorManifest(): DataConnectionConnectorManifest {
  return connectorManifest({
    id: "platform.codebeamer",
    sourceTypeId: "codebeamer-rest",
    name: "PTC Codebeamer",
    vendor: "PTC",
    family: "ALM and requirements",
    protocol: "REST",
    status: "beta",
    authMode: "platform_secret",
    tags: ["alm", "requirements", "traceability"],
    networkPolicy: "Runtime must reach Codebeamer REST endpoints from an approved network.",
    writebackPolicy: "Governed writeback is available only through an explicitly registered Codebeamer connector service.",
    operations: [...sourceOperationsWithSyncExecution(), "writeBackRecords"],
    capabilities: [...sourceCapabilitiesWithSyncExecution(), "governed_writeback"],
    runtime: {
      placement: "connector_service",
      adapterId: "platform.codebeamer",
      serviceName: "codebeamer-connector-service",
      worker: { type: "agent_worker", isolation: "service_process" },
      network: { egress: ["direct_egress"], defaultEgress: "direct_egress" },
      notes: ["Codebeamer still uses the legacy Agent worker path until its capability runtime is migrated to a Foundry worker."]
    }
  });
}
