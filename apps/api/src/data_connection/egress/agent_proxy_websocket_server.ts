import { createHash, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, Server as HttpServer } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocketServer } from "ws";
import type { DataConnectionAgentProxyHub } from "./agent_proxy_hub.js";

export interface DataConnectionAgentProxyWebSocketServerOptions {
  path?: string;
  claimTokenSha256ByAgentId?: Record<string, string>;
}

export interface DataConnectionAgentProxyWebSocketServer {
  close(): Promise<void>;
}

export function attachDataConnectionAgentProxyWebSocketServer(
  server: HttpServer,
  hub: DataConnectionAgentProxyHub,
  options: DataConnectionAgentProxyWebSocketServerOptions = {}
): DataConnectionAgentProxyWebSocketServer {
  const path = options.path ?? "/api/v1/data-connection/agent-proxy/tunnel";
  const tokenHashes = normalizeTokenHashes(options.claimTokenSha256ByAgentId
    ?? tokenHashesFromEnvironment(process.env.DATA_CONNECTION_AGENT_PROXY_CLAIM_TOKEN_SHA256_BY_AGENT_ID_JSON));
  const webSockets = new WebSocketServer({ noServer: true, maxPayload: 2 * 1024 * 1024 });
  const onUpgrade = (request: IncomingMessage, socket: Duplex, head: Buffer) => {
    const pathname = new URL(request.url ?? "/", "http://platform.local").pathname;
    if (pathname !== path) return;
    const authenticatedAgentId = authenticatedAgent(bearerToken(request.headers?.authorization), tokenHashes);
    if (!authenticatedAgentId) {
      socket.write("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
      socket.destroy();
      return;
    }
    webSockets.handleUpgrade(request, socket, head, (webSocket) => hub.accept(webSocket, authenticatedAgentId));
  };
  server.on("upgrade", onUpgrade);
  return {
    close: async () => {
      server.off("upgrade", onUpgrade);
      for (const client of webSockets.clients) client.close(1001, "Platform shutdown.");
      await new Promise<void>((resolve) => webSockets.close(() => resolve()));
    }
  };
}

function bearerToken(value: string | string[] | undefined): string | undefined {
  const header = Array.isArray(value) ? value[0] : value;
  const match = header?.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim();
}

function tokenHashesFromEnvironment(value: string | undefined): Record<string, string> {
  if (!value?.trim()) return {};
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  } catch {
    return {};
  }
}

function normalizeTokenHashes(values: Record<string, string>): Map<string, Buffer> {
  const hashes = new Map<string, Buffer>();
  for (const [agentId, value] of Object.entries(values)) {
    const normalizedAgentId = agentId.trim();
    const normalizedHash = value.trim().toLowerCase();
    if (normalizedAgentId && /^[a-f0-9]{64}$/.test(normalizedHash)) {
      hashes.set(normalizedAgentId, Buffer.from(normalizedHash, "utf8"));
    }
  }
  return hashes;
}

function authenticatedAgent(token: string | undefined, expectedHashes: Map<string, Buffer>): string | undefined {
  if (!token || !expectedHashes.size) return undefined;
  const actual = Buffer.from(createHash("sha256").update(token).digest("hex"), "utf8");
  for (const [agentId, expected] of expectedHashes) {
    if (actual.length === expected.length && timingSafeEqual(actual, expected)) return agentId;
  }
  return undefined;
}
