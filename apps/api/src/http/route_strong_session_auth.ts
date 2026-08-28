import type { IncomingMessage } from "node:http";
import type { PlatformAuthSessionResponse } from "#shared/identity";
import type { PlatformAuthService, PlatformAuthUser } from "../platform/identity/platform_auth.js";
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
): Promise<PlatformAuthSessionResponse & { user: PlatformAuthUser }> {
  const session = await requireRouteSessionPermission(request, auth, permission, message);
  requireStrongInteractiveAuthentication(session);
  return session;
}

export function requireStrongInteractiveAuthentication(session: PlatformAuthSessionResponse): void {
  if (routeSessionHasStrongAuthentication(session)) return;
  throw new HttpRouteError("strong authentication is required; use a passkey or complete multi-factor authentication", 403);
}
