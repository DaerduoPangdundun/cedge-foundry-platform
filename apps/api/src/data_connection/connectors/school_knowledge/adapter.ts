import type { DataConnectionConnectorManifest, DataConnectionConnectorRequest } from "#shared/data-connection";
import type { DataConnectionConnectorAdapter } from "../adapter.js";
import {
  connectorManifest,
  sourceCapabilitiesWithSyncExecution,
  sourceOperationsWithSyncExecution
} from "../connector_adapter_helpers.js";
import { createConnectorServiceHttpDispatch } from "../connector_service_transport.js";
import { createConnectorServiceClientAdapter } from "../service_client_adapter.js";

export interface SchoolKnowledgeConfiguredRuntime {
  sourceId: string;
  configuration: Record<string, string>;
  authToken: string;
}

export function createSchoolKnowledgeConnectorAdapter(options: {
  runtime?: SchoolKnowledgeConfiguredRuntime;
  endpoint?: string;
  fetchImpl?: typeof fetch;
} = {}): DataConnectionConnectorAdapter {
  const endpoint = options.endpoint ?? process.env.SCHOOL_KNOWLEDGE_CONNECTOR_SERVICE_URL
    ?? process.env.PLATFORM_SCHOOL_KNOWLEDGE_CONNECTOR_SERVICE_URL;
  const manifest = schoolKnowledgeConnectorManifest();
  const serviceDispatch = endpoint?.trim()
    ? createConnectorServiceHttpDispatch({ endpoint, expectedManifest: manifest, fetchImpl: options.fetchImpl })
    : async (_request: DataConnectionConnectorRequest) => {
        throw new Error("School knowledge connector service or registered connector runtime is required");
      };
  const adapter = createConnectorServiceClientAdapter({
    manifest,
    dispatch: (request, executionOptions) => serviceDispatch(options.runtime ? {
      ...request,
      sourceId: options.runtime.sourceId,
      config: {
        schoolKnowledgeRuntime: {
          ...options.runtime.configuration,
          authToken: options.runtime.authToken
        }
      }
    } : request, executionOptions)
  });
  return options.runtime ? { ...adapter, sourceIds: [options.runtime.sourceId] } : adapter;
}

export function schoolKnowledgeConnectorManifest(): DataConnectionConnectorManifest {
  return connectorManifest({
    id: "platform.school-knowledge",
    sourceTypeId: "school-knowledge-documents",
    name: "School governed knowledge documents",
    vendor: "Source neutral",
    family: "Education policy and school knowledge",
    protocol: "HTTPS document allowlist",
    status: "beta",
    authMode: "platform_secret",
    tags: ["education", "policy", "fees", "handbook", "knowledge", "citations"],
    networkPolicy: "Exact administrator-approved HTTPS document URLs only; redirects are rejected and credentials are origin-bound.",
    writebackPolicy: "Read-only; document publication and mutation operations are not exposed.",
    operations: sourceOperationsWithSyncExecution(),
    capabilities: sourceCapabilitiesWithSyncExecution(),
    runtime: {
      placement: "connector_service",
      adapterId: "platform.school-knowledge",
      serviceName: "school-knowledge-connector-service",
      worker: { type: "foundry_worker", isolation: "service_process" },
      network: { egress: ["direct_egress", "agent_proxy"], defaultEgress: "direct_egress", agentProxyRole: "network_only" },
      notes: ["Versioned citation chunks and checksums are produced inside the connector service boundary."]
    }
  });
}
