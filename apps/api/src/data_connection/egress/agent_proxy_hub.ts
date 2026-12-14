import { randomUUID } from "node:crypto";
import { Duplex } from "node:stream";
import type {
  DataConnectionAgentProxiesResponse,
  DataConnectionAgentProxyAgentFrame,
  DataConnectionAgentProxyHello,
  DataConnectionAgentProxyOpenTunnel,
  DataConnectionAgentProxyRecord,
  DataConnectionAgentProxyTunnelData,
  DataConnectionNetworkEgressPolicy,
  DataConnectionSourceEgressBinding,
  DataConnectionSourceEgressDestination
} from "#shared/data-connection";
import {
  DATA_CONNECTION_AGENT_PROXY_PROTOCOL_VERSION,
  assertDataConnectionNetworkEgress
} from "#shared/data-connection";
import WebSocket from "ws";

const MAX_AGENT_PROXY_TUNNEL_FRAME_BYTES = 1024 * 1024;
const MAX_AGENT_PROXY_TUNNEL_BUFFERED_BYTES = 4 * 1024 * 1024;
const MAX_AGENT_PROXY_TEXT_FIELD_LENGTH = 4096;

export interface DataConnectionAgentProxyHubOptions {
  now?: () => string;
  channelId?: () => string;
  helloTimeoutMs?: number;
  heartbeatIntervalMs?: number;
  staleAfterMs?: number;
  maxChannelsPerAgent?: number;
  maxBufferedBytesPerTunnel?: number;
}

export interface DataConnectionAgentProxyTunnelRequest {
  sourceId: string;
  connectorId: string;
  policy: DataConnectionNetworkEgressPolicy;
  binding: DataConnectionSourceEgressBinding;
  destination: DataConnectionSourceEgressDestination;
  connectTimeoutMs?: number;
  idleTimeoutMs?: number;
  signal?: AbortSignal;
}

interface ProxyConnection {
  socket: WebSocket;
  agentId: string;
  displayName: string;
  capabilities: DataConnectionAgentProxyHello["capabilities"];
  connectedAt: string;
  lastSeenAt: string;
  channels: Set<string>;
}

interface PendingChannel {
  agentId: string;
  stream: AgentProxyTunnelDuplex;
  opened: boolean;
  expectedSequence: number;
}

export interface DataConnectionAgentProxyHub {
  accept(socket: WebSocket, authenticatedAgentId: string): void;
  openTunnel(request: DataConnectionAgentProxyTunnelRequest): Promise<Duplex>;
  listAgents(): DataConnectionAgentProxiesResponse;
  close(): void;
}

