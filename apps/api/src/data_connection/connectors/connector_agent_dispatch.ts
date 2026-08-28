import type {
  DataConnectionConnectorAdapter,
  DataConnectionConnectorCatalog,
  DataConnectionConnectorExecutionOptions
} from "./adapter.js";
import type {
  DataConnectionConnectorDiscoverSourcesRequest,
  DataConnectionConnectorDiscoverSourcesResponse,
  DataConnectionConnectorAgentRecord,
  DataConnectionConnectorInspectSchemaRequest,
  DataConnectionConnectorInspectSchemaResponse,
  DataConnectionConnectorManifest,
  DataConnectionConnectorPlanSyncRequest,
  DataConnectionConnectorPlanSyncResponse,
  DataConnectionConnectorPreviewRecordsRequest,
  DataConnectionConnectorPreviewRecordsResponse,
  DataConnectionConnectorRequest,
  DataConnectionConnectorResponse,
  DataConnectionConnectorRunSyncRequest,
  DataConnectionConnectorRunSyncResponse,
  DataConnectionConnectorTestConnectionRequest,
  DataConnectionConnectorTestConnectionResponse,
  DataConnectionConnectorWriteBackRequest,
  DataConnectionConnectorWriteBackResponse
} from "#shared/data-connection";
import { dataConnectionConnectorUsesLegacyAgentWorker } from "#shared/data-connection";
import type { ConnectorAgentRegistryService } from "../agents/connector_agent_registry.js";
import {
  connectorAgentDispatchEgressPolicyFromEnvironment,
  evaluateConnectorAgentDispatchEgress,
  type ConnectorAgentDispatchEgressPolicy
} from "../agents/connector_agent_dispatch_egress.js";
import { createConnectorServiceHttpDispatch } from "./connector_service_transport.js";

export function createLegacyAgentWorkerDispatchAdapters(
  adapters: DataConnectionConnectorAdapter[],
  connectorAgentRegistry: ConnectorAgentRegistryService,
  fetchImpl?: typeof fetch,
  dispatchEgressPolicy: ConnectorAgentDispatchEgressPolicy = connectorAgentDispatchEgressPolicyFromEnvironment()
): DataConnectionConnectorAdapter[] {
  return adapters.map((adapter) =>
    dataConnectionConnectorUsesLegacyAgentWorker(adapter.manifest)
      ? createLegacyAgentWorkerDispatchAdapter(adapter, connectorAgentRegistry, fetchImpl, dispatchEgressPolicy)
      : adapter
  );
}

function createLegacyAgentWorkerDispatchAdapter(
  adapter: DataConnectionConnectorAdapter,
  connectorAgentRegistry: ConnectorAgentRegistryService,
  fetchImpl: typeof fetch | undefined,
  dispatchEgressPolicy: ConnectorAgentDispatchEgressPolicy
): DataConnectionConnectorAdapter {
  const dispatch = (
    request: DataConnectionConnectorRequest,
    executionOptions: DataConnectionConnectorExecutionOptions = {}
  ) => dispatchToRegisteredConnectorAgent(
    adapter.manifest,
    connectorAgentRegistry,
    request,
    fetchImpl,
    executionOptions,
    dispatchEgressPolicy
  );
  return {
    ...adapter,
    catalog: async (generatedAt, options) => adapter.catalog(
      generatedAt,
      options
    ) as Promise<DataConnectionConnectorCatalog> | DataConnectionConnectorCatalog,
    testConnection: adapter.testConnection
      ? async (request, executionOptions) =>
        requireConnectorAgentResponse(await dispatch(request, executionOptions), adapter.manifest.id) as DataConnectionConnectorTestConnectionResponse
      : undefined,
    discoverSources: adapter.discoverSources
      ? async (request, executionOptions) =>
        requireConnectorAgentResponse(await dispatch(request, executionOptions), adapter.manifest.id) as DataConnectionConnectorDiscoverSourcesResponse
      : undefined,
    inspectSchema: adapter.inspectSchema
      ? async (request, executionOptions) =>
        requireConnectorAgentResponse(await dispatch(request, executionOptions), adapter.manifest.id) as DataConnectionConnectorInspectSchemaResponse
      : undefined,
    previewRecords: adapter.previewRecords
      ? async (request, executionOptions) =>
        requireConnectorAgentResponse(await dispatch(request, executionOptions), adapter.manifest.id) as DataConnectionConnectorPreviewRecordsResponse
      : undefined,
    sync: adapter.sync ? {
      plan: adapter.sync.plan
        ? async (request, executionOptions) =>
          requireConnectorAgentResponse(await dispatch(request, executionOptions), adapter.manifest.id) as DataConnectionConnectorPlanSyncResponse
        : undefined,
      run: adapter.sync.run
        ? async (request, executionOptions) =>
          requireConnectorAgentResponse(await dispatch(request, executionOptions), adapter.manifest.id) as DataConnectionConnectorRunSyncResponse
        : undefined
    } : undefined,
    writeback: adapter.writeback ? {
      execute: async (request, executionOptions) =>
        requireConnectorAgentResponse(await dispatch(request, executionOptions), adapter.manifest.id) as DataConnectionConnectorWriteBackResponse
    } : undefined
  };
}

function requireConnectorAgentResponse(
  response: DataConnectionConnectorResponse | null,
  connectorId: string
): DataConnectionConnectorResponse {
  if (response) return response;
  throw new Error(`No dispatchable connector agent is registered for ${connectorId}`);
}

async function dispatchToRegisteredConnectorAgent(
  manifest: DataConnectionConnectorManifest,
  connectorAgentRegistry: ConnectorAgentRegistryService,
  request: DataConnectionConnectorRequest,
  fetchImpl?: typeof fetch,
  executionOptions: DataConnectionConnectorExecutionOptions = {},
  dispatchEgressPolicy: ConnectorAgentDispatchEgressPolicy = connectorAgentDispatchEgressPolicyFromEnvironment()
): Promise<DataConnectionConnectorResponse | null> {
  const agent = await connectorAgentRegistry.findDispatchableAgent(manifest.id, request);
  if (!agent?.endpoint) {
    return null;
  }
  const policy = evaluateConnectorAgentDispatchEgress(agent, dispatchEgressPolicy);
  if (policy.decision === "blocked") {
    throw new Error(policy.diagnostics[0]?.message ?? `Connector agent dispatch egress is blocked for ${manifest.id}`);
  }
  if (!isDispatchableDirectAgent(agent, dispatchEgressPolicy)) return null;

  return createConnectorServiceHttpDispatch({
    endpoint: agent.endpoint,
    expectedManifest: manifest,
    ...(fetchImpl ? { fetchImpl } : {})
  })(request, executionOptions);
}

function isDispatchableDirectAgent(
  agent: DataConnectionConnectorAgentRecord,
  dispatchEgressPolicy: ConnectorAgentDispatchEgressPolicy
): boolean {
  if (agent.status !== "ready") return false;
  if (agent.reachability !== "platform_calls_agent") return false;
  if (agent.topologyMode === "reverse_tunnel") return false;
  if (agent.lease?.dispatchMode !== "direct_http") return false;
  if (!agent.lease.expiresAt || Date.parse(agent.lease.expiresAt) <= Date.now()) return false;
  return evaluateConnectorAgentDispatchEgress(agent, dispatchEgressPolicy).decision === "allowed";
}
