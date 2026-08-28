import type { IncomingMessage } from "node:http";
import type { PlatformAuthSessionResponse } from "#shared/identity";
import type { PlatformObjectDatasourceAccessProof } from "#shared/objects";
import type {
  PlatformIdentityService,
  PlatformObjectSetAccessMode,
  PlatformObjectSetAccessRequest,
  PlatformObjectSetPrincipal
} from "../core/runtime/platform_runtime_services.js";
import { HttpRouteError } from "../http/route_helpers.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import { normalizeObjectSetPrincipal } from "../platform/objects/platform_object_set_access.js";
import { projectContextFiltersFromUrl } from "../platform/projects/project_context_filtering.js";
import { requireRouteSessionUser, routeSessionTenantScope } from "./route_auth.js";

export interface RouteObjectSetPrincipalContext {
  auth?: PlatformAuthService;
  identity?: PlatformIdentityService;
}

const routeDatasourceAccess = new WeakMap<IncomingMessage, PlatformObjectDatasourceAccessProof>();

export function bindRouteObjectDatasourceAccess(
  request: IncomingMessage,
  proof: PlatformObjectDatasourceAccessProof | undefined
): void {
  if (proof) routeDatasourceAccess.set(request, proof);
  else routeDatasourceAccess.delete(request);
}

export async function routeObjectSetPrincipal(
  request: IncomingMessage,
  _url: URL,
  context: RouteObjectSetPrincipalContext
): Promise<PlatformObjectSetPrincipal> {
  const session = await requireRouteSessionUser(request, context.auth);
  return objectSetPrincipalFromSession(session);
}

export function objectSetPrincipalFromSession(
  session: PlatformAuthSessionResponse & { user: NonNullable<PlatformAuthSessionResponse["user"]> }
): PlatformObjectSetPrincipal {
  const tenant = routeSessionTenantScope(session);
  return normalizeObjectSetPrincipal({
    id: session.principal?.id ?? session.user.userId,
    displayName: session.principal?.displayName ?? session.user.displayName,
    roles: unique([
      ...(session.principal?.roles ?? []),
      ...session.user.roles
    ]),
    groups: unique([
      ...(session.principal?.groups ?? []),
      ...session.user.groups
    ]),
    permissions: unique([
      ...(session.principal?.permissions ?? []),
      ...session.user.permissions
    ]),
    organizationIds: unique([
      ...(session.principal?.organizationIds ?? []),
      ...(session.user.organizationId ? [session.user.organizationId] : []),
      tenant.organizationId
    ]),
    markingIds: unique(session.principal?.markingIds ?? []),
    classificationIds: unique(session.principal?.classificationIds ?? []),
    attributes: {
      ...(session.principal?.attributes ?? {}),
      userId: session.principal?.id ?? session.user.userId,
      organizationId: tenant.organizationId,
      spaceId: tenant.spaceId
    },
    source: session.principal?.source ?? "verified_session"
  });
}

export async function routeObjectSetAccessRequest(
  request: IncomingMessage,
  url: URL,
  mode: PlatformObjectSetAccessMode,
  context: RouteObjectSetPrincipalContext,
  principal?: PlatformObjectSetPrincipal
): Promise<PlatformObjectSetAccessRequest> {
  const session = await requireRouteSessionUser(request, context.auth);
  const tenant = routeSessionTenantScope(session);
  return {
    ...tenant,
    mode,
    principal: principal ?? objectSetPrincipalFromSession(session),
    ...objectSetAccessScopeFromUrl(url),
    ...(routeDatasourceAccess.get(request)
      ? { datasourceAccess: routeDatasourceAccess.get(request)! }
      : {})
  };
}

export async function routeObjectReadAccessRequest(
  request: IncomingMessage,
  url: URL,
  context: RouteObjectSetPrincipalContext
): Promise<PlatformObjectSetAccessRequest> {
  return routeObjectSetAccessRequest(request, url, "read", context);
}

function unique(values: string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

function objectSetAccessScopeFromUrl(url: URL): Pick<PlatformObjectSetAccessRequest, "projectId" | "resourceId" | "resourceType" | "scope"> {
  const filters = projectContextFiltersFromUrl(url);
  const scope = url.searchParams.get("scope")?.trim();
  return {
    ...filters,
    ...(scope === "all" || scope === "global" || scope === "project" ? { scope } : {})
  };
}
