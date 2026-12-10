import {agentMemoryInvocation} from "../access/platform_agent_memory_access.js";
import {markCadOnlySession} from "../../cad/agent-tools/platform_agent_cad_model_surfaces.js";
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
  PlatformAgentSessionFileBufferUploadRequest,
  PlatformAgentStudioService,
  PlatformAgentStudioServiceOptions
} from "../platform_agent_contract.js";
import { PlatformAgentError, nowIso } from "../models/platform_agent_model.js";
import {
  isPlatformAgentLitePublicRequest,
  markPlatformAgentLitePublicRequest
} from "../access/platform_agent_lite_public_access.js";
import { createPlatformAgentSessionToolService } from "./platform_agent_session_tools.js";
import {
  createPlatformAgentSessionFileStore,
  platformAgentSessionIngestJobSummary
} from "./platform_agent_session_file_store.js";
import {
  platformAgentSessionRetrievalContext
} from "./platform_agent_session_store.js";
import {
  agentLiteSessionRuntimeContext
} from "../support/platform_agent_service_support.js";
import { requireVerifiedAgentActor } from "../access/platform_agent_service_scope.js";
import { createPlatformAgentRunExecutor } from "../runtime/platform_agent_run_execution.js";

type SessionOperationKeys =
  | "createSession"
  | "getSession"
  | "heartbeatSession"
  | "closeSession"
  | "cleanupSessions"
  | "uploadSessionFiles"
  | "uploadSessionFilesBinary"
  | "importSessionProjectFiles"
  | "listSessionFiles"
  | "previewSessionCad"
  | "getSessionIngestJob"
  | "runSession";

export interface PlatformAgentSessionOperationsContext {
  runtimeOptions: PlatformAgentStudioServiceOptions;
  requireAgentSessionDraft(
    agentId: string,
    request: PlatformAgentSessionCreateRequest |
      PlatformAgentSessionFileUploadRequest |
      PlatformAgentSessionFileBufferUploadRequest |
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
      PlatformAgentSessionFileBufferUploadRequest |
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
    request: PlatformAgentSessionFileUploadRequest | PlatformAgentSessionFileBufferUploadRequest,
    memory: PlatformAgentStudioServiceOptions["memory"]
  ): Promise<PlatformAgentSessionFilesResponse>;
  uploadSessionFilesBinary(
    session: PlatformAgentSessionRecord,
    request: PlatformAgentSessionFileBufferUploadRequest,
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
    files: PlatformAgentSessionFileRecord[],
    invocation?: import("../../../memory/retrieval/memory_runtime_authority.js").MemoryInvocationOptions
  ): Promise<Map<string, string>>;
  executeAgentTestRun: ReturnType<typeof createPlatformAgentRunExecutor>["executeAgentTestRun"];
  executePublishedAgentRunRecord: ReturnType<typeof createPlatformAgentRunExecutor>["executePublishedAgentRunRecord"];
  agentRunResponseFromRecord(run: PlatformAgentRunRecord): PlatformAgentRunResponse;
  saveLiteSessionRun(run: PlatformAgentRunRecord, request: PlatformAgentRunRequest): Promise<PlatformAgentRunRecord>;
}

