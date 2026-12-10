import type { IncomingMessage } from "node:http";
import type { DeveloperApplicationRuntimeBindingResponse } from "#shared/developer-applications";
import type { DeveloperApplicationRouteAccessContext } from "./developer_application_authorization_client_routes.js";
import type { DeveloperApplicationService, DeveloperApplicationAccessContext } from "../../platform/developer-applications/developer_application_service.js";
import { requireRouteSessionUser, routeSessionTenantScope } from "../route_auth.js";
import { HttpRouteError } from "../../http/route_helpers.js";

/** Locate within the verified tenant first, then check the actual project ACL. */
export async function resolveDeveloperApplicationRuntimeBinding(
  request: IncomingMessage, applicationId: string, semver: string | null,
  context: DeveloperApplicationRouteAccessContext & { developerApplications: DeveloperApplicationService },
  projectAccess: (projectId: string) => Promise<DeveloperApplicationAccessContext>,
): Promise<DeveloperApplicationRuntimeBindingResponse> {
  if (!context.auth) throw new HttpRouteError("authentication required", 401);
  const session = await requireRouteSessionUser(request, context.auth);
  const identity: DeveloperApplicationAccessContext = {
    ...routeSessionTenantScope(session), actor: session.user.userId,
    actorGroups: [...new Set([...(session.principal?.groups ?? []), ...(session.user.groups ?? [])])],
    actorPermissions: [...new Set([...(session.principal?.permissions ?? []), ...(session.user.permissions ?? [])])],
    actorMarkingIds: [...new Set([...(session.principal?.markingIds ?? []), ...(session.user.markingIds ?? [])])],
    principalSource: session.principal?.source ?? "verified_session",
  };
  const candidate = await context.developerApplications.get(applicationId, identity);
  if (!candidate) throw new HttpRouteError("application not found", 404);
  const access = await projectAccess(candidate.projectId);
  if (!access.organizationId || !access.spaceId
    || access.organizationId !== identity.organizationId || access.spaceId !== identity.spaceId)
    throw new HttpRouteError("application tenant scope mismatch", 403);
  const application = await context.developerApplications.get(applicationId, access);
  if (!application || application.status !== "active") throw new HttpRouteError("active application not found", 404);
  const versionId = semver ?? application.latestReadySdkVersion;
  if (!versionId) throw new HttpRouteError("application has no published SDK version", 409);
  const version = await context.developerApplications.getVersion(applicationId, versionId, access);
  if (!version || version.status !== "ready" || version.projectId !== application.projectId
    || version.applicationId !== applicationId) throw new HttpRouteError("published application version not found", 404);
  return {
    ok: true as const, kind: "developer_application_runtime_binding" as const,
    generatedAt: new Date().toISOString(),
    binding: {
      applicationId, projectId: application.projectId,
      organizationId: access.organizationId, spaceId: access.spaceId,
      applicationRevision: application.revision, semver: version.semver,
      snapshotSha256: version.snapshotSha256,
      selection: version.resourceManifest.selection,
    },
  };
}
