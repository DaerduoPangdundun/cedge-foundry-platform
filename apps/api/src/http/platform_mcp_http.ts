import type { IncomingMessage, ServerResponse } from "node:http";
import { createMcpHandler, isInitializeRequest, ProtocolError, type Server, type CallToolResult, type ListToolsResult } from "@modelcontextprotocol/server";
import {PlatformMcpTasksServer} from "../platform/mcp/tasks/platform_mcp_tasks_server.js";
import {PLATFORM_MCP_TASKS_EXTENSION} from "../platform/mcp/tasks/platform_mcp_tasks_protocol.js";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { callPlatformMcpTool, type PlatformMcpProtocolContext } from "../platform/mcp/platform_mcp_protocol.js";
import { listPlatformMcpTools } from "../platform/mcp/platform_mcp_catalog.js";
import { PLATFORM_MCP_DISCOVERY_INSTRUCTIONS, PLATFORM_MCP_FOCUSED_CATALOG_INSTRUCTIONS } from "../platform/mcp/platform_mcp_discovery_contract.js";
import { listPlatformMcpResources, listPlatformMcpResourceTemplates, readPlatformMcpResource } from "../platform/mcp/platform_mcp_resources.js";
import { HttpBodyError, readBody, sendJson } from "./http.js";
import { routeErrorStatus, sendRouteError } from "./route_helpers.js";
import { logPlatformHttpError } from "./platform_http_observability.js";
import { PLATFORM_MCP_HTTP_BODY_LIMIT, rejectInvalidPlatformMcpHttpBoundary, setPlatformMcpAuthenticationChallenge } from "./platform_mcp_http_security.js";
import { PLATFORM_MCP_APPS_EXTENSION } from "../platform/mcp/apps/platform_mcp_apps_contract.js";
import { listPlatformMcpAppsResources, readPlatformMcpAppsResource } from "../platform/mcp/apps/platform_mcp_apps_resource.js";

const MCP_JSON_RPC_BATCH_PROTOCOL_VERSION = "2025-03-26";
const MAX_MCP_JSON_RPC_BATCH_SIZE = 100;
const MAX_MCP_JSON_RPC_BATCH_CONCURRENCY = 8;

/** Request-owned adapters avoid sharing credentials, tenants, protocol sessions or event buses. */
export async function handlePlatformMcpHttp(request: IncomingMessage, response: ServerResponse,
  authorize: () => Promise<PlatformMcpProtocolContext>): Promise<void> {
  if (rejectInvalidPlatformMcpHttpBoundary(request, response)) return;
  response.setHeader("Cache-Control", "no-store");
  const disconnected = new AbortController();
  const onDisconnect = () => { if (!response.writableEnded) disconnected.abort(); };
  response.once("close", onDisconnect);
  try { await serveExchange(request, response, authorize, disconnected.signal); }
  finally { response.off("close", onDisconnect); }
}

