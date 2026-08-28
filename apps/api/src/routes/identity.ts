import type { IncomingMessage, ServerResponse } from "node:http";
import { sendJson } from "../http/http.js";
import type { PlatformIdentityService } from "../core/runtime/platform_runtime_services.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService
} from "../platform/identity/platform_auth.js";
import { requireRoutePermission } from "./route_auth.js";

interface IdentityRouteContext {
  identity: PlatformIdentityService;
  auth?: PlatformAuthService;
}

export async function handleIdentityRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: IdentityRouteContext
): Promise<boolean> {
  if (request.method === "GET" && url.pathname === "/api/runtime/identity") {
    await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_PLATFORM_ADMIN,
      "identity status requires platform admin permission"
    );
    sendJson(response, context.identity.status());
    return true;
  }

  if (request.method === "GET" && url.pathname === "/api/runtime/principal") {
    const user = await requireRoutePermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_PLATFORM_ADMIN,
      "principal resolution requires platform admin permission"
    );
    sendJson(response, context.identity.resolveRequestPrincipal(request, url, {
      id: user.userId,
      user: user.username,
      roles: user.roles,
      permissions: user.permissions
    }));
    return true;
  }

  return false;
}
