import { randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import { RUNTIME_NOTEPAD_RESOURCE_TYPE } from "#shared/notepad";
import {
  NOTEPAD_AI_JOB_KIND,
  NOTEPAD_AI_PROTOCOL_VERSION,
  isNotepadAiJobRecord,
  isNotepadAiRequest,
  type NotepadAiJobRecord,
  type NotepadAiRequest
} from "#shared/notepad-ai";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import { sendJson } from "../../http/http.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema, sendRouteError } from "../../http/route_helpers.js";
import {
  PLATFORM_PERMISSION_PROJECT_MANAGE,
  type PlatformAuthService
} from "../../platform/identity/platform_auth.js";
import type { PlatformProjectAccessOptions, PlatformProjectService } from "../../platform/projects/platform_project_contract.js";
import {
  requireRouteSessionUser,
  routeSessionTenantScope,
  sessionHasPlatformPermission
} from "../../http/route_session_auth.js";
import { projectManageAccessElevation } from "../../platform/projects/platform_project_access_elevation.js";

export interface PlatformNotepadAiJobRouteContext {
  auth?: PlatformAuthService;
  projects: PlatformProjectService;
  persistence?: PlatformPersistenceService;
  storage?: PlatformStorageOptions;
  workerAvailable: boolean;
}

const notepadAiJobRequestSchema = z.custom<NotepadAiRequest>(isNotepadAiRequest, "invalid Notepad AI job request contract");

export async function handlePlatformNotepadAiJobRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: PlatformNotepadAiJobRouteContext
): Promise<boolean> {
  const collection = matchRoutePath(url, "/api/projects/:projectId/resources/:resourceId/notepad-ai/jobs");
  const item = matchRoutePath(url, "/api/projects/:projectId/resources/:resourceId/notepad-ai/jobs/:jobId");
  const cancel = matchRoutePath(url, "/api/projects/:projectId/resources/:resourceId/notepad-ai/jobs/:jobId/cancel");
  const route = cancel ?? item ?? collection;
  const supported = (collection && request.method === "POST")
    || (item && request.method === "GET")
    || (cancel && request.method === "POST");
  if (!route || !supported) return false;
  try {
    if (!context.auth) throw new HttpRouteError("authentication required", 401);
    if (!context.persistence?.notepadAiJobs) throw new HttpRouteError("Notepad AI job persistence is unavailable", 503);
    if (!context.projects.getResource || !context.projects.authorizeResource) {
      throw new HttpRouteError("Notepad AI project authorization is unavailable", 503);
    }
    const session = await requireRouteSessionUser(request, context.auth);
    const tenant = routeSessionTenantScope(session);
    const manager = sessionHasPlatformPermission(session, PLATFORM_PERMISSION_PROJECT_MANAGE);
    const access: PlatformProjectAccessOptions = {
      actor: session.user.userId,
      actorGroups: uniqueText([...(session.principal?.groups ?? []), ...(session.user.groups ?? [])]),
      ...tenant,
      ...(manager ? projectManageAccessElevation(session.user.userId) : {})
    };
    await context.projects.authorizeResource(route.projectId, route.resourceId, "read", access);
    const { resource } = await context.projects.getResource(route.projectId, route.resourceId, access);
    if (resource.resourceType !== RUNTIME_NOTEPAD_RESOURCE_TYPE) {
      throw new HttpRouteError("project resource is not a Notepad document", 409);
    }
    const scope = { namespace: context.storage?.namespace ?? "foundry-platform", ...tenant };
    const jobs = context.persistence.notepadAiJobs;
    if (collection) {
      if (!context.workerAvailable) throw new HttpRouteError("Notepad AI durable job worker is unavailable", 503);
      const body = await readJsonBodyWithSchema(request, notepadAiJobRequestSchema);
      if (body.runMode !== "job"
        || body.projectId !== route.projectId
        || body.documentId !== route.resourceId) {
        throw new HttpRouteError("Notepad AI job request does not match the authorized document", 400);
      }
      const now = new Date().toISOString();
      const job: NotepadAiJobRecord = {
        kind: NOTEPAD_AI_JOB_KIND,
        protocolVersion: NOTEPAD_AI_PROTOCOL_VERSION,
        jobId: `notepad-ai-job-${randomUUID()}`,
        projectId: route.projectId,
        documentId: route.resourceId,
        status: "queued",
        attempt: 0,
        maxAttempts: 3,
        request: body,
        requestedBy: session.user.userId,
        requestedAt: now,
        updatedAt: now
      };
      await jobs.insertJob(scope, job);
      sendJson(response, job, 202);
      return true;
    }
    const jobId = (cancel ?? item)!.jobId;
    const job = await jobs.getJob(scope, jobId);
    if (!job || job.projectId !== route.projectId || job.documentId !== route.resourceId || !isNotepadAiJobRecord(job)) {
      throw new HttpRouteError("Notepad AI job was not found", 404);
    }
    if (cancel) {
      if (!manager && job.requestedBy !== session.user.userId) {
        throw new HttpRouteError("Only the requesting user may cancel this Notepad AI job", 403);
      }
      sendJson(response, await jobs.requestCancellation(scope, job.jobId), 200);
      return true;
    }
    sendJson(response, job, 200);
  } catch (error) {
    console.error("[notepad-ai] job route failed", {
      name: error instanceof Error ? error.name : "UnknownError",
      message: error instanceof Error ? error.message : "Notepad AI job request failed"
    });
    sendRouteError(response, error);
  }
  return true;
}

function uniqueText(values: string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}
