import type {
  PlatformAgentDraftRecord,
  PlatformAgentRunRecord,
  PlatformAgentRunRequest,
  PlatformAgentRunResponse,
  PlatformAgentSessionCleanupRequest,
  PlatformAgentSessionCleanupResponse,
  PlatformAgentSessionCloseRequest,
  PlatformAgentSessionCreateRequest,
  PlatformAgentSessionFileRecord,
  PlatformAgentSessionFileUploadRequest,
  PlatformAgentSessionFilesListRequest,
  PlatformAgentSessionFilesResponse,
  PlatformAgentSessionGetRequest,
  PlatformAgentSessionHeartbeatRequest,
  PlatformAgentSessionIngestJobResponse,
  PlatformAgentSessionProjectFilesImportRequest,
  PlatformAgentSessionRecord,
  PlatformAgentSessionResponse,
  PlatformAgentTestRunResponse
} from "#shared/agents";
import type { PlatformLongTurnMemoryAccessScope } from "#shared/memory";
import type {
  PlatformAgentOperationContext,
  PlatformAgentStudioService,
  PlatformAgentStudioServiceOptions
} from "./platform_agent_contract.js";
import { PlatformAgentError, nowIso } from "./platform_agent_model.js";
import {
  isPlatformAgentLitePublicRequest,
  markPlatformAgentLitePublicRequest
} from "./platform_agent_lite_public_access.js";
import { createPlatformAgentSessionToolService } from "./platform_agent_session_tools.js";
import {
  createPlatformAgentSessionFileStore,
  platformAgentSessionIngestJobSummary
} from "./platform_agent_session_file_store.js";
import {
  platformAgentSessionRetrievalContext
} from "./platform_agent_session_store.js";
import {
  AGENT_LITE_SESSION_DISABLED_TOOL_NAMES,
  agentLiteSessionRuntimeContext
} from "./platform_agent_service_support.js";
import { requireVerifiedAgentActor } from "./platform_agent_service_scope.js";
import { createPlatformAgentRunExecutor } from "./platform_agent_run_execution.js";

type SessionOperationKeys =
  | "createSession"
  | "getSession"
  | "heartbeatSession"
  | "closeSession"
  | "cleanupSessions"
  | "uploadSessionFiles"
  | "importSessionProjectFiles"
  | "listSessionFiles"
  | "getSessionIngestJob"
  | "runSession";

export interface PlatformAgentSessionOperationsContext {
  runtimeOptions: PlatformAgentStudioServiceOptions;
  requireAgentSessionDraft(
    agentId: string,
    request: PlatformAgentSessionCreateRequest |
      PlatformAgentSessionFileUploadRequest |
      PlatformAgentSessionProjectFilesImportRequest |
      PlatformAgentSessionFilesListRequest |
      PlatformAgentSessionGetRequest |
      PlatformAgentSessionHeartbeatRequest |
      PlatformAgentSessionCloseRequest,
    action: string,
    options?: { requirePublished?: boolean }
  ): Promise<PlatformAgentDraftRecord>;
  getOwnedAgentSession(
    agentId: string,
    sessionId: string,
    request: PlatformAgentRunRequest | PlatformAgentSessionCloseRequest | PlatformAgentSessionFileUploadRequest |
      PlatformAgentSessionFilesListRequest | PlatformAgentSessionGetRequest | PlatformAgentSessionHeartbeatRequest,
    action: string
  ): Promise<PlatformAgentSessionRecord>;
  createSession(draft: PlatformAgentDraftRecord, request: PlatformAgentSessionCreateRequest): Promise<PlatformAgentSessionResponse>;
  heartbeatSession(agentId: string, sessionId: string, request: PlatformAgentSessionHeartbeatRequest): Promise<PlatformAgentSessionResponse>;
  closeSession(agentId: string, sessionId: string, request: PlatformAgentSessionCloseRequest): Promise<PlatformAgentSessionResponse>;
  cleanupAgentSession(
    agentId: string,
    sessionId: string,
    request: PlatformAgentSessionCloseRequest,
    session: PlatformAgentSessionRecord
  ): Promise<PlatformAgentSessionResponse>;
  cleanupSessionsWithLease(request: PlatformAgentSessionCleanupRequest): Promise<PlatformAgentSessionCleanupResponse>;
  uploadSessionFiles(
    session: PlatformAgentSessionRecord,
    request: PlatformAgentSessionFileUploadRequest,
    memory: PlatformAgentStudioServiceOptions["memory"]
  ): Promise<PlatformAgentSessionFilesResponse>;
  importSelectedProjectFiles(
    session: PlatformAgentSessionRecord,
    request: PlatformAgentSessionProjectFilesImportRequest
  ): Promise<PlatformAgentSessionFilesResponse>;
  listSessionFiles(
    session: PlatformAgentSessionRecord,
    request: PlatformAgentSessionFilesListRequest | PlatformAgentRunRequest
  ): Promise<PlatformAgentSessionFilesResponse>;
  readSessionFile: ReturnType<typeof createPlatformAgentSessionFileStore>["readSessionFile"];
  agentSessionMemoryAccessScope(session: PlatformAgentSessionRecord): PlatformLongTurnMemoryAccessScope;
  agentSessionIngestJobStatuses(
    session: PlatformAgentSessionRecord,
    files: PlatformAgentSessionFileRecord[]
  ): Promise<Map<string, string>>;
  executeAgentTestRun: ReturnType<typeof createPlatformAgentRunExecutor>["executeAgentTestRun"];
  executePublishedAgentRunRecord: ReturnType<typeof createPlatformAgentRunExecutor>["executePublishedAgentRunRecord"];
  agentRunResponseFromRecord(run: PlatformAgentRunRecord): PlatformAgentRunResponse;
  saveLiteSessionRun(run: PlatformAgentRunRecord, request: PlatformAgentRunRequest): Promise<PlatformAgentRunRecord>;
}

