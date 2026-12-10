import type {PlatformOperationRegistry} from "../../platform/operations/platform_operation_registry.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import { RUNTIME_NOTEPAD_RESOURCE_TYPE } from "#shared/notepad";
import {
  isNotepadAiJobRecord,
  isNotepadAiRequest,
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
import {createRouteAipModelAccess} from "../../http/route_aip_model_access.js";
import {bindPlatformModelAccessContext} from "../../platform/model-resources/platform_model_access_context.js";
import {createNativeOperationCredentialAuthority} from "../../platform/operations/platform_operation_native_credential.js";
import {resolvePlatformOperationProjectAuthority} from "../../platform/operations/platform_operation_project_authority.js";
import {requestHasApplicationToken} from "../../http/application_token_header.js";
import {createManagedNotepadAiJobService} from "./platform_notepad_ai_job_service.js";
import {resolveNotepadDocumentAuthority} from "../../notepad/documents/platform_notepad_document_authority.js";
import { projectManageAccessElevation } from "../../platform/projects/access/platform_project_access_elevation.js";
import {readPersonalNotepadAiJob} from "./platform_notepad_ai_job_read_access.js";
import {refreshNotepadAiJobRouteAccess, assertNotepadAiDeliveryAccess} from "./platform_notepad_ai_job_route_access.js";

export interface PlatformNotepadAiJobRouteContext {
  auth?: PlatformAuthService;
  operations?:()=>Pick<PlatformOperationRegistry,"assertContract"|"assertResultOriginContract">|undefined;
  projects: PlatformProjectService;
  persistence?: PlatformPersistenceService;
  storage?: PlatformStorageOptions;
  workerAvailable: boolean;
  appRoot?: string;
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
    if(requestHasApplicationToken(request))throw new HttpRouteError("Native Notepad jobs do not accept auxiliary application tokens; use an exact authorized public operation.",403);
    const session = await requireRouteSessionUser(request, context.auth);
    const readCeiling = structuredClone(session);
    const tenant = routeSessionTenantScope(session);
    const manager = sessionHasPlatformPermission(session, PLATFORM_PERMISSION_PROJECT_MANAGE);
    const access: PlatformProjectAccessOptions = {
      actor: session.user.userId,
      actorGroups: uniqueText(session.principal?.groups ?? session.user.groups ?? []),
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
    if(collection&&!context.workerAvailable)throw new HttpRouteError("Notepad AI durable job worker is unavailable",503);
    if(!context.appRoot||!session.principal||!context.auth.resolveObjectSecurityPrincipal)throw new HttpRouteError("Original Notepad authority runtime is unavailable",503);
    const credentials=createNativeOperationCredentialAuthority({appRoot:context.appRoot,namespace:scope.namespace,auth:()=>context.auth});
    const original=createRouteAipModelAccess(request,context.auth,session);
    const nativeAccess=bindPlatformModelAccessContext({...tenant,projectId:route.projectId,resourceId:route.resourceId,resourceType:RUNTIME_NOTEPAD_RESOURCE_TYPE,
      mode:collection||cancel?"use" as const:"read" as const,principal:session.principal},original,
      context.auth.captureModelAuthorityCredential?()=>context.auth!.captureModelAuthorityCredential!(request):undefined,{additionalAuthority:requestHasApplicationToken(request)});
    const authority=await resolvePlatformOperationProjectAuthority({auth:()=>context.auth,projects:()=>context.projects},
      {...tenant,actor:session.user.userId,access:nativeAccess,surface:"http"},{mode:collection||cancel?"write":"read",requireResource:true,resourceTypes:[RUNTIME_NOTEPAD_RESOURCE_TYPE],allowedPrincipalSources:["verified_session"]});
    const jobService=createManagedNotepadAiJobService({persistence:context.persistence,projects:context.projects,appRoot:context.appRoot,credentials,operations:context.operations,
      resolvePrincipal:(actor,scope)=>context.auth!.resolveObjectSecurityPrincipal!(actor,scope),workerAvailable:()=>context.workerAvailable});
    const trusted={...authority,scope,projectId:route.projectId,documentId:route.resourceId,origin:{kind:"native_http" as const,action:"submit" as const,version:"1.0.0" as const}};
    if (collection) {
      if (!context.workerAvailable) throw new HttpRouteError("Notepad AI durable job worker is unavailable", 503);
      const body=await readJsonBodyWithSchema(request,notepadAiJobRequestSchema);
      if(body.runMode!=="job"||body.projectId!==route.projectId||body.documentId!==route.resourceId)throw new HttpRouteError("Notepad AI job request does not match the authorized document",400);
      const document=await resolveNotepadDocumentAuthority(context.projects,route.projectId,route.resourceId,authority.projectAccess);
      // The live editor revision is an application base, not saved-source authority. Text/nodes and exact saved pins are rebuilt by the server.
      const job=await jobService.submit(trusted,{pin:document.pin,instruction:body.instruction,intent:body.intent,idempotencyKey:body.requestId,
        nodeIds:body.selection.nodeIds,referenceResourceIds:(body.referencedResources??[]).map(item=>item.resourceId),locale:body.locale},undefined,{requestId:body.requestId,revision:body.revision,allowedOperations:body.allowedOperations,maxProposalOperations:body.maxProposalOperations,allowPlatformTools:body.allowPlatformTools,
        cursorInsertion:body.cursorInsertion,selectionReplacements:body.selectionReplacements,previousSuggestionTexts:body.previousSuggestionTexts,
         selection:{yjsField:body.selection.yjsField,sectionId:body.selection.sectionId,from:body.selection.from,to:body.selection.to}});
      sendJson(response,job,202);return true;
    }
    const jobId = (cancel ?? item)!.jobId;
    const job = await jobs.getJob(scope, jobId);
    if (!job || job.projectId !== route.projectId || job.documentId !== route.resourceId || !isNotepadAiJobRecord(job)) {
      throw new HttpRouteError("Notepad AI job was not found", 404);
    }
    if(cancel){const canceled=await jobService.cancel(trusted,job.jobId);sendJson(response,canceled,200);return true;}
    const current = await refreshNotepadAiJobRouteAccess(request, context.auth, readCeiling, scope.namespace);
    const readable = await readPersonalNotepadAiJob({persistence: context.persistence, projects: context.projects, appRoot: context.appRoot,
      resolvePrincipal: context.auth.resolveObjectSecurityPrincipal?.bind(context.auth),credentials,operations:context.operations},
    {...current,access:authority.access, projectId: route.projectId, documentId: route.resourceId}, jobId, {allowLegacy: true, content: true});
    assertNotepadAiDeliveryAccess(current, await refreshNotepadAiJobRouteAccess(request, context.auth, readCeiling, scope.namespace));
    sendJson(response, readable, 200);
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
