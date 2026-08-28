import type { DataConnectionConnectorManifest, DataConnectionConnectorRequest } from "#shared/data-connection";
import type { DataConnectionConnectorAdapter } from "../adapter.js";
import {
  connectorManifest,
  sourceCapabilitiesWithSyncExecution,
  sourceOperationsWithSyncExecution
} from "../connector_adapter_helpers.js";
import { createConnectorServiceHttpDispatch } from "../connector_service_transport.js";
import { createConnectorServiceClientAdapter } from "../service_client_adapter.js";

export interface OpenApplyConfiguredRuntime {
  sourceId: string;
  configuration: Record<string, string>;
  token: string;
}

export function createOpenApplyConnectorAdapter(options: {
  runtime?: OpenApplyConfiguredRuntime;
  endpoint?: string;
  fetchImpl?: typeof fetch;
} = {}): DataConnectionConnectorAdapter {
  const endpoint = options.endpoint ?? process.env.OPENAPPLY_CONNECTOR_SERVICE_URL
    ?? process.env.PLATFORM_OPENAPPLY_CONNECTOR_SERVICE_URL;
  const manifest = openApplyConnectorManifest();
  const serviceDispatch = endpoint?.trim()
    ? createConnectorServiceHttpDispatch({ endpoint, expectedManifest: manifest, fetchImpl: options.fetchImpl })
    : async (request: DataConnectionConnectorRequest) => {
        throw new Error("OpenApply connector service or registered connector runtime is required");
      };
  const adapter = createConnectorServiceClientAdapter({
    manifest,
    dispatch: (request, executionOptions) => serviceDispatch(options.runtime
      ? {
          ...request,
          sourceId: options.runtime.sourceId,
          config: {
            openApplyRuntime: {
              ...options.runtime.configuration,
              token: options.runtime.token
            }
          }
        }
      : request, executionOptions)
  });
  return options.runtime ? { ...adapter, sourceIds: [options.runtime.sourceId] } : adapter;
}

export function openApplyConnectorManifest(): DataConnectionConnectorManifest {
  return connectorManifest({
    id: "platform.openapply",
    sourceTypeId: "openapply-public-api",
    name: "OpenApply Public API",
    vendor: "Faria Education Group",
    family: "Admissions and school CRM",
    protocol: "REST",
    status: "beta",
    authMode: "platform_secret",
    tags: ["education", "admissions", "crm", "student-data"],
    networkPolicy: "Connector service egress is restricted to the configured OpenApply tenant origin.",
    writebackPolicy: "Dry-run by default; approved live update requires the connector-service environment gate and justification.",
    operations: [...sourceOperationsWithSyncExecution(), "writeBackRecords"],
    capabilities: [...sourceCapabilitiesWithSyncExecution(), "governed_writeback"],
    runtime: {
      placement: "connector_service",
      adapterId: "platform.openapply",
      serviceName: "openapply-connector-service",
      worker: { type: "foundry_worker", isolation: "service_process" },
      network: { egress: ["direct_egress", "agent_proxy"], defaultEgress: "direct_egress", agentProxyRole: "network_only" },
      notes: ["Vendor credentials and tenant resource mappings remain inside the connector service boundary."]
    }
  });
}