export function createPlatformAgentSessionOperations(
  context: PlatformAgentSessionOperationsContext
): Pick<PlatformAgentStudioService, SessionOperationKeys> {
  const {
    runtimeOptions,
    requireAgentSessionDraft,
    getOwnedAgentSession,
    createSession,
    heartbeatSession,
    closeSession,
    cleanupAgentSession,
    cleanupSessionsWithLease,
    uploadSessionFiles,
    importSelectedProjectFiles,
    listSessionFiles,
    readSessionFile,
    agentSessionMemoryAccessScope,
    agentSessionIngestJobStatuses,
    executeAgentTestRun,
    executePublishedAgentRunRecord,
    agentRunResponseFromRecord,
    saveLiteSessionRun
  } = context;

  return {
    createSession: async (agentId, request): Promise<PlatformAgentSessionResponse> => {
      const draft = await requireAgentSessionDraft(agentId, request, "create agent session");
      return createSession(draft, request);
    },
    getSession: async (agentId, sessionId, request): Promise<PlatformAgentSessionResponse> => {
      await requireAgentSessionDraft(agentId, request, "read agent session");
      const session = await getOwnedAgentSession(agentId, sessionId, request, "read agent session");
      return {
        ok: true,
        kind: "agent_session",
        generatedAt: nowIso(),
        agentId: session.agentId,
        projectId: session.projectId,
        resourceId: session.resourceId,
        resourceType: session.resourceType,
        projectBinding: session.projectBinding,
        session
      };
    },
    heartbeatSession: async (agentId, sessionId, request): Promise<PlatformAgentSessionResponse> => {
      await requireAgentSessionDraft(agentId, request, "heartbeat agent session");
      await getOwnedAgentSession(agentId, sessionId, request, "heartbeat agent session");
      return heartbeatSession(agentId, sessionId, request);
    },
    closeSession: async (agentId, sessionId, request): Promise<PlatformAgentSessionResponse> => {
      await requireAgentSessionDraft(agentId, request, "close agent session");
      await getOwnedAgentSession(agentId, sessionId, request, "close agent session");
      const closing = await closeSession(agentId, sessionId, request);
      return closing.session.status === "deleted"
        ? closing
        : cleanupAgentSession(agentId, sessionId, request, closing.session);
    },
    cleanupSessions: async (request): Promise<PlatformAgentSessionCleanupResponse> => cleanupSessionsWithLease({
      ...request,
      actor: requireVerifiedAgentActor(request.actor, "session cleanup")
    }),
    uploadSessionFiles: async (agentId, sessionId, request): Promise<PlatformAgentSessionFilesResponse> => {
      await requireAgentSessionDraft(agentId, request, "upload agent session files");
      const session = await getOwnedAgentSession(agentId, sessionId, request, "upload agent session files");
      return uploadSessionFiles(session, request, runtimeOptions.memory);
    },
    importSessionProjectFiles: async (agentId, sessionId, request): Promise<PlatformAgentSessionFilesResponse> => {
      await requireAgentSessionDraft(agentId, request, "import agent session project files");
      const session = await getOwnedAgentSession(agentId, sessionId, request, "import agent session project files");
      return importSelectedProjectFiles(session, request);
    },
    listSessionFiles: async (agentId, sessionId, request): Promise<PlatformAgentSessionFilesResponse> => {
      await requireAgentSessionDraft(agentId, request, "list agent session files");
      const session = await getOwnedAgentSession(agentId, sessionId, request, "list agent session files");
      return listSessionFiles(session, request);
    },
    getSessionIngestJob: async (agentId, sessionId, jobId, request): Promise<PlatformAgentSessionIngestJobResponse> => {
      await requireAgentSessionDraft(agentId, request, "read agent session ingest job");
      const session = await getOwnedAgentSession(agentId, sessionId, request, "read agent session ingest job");
      if (!runtimeOptions.memory) throw new PlatformAgentError("agent session ingest jobs require memory service", 503);
      const jobResponse = await runtimeOptions.memory.getLongTurnIngestJob(jobId, agentSessionMemoryAccessScope(session));
      return {
        ok: true,
        kind: "agent_session_ingest_job",
        generatedAt: nowIso(),
        agentId: session.agentId,
        sessionId: session.sessionId,
        projectId: session.projectId,
        resourceId: session.resourceId,
        resourceType: session.resourceType,
        projectBinding: session.projectBinding,
        session,
        job: platformAgentSessionIngestJobSummary(jobResponse.job)
      };
    },
    runSession: async (agentId, sessionId, request, operationContext, hooks): Promise<PlatformAgentRunResponse | PlatformAgentTestRunResponse> => {
      const publicAccess = isPlatformAgentLitePublicRequest(request);
      const draft = await requireAgentSessionDraft(agentId, request, "run agent session", { requirePublished: publicAccess });
      const session = await getOwnedAgentSession(agentId, sessionId, request, "run agent session");
      if (session.status !== "active") throw new PlatformAgentError(`agent session is ${session.status}`, 410);
      const sessionFiles = await listSessionFiles(session, request);
      const ingestJobStatuses = await agentSessionIngestJobStatuses(session, sessionFiles.files);
      const sessionTools = createPlatformAgentSessionToolService({
        base: operationContext?.tools ?? runtimeOptions.tools,
        session,
        listSessionFiles: async () => (await listSessionFiles(session, request)).files,
        readSessionFile: (fileRequest) => readSessionFile(session, { ...request, ...fileRequest }),
        memory: runtimeOptions.memory
      });
      const sessionContext: PlatformAgentOperationContext = { ...(operationContext ?? {}), tools: sessionTools };
      const configuredRetrieval = draft.publishSettings?.retrievalContexts?.[0];
      const sessionRetrieval = platformAgentSessionRetrievalContext(session);
      const runRequest: PlatformAgentRunRequest = {
        ...request,
        sessionId,
        runtimeRetrievalContexts: [{
          ...sessionRetrieval,
          ...(configuredRetrieval?.limit !== undefined ? { limit: configuredRetrieval.limit } : {}),
          ...(configuredRetrieval?.scoreThreshold !== undefined ? { scoreThreshold: configuredRetrieval.scoreThreshold } : {}),
          ...(configuredRetrieval?.maxContextChars !== undefined ? { maxContextChars: configuredRetrieval.maxContextChars } : {})
        }],
        runtimeRetrievalMode: "replace",
        runtimeInstructionMode: "session_ephemeral",
        runtimeSessionContext: agentLiteSessionRuntimeContext(session, sessionFiles.files, ingestJobStatuses),
        disabledRuntimeToolNames: AGENT_LITE_SESSION_DISABLED_TOOL_NAMES,
        ignorePublishedKnowledgeSources: true
      };
      if (publicAccess) markPlatformAgentLitePublicRequest(runRequest);
      if (draft.status !== "published") {
        return executeAgentTestRun(agentId, runRequest, sessionContext, {
          ...(hooks?.runtime ? { runtime: hooks.runtime } : {}),
          runtimeProfileId: "assist"
        });
      }
      return agentRunResponseFromRecord(await executePublishedAgentRunRecord(agentId, runRequest, sessionContext, {
        ...(hooks?.runtime ? { runtime: hooks.runtime } : {}),
        runtimeProfileId: "assist",
        executePersist: async (_execute, run) => saveLiteSessionRun(run, { ...request, sessionId })
      }));
    }
  };
}
