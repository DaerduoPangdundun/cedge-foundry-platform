import type { IncomingMessage, ServerResponse } from "node:http";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type { McpOAuthService } from "../platform/mcp/oauth/platform_mcp_oauth_contract.js";
import { bindMcpOAuthRequest, isMcpCredentialPath } from "../routes/mcp_oauth_access.js";
import { handleMcpOAuthRoutes } from "../routes/mcp_oauth.js";
import {doubaoPaths} from "../routes/mcp/doubao.js";
import { sendJson } from "./http.js";
import { routeErrorBody, routeErrorStatus } from "./route_helpers.js";
import { PLATFORM_MCP_HTTP_PATH, rejectInvalidPlatformMcpHttpBoundary, setPlatformMcpAuthenticationChallenge } from "./platform_mcp_http_security.js";

/** One credential boundary for the native routes and independent MCP clients. False means a response was delivered. */
export function createPlatformRouteAuthentication(context: { auth?: PlatformAuthService; oauth(): McpOAuthService | undefined }) {
  return async (request: IncomingMessage, response: ServerResponse, url: URL): Promise<boolean> => {
    if (isMcpCredentialPath(url.pathname)) response.setHeader("Cache-Control", "no-store");
    if (url.pathname === PLATFORM_MCP_HTTP_PATH && rejectInvalidPlatformMcpHttpBoundary(request, response)) return false;
    const oauth = context.oauth();
    if (doubaoPaths.has(url.pathname)) return true;
    if (oauth && await handleMcpOAuthRoutes(request, response, url, { oauth, auth: context.auth })) return false;
    let oauthAuthenticated = false;
    try {
      if (isMcpCredentialPath(url.pathname)) {
        if (oauth && rejectInvalidPlatformMcpHttpBoundary(request, response)) return false;
        oauthAuthenticated = await bindMcpOAuthRequest(request, url, { oauth, auth: context.auth });
      }
    } catch (error) {
      if (routeErrorStatus(error) === 401) setPlatformMcpAuthenticationChallenge(response, oauth);
      sendJson(response, routeErrorBody(error), routeErrorStatus(error)); return false;
    }
    if (context.auth && !oauthAuthenticated) {
      const authorization = await context.auth.authorizeRequest(request, url);
      if (!authorization.allowed) {
        if (!response.hasHeader("Cache-Control")) response.setHeader("Cache-Control", "private, no-store");
        if (url.pathname === PLATFORM_MCP_HTTP_PATH && (authorization.status ?? 401) === 401) setPlatformMcpAuthenticationChallenge(response, oauth);
        sendJson(response, authorization.body ?? { error: "authentication required" }, authorization.status ?? 401);
        return false;
      }
    }
    return true;
  };
}
