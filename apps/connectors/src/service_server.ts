import { createServer, type IncomingMessage, type Server } from "node:http";
import type { ConnectorServiceRuntime } from "./service_dispatch.js";
import { handleConnectorServiceHttpRequest, type ConnectorServiceHealthProbeResult } from "./service_http.js";

export interface ConnectorServiceServerOptions {
  host?: string;
  port?: number;
  bearerToken?: string;
  /** Optional deep health probe merged into every /health response. */
  healthProbe?: () => Promise<ConnectorServiceHealthProbeResult>;
}

function requestBearerToken(request: IncomingMessage): string | undefined {
  const header = request.headers.authorization?.trim();
  if (!header) return undefined;
  const match = /^Bearer\s+(.+)$/iu.exec(header);
  return match?.[1]?.trim() || undefined;
}

export interface StartedConnectorServiceServer {
  host: string;
  port: number;
  url: string;
  server: Server;
  close(): Promise<void>;
}

export async function startConnectorServiceServer(
  service: ConnectorServiceRuntime,
  options: ConnectorServiceServerOptions = {}
): Promise<StartedConnectorServiceServer> {
  const host = options.host ?? "127.0.0.1";
  const requestedPort = options.port ?? 0;
  const requiredBearerToken = options.bearerToken?.trim();
  const server = createServer((request, response) => {
    if (requiredBearerToken && requestBearerToken(request) !== requiredBearerToken) {
      response.statusCode = 401;
      response.setHeader("content-type", "application/json");
      response.end(`${JSON.stringify({ error: "connector_service_unauthorized" })}\n`);
      return;
    }
    // A single failed request must never take down the service process: the
    // client socket may already be destroyed, so fall back to a hard destroy.
    handleConnectorServiceHttpRequest(service, request, response, {
      healthProbe: options.healthProbe
    }).catch(() => {
      if (!response.destroyed && !response.writableEnded) {
        response.destroy();
      }
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(requestedPort, host, () => {
      server.off("error", reject);
      resolve();
    });
  });

  const address = server.address();
  if (!address || typeof address === "string") {
    await closeServer(server);
    throw new Error("Connector service server did not bind to a TCP address.");
  }

  return {
    host,
    port: address.port,
    url: `http://${host}:${address.port}`,
    server,
    close: () => closeServer(server)
  };
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((err) => err ? reject(err) : resolve());
  });
}
