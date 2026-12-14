import { connect as connectTcp, type Socket } from "node:net";
import {
  DATA_CONNECTION_AGENT_PROXY_PROTOCOL_VERSION,
  assertDataConnectionNetworkEgress,
  isDataConnectionAgentProxyFrame,
  type DataConnectionAgentProxyAccepted,
  type DataConnectionAgentProxyAgentFrame,
  type DataConnectionAgentProxyOpenTunnel,
  type DataConnectionAgentProxyPlatformFrame,
  type DataConnectionAgentProxyTunnelData
} from "#shared/data-connection";
import WebSocket from "ws";

export interface DataConnectionAgentProxyOptions {
  platformBaseUrl: string;
  agentId: string;
  displayName?: string;
  claimToken: string;
  hostOverrides?: Record<string, string>;
  localAllowlist?: string[];
  maxTunnels?: number;
  reconnectDelayMs?: number;
  registrationTimeoutMs?: number;
  automaticReconnect?: boolean;
  now?: () => string;
}

export interface StartedDataConnectionAgentProxy {
  readonly url: string;
  readonly connected: boolean;
  readonly agentId: string;
  close(): Promise<void>;
}

interface SourceChannel {
  socket: Socket;
  outgoingSequence: number;
  incomingSequence: number;
  idleTimer?: ReturnType<typeof setTimeout>;
  idleTimeoutMs: number;
}