async function serveExchange(request: IncomingMessage, response: ServerResponse,
  authorize: () => Promise<PlatformMcpProtocolContext>, disconnected: AbortSignal): Promise<void> {
  let context: PlatformMcpProtocolContext;
  let parsedBody: unknown;
  try {
    disconnected.throwIfAborted();
    context = await authorize();
    disconnected.throwIfAborted();
    if (request.method === "POST") {
      const text = await readBody(request, PLATFORM_MCP_HTTP_BODY_LIMIT);
      disconnected.throwIfAborted();
      try { parsedBody = JSON.parse(text); }
      catch { sendJson(response, { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, 400); return; }
      if (Array.isArray(parsedBody)) {
        const batchError = legacyMcpBatchError(parsedBody, request.headers["mcp-protocol-version"]);
        if (batchError) {
          sendJson(response, { jsonrpc: "2.0", id: null, error: { code: -32600, message: batchError } }, 400);
          return;
        }
      }
    }
  } catch (error) {
    if (disconnected.aborted || response.destroyed) return;
    if (routeErrorStatus(error) === 401) setPlatformMcpAuthenticationChallenge(response);
    if (error instanceof HttpBodyError) sendJson(response, { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Request body is too large" } }, error.status);
    else sendRouteError(response, error);
    return;
  }
  const servers = new Set<Server>();
  let closingStarted = false;
  const report = () => logPlatformHttpError(new Error("MCP transport exchange failed"), { surface: "mcp" });
  const dispatch = createMcpRequestDispatcher(disconnected);
  const handler = createMcpHandler(async factory => {
    if (closingStarted || response.destroyed || disconnected.aborted) throw new Error("MCP exchange closed");
    // A modern instance serves one exchange. Only discovery serializes these capabilities;
    // ordinary calls retain the selected-tool/current-task checks in PlatformMcpTasksServer.
    const discoversCapabilities=Boolean(parsedBody&&typeof parsedBody==="object"&&!Array.isArray(parsedBody)
      &&"method" in parsedBody&&parsedBody.method==="server/discover");
    const tasksAvailable=factory.era==="modern"&&discoversCapabilities&&Boolean(await context.standardTasks?.isAvailable({signal:disconnected}));
    if(closingStarted||response.destroyed||disconnected.aborted)throw new Error("MCP exchange closed");
    const server = new PlatformMcpTasksServer({ name: "foundry-platform-mcp", version: "2.0.0" }, {
      capabilities: { tools: { listChanged: false }, ...(context.resources || context.apps ? { resources: {} } : {}),
        ...(tasksAvailable || context.apps ? { extensions: { ...(tasksAvailable ? { [PLATFORM_MCP_TASKS_EXTENSION]: {} } : {}), ...(context.apps ? { [PLATFORM_MCP_APPS_EXTENSION]: {} } : {}) } } : {}) },
      instructions: context.capabilityDiscovery ? (context.focusedToolCatalog ? PLATFORM_MCP_FOCUSED_CATALOG_INSTRUCTIONS : PLATFORM_MCP_DISCOVERY_INSTRUCTIONS)
        : "Use the authorized tool catalog. Business operations and read-only Ontology and Function tools share platform access controls."
    },{era:factory.era,exchange:context.standardTasks,request:factory.requestInfo,signal:disconnected});
    servers.add(server);
    server.setRequestHandler("tools/list", (rpc, extra) => dispatch(extra.mcpReq.signal, async signal =>
      await listPlatformMcpTools({ ...context, signal }, rpc.params) as ListToolsResult));
    server.setRequestHandler("tools/call", (rpc, extra) => dispatch(extra.mcpReq.signal, async signal =>
      await callPlatformMcpTool({ ...context, signal }, rpc.params) as CallToolResult));
    if (context.resources || context.apps) {
      server.setRequestHandler("resources/list", (rpc, extra) => dispatch(extra.mcpReq.signal, () => ({
        resources: [...listPlatformMcpResources(rpc.params).resources, ...listPlatformMcpAppsResources(context.apps)]
      })));
      server.setRequestHandler("resources/templates/list", (rpc, extra) => dispatch(extra.mcpReq.signal,
        () => listPlatformMcpResourceTemplates(context.resources, rpc.params)));
      server.setRequestHandler("resources/read", (rpc, extra) => dispatch(extra.mcpReq.signal, signal =>
        readPlatformMcpAppsResource(context.apps, rpc.params) ?? readPlatformMcpResource(context.resources, rpc.params, signal)));
    }
    return server;
  }, { legacy: "stateless", responseMode: "auto", maxRequestBodySize: PLATFORM_MCP_HTTP_BODY_LIMIT, onerror: report });
  let closing: Promise<unknown> | undefined;
  // All wire revisions use the same request-owned official SDK factory.
  const close = () => {
    closingStarted = true;
    return closing ??= Promise.allSettled([handler.close(), ...[...servers].map((server) => server.close())]);
  };
  const onClose = () => { void close(); };
  response.once("close", onClose);
  try {
    await toNodeHandler({ fetch: async (webRequest, options) => {
      const result = await handler.fetch(webRequest, options);
      const headers = new Headers(result.headers);
      headers.set("Cache-Control", "no-store");
      if (headers.get("Content-Type")?.startsWith("text/event-stream")) headers.set("X-Accel-Buffering", "no");
      return new Response(result.body, { status: result.status, statusText: result.statusText, headers });
    } }, { maxRequestBodySize: PLATFORM_MCP_HTTP_BODY_LIMIT, onerror: report })(request, response, parsedBody);
  }
  finally {
    response.off("close", onClose); await close();
    await Promise.allSettled([...servers].map((server) => server.close()));
  }
}

function legacyMcpBatchError(body: readonly unknown[], protocolVersion: string | string[] | undefined): string | undefined {
  if (body.length === 0 || body.length > MAX_MCP_JSON_RPC_BATCH_SIZE) {
    return `MCP JSON-RPC batches must contain between 1 and ${MAX_MCP_JSON_RPC_BATCH_SIZE} messages`;
  }
  // Without a version header, stateless legacy clients use 2025-03-26.
  if ((protocolVersion !== undefined && (typeof protocolVersion !== "string" || protocolVersion.trim() !== MCP_JSON_RPC_BATCH_PROTOCOL_VERSION))
    || body.some(message => isInitializeRequest(message) && message.params.protocolVersion !== MCP_JSON_RPC_BATCH_PROTOCOL_VERSION)) {
    return `MCP JSON-RPC batches require protocol version ${MCP_JSON_RPC_BATCH_PROTOCOL_VERSION}`;
  }
}

function createMcpRequestDispatcher(disconnected: AbortSignal) {
  // The SDK owns JSON-RPC framing. Each slot waits for its previous application handler to settle.
  const slots = Array.from({ length: MAX_MCP_JSON_RPC_BATCH_CONCURRENCY }, () => Promise.resolve());
  let next = 0;
  return <T>(requestSignal: AbortSignal, run: (signal: AbortSignal) => T | Promise<T>): Promise<T> => {
    const signal = AbortSignal.any([disconnected, requestSignal]);
    const index = next++ % slots.length;
    const result = slots[index]!.then(() => adaptProtocolError(async () => {
      signal.throwIfAborted();
      return run(signal);
    }));
    slots[index] = result.then(() => undefined, () => undefined);
    return result;
  };
}

async function adaptProtocolError<T>(run: () => Promise<T>): Promise<T> {
  try { return await run(); }
  catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    if (code === -32602 || code === -32002) throw new ProtocolError(code, (error as Error).message);
    throw new ProtocolError(-32603, "MCP operation failed");
  }
}
