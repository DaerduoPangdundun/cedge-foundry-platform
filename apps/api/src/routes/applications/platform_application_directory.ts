import type { IncomingMessage, ServerResponse } from "node:http";
import {
  PLATFORM_FREE_APPLICATION_RESOURCE_TYPE,
  type PlatformApplicationDirectoryEntry,
  type PlatformApplicationDirectoryResponse,
  type PlatformApplicationLaunchResponse,
  type PlatformFreeApplicationPublication
} from "#shared/applications";
import type { PlatformProjectResourceRecord } from "#shared/projects";
import { sendJson } from "../../http/http.js";
import { HttpRouteError, matchRoutePath, routeErrorStatus } from "../../http/route_helpers.js";
import { PLATFORM_PERMISSION_PROJECT_MANAGE } from "../../platform/identity/platform_auth.js";
import { projectManageAccessElevation } from "../../platform/projects/access/platform_project_access_elevation.js";
import type { PlatformProjectAccessOptions, PlatformProjectRecord, PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import { freeApplicationPublication, resolveFreeApplicationBridge } from "../../platform/applications/publication/free_application_publication.js";
import { requireRouteSessionUser, routeSessionTenantScope, sessionHasPlatformPermission } from "../route_auth.js";
import { requireRouteProjectAccess } from "../access/route_project_access.js";
import type { FreeApplicationRouteContext } from "../free_applications.js";

interface ResolvedApplication {
  entry: PlatformApplicationDirectoryEntry;
  publication: PlatformFreeApplicationPublication;
  resource: PlatformProjectResourceRecord;
}
const DIRECTORY_PROVENANCE = { source: "platform.application-directory" } as const;

/** Project resources own code and publication; the platform only provides authorized discovery. */
export async function handlePlatformApplicationDirectoryRoutes(request: IncomingMessage, response: ServerResponse, url: URL, context: FreeApplicationRouteContext): Promise<boolean> {
  const launchRoute = matchRoutePath(url, "/api/apps/directory/:slug/launch");
  if (url.pathname !== "/api/apps/directory" && !launchRoute) return false;
  if (request.method !== "GET") throw new HttpRouteError("application directory endpoint not found", 404);
  const session = await requireRouteSessionUser(request, context.auth);
  if (!context.projects) throw new HttpRouteError("application directory project service is unavailable", 503);
  const options: PlatformProjectAccessOptions = {
    actor: session.user.userId,
    ...routeSessionTenantScope(session),
    actorGroups: [...new Set([...(session.user.groups ?? []), ...(session.principal?.groups ?? [])])],
    actorPermissions: [...new Set([...(session.user.permissions ?? []), ...(session.principal?.permissions ?? [])])],
    actorMarkingIds: [...new Set([...(session.user.markingIds ?? []), ...(session.principal?.markingIds ?? [])])],
    ...(sessionHasPlatformPermission(session, PLATFORM_PERMISSION_PROJECT_MANAGE) ? projectManageAccessElevation(session.user.userId) : {})
  };
  const projects = await directoryProjects(context.projects, options);
  const applications: ResolvedApplication[] = [];
  for (const project of projects) {
    const resources = await directoryResources(context.projects, project.projectId, options);
    for (const candidate of resources) {
      try {
        const access = await requireRouteProjectAccess(request, { ...context, scope: { projectId: project.projectId, resourceId: candidate.resourceId, resourceType: PLATFORM_FREE_APPLICATION_RESOURCE_TYPE }, area: "application" });
        // The bounded directory projection intentionally omits publication
        // metadata. Resolve it from the canonical, independently authorized
        // resource instead of assuming caller-selected metadata survives it.
        const resource = access.resource!;
        const publication = freeApplicationPublication(resource);
        if (!publication || (launchRoute && publication.slug !== launchRoute.slug)) continue;
        const entry: PlatformApplicationDirectoryEntry = {
          slug: publication.slug,
          title: publication.title,
          description: publication.description,
          experience: "react",
          maturity: publication.maturity,
          publicationStatus: "published",
          availability: "available",
          launchPath: `/apps/${publication.slug}`
        };
        try {
          await resolveFreeApplicationBridge({ projects: context.projects, agents: context.agents, projectId: project.projectId, access: access.accessOptions, bridge: publication.bridge });
        } catch (error) {
          if (routeErrorStatus(error) === 403) continue;
          if (![404, 409, 410, 422].includes(routeErrorStatus(error))) throw error;
          entry.availability = "unavailable";
          entry.unavailableReason = routeErrorStatus(error) === 422 ? "configuration_invalid" : "binding_unavailable";
        }
        applications.push({ entry, publication, resource });
      } catch (error) {
        if (![403, 404, 410].includes(routeErrorStatus(error))) throw error;
      }
    }
  }
  const slugCounts = new Map<string, number>();
  applications.forEach(item => slugCounts.set(item.entry.slug, (slugCounts.get(item.entry.slug) ?? 0) + 1));
  for (const app of applications) if ((slugCounts.get(app.entry.slug) ?? 0) > 1) {
    app.entry.availability = "unavailable";
    app.entry.unavailableReason = "ambiguous_registration";
  }
  response.setHeader("Cache-Control", "private, no-store");
  if (launchRoute) {
    const target = applications.find(app => app.entry.slug === launchRoute.slug);
    if (!target) throw new HttpRouteError("application is unavailable or access is forbidden", 404);
    if (target.entry.availability !== "available") throw new HttpRouteError(`application cannot be launched: ${target.entry.unavailableReason}`, 409);
    const { resource, publication } = target;
    const result: PlatformApplicationLaunchResponse = {
      ok: true,
      kind: "platform_application_launch",
      generatedAt: new Date().toISOString(),
      application: target.entry,
      binding: {
        applicationId: `free:${resource.resourceId}`,
        applicationVersion: publication.version,
        producer: "free-application",
        producerAppId: resource.resourceId,
        projectId: resource.projectId,
        resourceId: resource.resourceId,
        resourceType: PLATFORM_FREE_APPLICATION_RESOURCE_TYPE
      },
      artifact: {
        ...publication.artifact,
        loadPath: `/api/free-apps/${encodeURIComponent(resource.resourceId)}/artifact?${new URLSearchParams({ projectId: resource.projectId, version: String(publication.version) }).toString()}`
      },
      bridge: publication.bridge,
      provenance: DIRECTORY_PROVENANCE
    };
    sendJson(response, result);
  } else {
    const apps = [...new Map(applications.map(app => [app.entry.slug, app.entry])).values()].sort((left, right) => left.title.localeCompare(right.title));
    const result: PlatformApplicationDirectoryResponse = { ok: true, kind: "platform_application_directory", generatedAt: new Date().toISOString(), total: apps.length, apps, provenance: DIRECTORY_PROVENANCE };
    sendJson(response, result);
  }
  return true;
}

async function directoryProjects(projects: PlatformProjectService, options: PlatformProjectAccessOptions): Promise<PlatformProjectRecord[]> {
  const result: PlatformProjectRecord[] = [];
  const cursors = new Set<string>();
  let cursor: string | undefined;
  for (let pageIndex = 0; pageIndex < 100; pageIndex += 1) {
    const page = await projects.listProjects({ ...options, limit: 100, status: "active", ...(cursor ? { cursor } : {}) });
    result.push(...page.items.filter(project => project.status === "active" && project.metadata?.directoryVisibility !== "internal"));
    const next = page.page.nextCursor;
    if (!next) return result;
    if (cursors.has(next)) throw new HttpRouteError("application directory project pagination is unavailable", 503);
    cursors.add(next);
    cursor = next;
  }
  throw new HttpRouteError("application directory project pagination limit reached", 503);
}

async function directoryResources(projects: PlatformProjectService, projectId: string, options: PlatformProjectAccessOptions): Promise<PlatformProjectResourceRecord[]> {
  const result: PlatformProjectResourceRecord[] = [];
  const cursors = new Set<string>();
  let cursor: string | undefined;
  for (let pageIndex = 0; pageIndex < 100; pageIndex += 1) {
    const page = await projects.listResources(projectId, {
      ...options,
      limit: 100,
      status: "active",
      readShape: "directory",
      ...(cursor ? { cursor } : {})
    });
    result.push(...page.items.filter(resource => resource.projectId === projectId && resource.resourceType === PLATFORM_FREE_APPLICATION_RESOURCE_TYPE && resource.status === "active"));
    const next = page.page.nextCursor;
    if (!next) return result;
    if (cursors.has(next)) throw new HttpRouteError("application directory resource pagination is unavailable", 503);
    cursors.add(next);
    cursor = next;
  }
  throw new HttpRouteError("application directory resource pagination limit reached", 503);
}