export async function startDataConnectionAgentProxy(
  options: DataConnectionAgentProxyOptions
): Promise<StartedDataConnectionAgentProxy> {
  const now = options.now ?? (() => new Date().toISOString());
  const endpoint = agentProxyWebSocketUrl(options.platformBaseUrl);
  const maxTunnels = options.maxTunnels ?? 256;
  const reconnectDelayMs = options.reconnectDelayMs ?? 1_000;
  const registrationTimeoutMs = options.registrationTimeoutMs ?? 15_000;
  const hostOverrides = normalizeHostOverrides(options.hostOverrides ?? {});
  const localAllowlist = new Set((options.localAllowlist ?? []).map((value) => value.trim().toLowerCase()).filter(Boolean));
  const channels = new Map<string, SourceChannel>();
  let webSocket: WebSocket | undefined;
  let accepted: DataConnectionAgentProxyAccepted | undefined;
  let closed = false;
  let registeredOnce = false;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;

  const transmit = (frame: DataConnectionAgentProxyAgentFrame) => {
    if (webSocket?.readyState !== WebSocket.OPEN) return;
    webSocket.send(JSON.stringify(frame));
  };

  const resetIdleTimer = (channelId: string, channel: SourceChannel) => {
    if (channel.idleTimer) clearTimeout(channel.idleTimer);
    channel.idleTimer = setTimeout(() => {
      if (channels.get(channelId) !== channel) return;
      transmit({
        kind: "data_connection_agent_proxy_tunnel_error",
        channelId,
        code: "idle_timeout",
        message: "Agent proxy source tunnel reached its idle timeout."
      });
      closeChannel(channelId, "Idle timeout.", false);
    }, channel.idleTimeoutMs);
    channel.idleTimer.unref?.();
  };

  const closeChannel = (channelId: string, reason: string, notifyPlatform: boolean) => {
    const channel = channels.get(channelId);
    if (!channel) return;
    channels.delete(channelId);
    if (channel.idleTimer) clearTimeout(channel.idleTimer);
    channel.socket.destroy();
    if (notifyPlatform) transmit({
      kind: "data_connection_agent_proxy_tunnel_closed",
      channelId,
      closedAt: now(),
      reason
    });
  };

  const openTunnel = (frame: DataConnectionAgentProxyOpenTunnel) => {
    try {
      if (channels.size >= maxTunnels) throw new Error(`Agent proxy tunnel limit ${maxTunnels} reached.`);
      if (channels.has(frame.channelId)) throw new Error("Agent proxy channel id is already active.");
      assertDataConnectionNetworkEgress({
        policy: frame.policy,
        binding: frame.binding,
        destination: frame.destination,
        agentId: options.agentId
      });
      if (frame.policy.mode !== "agent_proxy") throw new Error("Only Agent proxy egress policies may open a tunnel.");
      const allowlistKey = `${frame.destination.hostname}:${frame.destination.port}`.toLowerCase();
      if (localAllowlist.size && !localAllowlist.has(allowlistKey)) {
        throw new Error(`Destination ${allowlistKey} is not present in the Agent host allowlist.`);
      }
      const socket = connectTcp({
        host: hostOverrides[frame.destination.hostname] ?? frame.destination.hostname,
        port: frame.destination.port
      });
      const channel: SourceChannel = {
        socket,
        outgoingSequence: 0,
        incomingSequence: 0,
        idleTimeoutMs: Math.max(1_000, frame.idleTimeoutMs)
      };
      channels.set(frame.channelId, channel);
      const active = () => channels.get(frame.channelId) === channel;
      socket.setNoDelay(true);
      socket.setTimeout(Math.max(1_000, frame.connectTimeoutMs), () => {
        if (!active()) return;
        transmit({
          kind: "data_connection_agent_proxy_tunnel_error",
          channelId: frame.channelId,
          code: "connect_failed",
          message: `Timed out connecting to ${frame.destination.hostname}:${frame.destination.port}.`
        });
        closeChannel(frame.channelId, "Connect timeout.", false);
      });
      socket.once("connect", () => {
        if (!active()) return;
        socket.setTimeout(0);
        resetIdleTimer(frame.channelId, channel);
        transmit({
          kind: "data_connection_agent_proxy_tunnel_opened",
          channelId: frame.channelId,
          openedAt: now()
        });
      });
      socket.on("data", (data) => {
        if (!active()) return;
        resetIdleTimer(frame.channelId, channel);
        transmit({
          kind: "data_connection_agent_proxy_tunnel_data",
          channelId: frame.channelId,
          sequence: channel.outgoingSequence++,
          dataBase64: data.toString("base64")
        });
      });
      socket.once("error", (error) => {
        if (!active()) return;
        transmit({
          kind: "data_connection_agent_proxy_tunnel_error",
          channelId: frame.channelId,
          code: "connect_failed",
          message: error.message
        });
        closeChannel(frame.channelId, error.message, false);
      });
      socket.once("close", () => {
        if (active()) closeChannel(frame.channelId, "Source connection closed.", true);
      });
    } catch (error) {
      transmit({
        kind: "data_connection_agent_proxy_tunnel_error",
        channelId: frame.channelId,
        code: error instanceof Error && /allowlist|policy|destination/i.test(error.message)
          ? "egress_policy_blocked"
          : "connect_failed",
        message: error instanceof Error ? error.message : String(error)
      });
    }
  };

  const writeTunnelData = (frame: DataConnectionAgentProxyTunnelData) => {
    const channel = channels.get(frame.channelId);
    if (!channel) {
      transmit({
        kind: "data_connection_agent_proxy_tunnel_error",
        channelId: frame.channelId,
        code: "channel_not_found",
        message: "Agent proxy channel is not active."
      });
      return;
    }
    const payload = typeof frame.dataBase64 === "string" ? Buffer.from(frame.dataBase64, "base64") : undefined;
    if (frame.sequence !== channel.incomingSequence || !payload?.length ||
        payload.length > 1024 * 1024 || payload.toString("base64") !== frame.dataBase64) {
      transmit({
        kind: "data_connection_agent_proxy_tunnel_error",
        channelId: frame.channelId,
        code: "protocol_error",
        message: "Invalid Foundry worker data or sequence mismatch."
      });
      closeChannel(frame.channelId, "Invalid tunnel data.", false);
      return;
    }
    channel.incomingSequence += 1;
    resetIdleTimer(frame.channelId, channel);
    channel.socket.write(payload);
  };

  const handlePlatformFrame = (frame: DataConnectionAgentProxyPlatformFrame) => {
    if (frame.kind === "data_connection_agent_proxy_ping") {
      transmit({ kind: "data_connection_agent_proxy_pong", nonce: frame.nonce, generatedAt: now() });
      return;
    }
    if (frame.kind === "data_connection_agent_proxy_open_tunnel") {
      openTunnel(frame);
      return;
    }
    if (frame.kind === "data_connection_agent_proxy_tunnel_data") {
      writeTunnelData(frame);
      return;
    }
    if (frame.kind === "data_connection_agent_proxy_close_tunnel") {
      closeChannel(frame.channelId, frame.reason ?? "Foundry worker closed the tunnel.", true);
    }
  };

  const connect = (): Promise<void> => new Promise((resolve, reject) => {
    if (closed) return reject(new Error("Agent proxy is closed."));
    const socket = new WebSocket(endpoint, {
      headers: { Authorization: `Bearer ${options.claimToken}` },
      maxPayload: 2 * 1024 * 1024,
      perMessageDeflate: false
    });
    webSocket = socket;
    let settled = false;
    let heartbeatWatchdog: ReturnType<typeof setTimeout> | undefined;
    const deadline = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error("Agent proxy registration timed out."));
      socket.terminate();
    }, registrationTimeoutMs);
    deadline.unref?.();
    socket.once("open", () => {
      transmit({
        kind: "data_connection_agent_proxy_hello",
        protocolVersion: DATA_CONNECTION_AGENT_PROXY_PROTOCOL_VERSION,
        agentId: options.agentId,
        displayName: options.displayName?.trim() || options.agentId,
        capabilities: ["tcp_tunnel"],
        generatedAt: now()
      });
    });
    socket.on("message", (raw) => {
      const frame = parsePlatformFrame(raw.toString());
      if (!frame) {
        socket.close(1003, "Invalid platform Agent proxy frame.");
        return;
      }
      if (closed || socket !== webSocket || socket.readyState !== WebSocket.OPEN) return;
      if (frame.kind === "data_connection_agent_proxy_rejected") {
        // A duplicate or invalid registration must not compete with the active service.
        closed = true;
        clearTimeout(deadline);
        if (!settled) reject(new Error(frame.message));
        settled = true;
        socket.close(1008, "Agent proxy registration rejected.");
        return;
      }
      if (frame.kind === "data_connection_agent_proxy_accepted") {
        if (settled || frame.agentId !== options.agentId ||
            frame.protocolVersion !== DATA_CONNECTION_AGENT_PROXY_PROTOCOL_VERSION ||
            !Number.isSafeInteger(frame.heartbeatIntervalMs) || frame.heartbeatIntervalMs <= 0 ||
            frame.heartbeatIntervalMs * 3 > 2_147_483_647) {
          closed = true;
          socket.close(1008, "Invalid Agent proxy registration.");
          return;
        }
        clearTimeout(deadline);
        // A lost route may leave TCP open indefinitely. Only platform pings renew this lease.
        heartbeatWatchdog = setTimeout(() => {
          if (!closed && socket === webSocket && socket.readyState === WebSocket.OPEN) socket.terminate();
        }, frame.heartbeatIntervalMs * 3);
        heartbeatWatchdog.unref?.();
        registeredOnce = true;
        accepted = frame;
        settled = true;
        resolve();
        return;
      }
      if (!accepted) {
        socket.close(1008, "Registration required.");
        return;
      }
      if (frame.kind === "data_connection_agent_proxy_ping") heartbeatWatchdog?.refresh();
      handlePlatformFrame(frame);
    });
    socket.once("error", (error) => {
      clearTimeout(deadline);
      if (!settled) {
        settled = true;
        reject(error);
      }
    });
    socket.once("close", (code) => {
      clearTimeout(deadline);
      clearTimeout(heartbeatWatchdog);
      if (code === 1008) closed = true;
      accepted = undefined;
      for (const channelId of [...channels.keys()]) closeChannel(channelId, "Platform tunnel disconnected.", false);
      if (!settled) {
        settled = true;
        reject(new Error("Agent proxy WebSocket closed before registration completed."));
      }
      if (registeredOnce && !closed && options.automaticReconnect !== false) {
        // The standalone Agent has no other active handles between sessions.
        reconnectTimer = setTimeout(() => { void connect().catch(() => undefined); }, reconnectDelayMs);
      }
    });
  });

  await connect();
  return {
    url: endpoint,
    agentId: options.agentId,
    get connected() {
      return Boolean(accepted && webSocket?.readyState === WebSocket.OPEN);
    },
    close: async () => {
      closed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      for (const channelId of [...channels.keys()]) closeChannel(channelId, "Agent proxy shutdown.", true);
      const socket = webSocket;
      if (!socket || socket.readyState === WebSocket.CLOSED) return;
      await new Promise<void>((resolve) => {
        socket.once("close", () => resolve());
        socket.close(1000, "Agent proxy shutdown.");
      });
    }
  };
}