const CAD_FILE_PATTERN = /\.(?:dwg|dxf)$/iu;
const CAD_REQUEST_PATTERN = /(?:\bCAD\b|\bDWG\b|\bDXF\b|drawing|blueprint|圖紙|图纸|圖則|图则|圖面|图面)/iu;
const CAD_REUSE_ONLY_PATTERN = /(?:(?:不要|无需|不用|毋须|毋須|毋需|do\s+not|don't|no\s+need\s+to).{0,16}(?:重新|再次|再|again).{0,10}(?:读图|讀圖|读取|讀取|调用|調用|read|call)|(?:复用|重用|沿用|reuse).{0,20}(?:上一轮|上一輪|封存|已有|previous|prior))/iu;

export function requestsReusableCadEvidenceOnly(input: string | undefined): boolean {
  return CAD_REUSE_ONLY_PATTERN.test(input ?? "");
}

export function requiredSessionToolResults(input: {
  draft: PlatformAgentDraftRecord;
  files: PlatformAgentSessionFileRecord[];
  request: PlatformAgentRunRequest;
}): string[] | undefined {
  const required = new Set(input.request.requiredToolResults ?? []);
  const hasCadTool = input.draft.toolNames.includes("agent.cad");
  const hasCadFile = input.files.some((file) => CAD_FILE_PATTERN.test(file.fileName));
  const asksForCad = CAD_REQUEST_PATTERN.test(input.request.input ?? "");
  const explicitlyRequiresFreshCad = input.request.requiredToolResults?.includes("agent.cad") === true;
  if (hasCadTool && hasCadFile && asksForCad
      && (!requestsReusableCadEvidenceOnly(input.request.input) || explicitlyRequiresFreshCad)) required.add("agent.cad");
  return required.size ? [...required].sort() : undefined;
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
    uploadSessionFilesBinary,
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
    uploadSessionFilesBinary: async (agentId, sessionId, request): Promise<PlatformAgentSessionFilesResponse> => {
      await requireAgentSessionDraft(agentId, request, "upload agent session binary files");
      const session = await getOwnedAgentSession(agentId, sessionId, request, "upload agent session binary files");
      return uploadSessionFilesBinary(session, request, runtimeOptions.memory);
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
    previewSessionCad: async (agentId, sessionId, fileId, request, tools, signal) => {
      const draft = await requireAgentSessionDraft(agentId, request, "preview current CAD file");
      if (!draft.toolNames.includes("agent.cad")) throw new PlatformAgentError("CAD preview is not enabled for this agent", 403);
      const session = await getOwnedAgentSession(agentId, sessionId, request, "preview current CAD file");
      if (session.status !== "active") throw new PlatformAgentError(`agent session is ${session.status}`, 410);
      const file = await readSessionFile(session, {...request, fileId});
      if (!/\.(dwg|dxf)$/iu.test(file.fileName)) throw new PlatformAgentError("Select an uploaded CAD file", 400);
      const sessionTools = createPlatformAgentSessionToolService({
        base: tools ?? runtimeOptions.tools, session,
        listSessionFiles: async () => (await listSessionFiles(session, request)).files,
        readSessionFile: fileRequest => readSessionFile(session, {...request, ...fileRequest}),
        memory: runtimeOptions.memory
      });
      const config = draft.toolBindings?.find(binding => binding.toolName === "agent.cad")?.config;
      return sessionTools.runAndStore("agent.cad", {...request, agentId, sessionId, sourceScope:"session", fileId,
        operation:"list_drawings", previewFirst:true, previewMode:"available_geometry", limit:1,
        ...(config ? {cadToolConfiguration:config,toolConfig:config} : {})}, {signal,scope:{
          projectId:session.projectId,resourceId:session.resourceId,resourceType:session.resourceType,
          organizationId:request.organizationId,spaceId:request.spaceId
        }});
    },
    getSessionIngestJob: async (agentId, sessionId, jobId, request): Promise<PlatformAgentSessionIngestJobResponse> => {
      await requireAgentSessionDraft(agentId, request, "read agent session ingest job");
      const session = await getOwnedAgentSession(agentId, sessionId, request, "read agent session ingest job");
      if (!runtimeOptions.memory) throw new PlatformAgentError("agent session ingest jobs require memory service", 503);
      const jobResponse = await runtimeOptions.memory.getLongTurnIngestJob(jobId, agentSessionMemoryAccessScope(session), agentMemoryInvocation(request));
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
      const ingestJobStatuses = await agentSessionIngestJobStatuses(session, sessionFiles.files, agentMemoryInvocation(request));
      const sessionTools = createPlatformAgentSessionToolService({
        base: operationContext?.tools ?? runtimeOptions.tools,
        session,
        listSessionFiles: async () => (await listSessionFiles(session, request)).files,
        readSessionFile: (fileRequest) => readSessionFile(session, { ...request, ...fileRequest }),
        memory: runtimeOptions.memory,
        modelAccess: operationContext?.modelAccess ?? agentMemoryInvocation(request).modelAccess
      });
      const sessionContext: PlatformAgentOperationContext = { ...(operationContext ?? {}), tools: sessionTools };
      const configuredRetrieval = draft.publishSettings?.retrievalContexts?.[0];
      const sessionRetrieval = platformAgentSessionRetrievalContext(session);
      const runRequest: PlatformAgentRunRequest = {
        ...request,
        sessionId,
        // A session is one conversation, not a new conversation for every run.
        // Bind on the server after ownership verification; ignore caller history IDs.
        conversationId: `agent-session:${sessionId}`,
        runtimeRetrievalContexts: [{
          ...sessionRetrieval,
          ...(configuredRetrieval?.limit !== undefined ? { limit: configuredRetrieval.limit } : {}),
          ...(configuredRetrieval?.scoreThreshold !== undefined ? { scoreThreshold: configuredRetrieval.scoreThreshold } : {}),
          ...(configuredRetrieval?.maxContextChars !== undefined ? { maxContextChars: configuredRetrieval.maxContextChars } : {})
        }],
        runtimeRetrievalMode: "append",
        runtimeInstructionMode: "default",
        runtimeSessionContext: agentLiteSessionRuntimeContext(session, sessionFiles.files, ingestJobStatuses),
        ignorePublishedKnowledgeSources: false
      };
      const currentCadFiles=sessionFiles.files.filter(file=>file.status!=="deleted");
      if(draft.toolNames.includes("agent.cad")&&currentCadFiles.length>0&&currentCadFiles.every(file=>CAD_FILE_PATTERN.test(file.fileName))){
        markCadOnlySession(runRequest);
        runRequest.runtimeSessionContext=JSON.stringify({kind:"current_cad_uploads",sessionId,sourceScope:"session",
          instruction:"Use only these owned current-conversation CAD files with sourceScope=session. File names, IDs and SHA256 below are the verified manifest; do not substitute project files. Use a typed CAD reading tool. Source properties and reference counts do not establish installed or procurement quantities.",
          files:currentCadFiles.map(file=>({fileId:file.fileId,fileName:file.fileName,sha256:file.sha256,sourceOrigin:file.sourceOrigin??{kind:"session_upload"}}))});
      }
      const callerRequiredCad = request.requiredToolResults?.includes("agent.cad") === true;
      if (!callerRequiredCad && draft.toolNames.includes("agent.cad") && requestsReusableCadEvidenceOnly(runRequest.input)) {
        runRequest.disabledRuntimeToolNames = [...new Set([...(runRequest.disabledRuntimeToolNames ?? []), "agent.cad"])];
      }
      const requiredToolResults = requiredSessionToolResults({
        draft,
        files: sessionFiles.files,
        request: runRequest
      });
      if (requiredToolResults) {
        runRequest.requiredToolResults = requiredToolResults;
        if (!callerRequiredCad && requiredToolResults.includes("agent.cad")) {
          runRequest.reusableRequiredToolResults = ["agent.cad"];
        }
      }
      if (publicAccess) markPlatformAgentLitePublicRequest(runRequest);
      if (draft.status !== "published") {
        return executeAgentTestRun(agentId, runRequest, sessionContext, {
          ...(hooks?.runtime ? { runtime: hooks.runtime } : {})
        });
      }
      return agentRunResponseFromRecord(await executePublishedAgentRunRecord(agentId, runRequest, sessionContext, {
        ...(hooks?.runtime ? { runtime: hooks.runtime } : {}),
        executePersist: async (_execute, run) => saveLiteSessionRun(run, { ...request, sessionId })
      }));
    }
  };
}
