import type { IncomingMessage, ServerResponse } from "node:http";
import { RUNTIME_NOTEPAD_RESOURCE_TYPE } from "#shared/notepad";
import { sendJson } from "../../http/http.js";
import { HttpRouteError, matchRoutePath, routeErrorStatus } from "../../http/route_helpers.js";
import type {
  PlatformProjectAccessOptions,
  PlatformProjectService
} from "../../platform/projects/platform_project_contract.js";
import {
  PLATFORM_PERMISSION_PROJECT_MANAGE,
  type PlatformAuthService
} from "../../platform/identity/platform_auth.js";
import {
  requireRouteSessionUser,
  routeSessionTenantScope,
  sessionHasPlatformPermission
} from "../../http/route_session_auth.js";
import type { PlatformNotepadCollaborationSessionService } from "./platform_notepad_collaboration_runtime.js";
import { projectManageAccessElevation } from "../../platform/projects/access/platform_project_access_elevation.js";

export interface PlatformNotepadCollaborationRouteContext {
  auth?: PlatformAuthService;
  projects: PlatformProjectService;
  collaboration: PlatformNotepadCollaborationSessionService;
}

export async function handlePlatformNotepadCollaborationRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: PlatformNotepadCollaborationRouteContext
): Promise<boolean> {
  const route = matchRoutePath(
    url,
    "/api/projects/:projectId/resources/:resourceId/notepad-collaboration-session"
  );
  if (!route || request.method !== "POST") return false;
  if (!context.auth) throw new HttpRouteError("authentication required", 401);
  if (!context.projects.getResource || !context.projects.authorizeResource) {
    throw new HttpRouteError("Notepad collaboration project authorization is unavailable", 503);
  }
  const session = await requireRouteSessionUser(request, context.auth);
  const tenant = routeSessionTenantScope(session);
  const actorGroups = uniqueText([
    ...(session.principal?.groups ?? []),
    ...(session.user.groups ?? [])
  ]);
  const projectManage = sessionHasPlatformPermission(session, PLATFORM_PERMISSION_PROJECT_MANAGE);
  const accessOptions: PlatformProjectAccessOptions = {
    actor: session.user.userId,
    actorGroups,
    ...tenant,
    ...(projectManage
      ? projectManageAccessElevation(session.user.userId)
      : {})
  };
  const { resource } = await context.projects.getResource(
    route.projectId,
    route.resourceId,
    accessOptions
  );
  if (resource.resourceType !== RUNTIME_NOTEPAD_RESOURCE_TYPE) {
    throw new HttpRouteError("project resource is not a Notepad document", 409);
  }
  let access: "read" | "write" = "write";
  try {
    await context.projects.authorizeResource(
      route.projectId,
      route.resourceId,
      "update",
      accessOptions
    );
  } catch (error) {
    if (routeErrorStatus(error) !== 403) throw error;
    access = "read";
  }
  sendJson(response, context.collaboration.issueSession({
    principalId: session.user.userId,
    actorGroups,
    projectManage,
    room: {
      organizationId: tenant.organizationId,
      spaceId: tenant.spaceId,
      projectId: route.projectId,
      documentId: route.resourceId
    },
    access
  }), 201);
  return true;
}

function uniqueText(values: string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}
