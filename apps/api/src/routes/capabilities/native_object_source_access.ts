import type {IncomingMessage} from "node:http";
import type {PlatformObjectSetAccessMode, PlatformObjectSetPrincipal} from "#shared/objects";
import {routeObjectSetAccessRequest, type RouteObjectSetPrincipalContext} from "../access/route_object_set_principal.js";
import {requireRouteSessionUser} from "../route_auth.js";
import {createRouteAipModelAccess} from "../../http/route_aip_model_access.js";
import {requestHasApplicationToken} from "../../http/application_token_header.js";
import {bindPlatformModelAccessContext} from "../../platform/model-resources/platform_model_access_context.js";

/** Native Object/Action routes retain their actual transport identity. Formal
 * operation SDK calls use their existing primary-plus-auxiliary binder; a
 * legacy auxiliary token cannot be reduced to a primary-only source lease. */
export async function nativeObjectSourceRouteAccessRequest(request: IncomingMessage, url: URL,
  mode: PlatformObjectSetAccessMode, context: RouteObjectSetPrincipalContext, principal?: PlatformObjectSetPrincipal) {
  const access = await routeObjectSetAccessRequest(request, url, mode, context, principal);
  if (context.auth?.resolveObjectSecurityPrincipal && !requestHasApplicationToken(request)
    && ["verified_session", "api_key", "mcp_oauth"].includes(access.principal?.source ?? "")) {
    const session = await requireRouteSessionUser(request, context.auth), auth = context.auth;
    bindPlatformModelAccessContext(access, createRouteAipModelAccess(request, auth, session),
      auth.captureModelAuthorityCredential ? () => auth.captureModelAuthorityCredential!(request) : undefined);
  }
  return access;
}

export function nativeObjectSourceRouteReadAccessRequest(request: IncomingMessage, url: URL, context: RouteObjectSetPrincipalContext) {
  return nativeObjectSourceRouteAccessRequest(request, url, "read", context);
}