export function createDataConnectionAgentProxyHub(
  options: DataConnectionAgentProxyHubOptions = {}
): DataConnectionAgentProxyHub {
  const now = options.now ?? (() => new Date().toISOString());
  const channelId = options.channelId ?? randomUUID;
  const helloTimeoutMs = options.helloTimeoutMs ?? 5_000;
  const heartbeatIntervalMs = options.heartbeatIntervalMs ?? 15_000;
  const staleAfterMs = options.staleAfterMs ?? heartbeatIntervalMs * 3;
  const maxChannelsPerAgent = options.maxChannelsPerAgent ?? 256;
  const maxBufferedBytesPerTunnel = positiveInteger(
    options.maxBufferedBytesPerTunnel,
    MAX_AGENT_PROXY_TUNNEL_BUFFERED_BYTES
  );
  const connections = new Map<string, ProxyConnection>();
  const channels = new Map<string, PendingChannel>();
  const registering = new Set<WebSocket>();
  let closed = false;
  let roundRobin = 0;

  const closeChannel = (channel: string, reason: string, notifyAgent: boolean, outcome: "closed" | "failed") => {
    const pending = channels.get(channel);
    if (!pending) return;
    channels.delete(channel);
    connections.get(pending.agentId)?.channels.delete(channel);
    if (notifyAgent) send(connections.get(pending.agentId)?.socket, {
      kind: "data_connection_agent_proxy_close_tunnel",
      channelId: channel,
      reason
    });
    if (outcome === "failed") pending.stream.remoteError(new Error(reason));
    else pending.stream.remoteClose(reason);
  };

  const detach = (connection: ProxyConnection, reason: string) => {
    if (connections.get(connection.agentId) !== connection) return;
    connections.delete(connection.agentId);
    for (const id of connection.channels) closeChannel(id, reason, false, "failed");
    connection.channels.clear();
  };

  // The socket close acknowledgement can arrive after a replacement has connected.
  // Retire the old session and its tunnels before accepting a replacement.
  const online = (agentId: string, at: string) => {
    const connection = connections.get(agentId);
    if (!connection) return;
    const expired = Date.parse(at) - Date.parse(connection.lastSeenAt) >= staleAfterMs;
    if (!expired && connection.socket.readyState === WebSocket.OPEN) return connection;
    const reason = expired ? "Agent proxy heartbeat expired." : "Agent proxy disconnected.";
    detach(connection, reason);
    if (connection.socket.readyState === WebSocket.OPEN) connection.socket.close(1001, reason);
  };

  const handleAgentFrame = (connection: ProxyConnection, frame: DataConnectionAgentProxyAgentFrame) => {
    const at = now();
    if (connections.get(connection.agentId) !== connection || !online(connection.agentId, at)) return;
    if ("channelId" in frame && !connection.channels.has(frame.channelId)) return;
    connection.lastSeenAt = at;
    if (frame.kind === "data_connection_agent_proxy_pong") return;
    if (frame.kind === "data_connection_agent_proxy_tunnel_opened") {
      const pending = channels.get(frame.channelId);
      if (!pending || pending.agentId !== connection.agentId) return;
      pending.opened = true;
      pending.stream.remoteOpened();
      return;
    }
    if (frame.kind === "data_connection_agent_proxy_tunnel_data") {
      const pending = channels.get(frame.channelId);
      if (!pending || pending.agentId !== connection.agentId) return;
      if (!pending.opened) {
        closeChannel(frame.channelId, "Agent proxy sent data before opening the tunnel.", true, "failed");
        return;
      }
      if (frame.sequence !== pending.expectedSequence) {
        closeChannel(frame.channelId, "Agent proxy data sequence mismatch.", true, "failed");
        return;
      }
      const data = decodeTunnelData(frame.dataBase64);
      if (!data) {
        closeChannel(frame.channelId, "Agent proxy tunnel data is invalid or exceeds the frame limit.", true, "failed");
        return;
      }
      pending.expectedSequence += 1;
      if (!pending.stream.remoteData(data)) {
        closeChannel(frame.channelId, "Agent proxy tunnel exceeded its buffered data limit.", true, "failed");
      }
      return;
    }
    if (frame.kind === "data_connection_agent_proxy_tunnel_closed") {
      closeChannel(frame.channelId, frame.reason ?? "Remote source closed the tunnel.", false, "closed");
      return;
    }
    if (frame.kind === "data_connection_agent_proxy_tunnel_error") {
      closeChannel(frame.channelId, frame.message, false, "failed");
    }
  };

  const accept = (socket: WebSocket, authenticatedAgentId: string) => {
    socket.on("error", () => undefined);
    if (closed) {
      socket.close(1001, "Platform shutdown.");
      return;
    }
    registering.add(socket);
    let connection: ProxyConnection | undefined;
    const helloTimer = setTimeout(() => {
      if (registering.delete(socket)) socket.close(1008, "Agent proxy hello timed out.");
    }, helloTimeoutMs);
    helloTimer.unref?.();

    socket.on("message", (raw) => {
      if (closed || socket.readyState !== WebSocket.OPEN) return;
      const frame = parseFrame(raw.toString());
      if (!frame) {
        socket.close(1003, "Invalid Agent proxy frame.");
        return;
      }
      if (!connection) {
        if (!registering.delete(socket)) return;
        clearTimeout(helloTimer);
        if (frame.kind !== "data_connection_agent_proxy_hello") {
          socket.close(1008, "Agent proxy hello is required.");
          return;
        }
        if (frame.protocolVersion !== DATA_CONNECTION_AGENT_PROXY_PROTOCOL_VERSION
          || !frame.agentId.trim()
          || frame.agentId !== authenticatedAgentId
          || !frame.capabilities.includes("tcp_tunnel")) {
          send(socket, {
            kind: "data_connection_agent_proxy_rejected",
            code: frame.protocolVersion !== DATA_CONNECTION_AGENT_PROXY_PROTOCOL_VERSION ? "unsupported_protocol" : "invalid_hello",
            message: "Agent proxy protocol, authenticated identity, or TCP tunnel capability is invalid."
          });
          socket.close(1008, "Agent proxy hello rejected.");
          return;
        }
        const connectedAt = now();
        if (online(frame.agentId, connectedAt)) {
          send(socket, {
            kind: "data_connection_agent_proxy_rejected",
            code: "duplicate_agent",
            message: `Agent proxy ${frame.agentId} is already connected.`
          });
          socket.close(1008, "Duplicate Agent proxy.");
          return;
        }
        connection = {
          socket,
          agentId: frame.agentId,
          displayName: frame.displayName.trim() || frame.agentId,
          capabilities: [...frame.capabilities],
          connectedAt,
          lastSeenAt: connectedAt,
          channels: new Set()
        };
        connections.set(frame.agentId, connection);
        send(socket, {
          kind: "data_connection_agent_proxy_accepted",
          protocolVersion: DATA_CONNECTION_AGENT_PROXY_PROTOCOL_VERSION,
          agentId: frame.agentId,
          connectedAt,
          heartbeatIntervalMs
        });
        return;
      }
      handleAgentFrame(connection, frame as DataConnectionAgentProxyAgentFrame);
    });

    socket.on("close", () => {
      clearTimeout(helloTimer);
      registering.delete(socket);
      if (connection) detach(connection, "Agent proxy disconnected.");
    });
  };

  const heartbeat = setInterval(() => {
    const current = now();
    for (const connection of connections.values()) {
      if (!online(connection.agentId, current)) continue;
      send(connection.socket, {
        kind: "data_connection_agent_proxy_ping",
        nonce: randomUUID(),
        generatedAt: now()
      });
    }
  }, heartbeatIntervalMs);
  heartbeat.unref?.();

  return {
    accept,
    async openTunnel(request) {
      assertDataConnectionNetworkEgress({
        policy: request.policy,
        binding: request.binding,
        destination: request.destination
      });
      if (request.policy.mode !== "agent_proxy") {
        throw new Error(`Egress policy ${request.policy.policyId} is not an Agent proxy policy.`);
      }
      request.signal?.throwIfAborted();
      const at = now();
      const candidates = request.policy.agentIds
        .map((agentId) => online(agentId, at))
        .filter((candidate): candidate is ProxyConnection => Boolean(candidate))
        .filter((candidate) => candidate.capabilities.includes("tcp_tunnel")
          && candidate.channels.size < maxChannelsPerAgent);
      if (!candidates.length) throw new Error(`No online Agent proxy is assigned to egress policy ${request.policy.policyId}.`);
      const connection = candidates[roundRobin++ % candidates.length]!;
      const id = channelId();
      if (channels.has(id)) throw new Error("Agent proxy channel ID already in use.");
      const stream: AgentProxyTunnelDuplex = new AgentProxyTunnelDuplex(
        id,
        (dataFrame, callback) => send(connection.socket, dataFrame, callback),
        (reason) => {
          if (channels.get(id)?.stream === stream) closeChannel(id, reason, true, "closed");
        },
        request.signal,
        maxBufferedBytesPerTunnel
      );
      channels.set(id, { agentId: connection.agentId, stream, opened: false, expectedSequence: 0 });
      connection.channels.add(id);
      const openFrame: DataConnectionAgentProxyOpenTunnel = {
        kind: "data_connection_agent_proxy_open_tunnel",
        channelId: id,
        sourceId: request.sourceId,
        connectorId: request.connectorId,
        policy: request.policy,
        binding: request.binding,
        destination: request.destination,
        connectTimeoutMs: request.connectTimeoutMs ?? 10_000,
        idleTimeoutMs: request.idleTimeoutMs ?? 60_000
      };
      // Before handoff, only the opening promise can report errors to the caller.
      const openingError = () => {};
      stream.once("error", openingError);
      try {
        const opened = stream.opened(request.connectTimeoutMs ?? 10_000);
        const failOpening = (error?: Error) => {
          if (error && channels.get(id)?.stream === stream) closeChannel(id, error.message, false, "failed");
        };
        try {
          send(connection.socket, openFrame, failOpening);
        } catch (error) {
          failOpening(error instanceof Error ? error : new Error("Agent proxy open request failed."));
        }
        await opened;
        request.signal?.throwIfAborted();
        if (channels.get(id)?.stream !== stream) throw new Error("Agent proxy tunnel closed during opening.");
        stream.off("error", openingError);
        return stream;
      } catch (error) {
        if (channels.get(id)?.stream === stream) {
          closeChannel(id, error instanceof Error ? error.message : "Agent proxy tunnel failed to open.", true, "failed");
        }
        stream.destroy();
        throw error;
      }
    },
    listAgents() {
      const generatedAt = now();
      const agents: DataConnectionAgentProxyRecord[] = [...connections.values()]
        .filter((connection) => online(connection.agentId, generatedAt))
        .map((connection) => ({
          agentId: connection.agentId,
          displayName: connection.displayName,
          status: "online" as const,
          capabilities: [...connection.capabilities],
          connectedAt: connection.connectedAt,
          lastSeenAt: connection.lastSeenAt,
          activeTunnels: connection.channels.size,
          diagnostics: []
        }))
        .sort((left, right) => left.agentId.localeCompare(right.agentId));
      return { ok: true, kind: "data_connection_agent_proxies", generatedAt, agents };
    },
    close() {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      for (const socket of registering) socket.close(1001, "Platform shutdown.");
      registering.clear();
      for (const connection of connections.values()) connection.socket.close(1001, "Platform shutdown.");
      connections.clear();
      for (const channel of [...channels.keys()]) closeChannel(channel, "Platform shutdown.", false, "failed");
    }
  };
}

