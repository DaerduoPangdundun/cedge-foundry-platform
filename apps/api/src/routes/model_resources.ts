import type { IncomingMessage, ServerResponse } from "node:http";
import { sendJson } from "../http/http.js";
import type {
  PlatformAuthService
} from "../platform/identity/platform_auth.js";
import { PLATFORM_PERMISSION_PLATFORM_ADMIN } from "../platform/identity/platform_auth.js";
import type { PlatformModelResourceRegistryService } from "../core/runtime/platform_runtime_services.js";
import { sendRouteError } from "../http/route_helpers.js";
import { requireRouteSessionPermission, routeSessionTenantScope } from "./route_auth.js";

interface ModelResourceRouteContext {
  modelResources: PlatformModelResourceRegistryService;
  auth?: PlatformAuthService;
}

export async function handleModelResourceRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: ModelResourceRouteContext
): Promise<boolean> {
  if (url.pathname !== "/api/model-resources") return false;
  if (request.method !== "GET") return false;
  try {
    const session = await requireRouteSessionPermission(
      request,
      context.auth,
      PLATFORM_PERMISSION_PLATFORM_ADMIN,
      "model resource registry access requires platform admin permission"
    );
    sendJson(response, await context.modelResources.registry(routeSessionTenantScope(session)));
  } catch (error) {
    sendRouteError(response, error);
  }
  return true;
}
