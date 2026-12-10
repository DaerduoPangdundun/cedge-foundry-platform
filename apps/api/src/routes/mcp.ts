import type { IncomingMessage, ServerResponse } from "node:http";
import { sendJson } from "../http/http.js";
import { handlePlatformMcpHttp } from "../http/platform_mcp_http.js";
import { PLATFORM_MCP_HTTP_PATH } from "../http/platform_mcp_http_security.js";
import { createAuthorizedMcpProtocolContext, type McpRouteContext } from "./mcp/mcp_context.js";
import {handleDoubaoRoutes} from './mcp/doubao.js';
import type {McpOAuthService} from '../platform/mcp/oauth/platform_mcp_oauth_contract.js';

export async function handleMcpRoutes(request: IncomingMessage, response: ServerResponse, url: URL, context: McpRouteContext & {oauth?: McpOAuthService}): Promise<boolean> {
  if (await handleDoubaoRoutes(request, response, url, context)) return true;
  if (url.pathname !== PLATFORM_MCP_HTTP_PATH && !url.pathname.startsWith(`${PLATFORM_MCP_HTTP_PATH}/`)) return false;
  if (url.pathname === PLATFORM_MCP_HTTP_PATH) {
    await handlePlatformMcpHttp(request, response, async () => {
      return createAuthorizedMcpProtocolContext(request, url, context);
    });
    return true;
  }
  if (request.method === "GET" && url.pathname === "/api/mcp/tool-surface") {
    const authorized = await createAuthorizedMcpProtocolContext(request, url, context);
    sendJson(response, await authorized.mcp.toolSurface(authorized.surfaceOptions));
    return true;
  }
  return false;
}
