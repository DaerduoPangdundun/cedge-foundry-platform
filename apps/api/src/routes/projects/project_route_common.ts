import type { IncomingMessage } from "node:http";
import type {
  PlatformProjectAccessOptions
} from "../../platform/projects/platform_project_contract.js";
import type {
  PlatformAuthRouteSession,
  PlatformAuthService,
  PlatformAuthUser
} from "../../platform/identity/platform_auth.js";
import { PLATFORM_PERMISSION_PROJECT_MANAGE } from "../../platform/identity/platform_auth.js";
import { projectManageAccessElevation } from "../../platform/projects/access/platform_project_access_elevation.js";
import {
  requireRouteSessionUser,
  routeSessionTenantScope,
  sessionHasPlatformPermission
} from "../route_auth.js";

export interface ProjectRouteActorContext {
  actor: string;
  actorGroups?: string[];
  organizationId: string;
  spaceId: string;
  user?: PlatformAuthUser;
  unrestricted: boolean;
}

export function contentDispositionFileName(fileName: string): string {
  const fallback = fileName
    .normalize("NFKD")
    .replace(/[^\x20-\x7E]/g, "_")
    .replace(/["\\\r\n]/g, "_") || "download";
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

export function textValue(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function projectRouteFallbackBranchNames(url: URL): string[] {
  const values = url.searchParams
    .getAll("fallbackBranchName")
    .map(textValue)
    .filter((value): value is string => Boolean(value));
  const csv = textValue(url.searchParams.get("fallbackBranchNames"));
  if (csv) {
    values.push(...csv.split(",").map(textValue).filter((value): value is string => Boolean(value)));
  }
  const uniqueValues = Array.from(new Set(values));
  if (uniqueValues.length > 20) {
    throw routeError("fallback branch names must contain at most 20 values", 400);
  }
  if (uniqueValues.some((value) => value.length > 256)) {
    throw routeError("fallback branch names must be at most 256 characters", 400);
  }
  return uniqueValues;
}

export async function projectRouteActorContext(
  request: IncomingMessage,
  _url: URL,
  auth: PlatformAuthService | undefined
): Promise<ProjectRouteActorContext> {
  const session = await requireRouteSessionUser(request, auth);
  const tenant = routeSessionTenantScope(session);
  return {
    actor: session.user.userId,
    ...tenant,
    user: session.user,
    actorGroups: uniqueProjectActorGroups([
      ...(session.principal?.groups ?? []),
      ...(session.user.groups ?? [])
    ]),
    unrestricted: projectSessionHasProjectManage(session)
  };
}

export function projectAccessOptions(actorContext: ProjectRouteActorContext): PlatformProjectAccessOptions {
  return {
    organizationId: actorContext.organizationId,
    spaceId: actorContext.spaceId,
    ...(actorContext.actor ? { actor: actorContext.actor } : {}),
    ...(actorContext.actorGroups?.length ? { actorGroups: actorContext.actorGroups } : {}),
    ...(actorContext.unrestricted ? projectManageAccessElevation(actorContext.actor) : {})
  };
}

export async function projectReadOptions(
  request: IncomingMessage,
  url: URL,
  auth: PlatformAuthService | undefined
): Promise<PlatformProjectAccessOptions> {
  if (auth) {
    return projectAccessOptions(await projectRouteActorContext(request, url, auth));
  }
  throw routeError("authentication required", 401);
}

export function routeError(message: string, status: number): Error & { status: number } {
  const error = new Error(message) as Error & { status: number };
  error.status = status;
  return error;
}

function uniqueProjectActorGroups(groups: string[]): string[] {
  return Array.from(new Set(groups.map(textValue).filter((value): value is string => Boolean(value))));
}

function projectSessionHasProjectManage(session: PlatformAuthRouteSession): boolean {
  return sessionHasPlatformPermission(session, PLATFORM_PERMISSION_PROJECT_MANAGE);
}