class AgentProxyTunnelDuplex extends Duplex {
  private openedResolve!: () => void;
  private openedReject!: (error: Error) => void;
  private readonly openedPromise = new Promise<void>((resolve, reject) => {
    this.openedResolve = resolve;
    this.openedReject = reject;
  });
  private outgoingSequence = 0;
  private remoteEnded = false;
  private socketTimeout?: ReturnType<typeof setTimeout>;
  private readonly abortFromSignal?: () => void;

  constructor(
    private readonly channelId: string,
    private readonly transmit: (
      frame: DataConnectionAgentProxyTunnelData,
      callback: (error?: Error) => void
    ) => void,
    private readonly closeRemote: (reason: string) => void,
    private readonly signal?: AbortSignal,
    private readonly maxBufferedBytes = MAX_AGENT_PROXY_TUNNEL_BUFFERED_BYTES
  ) {
    super();
    if (this.signal) {
      this.abortFromSignal = () => this.destroy(new Error("Agent proxy tunnel was aborted."));
      if (this.signal.aborted) this.abortFromSignal();
      else this.signal.addEventListener("abort", this.abortFromSignal, { once: true });
    }
  }

  opened(timeoutMs: number): Promise<void> {
    return Promise.race([
      this.openedPromise,
      new Promise<void>((_, reject) => {
        const timer = setTimeout(() => reject(new Error("Agent proxy tunnel open timed out.")), timeoutMs);
        timer.unref?.();
        this.openedPromise.finally(() => clearTimeout(timer)).catch(() => undefined);
      })
    ]);
  }

