import type { IncomingMessage, ServerResponse } from "node:http";
import { sendJson } from "../http/http.js";
import { sendRouteError } from "../http/route_helpers.js";
import type { PlatformVectorStoreService } from "../platform/vector-store/platform_vector_store.js";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  type PlatformAuthService
} from "../platform/identity/platform_auth.js";
import { requireRouteSessionPermission, routeSessionTenantScope } from "./route_auth.js";

interface VectorStoreRouteContext {
  vectorStore: PlatformVectorStoreService;
  auth?: PlatformAuthService;
}

export async function handleVectorStoreRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: VectorStoreRouteContext
): Promise<boolean> {
  try {
    if (request.method === "GET" && url.pathname === "/api/vector-store") {
      const session = await requireRouteSessionPermission(
        request,
        context.auth,
        PLATFORM_PERMISSION_PLATFORM_ADMIN,
        "vector store status access requires platform admin permission"
      );
      sendJson(response, await context.vectorStore.status(routeSessionTenantScope(session)));
      return true;
    }
  } catch (error) {
    sendRouteError(response, error);
    return true;
  }
  return false;
}
