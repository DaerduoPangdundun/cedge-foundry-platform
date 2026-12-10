import type {IncomingMessage} from "node:http";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import type {PlatformAuthService} from "../../platform/identity/platform_auth.js";
import {createRouteAipModelAccess} from "../../http/route_aip_model_access.js";
import {bindPlatformModelAccessContext} from "../../platform/model-resources/platform_model_access_context.js";
import {requestHasApplicationToken} from "../../http/application_token_header.js";
import {hasMcpOAuthRequest,captureMcpOAuthModelCredential,beginMcpOAuthNativeCadModelRefresh,consumeMcpOAuthNativeCadModelSession,
  type McpOAuthNativeCadModelRefresh} from '../mcp_oauth_access.js';
import {HttpRouteError} from '../../http/route_helpers.js';
import {intersectPlatformPrincipal} from '../../platform/identity/access/platform_principal_authority.js';

/** Execution and persisted-result reads retain the same primary credential and auxiliary restrictions. */
export function bindToolRouteModelAccess(request: IncomingMessage, auth: PlatformAuthService | undefined,
  session: Parameters<typeof createRouteAipModelAccess>[2], access: PlatformObjectSetAccessRequest,
  reauthorize: (refresh?: McpOAuthNativeCadModelRefresh) => Promise<void | McpOAuthNativeCadModelRefresh>): void {
  if (!auth || access.principal?.id !== session.user?.userId || !["verified_session", "api_key", "mcp_oauth"].includes(access.principal.source ?? "")) return;
  const original = createRouteAipModelAccess(request, auth, session);
  const scope = {projectId: access.projectId, resourceId: access.resourceId, resourceType: access.resourceType};
  async function refreshModelCredential() {
    const refresh = beginMcpOAuthNativeCadModelRefresh(request, auth!, scope);
    const refreshed = await reauthorize(refresh);
    if (refreshed !== undefined && refreshed !== refresh) throw new HttpRouteError("Model credential checkpoint changed", 403);
    return refreshed;
  }
  bindPlatformModelAccessContext(access, {...original,
    ...(original.resolveCredentialIdentity ? {resolveCredentialIdentity: async () => {
      await reauthorize();
      const identity = await original.resolveCredentialIdentity!();
      await reauthorize();
      return identity;
    }} : {}), resolvePrincipal: async (actor, tenant) => {
    const refreshed = await refreshModelCredential();
    const current = await original.resolvePrincipal(actor, tenant, refreshed ?? undefined);
    const closing = await refreshModelCredential();
    if (closing === undefined) return current;
    const principal = consumeMcpOAuthNativeCadModelSession(request, auth, closing).principal;
    if (!principal) throw new HttpRouteError("Model consumer authority unavailable", 403);
    return intersectPlatformPrincipal(current, principal);
  }}, hasMcpOAuthRequest(request) || auth.captureModelAuthorityCredential ? async () => {
    await reauthorize();
    const captured = hasMcpOAuthRequest(request) ? await captureMcpOAuthModelCredential(request) : await auth.captureModelAuthorityCredential!(request);
    await reauthorize();
    return captured;
  } : undefined, {additionalAuthority:requestHasApplicationToken(request)});
}
