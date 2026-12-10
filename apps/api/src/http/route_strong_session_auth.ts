import type { IncomingMessage } from "node:http";
import { platformAccountMeetsAccessPolicy } from "#shared/identity";
import type { PlatformAuthRouteSession, PlatformAuthService, PlatformAuthUser } from "../platform/identity/platform_auth.js";
import { HttpRouteError } from "./route_helpers.js";
import {
  requireRouteSessionPermission,
  routeSessionHasStrongAuthentication
} from "./route_session_auth.js";

export async function requireStrongRoutePermission(
  request: IncomingMessage,
  auth: PlatformAuthService | undefined,
  permission: string,
  message = `${permission} permission is required`
): Promise<PlatformAuthUser> {
  return (await requireStrongRouteSessionPermission(request, auth, permission, message)).user;
}

export async function requireStrongRouteSessionPermission(
  request: IncomingMessage,
  auth: PlatformAuthService | undefined,
  permission: string,
  message = `${permission} permission is required`
): Promise<PlatformAuthRouteSession & { user: PlatformAuthUser }> {
  const session = await requireRouteSessionPermission(request, auth, permission, message);
  requireStrongInteractiveAuthentication(session);
  return session;
}

export function requireStrongInteractiveAuthentication(session: PlatformAuthRouteSession): void {
  if (routeSessionHasStrongAuthentication(session) || platformAccountMeetsAccessPolicy(session)) return;
  throw new HttpRouteError("account security requirements are not met; register a passkey, use a policy-compliant password, or complete multi-factor authentication", 403);
}
