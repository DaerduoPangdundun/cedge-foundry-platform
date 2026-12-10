import type {
  DataConnectionNetworkEgressPolicy,
  DataConnectionSourceEgressBinding,
  DataConnectionSourceEgressDestination
} from "./data_connection_source_egress.js";

export const DATA_CONNECTION_AGENT_PROXY_PROTOCOL_VERSION = "1" as const;

export type DataConnectionAgentProxyCapability = "tcp_tunnel";

export interface DataConnectionAgentProxyHello {
  kind: "data_connection_agent_proxy_hello";
  protocolVersion: typeof DATA_CONNECTION_AGENT_PROXY_PROTOCOL_VERSION;
  agentId: string;
  displayName: string;
  capabilities: DataConnectionAgentProxyCapability[];
  generatedAt: string;
}

export interface DataConnectionAgentProxyAccepted {
  kind: "data_connection_agent_proxy_accepted";
  protocolVersion: typeof DATA_CONNECTION_AGENT_PROXY_PROTOCOL_VERSION;
  agentId: string;
  connectedAt: string;
  heartbeatIntervalMs: number;
}

export interface DataConnectionAgentProxyRejected {
  kind: "data_connection_agent_proxy_rejected";
  code: "authentication_failed" | "invalid_hello" | "unsupported_protocol" | "duplicate_agent";
  message: string;
}

export interface DataConnectionAgentProxyOpenTunnel {
  kind: "data_connection_agent_proxy_open_tunnel";
  channelId: string;
  sourceId: string;
  connectorId: string;
  policy: DataConnectionNetworkEgressPolicy;
  binding: DataConnectionSourceEgressBinding;
  destination: DataConnectionSourceEgressDestination;
  connectTimeoutMs: number;
  idleTimeoutMs: number;
}

export interface DataConnectionAgentProxyTunnelOpened {
  kind: "data_connection_agent_proxy_tunnel_opened";
  channelId: string;
  openedAt: string;
}

export interface DataConnectionAgentProxyTunnelData {
  kind: "data_connection_agent_proxy_tunnel_data";
  channelId: string;
  sequence: number;
  dataBase64: string;
}

export interface DataConnectionAgentProxyCloseTunnel {
  kind: "data_connection_agent_proxy_close_tunnel";
  channelId: string;
  reason?: string;
}

export interface DataConnectionAgentProxyTunnelClosed {
  kind: "data_connection_agent_proxy_tunnel_closed";
  channelId: string;
  closedAt: string;
  reason?: string;
}

export interface DataConnectionAgentProxyTunnelError {
  kind: "data_connection_agent_proxy_tunnel_error";
  channelId: string;
  code:
    | "egress_policy_blocked"
    | "destination_blocked"
    | "connect_failed"
    | "idle_timeout"
    | "channel_not_found"
    | "protocol_error";
  message: string;
}

export interface DataConnectionAgentProxyPing {
  kind: "data_connection_agent_proxy_ping";
  nonce: string;
  generatedAt: string;
}

export interface DataConnectionAgentProxyPong {
  kind: "data_connection_agent_proxy_pong";
  nonce: string;
  generatedAt: string;
}

export type DataConnectionAgentProxyPlatformFrame =
  | DataConnectionAgentProxyAccepted
  | DataConnectionAgentProxyRejected
  | DataConnectionAgentProxyOpenTunnel
  | DataConnectionAgentProxyTunnelData
  | DataConnectionAgentProxyCloseTunnel
  | DataConnectionAgentProxyPing;

export type DataConnectionAgentProxyAgentFrame =
  | DataConnectionAgentProxyHello
  | DataConnectionAgentProxyTunnelOpened
  | DataConnectionAgentProxyTunnelData
  | DataConnectionAgentProxyTunnelClosed
  | DataConnectionAgentProxyTunnelError
  | DataConnectionAgentProxyPong;

export type DataConnectionAgentProxyFrame =
  | DataConnectionAgentProxyPlatformFrame
  | DataConnectionAgentProxyAgentFrame;

export interface DataConnectionAgentProxyRecord {
  agentId: string;
  displayName: string;
  status: "online" | "offline" | "blocked";
  capabilities: DataConnectionAgentProxyCapability[];
  connectedAt?: string;
  lastSeenAt?: string;
  activeTunnels: number;
  diagnostics: string[];
}

export interface DataConnectionAgentProxiesResponse {
  ok: true;
  kind: "data_connection_agent_proxies";
  generatedAt: string;
  agents: DataConnectionAgentProxyRecord[];
}

export function isDataConnectionAgentProxyFrame(value: unknown): value is DataConnectionAgentProxyFrame {
  if (!value || typeof value !== "object") return false;
  const kind = (value as { kind?: unknown }).kind;
  return typeof kind === "string" && DATA_CONNECTION_AGENT_PROXY_FRAME_KINDS.has(kind as DataConnectionAgentProxyFrame["kind"]);
}

const DATA_CONNECTION_AGENT_PROXY_FRAME_KINDS = new Set<DataConnectionAgentProxyFrame["kind"]>([
  "data_connection_agent_proxy_hello",
  "data_connection_agent_proxy_accepted",
  "data_connection_agent_proxy_rejected",
  "data_connection_agent_proxy_open_tunnel",
  "data_connection_agent_proxy_tunnel_opened",
  "data_connection_agent_proxy_tunnel_data",
  "data_connection_agent_proxy_close_tunnel",
  "data_connection_agent_proxy_tunnel_closed",
  "data_connection_agent_proxy_tunnel_error",
  "data_connection_agent_proxy_ping",
  "data_connection_agent_proxy_pong"
]);
