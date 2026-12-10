import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { ConnectorServiceRuntime } from "./service_dispatch.js";
import { handleConnectorServiceHttpRequest, type ConnectorServiceHealthProbeResult } from "./service_http.js";

export interface ConnectorServiceServerOptions {
  host?: string;
  port?: number;
  bearerToken?: string;
  /** Optional deep health probe merged into every /health response. */
  healthProbe?: () => Promise<ConnectorServiceHealthProbeResult>;
  /** Exact GET-only document routes; empty by default. API authorization is unchanged. */
  publicPaths?: readonly string[];
  publicHandler?: (request: IncomingMessage, response: ServerResponse) => Promise<boolean>;
  authenticatedHandler?: (request: IncomingMessage, response: ServerResponse) => Promise<boolean>;
  withRequestExecution?: (request: IncomingMessage, response: ServerResponse, invoke: () => Promise<void>) => Promise<void>;
}

function requestBearerToken(request: IncomingMessage): string | undefined {
  const header = request.headers.authorization?.trim();
  if (!header) return undefined;
  const match = /^Bearer\s+(.+)$/iu.exec(header);
  return match?.[1]?.trim() || undefined;
}

function exactPublicPaths(paths: readonly string[] = []): Set<string> {
  if (!Array.isArray(paths) || paths.length > 16) throw new Error("Invalid connector public path whitelist.");
  const result = new Set<string>();
  for (let index = 0; index < paths.length; index++) {
    const path = paths[index];
    if (!Object.hasOwn(paths, index) || typeof path !== "string" || path.length > 256 || !path.startsWith("/")
      || path.startsWith("//") || /[\0*?#\\]/u.test(path) || new URL(path, "http://connector.invalid").pathname !== path || result.has(path))
      throw new Error("Connector public paths must be unique exact pathnames.");
    result.add(path);
  }
  return result;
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
  const publicPaths = exactPublicPaths(options.publicPaths), publicHandler = options.publicHandler;
  const server = createServer((request, response) => {
    const handle = async () => {
      if (request.method === "GET" && publicHandler && publicPaths.size) {
        const path = new URL(request.url ?? "/", "http://connector.invalid").pathname;
        if (publicPaths.has(path) && await publicHandler(request, response)) return;
      }
      if (requiredBearerToken && requestBearerToken(request) !== requiredBearerToken) {
        response.statusCode = 401;
        response.setHeader("content-type", "application/json");
        response.end(`${JSON.stringify({ error: "connector_service_unauthorized" })}\n`);
        return;
      }
      const invoke = async () => {
        if (await options.authenticatedHandler?.(request, response)) return;
        await handleConnectorServiceHttpRequest(service, request, response, { healthProbe: options.healthProbe });
      };
      await (options.withRequestExecution ? options.withRequestExecution(request, response, invoke) : invoke());
    };
    // A failed document or authenticated request never takes down the service.
    void handle().catch(() => {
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
