import type { IncomingMessage, ServerResponse } from "node:http";
import { sendJson } from "../http/http.js";
import {
  HttpRouteError,
  readJsonBodyWithSchema,
  sendRouteError
} from "../http/route_helpers.js";
import { requestStrictObject } from "../http/request_schema.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import type { PlatformMobileWorkspaceProvisioningService } from "../platform/mobile/platform_mobile_workspace_provisioning_service.js";
import { requireRouteSessionUser, routeSessionTenantScope } from "./route_auth.js";

const mobileWorkspaceProvisioningEmptyBodySchema = requestStrictObject({});

interface MobileWorkspaceProvisioningRouteContext {
  auth?: PlatformAuthService;
  provisioning: PlatformMobileWorkspaceProvisioningService;
}

export async function handleMobileWorkspaceProvisioningRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: MobileWorkspaceProvisioningRouteContext
): Promise<boolean> {
  if (url.pathname !== "/api/mobile/workspace-provisioning") return false;
  try {
    const session = await requireNativeProvisioningSession(request, context.auth);
    const nativeDevice = session.session!.nativeDevice!;
    const tenant = routeSessionTenantScope(session);
    const provisioningContext = {
      appId: nativeDevice.appId!,
      actor: {
        userId: session.user.userId,
        username: session.user.username,
        displayName: session.user.displayName,
        groups: Array.from(new Set([
          ...(session.principal?.groups ?? []),
          ...(session.user.groups ?? [])
        ])),
        permissions: Array.from(new Set([
          ...(session.principal?.permissions ?? []),
          ...(session.user.permissions ?? [])
        ]))
      },
      ...tenant
    };
    if (request.method === "GET" && url.pathname === "/api/mobile/workspace-provisioning") {
      sendJson(response, await context.provisioning.status(provisioningContext));
      return true;
    }
    if (request.method === "POST" && url.pathname === "/api/mobile/workspace-provisioning") {
      // Strictly empty by design. Product, version, and project configuration
      // come only from the server-side app entitlement policy.
      await readJsonBodyWithSchema(request, mobileWorkspaceProvisioningEmptyBodySchema);
      sendJson(response, await context.provisioning.provision(provisioningContext));
      return true;
    }
    sendJson(response, { error: "mobile workspace provisioning endpoint not found" }, 404);
  } catch (error) {
    sendRouteError(response, error);
  }
  return true;
}

async function requireNativeProvisioningSession(
  request: IncomingMessage,
  auth: PlatformAuthService | undefined
) {
  const session = await requireRouteSessionUser(request, auth);
  if (
    session.principal?.source !== "verified_session"
    || session.session?.credentialSource !== "bearer"
    || !session.session.nativeDevice?.deviceId
    || !session.session.nativeDevice.appId
  ) {
    throw new HttpRouteError("an app-bound native Bearer session is required", 403);
  }
  return session;
}
