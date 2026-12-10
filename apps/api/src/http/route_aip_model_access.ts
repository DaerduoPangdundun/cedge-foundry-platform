import {cadTimingSpan} from "../platform/cad/cad_timing.js";
import type {IncomingMessage} from "node:http";
import type {AipModelAccessContext} from "../aip_control/aip_control.js";
import type {PlatformAuthRouteSession, PlatformAuthService, PlatformAuthUser} from "../platform/identity/platform_auth.js";
import {intersectPlatformPrincipal} from "../platform/identity/access/platform_principal_authority.js";
import {HttpRouteError} from "./route_helpers.js";
import {refreshRouteSession, routeSessionHasVerifiedIdentity, routeSessionTenantScope} from "./route_session_auth.js";
import {resolveMcpOAuthCredentialIdentity, consumeMcpOAuthNativeCadModelSession,
  type McpOAuthNativeCadModelRefresh} from "../routes/mcp_oauth_access.js";

/** Bind model consumption to the original transport credential, never client-provided context. */
export function createRouteAipModelAccess(request: IncomingMessage, auth: PlatformAuthService,
  session: PlatformAuthRouteSession & {user: PlatformAuthUser}) {
  const original = structuredClone(session), tenant = routeSessionTenantScope(original);
  if (!original.principal || original.principal.id !== original.user.userId) throw new HttpRouteError("Verified model consumer is required", 403);
  const resolvePrincipal = async (actor: string, scope: Parameters<AipModelAccessContext['resolvePrincipal']>[1],
    refresh?: McpOAuthNativeCadModelRefresh) => {
      const fresh = refresh === undefined ? await refreshRouteSession(request, auth)
        : consumeMcpOAuthNativeCadModelSession(request, auth, refresh);
      if (!routeSessionHasVerifiedIdentity(fresh) || !fresh.principal || !auth.resolveObjectSecurityPrincipal) throw new HttpRouteError("Model consumer authentication required", 401);
      const currentTenant = routeSessionTenantScope(fresh);
      if (actor !== original.user.userId || scope.organizationId !== tenant.organizationId || scope.spaceId !== tenant.spaceId
        || fresh.user.userId !== actor || fresh.principal.id !== actor || fresh.principal.source !== original.principal!.source
        || original.session?.sessionId !== undefined && fresh.session?.sessionId !== original.session.sessionId
        || currentTenant.organizationId !== tenant.organizationId || currentTenant.spaceId !== tenant.spaceId) throw new HttpRouteError("Model consumer credential changed", 403);
      const current = await cadTimingSpan("route.principal.object", () => auth.resolveObjectSecurityPrincipal!(actor, tenant));
      if (!current || current.id !== actor) throw new HttpRouteError("Model consumer authority unavailable", 403);
      return intersectPlatformPrincipal(intersectPlatformPrincipal(current, fresh.principal), original.principal!);
    };
  const access: AipModelAccessContext & {resolvePrincipal: typeof resolvePrincipal} = {
    actorId: original.user.userId, ...tenant, principal: original.principal, resolvePrincipal};
  access.resolveCredentialIdentity = async () => {
    await access.resolvePrincipal(original.user.userId, tenant);
    if (original.principal?.source === "mcp_oauth") return resolveMcpOAuthCredentialIdentity(request);
    if (original.principal?.source !== "verified_session" || !original.session?.sessionId)
      throw new HttpRouteError("Original interactive credential identity is unavailable", 403);
    return {kind: "session", id: original.session.sessionId, ...(original.session.expiresAt ? {expiresAt: original.session.expiresAt} : {})};
  };
  return access;
}