export function agentProxyWebSocketUrl(platformBaseUrl: string): string {
  const url = new URL(platformBaseUrl);
  if (url.protocol === "https:") url.protocol = "wss:";
  else if (url.protocol === "http:") url.protocol = "ws:";
  else if (url.protocol !== "wss:" && url.protocol !== "ws:") throw new Error("Unsupported Agent proxy URL protocol.");
  url.pathname = "/api/v1/data-connection/agent-proxy/tunnel";
  url.search = "";
  url.hash = "";
  return url.toString();
}

function normalizeHostOverrides(overrides: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(overrides)
    .map(([hostname, target]) => [hostname.trim().toLowerCase().replace(/\.$/, ""), target.trim()] as const)
    .filter(([hostname, target]) => Boolean(hostname && target)));
}

function parsePlatformFrame(raw: string): DataConnectionAgentProxyPlatformFrame | null {
  try {
    const frame = JSON.parse(raw) as unknown;
    if (!isDataConnectionAgentProxyFrame(frame)) return null;
    switch (frame.kind) {
      case "data_connection_agent_proxy_accepted":
        return frame;
      case "data_connection_agent_proxy_rejected":
        return typeof frame.message === "string" ? frame : null;
      case "data_connection_agent_proxy_ping":
        return typeof frame.nonce === "string" && frame.nonce.length > 0 ? frame : null;
      case "data_connection_agent_proxy_open_tunnel":
      case "data_connection_agent_proxy_tunnel_data":
      case "data_connection_agent_proxy_close_tunnel":
        return typeof frame.channelId === "string" && frame.channelId.length > 0 ? frame : null;
      default:
        return null;
    }
  } catch {
    return null;
  }
}