  remoteOpened(): void {
    this.openedResolve();
  }

  remoteData(data: Buffer): boolean {
    this.refreshSocketTimeout();
    if (this.destroyed || !data.length) return !this.destroyed;
    if (this.readableLength + data.length > this.maxBufferedBytes) return false;
    this.push(data);
    return true;
  }

  setNoDelay(_noDelay = true): this { return this; }
  setKeepAlive(_enable = false, _initialDelay = 0): this { return this; }
  ref(): this { return this; }
  unref(): this { return this; }
  setTimeout(timeoutMs: number, callback?: () => void): this {
    if (this.socketTimeout) clearTimeout(this.socketTimeout);
    if (timeoutMs > 0) {
      this.socketTimeout = setTimeout(() => {
        this.emit("timeout");
        callback?.();
      }, timeoutMs);
      this.socketTimeout.unref?.();
    }
    return this;
  }

  remoteClose(_reason: string): void {
    if (this.remoteEnded) return;
    this.remoteEnded = true;
    this.releaseListeners();
    this.openedReject(new Error(_reason));
    this.push(null);
  }

  remoteError(error: Error): void {
    this.openedReject(error);
    this.destroy(error);
  }

  override _read(): void {}

  override _write(chunk: Buffer | string, encoding: BufferEncoding, callback: (error?: Error | null) => void): void {
    const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding);
    this.refreshSocketTimeout();
    this.openedPromise.then(() => this.transmitData(data, 0, callback), callback);
  }

  override _final(callback: (error?: Error | null) => void): void {
    this.closeRemote("Foundry worker finished the source connection.");
    callback();
  }

  override _destroy(error: Error | null, callback: (error?: Error | null) => void): void {
    this.releaseListeners();
    this.closeRemote(error?.message ?? "Foundry worker closed the source connection.");
    callback(error);
  }

  private releaseListeners(): void {
    if (this.socketTimeout) clearTimeout(this.socketTimeout);
    this.socketTimeout = undefined;
    if (this.abortFromSignal) this.signal?.removeEventListener("abort", this.abortFromSignal);
  }

  private refreshSocketTimeout(): void {
    this.socketTimeout?.refresh();
  }

  private transmitData(
    data: Buffer,
    offset: number,
    callback: (error?: Error | null) => void
  ): void {
    if (this.destroyed || this.remoteEnded) {
      callback(new Error("Agent proxy tunnel is closed."));
      return;
    }
    if (offset >= data.length) {
      callback();
      return;
    }
    const nextOffset = Math.min(offset + MAX_AGENT_PROXY_TUNNEL_FRAME_BYTES, data.length);
    this.transmit({
      kind: "data_connection_agent_proxy_tunnel_data",
      channelId: this.channelId,
      sequence: this.outgoingSequence++,
      dataBase64: data.subarray(offset, nextOffset).toString("base64")
    }, (error) => {
      if (error) callback(error);
      else this.transmitData(data, nextOffset, callback);
    });
  }
}

