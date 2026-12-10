import type {IncomingMessage, ServerResponse} from "node:http";
import {z} from "zod";
import {sendJson} from "../http/http.js";
import {HttpRouteError, readJsonBodyWithLimitAndSchema, sendRouteError} from "../http/route_helpers.js";
import type {PlatformAuthService} from "../platform/identity/platform_auth.js";
import type {PlatformProjectService} from "../platform/projects/platform_project_contract.js";
import type {McpOutboundBroker} from "../platform/mcp/outbound/mcp_outbound_broker.js";
import {requireRouteSessionUser, routeSessionTenantScope} from "./route_auth.js";
import {routeObjectReadAccessRequest} from "./access/route_object_set_principal.js";
import {createRouteAipModelAccess} from "../http/route_aip_model_access.js";
import {rejectApplicationTokenForUnsupportedRoute} from "./applications/application_restrictions.js";
import {McpOutboundError} from "../platform/mcp/outbound/mcp_outbound_contract.js";

export interface McpOutboundRouteContext {mcpOutbound?: McpOutboundBroker; auth?: PlatformAuthService; projects?: PlatformProjectService}
const identifier = z.string().trim().min(1).max(512).refine(value => !/[\u0000-\u001f]/u.test(value));
const registration = z.object({endpoint: z.string().min(1).max(4096), toolNames: z.array(identifier).min(1).max(20),
  bearerToken: z.string().min(1).max(16_384).refine(value => !/[\r\n]/u.test(value)), expectedRevision: z.number().int().positive().nullable(),
  allowedPrincipalIds: z.array(identifier).max(99).optional(), allowedGroups: z.array(identifier).max(100).optional()}).strict();
const activation = z.object({enabled: z.boolean(), expectedRevision: z.number().int().positive()}).strict();
/** Management only. Business invocation uses the ordinary operation registry and its non-retained result contract. */
export async function handleMcpOutboundRoutes(request: IncomingMessage, response: ServerResponse, url: URL, context: McpOutboundRouteContext): Promise<boolean> {
  if (url.pathname !== "/api/mcp-outbound/connection") return false;
  response.setHeader("cache-control", "no-store");
  try {
    rejectApplicationTokenForUnsupportedRoute(request);
    if (!context.mcpOutbound || !context.auth) throw new HttpRouteError("Outbound MCP is not configured", 503);
    const session = await requireRouteSessionUser(request, context.auth);
    if (session.principal?.source !== "verified_session") throw new HttpRouteError("A verified account session is required for connection management", 403);
    const credential = createRouteAipModelAccess(request, context.auth, session), tenant = routeSessionTenantScope(session);
    const caller = {...tenant, actor: session.user.userId, access: await routeObjectReadAccessRequest(request, url, context),
      resolveCredential: () => credential.resolvePrincipal(session.user.userId, tenant)};
    if (request.method === "PUT") sendJson(response, await context.mcpOutbound.register(caller, await readJsonBodyWithLimitAndSchema(request, 48 * 1024, registration)));
    else if (request.method === "PATCH") {
      const input = await readJsonBodyWithLimitAndSchema(request, 4096, activation);
      sendJson(response, await context.mcpOutbound.setEnabled(caller, input.enabled, input.expectedRevision));
    } else if (request.method === "GET") sendJson(response, await context.mcpOutbound.inspectManagement(caller));
    else throw new HttpRouteError("Method not allowed", 405);
  } catch (error) {
    sendRouteError(response, error instanceof McpOutboundError ? new HttpRouteError("Outbound MCP management is unavailable in this scope", error.status) : error);
  }
  return true;
}
