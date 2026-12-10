import type {PlatformOperationRegistry} from "../../platform/operations/platform_operation_registry.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import { RUNTIME_NOTEPAD_RESOURCE_TYPE } from "#shared/notepad";
import {
  isNotepadAiApplicationAuditRequest,
  isNotepadAiApplicationPreparationRequest,
  type NotepadAiApplicationAuditRequest,
  type NotepadAiApplicationPreparationRequest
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
import { createPlatformNotepadAiAuditRepository } from "./platform_notepad_ai_audit_repository.js";
import { projectManageAccessElevation } from "../../platform/projects/access/platform_project_access_elevation.js";
import {createRouteAipModelAccess} from "../../http/route_aip_model_access.js";
import {bindPlatformModelAccessContext} from "../../platform/model-resources/platform_model_access_context.js";
import {createNativeOperationCredentialAuthority} from "../../platform/operations/platform_operation_native_credential.js";
import {requestHasApplicationToken} from "../../http/application_token_header.js";
import {readPersonalNotepadAiJob,filterPrivateNotepadAiJobAudit} from "../jobs/platform_notepad_ai_job_read_access.js";
import {refreshNotepadAiJobRouteAccess, assertNotepadAiDeliveryAccess} from "../jobs/platform_notepad_ai_job_route_access.js";
import {resolveNotepadDocumentAuthority} from "../../notepad/documents/platform_notepad_document_authority.js";

const notepadAiApplicationPreparationRequestSchema = z.custom<NotepadAiApplicationPreparationRequest>(
  isNotepadAiApplicationPreparationRequest,
  "invalid Notepad AI application preparation request"
);
const notepadAiApplicationAuditRequestSchema = z.custom<NotepadAiApplicationAuditRequest>(
  isNotepadAiApplicationAuditRequest,
  "invalid Notepad AI application audit request"
);

export interface PlatformNotepadAiAuditRouteContext {
  auth?: PlatformAuthService;
  operations?:()=>Pick<PlatformOperationRegistry,"assertContract"|"assertResultOriginContract">|undefined;
  projects: PlatformProjectService;
  persistence?: PlatformPersistenceService;
  storage?: PlatformStorageOptions;
  appRoot?: string;
}

export async function handlePlatformNotepadAiAuditRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: PlatformNotepadAiAuditRouteContext
): Promise<boolean> {
  const applicationRoute = matchRoutePath(
    url,
    "/api/projects/:projectId/resources/:resourceId/notepad-ai/proposals/:proposalId/applications"
  );
  const applicationPreparationRoute = matchRoutePath(
    url,
    "/api/projects/:projectId/resources/:resourceId/notepad-ai/proposals/:proposalId/application-preparations"
  );
  const auditRoute = matchRoutePath(
    url,
    "/api/projects/:projectId/resources/:resourceId/notepad-ai/audit"
  );
  if ((!applicationRoute || request.method !== "POST")
    && (!applicationPreparationRoute || request.method !== "POST")
    && (!auditRoute || request.method !== "GET")) return false;
  try {
    if (!context.auth) throw new HttpRouteError("authentication required", 401);
    if (!context.persistence) throw new HttpRouteError("Notepad AI audit persistence is unavailable", 503);
    if (!context.projects.getResource || !context.projects.authorizeResource) {
      throw new HttpRouteError("Notepad AI project authorization is unavailable", 503);
    }
    if(requestHasApplicationToken(request))throw new HttpRouteError("Native Notepad audit does not accept auxiliary application tokens",403);
    const session = await requireRouteSessionUser(request, context.auth);
    const readCeiling = structuredClone(session);
    const tenant = routeSessionTenantScope(session);
    const access: PlatformProjectAccessOptions = {
      actor: session.user.userId,
      actorGroups: uniqueText(session.principal?.groups ?? session.user.groups ?? []),
      ...tenant,
      ...(sessionHasPlatformPermission(session, PLATFORM_PERMISSION_PROJECT_MANAGE)
        ? projectManageAccessElevation(session.user.userId)
        : {})
    };
    const route = applicationPreparationRoute ?? applicationRoute ?? auditRoute!;
    await context.projects.authorizeResource(
      route.projectId,
      route.resourceId,
      applicationRoute || applicationPreparationRoute ? "update" : "read",
      access
    );
    const { resource } = await context.projects.getResource(route.projectId, route.resourceId, access);
    if (resource.resourceType !== RUNTIME_NOTEPAD_RESOURCE_TYPE) {
      throw new HttpRouteError("project resource is not a Notepad document", 409);
    }
    const repository = createPlatformNotepadAiAuditRepository(
      context.persistence,
      context.storage ?? {},
      tenant
    );
    const credentials=context.appRoot?createNativeOperationCredentialAuthority({appRoot:context.appRoot,namespace:context.storage?.namespace??"foundry-platform",auth:()=>context.auth}):undefined;
    const privateAccess=session.principal?bindPlatformModelAccessContext({...tenant,projectId:route.projectId,resourceId:route.resourceId,resourceType:RUNTIME_NOTEPAD_RESOURCE_TYPE,
      mode:"read" as const,principal:session.principal},createRouteAipModelAccess(request,context.auth,session),
      context.auth.captureModelAuthorityCredential?()=>context.auth!.captureModelAuthorityCredential!(request):undefined):undefined;
    async function authorizeProposal(proposalId:string){
      const jobs=context.persistence!.notepadAiJobs;
      if(!jobs?.getDocumentJobByProposalId)return;
      const job=await jobs.getDocumentJobByProposalId({namespace:context.storage?.namespace??"foundry-platform",...tenant},route.projectId,route.resourceId,proposalId);
      if(!job)return;
      const current=await refreshNotepadAiJobRouteAccess(request,context.auth!,readCeiling,context.storage?.namespace??"foundry-platform");
      await readPersonalNotepadAiJob({persistence:context.persistence!,projects:context.projects,appRoot:context.appRoot,credentials,operations:context.operations,
        resolvePrincipal:context.auth!.resolveObjectSecurityPrincipal?.bind(context.auth)},
        {...current,access:privateAccess,projectId:route.projectId,documentId:route.resourceId},job.jobId,{allowLegacy:true,content:true});
    }
    if (applicationPreparationRoute) {
      const body = await readJsonBodyWithSchema(request, notepadAiApplicationPreparationRequestSchema);
      if (body.proposalId !== applicationPreparationRoute.proposalId
        || body.projectId !== applicationPreparationRoute.projectId
        || body.documentId !== applicationPreparationRoute.resourceId) {
        throw new HttpRouteError("Notepad AI application preparation does not match the authorized proposal", 400);
      }
      await authorizeProposal(body.proposalId);
      let preparation;
      try {
        preparation = await repository.storeApplicationPreparation({ request: body, actorId: session.user.userId });
      } catch (error) {
        throw auditRouteError(error, "Notepad AI application preparation failed");
      }
      await authorizeProposal(body.proposalId);
      sendJson(response, preparation, 201);
      return true;
    }
    if (applicationRoute) {
      const body = await readJsonBodyWithSchema(request, notepadAiApplicationAuditRequestSchema);
      if (body.proposalId !== applicationRoute.proposalId
        || body.projectId !== applicationRoute.projectId
        || body.documentId !== applicationRoute.resourceId) {
        throw new HttpRouteError("Notepad AI application audit does not match the authorized proposal", 400);
      }
      await authorizeProposal(body.proposalId);
      let application;
      try {
        application = await repository.storeApplication({ request: body, actorId: session.user.userId });
      } catch (error) {
        throw auditRouteError(error, "Notepad AI application audit failed");
      }
      await authorizeProposal(body.proposalId);
      sendJson(response, application, 201);
      return true;
    }
    const requestedLimit = url.searchParams.get("limit");
    const limit = requestedLimit === null ? 50 : Number(requestedLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
      throw new HttpRouteError("Notepad AI audit limit must be an integer between 1 and 200", 400);
    }
    const audit = await repository.listDocumentAudit(auditRoute!.projectId, auditRoute!.resourceId, limit);
    const current = await refreshNotepadAiJobRouteAccess(request, context.auth, readCeiling, context.storage?.namespace ?? "foundry-platform");
    await resolveNotepadDocumentAuthority(context.projects, route.projectId, route.resourceId, current.projectAccess);
    const readable = await filterPrivateNotepadAiJobAudit({persistence: context.persistence, projects: context.projects, appRoot: context.appRoot,
        resolvePrincipal: context.auth.resolveObjectSecurityPrincipal?.bind(context.auth),credentials,operations:context.operations},
      {...current,access:privateAccess, projectId: route.projectId, documentId: route.resourceId}, audit);
    assertNotepadAiDeliveryAccess(current, await refreshNotepadAiJobRouteAccess(request, context.auth, readCeiling, current.scope.namespace));
    sendJson(response, readable, 200);
  } catch (error) {
    console.error("[notepad-ai] audit route failed", {
      name: error instanceof Error ? error.name : "UnknownError",
      message: error instanceof Error ? error.message : "Notepad AI audit request failed"
    });
    sendRouteError(response, error);
  }
  return true;
}

// Repository validation failures intentionally start with "Notepad AI" and are
// safe to expose; anything else (driver/constraint internals rethrown as cause)
// must be replaced with a generic conflict message before reaching the client.
function auditRouteError(error: unknown, fallback: string): HttpRouteError {
  const message = error instanceof Error ? error.message : "";
  if (!message.startsWith("Notepad AI ")) {
    console.error("[notepad-ai] audit repository failure", {
      name: error instanceof Error ? error.name : "UnknownError",
      message: message || "unknown"
    });
  }
  return new HttpRouteError(message.startsWith("Notepad AI ") ? message : fallback, 409);
}

function uniqueText(values: string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}