function parseFrame(raw: string): DataConnectionAgentProxyAgentFrame | null {
  try {
    const value = JSON.parse(raw) as unknown;
    return isAgentFrame(value) ? value : null;
  } catch {
    return null;
  }
}

function isAgentFrame(value: unknown): value is DataConnectionAgentProxyAgentFrame {
  if (!isRecord(value) || typeof value.kind !== "string") return false;
  switch (value.kind) {
    case "data_connection_agent_proxy_hello":
      return value.protocolVersion === DATA_CONNECTION_AGENT_PROXY_PROTOCOL_VERSION
        && isBoundedString(value.agentId)
        && isBoundedString(value.displayName)
        && Array.isArray(value.capabilities)
        && value.capabilities.length <= 16
        && value.capabilities.every((capability) => capability === "tcp_tunnel")
        && isBoundedString(value.generatedAt);
    case "data_connection_agent_proxy_tunnel_opened":
      return isBoundedString(value.channelId) && isBoundedString(value.openedAt);
    case "data_connection_agent_proxy_tunnel_data":
      return isBoundedString(value.channelId)
        && Number.isSafeInteger(value.sequence)
        && (value.sequence as number) >= 0
        && typeof value.dataBase64 === "string";
    case "data_connection_agent_proxy_tunnel_closed":
      return isBoundedString(value.channelId)
        && isBoundedString(value.closedAt)
        && (value.reason === undefined || isBoundedString(value.reason));
    case "data_connection_agent_proxy_tunnel_error":
      return isBoundedString(value.channelId)
        && typeof value.code === "string"
        && AGENT_PROXY_ERROR_CODES.has(value.code)
        && isBoundedString(value.message);
    case "data_connection_agent_proxy_pong":
      return isBoundedString(value.nonce) && isBoundedString(value.generatedAt);
    default:
      return false;
  }
}

const AGENT_PROXY_ERROR_CODES = new Set([
  "egress_policy_blocked",
  "destination_blocked",
  "connect_failed",
  "idle_timeout",
  "channel_not_found",
  "protocol_error"
]);

function decodeTunnelData(value: string): Buffer | null {
  if (!value.length || value.length > Math.ceil(MAX_AGENT_PROXY_TUNNEL_FRAME_BYTES / 3) * 4) return null;
  if (value.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) return null;
  const decoded = Buffer.from(value, "base64");
  if (decoded.length > MAX_AGENT_PROXY_TUNNEL_FRAME_BYTES || decoded.toString("base64") !== value) return null;
  return decoded;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isBoundedString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= MAX_AGENT_PROXY_TEXT_FIELD_LENGTH;
}

function positiveInteger(value: number | undefined, fallback: number): number {
  return Number.isSafeInteger(value) && (value as number) > 0 ? value as number : fallback;
}

function send(socket: WebSocket | undefined, frame: object, callback?: (error?: Error) => void): void {
  if (!socket || socket.readyState !== WebSocket.OPEN) {
    callback?.(new Error("Agent proxy WebSocket is not open."));
    return;
  }
  socket.send(JSON.stringify(frame), callback);
}

export const platformDataConnectionAgentProxyHub = createDataConnectionAgentProxyHub();
