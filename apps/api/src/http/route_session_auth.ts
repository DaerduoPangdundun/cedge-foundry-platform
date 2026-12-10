import type { IncomingMessage } from "node:http";
import type { PlatformAuthSessionResponse } from "#shared/identity";
import {
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  hasPlatformPermission,
  type PlatformAuthRouteSession,
  type PlatformAuthService,
  type PlatformAuthUser
} from "../platform/identity/platform_auth.js";
import { HttpRouteError } from "./route_helpers.js";
import type { ResolvedPlatformTenantScope } from "../platform/tenancy/platform_tenant_scope.js";

interface RouteSessionCacheEntry {
  auth: PlatformAuthService;
  session: Promise<PlatformAuthRouteSession>;
}

const routeSessionCache = new WeakMap<IncomingMessage, RouteSessionCacheEntry>();
const verifiedCredentialResolvers = new WeakMap<IncomingMessage, { auth: PlatformAuthService; resolve: () => Promise<PlatformAuthSessionResponse> }>();

/** Server-only credential adapters bind an already verified transport request, never a client JSON field. */
export function bindVerifiedRouteCredential(request: IncomingMessage, auth: PlatformAuthService, resolve: () => Promise<PlatformAuthSessionResponse>): void {
  verifiedCredentialResolvers.set(request, { auth, resolve }); routeSessionCache.delete(request);
}
function resolveCredential(request: IncomingMessage, auth: PlatformAuthService, options?: { recordSeen?: false }) {
  const delegated = verifiedCredentialResolvers.get(request);
  return delegated?.auth === auth ? delegated.resolve() : auth.currentSession(request, { includeStatus: false, ...options });
}

export function readRouteSessionResponse(request: IncomingMessage, auth: PlatformAuthService): Promise<PlatformAuthSessionResponse> {
  const delegated = verifiedCredentialResolvers.get(request);
  return delegated?.auth === auth ? delegated.resolve() : auth.currentSession(request);
}

/** Present the already fenced grants during nested route authorization. */
export function authWithRouteSession(auth: PlatformAuthService, session: PlatformAuthRouteSession): PlatformAuthService {
  async function currentSession(request: IncomingMessage, options: { includeStatus: false }): Promise<PlatformAuthRouteSession>;
  async function currentSession(request: IncomingMessage): Promise<PlatformAuthSessionResponse>;
  async function currentSession(_request: IncomingMessage, options?: { includeStatus: false }): Promise<PlatformAuthRouteSession> {
    return options?.includeStatus === false ? session : { ...session, auth: session.auth ?? await auth.status() };
  }
  return { ...auth, currentSession };
}

/** Resolve one request-scoped auth snapshot for every route helper. */
export function readRouteSession(
  request: IncomingMessage,
  auth: PlatformAuthService
): Promise<PlatformAuthRouteSession> {
  const cached = routeSessionCache.get(request);
  if (cached?.auth === auth) return cached.session;
  const session = resolveCredential(request, auth);
  routeSessionCache.set(request, { auth, session });
  return session;
}

/** Delivery checkpoints must revalidate the original credential after asynchronous business or storage work. */
export function refreshRouteSession(request: IncomingMessage, auth: PlatformAuthService, options?: { recordSeen?: false }): Promise<PlatformAuthRouteSession> {
  const session = resolveCredential(request, auth, options);
  routeSessionCache.set(request, { auth, session });
  return session;
}

export async function requireRouteUser(
  request: IncomingMessage,
  auth: PlatformAuthService | undefined
): Promise<PlatformAuthUser> {
  return (await requireRouteSessionUser(request, auth)).user;
}

export async function requireRouteSessionUser(
  request: IncomingMessage,
  auth: PlatformAuthService | undefined
): Promise<PlatformAuthRouteSession & { user: PlatformAuthUser }> {
  if (!auth) {
    throw new HttpRouteError("authentication required", 401);
  }
  const session = await readRouteSession(request, auth);
  if (!routeSessionHasVerifiedIdentity(session)) {
    throw new HttpRouteError("authentication required", 401);
  }
  return session;
}

export async function requireRoutePermission(
  request: IncomingMessage,
  auth: PlatformAuthService | undefined,
  permission: string,
  message = `${permission} permission is required`
): Promise<PlatformAuthUser> {
  return (await requireRouteSessionPermission(request, auth, permission, message)).user;
}

export async function requireRouteSessionPermission(
  request: IncomingMessage,
  auth: PlatformAuthService | undefined,
  permission: string,
  message = `${permission} permission is required`
): Promise<PlatformAuthRouteSession & { user: PlatformAuthUser }> {
  if (!auth) {
    throw new HttpRouteError("authentication required", 401);
  }
  const session = await readRouteSession(request, auth);
  if (!routeSessionHasVerifiedIdentity(session)) {
    throw new HttpRouteError("authentication required", 401);
  }
  if (!sessionHasPlatformPermission(session, permission)) {
    throw new HttpRouteError(message, 403);
  }
  return session;
}

export function routeSessionHasStrongAuthentication(session: PlatformAuthRouteSession): boolean {
  if (session.principal?.source === "api_key" || session.principal?.source === "function_runtime") return true;
  return session.session?.assurance === "multi_factor"
    || session.session?.assurance === "phishing_resistant";
}

export function routeSessionHasVerifiedIdentity(
  session: PlatformAuthRouteSession
): session is PlatformAuthRouteSession & { user: PlatformAuthUser } {
  return session.authenticated === true
    && Boolean(session.user)
    && (
      session.principal?.source === "verified_session"
      || session.principal?.source === "api_key"
      || session.principal?.source === "function_runtime"
      || session.principal?.source === "mcp_oauth"
    );
}

export function routeSessionTenantScope(
  session: PlatformAuthRouteSession & { user: PlatformAuthUser }
): ResolvedPlatformTenantScope {
  const organizationId = (
    session.session?.organizationId
    ?? session.user.organizationId
    ?? ""
  ).trim();
  const spaceId = (
    session.session?.spaceId
    ?? session.user.defaultSpaceId
    ?? ""
  ).trim();
  if (!organizationId || !spaceId) {
    throw new HttpRouteError("authenticated tenant context is required", 401);
  }
  return { organizationId, spaceId };
}

export function sessionHasPlatformPermission(
  session: PlatformAuthRouteSession,
  permission: string
): boolean {
  const principalPermissions = (session.principal?.permissions ?? []).map((item) => item.toLowerCase());
  if (principalPermissions.length) {
    const permissions = new Set(principalPermissions);
    if (permissions.has(PLATFORM_PERMISSION_PLATFORM_ADMIN) || permissions.has(permission.toLowerCase())) {
      return true;
    }
  }
  if (session.principal?.source === "function_runtime" || session.principal?.source === "mcp_oauth") return false;
  return session.user ? hasPlatformPermission(session.user, permission) : false;
}
