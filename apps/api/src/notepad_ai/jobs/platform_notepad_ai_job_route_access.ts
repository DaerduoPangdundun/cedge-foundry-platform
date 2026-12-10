import {isDeepStrictEqual} from "node:util";
import type {IncomingMessage} from "node:http";
import type {PlatformAuthRouteSession, PlatformAuthService, PlatformAuthUser} from "../../platform/identity/platform_auth.js";
import {intersectPlatformPrincipal} from "../../platform/identity/access/platform_principal_authority.js";
import {projectManageAccessElevation} from "../../platform/projects/access/platform_project_access_elevation.js";
import {HttpRouteError} from "../../http/route_helpers.js";
import {refreshRouteSession, routeSessionHasVerifiedIdentity, routeSessionTenantScope} from "../../http/route_session_auth.js";

/** Revalidate the presented transport credential; a fresh account lookup alone cannot prove a session or API key is still usable. */
export async function refreshNotepadAiJobRouteAccess(request: IncomingMessage, auth: PlatformAuthService,
  original: PlatformAuthRouteSession & {user: PlatformAuthUser}, namespace: string) {
  const fresh = await refreshRouteSession(request, auth);
  if (!routeSessionHasVerifiedIdentity(fresh) || !fresh.principal || !original.principal) throw new HttpRouteError("authentication required", 401);
  const before = routeSessionTenantScope(original), tenant = routeSessionTenantScope(fresh);
  if (fresh.principal.id !== fresh.user.userId || original.principal.id !== original.user.userId
    || fresh.user.userId !== original.user.userId || fresh.principal.id !== original.principal.id || fresh.principal.source !== original.principal.source
    || original.session?.sessionId !== undefined && fresh.session?.sessionId !== original.session.sessionId
    || tenant.organizationId !== before.organizationId || tenant.spaceId !== before.spaceId) throw new HttpRouteError("Notepad credential authority changed", 403);
  const principal = intersectPlatformPrincipal(fresh.principal, original.principal);
  const actor = fresh.user.userId;
  const manager = principal.permissions?.some(permission => permission === "project.manage" || permission === "platform.admin");
  const projectAccess = {actor, ...tenant, actorGroups: principal.groups ?? [], actorPermissions: principal.permissions ?? [], actorMarkingIds: principal.markingIds ?? [],
    ...(manager ? projectManageAccessElevation(actor) : {})};
  return {scope: {namespace, ...tenant}, actor, principal, projectAccess};
}
export function assertNotepadAiDeliveryAccess(previous: Awaited<ReturnType<typeof refreshNotepadAiJobRouteAccess>>, current: Awaited<ReturnType<typeof refreshNotepadAiJobRouteAccess>>) {
  if (!isDeepStrictEqual(previous.principal, current.principal)) throw new HttpRouteError("Notepad credential authority changed during the read", 403);
}
