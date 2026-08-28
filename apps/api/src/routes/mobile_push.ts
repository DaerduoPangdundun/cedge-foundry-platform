import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import type {
  PlatformMobilePushRegistrationRequest,
  PlatformMobilePushUnregisterRequest
} from "#shared";
import { sendJson } from "../http/http.js";
import {
  HttpRouteError,
  matchRoutePath,
  readJsonBodyWithSchema,
  sendRouteError
} from "../http/route_helpers.js";
import {
  requestOptionalTextSchema,
  requestRequiredTextSchema,
  requestStrictObject
} from "../http/request_schema.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type { PlatformMobilePushService } from "../platform/mobile/platform_mobile_push_service.js";
import { requireRouteSessionUser, routeSessionTenantScope } from "./route_auth.js";

export const platformMobilePushRegistrationSchema = requestStrictObject({
  deviceId: requestRequiredTextSchema.max(200),
  appId: requestRequiredTextSchema.max(240),
  provider: z.enum(["apns", "fcm"]),
  environment: z.enum(["production", "sandbox"]),
  token: requestRequiredTextSchema.min(16).max(4_096),
  appVersion: requestOptionalTextSchema(80),
  locale: requestOptionalTextSchema(80),
  timeZone: requestOptionalTextSchema(120),
  topics: z.array(requestRequiredTextSchema.max(160)).max(50).optional()
}).superRefine((value, context) => {
  if (value.provider === "apns" && !/^[A-Fa-f0-9]{64}$/u.test(value.token)) {
    context.addIssue({ code: "custom", path: ["token"], message: "APNs device token must be 64 hexadecimal characters" });
  }
}) satisfies z.ZodType<PlatformMobilePushRegistrationRequest>;

export const platformMobilePushUnregisterSchema = requestStrictObject({
  expectedUpdatedAt: requestRequiredTextSchema.datetime({ offset: true })
}) satisfies z.ZodType<PlatformMobilePushUnregisterRequest>;

interface MobilePushRouteContext {
  auth?: PlatformAuthService;
  push: PlatformMobilePushService;
}

export async function handleMobilePushRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: MobilePushRouteContext
): Promise<boolean> {
  if (!/^\/api\/mobile\/push-registrations(?:\/|$)/u.test(url.pathname)) return false;
  try {
    const session = await requireNativeMobileSession(request, context.auth);
    const tenant = routeSessionTenantScope(session);
    const actor = {
      userId: session.user.userId,
      username: session.user.username,
      displayName: session.user.displayName
    };
    if (request.method === "PUT" && url.pathname === "/api/mobile/push-registrations") {
      const body = await readJsonBodyWithSchema(request, platformMobilePushRegistrationSchema);
      if (body.deviceId !== session.session!.nativeDevice!.deviceId) {
        throw new HttpRouteError("push registration device does not match the authenticated native session", 403);
      }
      if (session.session!.nativeDevice!.appId && body.appId !== session.session!.nativeDevice!.appId) {
        throw new HttpRouteError("push registration app does not match the authenticated native session", 403);
      }
      sendJson(response, await context.push.register(body, actor, tenant));
      return true;
    }
    if (request.method === "GET" && url.pathname === "/api/mobile/push-registrations") {
      sendJson(response, await context.push.list(actor, tenant));
      return true;
    }
    const matched = matchRoutePath(url, "/api/mobile/push-registrations/:registrationId");
    if (request.method === "DELETE" && matched) {
      const body = await readJsonBodyWithSchema(request, platformMobilePushUnregisterSchema);
      sendJson(response, await context.push.unregister(matched.registrationId, body.expectedUpdatedAt, actor, tenant));
      return true;
    }
    sendJson(response, { error: "mobile push endpoint not found" }, 404);
  } catch (error) {
    sendRouteError(response, error);
  }
  return true;
}

async function requireNativeMobileSession(request: IncomingMessage, auth: PlatformAuthService | undefined) {
  const session = await requireRouteSessionUser(request, auth);
  if (
    session.principal?.source !== "verified_session"
    || session.session?.credentialSource !== "bearer"
    || !session.session.nativeDevice?.deviceId
  ) {
    throw new HttpRouteError("a device-bound native Bearer session is required", 403);
  }
  return session;
}
