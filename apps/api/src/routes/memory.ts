import type { IncomingMessage, ServerResponse } from "node:http";
import { sendJson } from "../http/http.js";
import { sendRouteError } from "../http/route_helpers.js";
import { handleMemoryGovernanceRoutes } from "./memory/memory_governance_routes.js";
import { handleMemoryLongTurnRoutes } from "./memory/memory_long_turn_routes.js";
import { memoryTenant, requireMemoryAdmin, type MemoryRouteContext } from "./memory/memory_route_common.js";


export async function handleMemoryRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: MemoryRouteContext
): Promise<boolean> {
  const { memory } = context;
  if (url.pathname !== "/api/memory" && !url.pathname.startsWith("/api/memory/")) {
    return false;
  }

  try {
    if (request.method === "GET" && url.pathname === "/api/memory") {
      const session = await requireMemoryAdmin(request, context.auth, "snapshot read");
      sendJson(response, await memory.snapshot(memoryTenant(session)));
      return true;
    }
    if (request.method === "GET" && url.pathname === "/api/memory/search") {
      const session = await requireMemoryAdmin(request, context.auth, "search");
      const query = url.searchParams.get("q") || "";
      sendJson(response, await memory.search(query, memoryTenant(session)));
      return true;
    }
    if (await handleMemoryGovernanceRoutes(request, response, url, context)) return true;
    if (await handleMemoryLongTurnRoutes(request, response, url, context)) return true;
    sendJson(response, { error: "memory endpoint not found" }, 404);
  } catch (error) {
    sendRouteError(response, error);
  }
  return true;
}
