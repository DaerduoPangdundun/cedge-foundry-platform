export type ConnectorAgentTopologyMode = "local_agent" | "lan_service" | "reverse_tunnel";

export interface ConnectorAgentTopology {
  mode: ConnectorAgentTopologyMode;
  platformReachability: "platform_calls_agent" | "agent_calls_platform";
  endpointRegistration: "manual_endpoint" | "agent_registration" | "tunnel_registration";
  networkBoundary: "same_host" | "customer_lan" | "cloud_to_customer";
  requiresOperatorInstall: boolean;
  supportsNativeClients: boolean;
}

export const CONNECTOR_AGENT_TOPOLOGIES: Record<ConnectorAgentTopologyMode, ConnectorAgentTopology> = {
  local_agent: {
    mode: "local_agent",
    platformReachability: "platform_calls_agent",
    endpointRegistration: "manual_endpoint",
    networkBoundary: "same_host",
    requiresOperatorInstall: true,
    supportsNativeClients: true
  },
  lan_service: {
    mode: "lan_service",
    platformReachability: "platform_calls_agent",
    endpointRegistration: "manual_endpoint",
    networkBoundary: "customer_lan",
    requiresOperatorInstall: true,
    supportsNativeClients: true
  },
  reverse_tunnel: {
    mode: "reverse_tunnel",
    platformReachability: "agent_calls_platform",
    endpointRegistration: "tunnel_registration",
    networkBoundary: "cloud_to_customer",
    requiresOperatorInstall: true,
    supportsNativeClients: true
  }
};

export function connectorAgentTopology(mode: ConnectorAgentTopologyMode): ConnectorAgentTopology {
  return CONNECTOR_AGENT_TOPOLOGIES[mode];
}

export function isConnectorAgentTopologyMode(value: string): value is ConnectorAgentTopologyMode {
  return value === "local_agent" || value === "lan_service" || value === "reverse_tunnel";
}
