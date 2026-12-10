import type { IncomingMessage } from "node:http";
import type {
  DeveloperApplicationRestrictionRequirement,
  DeveloperApplicationVerifiedContext
} from "#shared/developer-applications";
import { HttpRouteError } from "../../http/route_helpers.js";
import type { DeveloperApplicationService } from "../../platform/developer-applications/developer_application_service.js";
import {applicationTokenFromRequest, requestHasApplicationToken} from "../../http/application_token_header.js";
export {applicationTokenFromRequest, requestHasApplicationToken} from "../../http/application_token_header.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import { requireRouteSessionUser, routeSessionTenantScope } from "../route_auth.js";
import {bindVerifiedPlatformObjectAccess} from "../../platform/identity/access/platform_verified_object_access.js";
import {bindToolRouteModelAccess} from "../capabilities/tool_model_access.js";
import type {PlatformObjectSetAccessRequest} from "#shared/objects";
import {intersectPlatformPrincipal} from "../../platform/identity/access/platform_principal_authority.js";

export interface ApplicationRestrictionRouteContext {
  developerApplications?: DeveloperApplicationService;
  auth?: PlatformAuthService;
}

export async function requireApplicationRestriction(
  request: IncomingMessage,
  requirement: DeveloperApplicationRestrictionRequirement,
  context: ApplicationRestrictionRouteContext
): Promise<DeveloperApplicationVerifiedContext | null> {
  const token = applicationTokenFromRequest(request);
  if (!token) return null;
  if (!context.developerApplications) {
    throw new HttpRouteError("application restriction service is unavailable", 503);
  }
  const exactOperation = requirement.operation === "platform.operation" || requirement.operation === "platform.operations.discover";
  const auth = exactOperation && context.auth ? { ...context.auth, currentSession: context.auth.currentSession.bind(context.auth) } : context.auth;
  const session = await requireRouteSessionUser(request, auth);
  const tenant = routeSessionTenantScope(session);
  const directoryPrincipal = exactOperation ? await auth?.resolveObjectSecurityPrincipal?.(session.user.userId, tenant) : session.principal;
  const principal = directoryPrincipal && session.principal ? intersectPlatformPrincipal(directoryPrincipal, session.principal) : undefined;
  if (exactOperation && (!principal || principal.id !== session.user.userId || session.principal?.source === "function_runtime")) {
    throw new HttpRouteError("Application operations require a current primary platform identity", 403);
  }
  const operationAccess: PlatformObjectSetAccessRequest = {...tenant, projectId: requirement.projectId, mode: "read", principal: principal ?? undefined};
  bindToolRouteModelAccess(request, context.auth, session, operationAccess, async () => undefined);
  return context.developerApplications.authorizeToken(token, requirement, bindVerifiedPlatformObjectAccess({
    actor: session.user.userId,
    actorGroups: principal?.groups ?? [],
    actorPermissions: principal?.permissions ?? [],
    actorMarkingIds: principal?.markingIds ?? [],
    organizationId: tenant.organizationId,
    projectId: requirement.projectId,
    principalSource: session.principal?.source ?? "verified_session",
    spaceId: tenant.spaceId
  }, operationAccess));
}

export function rejectApplicationTokenForUnsupportedRoute(
  request: IncomingMessage,
  message = "application token is not allowed for this endpoint"
): void {
  if (requestHasApplicationToken(request)) throw new HttpRouteError(message, 403);
}
