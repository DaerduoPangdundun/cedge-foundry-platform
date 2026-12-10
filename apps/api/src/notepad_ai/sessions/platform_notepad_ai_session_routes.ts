import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import { RUNTIME_NOTEPAD_RESOURCE_TYPE } from "#shared/notepad";
import { sendJson } from "../../http/http.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema, sendRouteError } from "../../http/route_helpers.js";
import { requestRequiredTextSchema, requestStrictObject } from "../../http/request_schema.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type { PlatformProjectAccessOptions, PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import {
  PLATFORM_PERMISSION_PROJECT_MANAGE,
  type PlatformAuthService
} from "../../platform/identity/platform_auth.js";
import {
  requireRouteSessionUser,
  routeSessionTenantScope,
  sessionHasPlatformPermission
} from "../../http/route_session_auth.js";
import { projectManageAccessElevation } from "../../platform/projects/access/platform_project_access_elevation.js";
import {
  createPlatformNotepadAiSessionRepository,
  PlatformNotepadAiSessionError
} from "./platform_notepad_ai_session_repository.js";

export interface PlatformNotepadAiSessionRouteContext {
  auth?: PlatformAuthService;
  projects: PlatformProjectService;
  persistence?: PlatformPersistenceService;
  storage?: PlatformStorageOptions;
}

const notepadAiSessionCreateRequestSchema = requestStrictObject({
  title: requestRequiredTextSchema.max(512).optional()
}) satisfies z.ZodType<{ title?: string }>;

export async function handlePlatformNotepadAiSessionRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: PlatformNotepadAiSessionRouteContext
): Promise<boolean> {
  const archiveRoute = matchRoutePath(url, "/api/projects/:projectId/resources/:resourceId/notepad-ai/sessions/:sessionId/archive");
  const itemRoute = matchRoutePath(url, "/api/projects/:projectId/resources/:resourceId/notepad-ai/sessions/:sessionId");
  const collectionRoute = matchRoutePath(url, "/api/projects/:projectId/resources/:resourceId/notepad-ai/sessions");
  const route = archiveRoute ?? itemRoute ?? collectionRoute;
  if (!route) return false;
  if (!(request.method === "GET" || request.method === "POST")) return false;
  try {
    if (!context.auth) throw new HttpRouteError("authentication required", 401);
    if (!context.persistence) throw new HttpRouteError("Notepad AI session persistence is unavailable", 503);
    if (!context.projects.getResource || !context.projects.authorizeResource) {
      throw new HttpRouteError("Notepad AI project authorization is unavailable", 503);
    }
    const identity = await requireRouteSessionUser(request, context.auth);
    const tenant = routeSessionTenantScope(identity);
    const access: PlatformProjectAccessOptions = {
      actor: identity.user.userId,
      actorGroups: uniqueText([...(identity.principal?.groups ?? []), ...(identity.user.groups ?? [])]),
      ...tenant,
      ...(sessionHasPlatformPermission(identity, PLATFORM_PERMISSION_PROJECT_MANAGE)
        ? projectManageAccessElevation(identity.user.userId)
        : {})
    };
    await context.projects.authorizeResource(route.projectId, route.resourceId, "read", access);
    const { resource } = await context.projects.getResource(route.projectId, route.resourceId, access);
    if (resource.resourceType !== RUNTIME_NOTEPAD_RESOURCE_TYPE) {
      throw new HttpRouteError("project resource is not a Notepad document", 409);
    }
    const repository = createPlatformNotepadAiSessionRepository(
      context.persistence,
      context.storage ?? {},
      tenant
    );

    if (collectionRoute && request.method === "POST") {
      const body = await readJsonBodyWithSchema(request, notepadAiSessionCreateRequestSchema);
      const session = await repository.create({
        projectId: route.projectId,
        documentId: route.resourceId,
        title: body.title ?? resource.name,
        actorId: identity.user.userId
      });
      sendJson(response, { ok: true, session }, 201);
      return true;
    }
    if (collectionRoute && request.method === "GET") {
      const limit = boundedLimit(url.searchParams.get("limit"));
      sendJson(response, {
        ok: true,
        sessions: await repository.listOwned(route.projectId, route.resourceId, identity.user.userId, limit)
      });
      return true;
    }
    if (archiveRoute && request.method === "POST") {
      const current = await repository.getOwned(archiveRoute.sessionId, identity.user.userId);
      assertSessionScope(current, route.projectId, route.resourceId);
      const session = await repository.archive(archiveRoute.sessionId, identity.user.userId);
      sendJson(response, { ok: true, session });
      return true;
    }
    if (itemRoute && request.method === "GET") {
      const history = await repository.history(itemRoute.sessionId, identity.user.userId, boundedLimit(url.searchParams.get("limit"), 100, 500));
      assertSessionScope(history.session, route.projectId, route.resourceId);
      sendJson(response, { ok: true, ...history });
      return true;
    }
    return false;
  } catch (error) {
    sendRouteError(response, error);
    return true;
  }
}

function assertSessionScope(session: { projectId: string; documentId: string }, projectId: string, documentId: string): void {
  if (session.projectId !== projectId || session.documentId !== documentId) {
    throw new PlatformNotepadAiSessionError("Notepad AI writing session escaped its document scope", 404);
  }
}

function boundedLimit(value: string | null, fallback = 50, maximum = 100): number {
  if (value === null || !value.trim()) return fallback;
  const parsed = Number(value);
  return Number.isInteger(parsed) ? Math.max(1, Math.min(maximum, parsed)) : fallback;
}

function uniqueText(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}
