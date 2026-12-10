import type { IncomingMessage } from "node:http";
import type { CodeProjectContext } from "#shared/code";
import { HttpRouteError } from "../../http/route_helpers.js";
import type { PlatformAuthService } from "../../platform/identity/platform_auth.js";
import type { PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import {
  requireRouteProjectAccess,
  type RouteProjectAccessMode,
  type RouteProjectAccessResult
} from "./route_project_access.js";

export interface CodeRouteProjectAccessContext {
  auth?: PlatformAuthService;
  projects?: PlatformProjectService;
}

export async function requireCodeRouteProjectAccess(
  request: IncomingMessage,
  context: CodeRouteProjectAccessContext,
  projectContext: CodeProjectContext | undefined,
  mode: RouteProjectAccessMode,
  area = "code"
): Promise<RouteProjectAccessResult> {
  const projectId = projectContext?.projectId?.trim();
  if (context.auth && !projectId) {
    throw new HttpRouteError(`${area} ${mode} access requires projectId`, 400);
  }
  return requireRouteProjectAccess(request, {
    auth: context.auth,
    projects: context.projects,
    scope: projectId ? { projectId } : {},
    mode,
    area
  });
}

export function routeCodeActor(access: RouteProjectAccessResult): string | undefined {
  return access.actor;
}
