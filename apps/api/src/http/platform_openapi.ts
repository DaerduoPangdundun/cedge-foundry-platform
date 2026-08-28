import type { IncomingMessage, ServerResponse } from "node:http";
import { sendJson } from "./http.js";
import { PLATFORM_OPENAPI_DOCUMENT, PLATFORM_OPENAPI_SHA256 } from "./platform_openapi.generated.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import { requireRouteUser } from "../routes/route_auth.js";

export async function handlePlatformOpenApiRoute(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  auth: PlatformAuthService | undefined
): Promise<boolean> {
  if (request.method !== "GET" || url.pathname !== "/api/openapi.json") return false;
  await requireRouteUser(request, auth);
  response.setHeader("Cache-Control", "public, max-age=300, immutable");
  response.setHeader("ETag", `"${PLATFORM_OPENAPI_SHA256}"`);
  sendJson(response, PLATFORM_OPENAPI_DOCUMENT);
  return true;
}
