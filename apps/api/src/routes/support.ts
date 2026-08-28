import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  PlatformAdminContactRequest
} from "#shared";
import { platformSupportTenantScope } from "../core/runtime/runtime_env.js";
import { sendJson } from "../http/http.js";
import { HttpRouteError, readJsonBodyWithSchema, sendRouteError } from "../http/route_helpers.js";
import { requestHttpUrlSchema, requestRequiredTextSchema, requestStrictObject } from "../http/request_schema.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type { PlatformSupportService } from "../platform/support/platform_support_service.js";
import {
  readRouteSession,
  routeSessionHasVerifiedIdentity,
  routeSessionTenantScope
} from "./route_auth.js";

const platformAdminContactRequestSchema = requestStrictObject({
  contact: requestRequiredTextSchema.max(240).optional(),
  message: requestRequiredTextSchema.max(4_000),
  name: requestRequiredTextSchema.max(160).optional(),
  pageUrl: requestHttpUrlSchema.optional(),
  reason: z.enum(["access", "password", "registration", "technical", "other"]).optional(),
  source: requestRequiredTextSchema.max(120).optional(),
  subject: requestRequiredTextSchema.max(180).optional()
}) satisfies z.ZodType<PlatformAdminContactRequest>;

interface SupportRouteContext {
  auth?: PlatformAuthService;
  support: PlatformSupportService;
}

export async function handleSupportRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: SupportRouteContext
): Promise<boolean> {
  if (request.method === "POST" && url.pathname === "/api/support/admin-contact") {
    try {
      const body = await readJsonBodyWithSchema(request, platformAdminContactRequestSchema);
      const session = await optionalVerifiedSession(request, context.auth);
      const tenant = session ? routeSessionTenantScope(session) : platformSupportTenantScope();
      if (!tenant) {
        throw new HttpRouteError("public administrator contact tenant is not configured", 503);
      }
      const result = await context.support.createAdminContactRequest(body, {
        tenant,
        ...(session ? {
          actor: {
            userId: session.user?.userId,
            username: session.user?.username,
            email: session.user?.email,
            displayName: session.user?.displayName,
            principalId: session.principal?.id,
            principalSource: session.principal?.source
          }
        } : {}),
        userAgent: request.headers["user-agent"],
        ipAddress: request.socket.remoteAddress
      });
      sendJson(response, result, 201);
    } catch (error) {
      sendRouteError(response, error);
    }
    return true;
  }

  if (url.pathname.startsWith("/api/support")) {
    sendJson(response, { error: "support endpoint not found" }, 404);
    return true;
  }

  return false;
}

async function optionalVerifiedSession(request: IncomingMessage, auth: PlatformAuthService | undefined) {
  if (!auth) return null;
  try {
    const session = await readRouteSession(request, auth);
    return routeSessionHasVerifiedIdentity(session) ? session : null;
  } catch {
    return null;
  }
}
