import {createRouteAipModelAccess} from "../http/route_aip_model_access.js";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";
import { RUNTIME_NOTEPAD_RESOURCE_TYPE } from "#shared/notepad";
import {
  isNotepadAiRequest,
  type NotepadAiProviderAudit,
  type NotepadAiRequest
} from "#shared/notepad-ai";
import { sendJson } from "../http/http.js";
import { streamPlatformRuntime } from "../http/platform_runtime_stream.js";
import { HttpRouteError, matchRoutePath, readJsonBodyWithSchema, routeErrorStatus, sendRouteError } from "../http/route_helpers.js";
import { requestNonNegativeIntegerSchema, requestRequiredTextSchema, requestStrictObject } from "../http/request_schema.js";
import type { PlatformPersistenceService } from "../core/persistence/platform_persistence_service.js";
import type { PlatformStorageOptions } from "../core/persistence/platform_storage.js";
import type { PlatformVectorStoreService } from "../platform/vector-store/platform_vector_store.js";
import type { PlatformProjectAccessOptions, PlatformProjectService } from "../platform/projects/platform_project_contract.js";
import {
  PLATFORM_PERMISSION_PROJECT_MANAGE,
  type PlatformAuthService
} from "../platform/identity/platform_auth.js";
import {
  requireRouteSessionUser,
  routeSessionTenantScope,
  sessionHasPlatformPermission
} from "../http/route_session_auth.js";
import { projectManageAccessElevation } from "../platform/projects/access/platform_project_access_elevation.js";
import {
  createAipPlatformNotepadAiInfrastructure,
  createPlatformNotepadAiOrchestrationAdapter
} from "./platform_notepad_ai_orchestration.js";
import { createPlatformNotepadAiReferenceRetrieval } from "./references/platform_notepad_ai_reference_retrieval.js";
import { createPlatformNotepadAiAuditRepository } from "./audit/platform_notepad_ai_audit_repository.js";
import { createPlatformNotepadAiDocumentReview } from "./documents/platform_notepad_ai_document_review.js";
import { createPlatformNotepadAiDocumentReader } from "./documents/platform_notepad_ai_document_reader.js";
import {
  createPlatformNotepadAiReferenceUpload,
  PlatformNotepadAiReferenceUploadError,
  type PlatformNotepadAiReferenceUploadRequest
} from "./references/platform_notepad_ai_reference_upload.js";
import {
  createPlatformNotepadAiSessionRepository,
  PlatformNotepadAiSessionError
} from "./sessions/platform_notepad_ai_session_repository.js";
import {
  createPlatformNotepadAiService,
  PlatformNotepadAiError,
  type PlatformNotepadAiRunHooks,
  type PlatformNotepadAiService
} from "./platform_notepad_ai_service.js";

export interface PlatformNotepadAiRouteContext {
  appRoot: string;
  auth?: PlatformAuthService;
  projects: PlatformProjectService;
  persistence?: PlatformPersistenceService;
  storage?: PlatformStorageOptions;
  vectorStore?: PlatformVectorStoreService;
  service?: PlatformNotepadAiService;
}

const notepadAiRequestSchema = z.custom<NotepadAiRequest>(isNotepadAiRequest, "invalid Notepad AI request contract");
const notepadAiReferenceUploadRequestSchema = requestStrictObject({
  files: z.array(requestStrictObject({
    fileName: requestRequiredTextSchema.max(512),
    mimeType: requestRequiredTextSchema.max(255).optional(),
    sizeBytes: requestNonNegativeIntegerSchema.optional(),
    contentBase64: z.string().min(1).max(10 * 1024 * 1024).regex(/^[A-Za-z0-9+/]+={0,2}$/u)
  })).min(1).max(5)
}) satisfies z.ZodType<PlatformNotepadAiReferenceUploadRequest>;

