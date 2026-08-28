import type {
  DataConnectionConnectorAgentLease,
  DataConnectionConnectorAgentRegistrationRequest,
  DataConnectionConnectorManifest
} from "./connector_runtime.js";
import { dataConnectionConnectorUsesLegacyAgentWorker } from "#shared/data-connection";
import {
  connectorAgentTopology,
  type ConnectorAgentTopologyMode
} from "./agent_topology.js";

export interface ConnectorAgentRegistrationDraft {
  agentId: string;
  displayName: string;
  topologyMode: ConnectorAgentTopologyMode;
  endpoint?: string;
  tunnelId?: string;
  connectorManifests: DataConnectionConnectorManifest[];
  claimToken?: string;
  generatedAt?: string;
}

export function buildConnectorAgentRegistrationRequest(
  draft: ConnectorAgentRegistrationDraft
): DataConnectionConnectorAgentRegistrationRequest {
  assertLegacyAgentWorkerManifests(draft.connectorManifests);
  const topology = connectorAgentTopology(draft.topologyMode);
  return {
    kind: "data_connection_connector_agent_registration_request",
    agentId: draft.agentId,
    displayName: draft.displayName,
    topologyMode: topology.mode,
    reachability: topology.platformReachability,
    endpoint: draft.endpoint,
    tunnelId: draft.tunnelId,
    connectorManifests: draft.connectorManifests,
    capabilities: connectorAgentCapabilities(draft.connectorManifests),
    claimToken: draft.claimToken,
    generatedAt: draft.generatedAt ?? new Date().toISOString()
  };
}

export function assertLegacyAgentWorkerManifests(
  manifests: DataConnectionConnectorManifest[]
): void {
  const invalid = manifests.filter((manifest) => !dataConnectionConnectorUsesLegacyAgentWorker(manifest));
  if (!invalid.length) return;
  throw new Error(
    `Connector Agent registration accepts legacy Agent worker runtimes only; ${invalid.map((manifest) => manifest.id).join(", ")} must execute in a Foundry worker and use Agent proxy for network egress.`
  );
}

export function connectorAgentLeaseFromRegistration(
  request: DataConnectionConnectorAgentRegistrationRequest,
  options: {
    leaseId: string;
    expiresAt: string;
    heartbeatIntervalSeconds?: number;
  }
): DataConnectionConnectorAgentLease {
  return {
    kind: "data_connection_connector_agent_lease",
    agentId: request.agentId,
    leaseId: options.leaseId,
    topologyMode: request.topologyMode,
    expiresAt: options.expiresAt,
    heartbeatIntervalSeconds: options.heartbeatIntervalSeconds ?? 30,
    dispatchMode: request.topologyMode === "reverse_tunnel" ? "reverse_tunnel" : "direct_http"
  };
}

function connectorAgentCapabilities(manifests: DataConnectionConnectorManifest[]): string[] {
  return Array.from(new Set(manifests.flatMap((manifest) => manifest.capabilities))).sort();
}
