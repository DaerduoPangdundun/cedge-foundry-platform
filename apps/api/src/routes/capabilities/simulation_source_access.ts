import type {IncomingMessage} from "node:http";
import type {PlatformObjectSetAccessMode} from "#shared/objects";
import {routeObjectSetAccessRequest, type RouteObjectSetPrincipalContext} from "../access/route_object_set_principal.js";
import {requireRouteSessionUser} from "../route_auth.js";
import {createRouteAipModelAccess} from "../../http/route_aip_model_access.js";
import {bindPlatformModelAccessContext} from "../../platform/model-resources/platform_model_access_context.js";
/** Transport-only original credential binding; no actor-to-user authority reconstruction. */
export async function simulationRouteObjectSetAccessRequest(request: IncomingMessage, url: URL, mode: PlatformObjectSetAccessMode, context: RouteObjectSetPrincipalContext) {
  const access = await routeObjectSetAccessRequest(request, url, mode, context);
  if (context.auth?.resolveObjectSecurityPrincipal) {
    const session = await requireRouteSessionUser(request, context.auth);
    bindPlatformModelAccessContext(access, createRouteAipModelAccess(request, context.auth, session));
  }
  return access;
}
