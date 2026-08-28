import type { IncomingMessage } from "node:http";
import type {
  DeveloperApplicationRestrictionRequirement,
  DeveloperApplicationVerifiedContext
} from "#shared/developer-applications";
import { HttpRouteError } from "../http/route_helpers.js";
import type { DeveloperApplicationService } from "../platform/developer-applications/developer_application_service.js";
import { DEVELOPER_APPLICATION_TOKEN_HEADER } from "../platform/developer-applications/developer_application_token.js";
import type { PlatformAuthService } from "../platform/identity/platform_auth.js";
import { requireRouteSessionUser, routeSessionTenantScope } from "./route_auth.js";

export interface ApplicationRestrictionRouteContext {
  developerApplications?: DeveloperApplicationService;
  auth?: PlatformAuthService;
}

export function applicationTokenFromRequest(request: IncomingMessage): string | undefined {
  const value = request.headers[DEVELOPER_APPLICATION_TOKEN_HEADER];
  return (Array.isArray(value) ? value[0] : value)?.trim() || undefined;
}

export function requestHasApplicationToken(request: IncomingMessage): boolean {
  return Boolean(applicationTokenFromRequest(request));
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
  const session = await requireRouteSessionUser(request, context.auth);
  const tenant = routeSessionTenantScope(session);
  return context.developerApplications.authorizeToken(token, requirement, {
    actor: session.user.userId,
    actorGroups: [...new Set([...(session.principal?.groups ?? []), ...(session.user.groups ?? [])])],
    organizationId: tenant.organizationId,
    projectId: requirement.projectId,
    principalSource: session.principal?.source ?? "verified_session",
    spaceId: tenant.spaceId
  });
}

export function rejectApplicationTokenForUnsupportedRoute(
  request: IncomingMessage,
  message = "application token is not allowed for this endpoint"
): void {
  if (requestHasApplicationToken(request)) throw new HttpRouteError(message, 403);
}
