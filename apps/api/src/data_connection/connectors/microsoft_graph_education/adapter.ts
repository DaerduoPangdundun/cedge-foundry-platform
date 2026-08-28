import type { DataConnectionConnectorManifest, DataConnectionConnectorRequest } from "#shared/data-connection";
import type { DataConnectionConnectorAdapter } from "../adapter.js";
import {
  connectorManifest,
  sourceCapabilitiesWithSyncExecution,
  sourceOperationsWithSyncExecution
} from "../connector_adapter_helpers.js";
import { createConnectorServiceHttpDispatch } from "../connector_service_transport.js";
import { createConnectorServiceClientAdapter } from "../service_client_adapter.js";

export interface MicrosoftGraphEducationConfiguredRuntime {
  sourceId: string;
  configuration: Record<string, string>;
  clientSecret: string;
}

export function createMicrosoftGraphEducationConnectorAdapter(options: {
  runtime?: MicrosoftGraphEducationConfiguredRuntime;
  endpoint?: string;
  fetchImpl?: typeof fetch;
} = {}): DataConnectionConnectorAdapter {
  const endpoint = options.endpoint ?? process.env.MICROSOFT_GRAPH_CONNECTOR_SERVICE_URL
    ?? process.env.PLATFORM_MICROSOFT_GRAPH_CONNECTOR_SERVICE_URL;
  const manifest = microsoftGraphEducationConnectorManifest();
  const serviceDispatch = endpoint?.trim()
    ? createConnectorServiceHttpDispatch({ endpoint, expectedManifest: manifest, fetchImpl: options.fetchImpl })
    : async (_request: DataConnectionConnectorRequest) => {
        throw new Error("Microsoft Graph education connector service is required");
      };
  const adapter = createConnectorServiceClientAdapter({
    manifest,
    dispatch: (request, executionOptions) => serviceDispatch(options.runtime ? {
      ...request,
      sourceId: options.runtime.sourceId,
      config: {
        microsoftGraphEducationRuntime: {
          ...options.runtime.configuration,
          clientSecret: options.runtime.clientSecret
        }
      }
    } : request, executionOptions)
  });
  return options.runtime ? { ...adapter, sourceIds: [options.runtime.sourceId] } : adapter;
}

export function microsoftGraphEducationConnectorManifest(): DataConnectionConnectorManifest {
  return connectorManifest({
    id: "platform.microsoft-graph-education",
    sourceTypeId: "microsoft-graph-education",
    name: "Microsoft Graph for school communications",
    vendor: "Microsoft",
    family: "Mail and meeting communications",
    protocol: "Microsoft Graph REST",
    status: "beta",
    authMode: "platform_secret",
    tags: ["education", "outlook", "teams", "email", "meeting-transcript"],
    networkPolicy: "Direct egress is restricted to Microsoft identity and graph.microsoft.com endpoints.",
    writebackPolicy: "Read-only communication ingestion; reply, send, delete and mailbox mutations are not exposed.",
    operations: sourceOperationsWithSyncExecution(),
    capabilities: sourceCapabilitiesWithSyncExecution(),
    runtime: {
      placement: "connector_service",
      adapterId: "platform.microsoft-graph-education",
      serviceName: "microsoft-graph-education-connector-service",
      worker: { type: "foundry_worker", isolation: "service_process" },
      network: { egress: ["direct_egress"], defaultEgress: "direct_egress" },
      notes: ["Mailbox and meeting scopes are configured explicitly; tenant-wide enumeration is not used."]
    }
  });
}