export async function handlePlatformNotepadAiRoutes(
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  context: PlatformNotepadAiRouteContext
): Promise<boolean> {
  const proposalRoute = matchRoutePath(
    url,
    "/api/projects/:projectId/resources/:resourceId/notepad-ai/proposals"
  );
  const streamRoute = matchRoutePath(
    url,
    "/api/projects/:projectId/resources/:resourceId/notepad-ai/proposals/stream"
  );
  const referenceUploadRoute = matchRoutePath(
    url,
    "/api/projects/:projectId/resources/:resourceId/notepad-ai/references"
  );
  const route = referenceUploadRoute ?? streamRoute ?? proposalRoute;
  if (!route || request.method !== "POST") return false;
  try {
    if (!context.auth) throw new HttpRouteError("authentication required", 401);
    if (!context.projects.getResource || !context.projects.authorizeResource) {
      throw new HttpRouteError("Notepad AI project authorization is unavailable", 503);
    }
    const session = await requireRouteSessionUser(request, context.auth);
    const tenant = routeSessionTenantScope(session);
    const modelAccess = context.service ? undefined : createRouteAipModelAccess(request, context.auth, session);
    const access: PlatformProjectAccessOptions = {
      actor: session.user.userId,
      actorGroups: uniqueText([...(session.principal?.groups ?? []), ...(session.user.groups ?? [])]),
      ...tenant,
      ...(sessionHasPlatformPermission(session, PLATFORM_PERMISSION_PROJECT_MANAGE)
        ? projectManageAccessElevation(session.user.userId)
        : {})
    };
    await context.projects.authorizeResource(route.projectId, route.resourceId, "read", access);
    const { resource } = await context.projects.getResource(route.projectId, route.resourceId, access);
    if (resource.resourceType !== RUNTIME_NOTEPAD_RESOURCE_TYPE) {
      throw new HttpRouteError("project resource is not a Notepad document", 409);
    }
    if (referenceUploadRoute) {
      const upload = await readJsonBodyWithSchema(request, notepadAiReferenceUploadRequestSchema);
      sendJson(response, await createPlatformNotepadAiReferenceUpload(
        context.projects,
        referenceUploadRoute.projectId,
        upload,
        access
      ), 201);
      return true;
    }
    const body = await readJsonBodyWithSchema(request, notepadAiRequestSchema);
    if (body.projectId !== route.projectId
      || body.documentId !== route.resourceId) {
      throw new HttpRouteError("Notepad AI request does not match the authorized document", 400);
    }
    if (body.allowPlatformTools && !context.vectorStore && !context.service) {
      throw new HttpRouteError("Notepad AI platform reference retrieval is unavailable", 503);
    }
    if (body.runMode === "session" && !context.persistence) {
      throw new PlatformNotepadAiSessionError("Notepad AI session persistence is unavailable", 503);
    }
    const sessionRepository = body.runMode === "session"
      ? createPlatformNotepadAiSessionRepository(context.persistence!, context.storage ?? {}, tenant)
      : undefined;
    let conversationContext: string | undefined;
    if (sessionRepository) {
      const writingSession = await sessionRepository.getOwned(body.sessionId!, session.user.userId);
      if (writingSession.projectId !== route.projectId || writingSession.documentId !== route.resourceId) {
        throw new PlatformNotepadAiSessionError("Notepad AI writing session escaped its document scope", 404);
      }
      if (writingSession.status !== "active") {
        throw new PlatformNotepadAiSessionError("Notepad AI writing session is archived", 409);
      }
      await sessionRepository.appendUser(writingSession.sessionId, session.user.userId, body.instruction);
      conversationContext = await sessionRepository.context(writingSession.sessionId, session.user.userId);
    }
    const referenceRetrieval = body.allowPlatformTools && context.vectorStore
      ? createPlatformNotepadAiReferenceRetrieval({
          appRoot: context.appRoot,
          modelAccess,
          access,
          organizationId: tenant.organizationId,
          spaceId: tenant.spaceId,
          projects: context.projects,
          vectorStore: context.vectorStore,
          persistence: context.persistence,
          storage: context.storage
        })
      : undefined;
    let providerAudit: Partial<NotepadAiProviderAudit> | undefined;
    const infrastructure = context.service ? null : createAipPlatformNotepadAiInfrastructure({
      appRoot: context.appRoot,
      actor: { userId: session.user.userId },
      modelAccess,
      tenant,
      persistence: context.persistence,
      storage: context.storage,
      referenceRetrieval,
      documentReader: createPlatformNotepadAiDocumentReader(resource.metadata?.content, {
        cacheScope: `${tenant.organizationId}\u0000${tenant.spaceId}\u0000${route.projectId}`,
        resourceId: resource.resourceId,
        title: resource.name,
        revision: body.revision.yjsStateVector
      }),
      ...(body.intent === "review" ? {
        documentReview: createPlatformNotepadAiDocumentReview(resource.metadata?.content)
      } : {}),
      onAudit: (audit) => { providerAudit = audit; }
    });
    const service = context.service ?? createPlatformNotepadAiService(
      createPlatformNotepadAiOrchestrationAdapter(infrastructure!)
    );
    const generateAndAudit = async (hooks?: PlatformNotepadAiRunHooks) => {
      const proposal = await service.generateProposal(body, {
        ...hooks,
        ...(conversationContext ? { conversationContext } : {})
      });
      if (context.persistence) {
        await createPlatformNotepadAiAuditRepository(
          context.persistence,
          context.storage ?? {},
          tenant
        ).storeProposal({
          proposal,
          request: body,
          actorId: session.user.userId,
          ...(providerAudit ? { provider: providerAudit } : {})
        });
      }
      if (sessionRepository) {
        await sessionRepository.appendAssistant(
          body.sessionId!,
          session.user.userId,
          proposal.summary,
          proposal.proposalId
        );
      }
      return proposal;
    };
    if (streamRoute) {
      await streamPlatformRuntime(response, generateAndAudit, {
        progressEventId: (event, index) => `notepad-ai-${body.requestId}-${event.phase}-${String(index)}`,
        resultEventId: (proposal) => `notepad-ai-${proposal.proposalId}-result`,
        serializeError: (error) => ({
          status: error instanceof PlatformNotepadAiError ? error.status : routeErrorStatus(error),
          // Only intentional, user-facing error types may carry their message
          // into the stream; internal failures must not leak details.
          error: error instanceof PlatformNotepadAiError || error instanceof HttpRouteError
            ? error.message
            : "Notepad AI request failed"
        })
      });
    } else {
      sendJson(response, await generateAndAudit(), 201);
    }
  } catch (error) {
    console.error("[notepad-ai] proposal generation failed", {
      name: error instanceof Error ? error.name : "UnknownError",
      message: error instanceof Error ? error.message : "Notepad AI request failed"
    });
    sendRouteError(response, error);
  }
  return true;
}

function uniqueText(values: string[]): string[] {
  return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}
