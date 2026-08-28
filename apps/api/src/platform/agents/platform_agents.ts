import type {
  PlatformAgentDraftRecord,
  PlatformAgentJobProgress,
  PlatformAgentJobRecord,
  PlatformAgentRunRecord,
  PlatformAgentRunRequest,
  PlatformAgentRuntimeDynamicNodeQueueResponse,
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
  PlatformAgentSessionProjectFilesImportRequest,
  PlatformAgentSessionRecord,
  PlatformAgentSessionResponse
} from "#shared/agents";
import type { PlatformLongTurnMemoryAccessScope } from "#shared/memory";
import { platformAgentIdFromPublishedAppId } from "./platform_agent_apps.js";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../../core/persistence/platform_persistence_helpers.js";
import { createPlatformBlobStore } from "../../core/persistence/platform_blob_store.js";
import type { PlatformStorageOptions } from "../../core/persistence/platform_storage.js";
import type {
  PlatformAgentObjectSecurityPrincipalResolver,
  PlatformAgentJobProgressPublication,
  PlatformAgentProviderUsageAlert,
  PlatformAgentProviderUsageAlertPublisher,
  PlatformAgentProjectResourceFilters,
  PlatformAgentStudioService,
  PlatformAgentStudioServiceOptions
} from "./platform_agent_contract.js";
import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";
import { boundedLimit, nowIso, PlatformAgentError, stringValue } from "./platform_agent_model.js";
import { createPlatformAgentRunJobProgressModel } from "./platform_agent_job_progress_model.js";
import { createPlatformAgentJobStore } from "./platform_agent_job_store.js";
import { createPlatformAgentJobExecutor } from "./platform_agent_job_execution.js";
import { createPlatformAgentHarnessStore } from "./platform_agent_harness_store.js";
import { createPlatformAgentRunStore } from "./platform_agent_run_store.js";
import {
  createPlatformAgentSessionStore,
  platformAgentSessionMemoryDatasetId
} from "./platform_agent_session_store.js";
import { isPlatformAgentLitePublicRequest } from "./platform_agent_lite_public_access.js";
import { createPlatformAgentSessionFileStore } from "./platform_agent_session_file_store.js";
import { createPlatformAgentDraftStore } from "./platform_agent_draft_store.js";
import { createPlatformAgentRuntimeBudgetStore } from "./platform_agent_runtime_budget_store.js";
import {
  createPlatformAgentPersistenceContextCompactionStore,
  defaultPlatformAgentContextCompactionPolicy,
  isUsablePlatformAgentContextCompaction
} from "./platform_agent_context_compaction.js";
import type { PlatformTenantScope } from "../tenancy/platform_tenant_scope.js";
import {
  createInMemoryPlatformAgentProviderUsageLedger,
  createPlatformAgentPersistenceProviderUsageLedger
} from "./platform_agent_provider_usage_ledger.js";
import { createInProcessPlatformAgentJobProgressHub } from "./platform_agent_progress_hub.js";
import {
  platformAgentRuntimeDynamicNodeQueueHealth,
  platformAgentRuntimeDynamicNodeQueueLifecycleAuthorityForStorage,
  platformAgentJobsRuntimeDynamicNodeQueueItems,
  summarizePlatformAgentRuntimeDynamicNodeQueueItems,
  summarizePlatformAgentRuntimeDynamicNodeTerminalEvidence
} from "./platform_agent_runtime_dynamic_subplan.js";
import { createPlatformAgentHarnessExecutor } from "./platform_agent_harness_execution.js";
import { createPlatformAgentRunExecutor } from "./platform_agent_run_execution.js";
import {
  assertAgentProjectResource,
  assertAgentScopeMatchesDraft,
  PLATFORM_AGENT_AREA,
  requireAgentTenantScope,
  requireVerifiedAgentActor
} from "./platform_agent_service_scope.js";
import {
  boundedAgentPlanMaxParallelNodes,
  DEFAULT_AGENT_CONTEXT_COMPACTION_INLINE_MAX_BYTES,
  type PlatformAgentOwnedSessionRequest,
  PLATFORM_AGENT_RUNTIME_DEFAULT_MODEL,
  providerUsageAlertRecord,
  requireAgentDedicatedPersistence
} from "./platform_agent_service_support.js";
import { createPlatformAgentSessionOperations } from "./platform_agent_session_operations.js";
import { createPlatformAgentJobOperations } from "./platform_agent_job_operations.js";
import { createPlatformAgentDraftOperations } from "./platform_agent_draft_operations.js";
import { createPlatformAgentRegistryOperations } from "./platform_agent_registry_operations.js";
import { createPlatformAgentRuntimeSessionReadOperations } from "./platform_agent_runtime_session_read.js";

export type {
  PlatformAgentOperationContext,
  PlatformAgentStudioService,
  PlatformAgentStudioServiceOptions
} from "./platform_agent_contract.js";
export { PlatformAgentError } from "./platform_agent_model.js";
export { evaluateAgentHarnessCase } from "./platform_agent_harness_evaluation.js";

export const PLATFORM_AGENT_SESSION_STATUS_CONCURRENCY = 4;
const PLATFORM_AGENT_PROJECT_FILE_READ_CONCURRENCY = 4;

export function createPlatformAgentStudioService(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  options: PlatformAgentStudioServiceOptions
): PlatformAgentStudioService {
  const namespace = persistenceNamespace(storage.namespace);
  let objectSecurityPrincipalResolver: PlatformAgentObjectSecurityPrincipalResolver | undefined =
    options.resolveObjectSecurityPrincipal;
  const sessionBlobStore =
    options.sessionBlobStore ?? (options.appRoot ? createPlatformBlobStore(options.appRoot, storage) : undefined);
  const contextCompactionPolicy = {
    ...defaultPlatformAgentContextCompactionPolicy,
    ...(options.contextCompactionPolicy ?? {})
  };
  const agentPlanMaxParallelNodes = boundedAgentPlanMaxParallelNodes(options.agentPlanMaxParallelNodes);
  const {
    initialAgentRunJobPlan,
    withAgentRunPlanScheduling,
    agentRunPlanNodeIdForRuntimeKind,
    agentRunModelTurnPlanNodeId,
    agentRunToolCallPlanNodeId,
    agentRunPlanNodeKindForRuntimePhase,
    consumeAgentRunJobContext,
    appendAgentRunJobProgressMessage,
    agentRunRuntimeContinuationDispatchMessage,
    agentRunRuntimeContinuationDispatchMetadata,
    updateAgentRunJobPlanNode,
    prepareAgentRunPlanNodesForRunnableStart,
    markAgentRunJobPlanFailure,
    initialAgentRunJobProgress,
    updateAgentRunJobProgressStep,
    completeSuccessfulAgentRunJobProgress,
    cancelAgentRunJobProgress
  } = createPlatformAgentRunJobProgressModel({
    agentPlanMaxParallelNodes,
    contextCompactionPolicy
  });
  const inProcessProgressHub = createInProcessPlatformAgentJobProgressHub();
  const jobProgressPublisher = options.jobProgressPublisher
    ? {
        async publish(publication: PlatformAgentJobProgressPublication): Promise<void> {
          inProcessProgressHub.publish(publication);
          await options.jobProgressPublisher?.publish(publication);
        }
      }
    : inProcessProgressHub;
  const persistedProviderUsageAlertPublisher: PlatformAgentProviderUsageAlertPublisher | undefined = persistence
    ? {
        async publish(alert: PlatformAgentProviderUsageAlert): Promise<void> {
          const record = providerUsageAlertRecord(alert);
          const tenant = requireAgentTenantScope(record);
          await persistence.writeBatch([
            {
              kind: "agent-provider-usage-alert.upsert",
              namespace,
              ...tenant,
              alert: record,
              updatedAt: record.generatedAt
            },
            {
              kind: "event.append",
              event: {
                namespace,
                ...tenant,
                area: PLATFORM_AGENT_AREA,
                eventType: "agents.agent.provider_usage_alert",
                recordId: record.agentId,
                payload: {
                  alertId: record.alertId,
                  agentId: record.agentId,
                  runId: record.runId,
                  projectId: record.projectId,
                  resourceId: record.resourceId,
                  resourceType: record.resourceType,
                  reason: record.reason,
                  used: record.used,
                  limit: record.limit,
                  usageRatio: record.usageRatio,
                  resetAt: record.resetAt,
                  generatedAt: record.generatedAt
                }
              }
            }
          ]);
          await options.providerUsageAlertPublisher?.publish(alert);
        }
      }
    : options.providerUsageAlertPublisher;
  const agentContextCompactionPersistence =
    persistence?.agents &&
    persistence.agents.saveAgentContextCompaction &&
    persistence.agents.loadAgentContextCompaction
      ? {
          saveAgentContextCompaction: persistence.agents.saveAgentContextCompaction.bind(persistence.agents),
          loadAgentContextCompaction: persistence.agents.loadAgentContextCompaction.bind(persistence.agents)
        }
      : undefined;
  const agentProviderUsagePersistence =
    persistence?.agents &&
    persistence.agents.loadAgentProviderUsageState &&
    persistence.agents.withAgentProviderUsageState
      ? {
          loadAgentProviderUsageState: persistence.agents.loadAgentProviderUsageState.bind(persistence.agents),
          withAgentProviderUsageState: persistence.agents.withAgentProviderUsageState.bind(persistence.agents)
        }
      : undefined;
  const runtimeOptions: PlatformAgentStudioServiceOptions = {
    ...options,
    contextCompactionStore:
      options.contextCompactionStore ??
      (agentContextCompactionPersistence
        ? createPlatformAgentPersistenceContextCompactionStore(agentContextCompactionPersistence)
        : undefined),
    contextCompactionPolicy,
    contextCompactionInlineMaxBytes:
      options.contextCompactionInlineMaxBytes ?? DEFAULT_AGENT_CONTEXT_COMPACTION_INLINE_MAX_BYTES,
    providerUsageLedger:
      options.providerUsageLedger ??
      (agentProviderUsagePersistence
        ? createPlatformAgentPersistenceProviderUsageLedger(agentProviderUsagePersistence, () => Date.now(), {
            alertPublisher: persistedProviderUsageAlertPublisher,
            alertThresholdRatio: options.providerUsageAlertThresholdRatio
          })
        : createInMemoryPlatformAgentProviderUsageLedger(() => Date.now(), {
            alertPublisher: persistedProviderUsageAlertPublisher,
            alertThresholdRatio: options.providerUsageAlertThresholdRatio
          })),
    jobProgressPublisher,
    jobProgressSubscriber: options.jobProgressSubscriber ?? inProcessProgressHub,
    agentPlanMaxParallelNodes
  };
  const { saveJob, loadJobRecord, listJobRecords, claimNextJob, claimNextRuntimeDynamicNodes } =
    createPlatformAgentJobStore({
      namespace,
      persistence,
      jobProgressPublisher: runtimeOptions.jobProgressPublisher,
      agentPlanMaxParallelNodes
    });
  const {
    saveHarnessRun,
    loadHarnessRunRecord,
    listHarnessRunRecords,
    saveHarnessSuite,
    loadHarnessSuiteRecord,
    listHarnessSuiteRecords,
    claimDueHarnessSuiteRecords,
    normalizeHarnessCases,
    normalizeHarnessSuiteSchedule,
    validIsoDate,
    nextScheduleRunAt,
    recordScheduledJobResult
  } = createPlatformAgentHarnessStore({
    namespace,
    persistence
  });
  const {
    saveRun,
    loadRunRecord,
    loadRuntimeSession,
    deleteTestRunRecord,
    deleteConversationRunRecords,
    listRunRecords,
    listConversationRunRecords,
    saveRunFeedback,
    agentRunResponseFromRecord
  } = createPlatformAgentRunStore({
    area: PLATFORM_AGENT_AREA,
    namespace,
    persistence,
    dataConnectionStreamKernel: options.dataConnectionStreamKernel
  });
  const {
    createSession,
    getSession,
    heartbeatSession,
    closeSession,
    completeSessionCleanup,
    failSessionCleanup,
    listSessionCleanupCandidates
  } = createPlatformAgentSessionStore({
    area: PLATFORM_AGENT_AREA,
    namespace,
    persistence,
    now: runtimeOptions.sessionNow
  });
  const { uploadSessionFiles, listSessionFiles, readSessionFile, deleteSessionFiles } =
    createPlatformAgentSessionFileStore({
      area: PLATFORM_AGENT_AREA,
      namespace,
      persistence,
      blobStore: sessionBlobStore,
      textExtractor: runtimeOptions.sessionFileTextExtractor
    });
  const {
    save,
    load,
    loadInScope,
    listDraftRecords,
    listDraftRecordsPage,
    listPublishedFunctionDrafts,
    loadPublishedFunctionDraft
  } = createPlatformAgentDraftStore({
    area: PLATFORM_AGENT_AREA,
    namespace,
    persistence,
    projects: options.projects
  });
  const {
    loadRuntimeBudgetPolicyRecord,
    effectiveRuntimeBudgetPolicy,
    runtimeBudgetPolicyResponse,
    saveRuntimeBudgetPolicyRecord
  } = createPlatformAgentRuntimeBudgetStore({
    area: PLATFORM_AGENT_AREA,
    namespace,
    persistence,
    defaultPolicy: runtimeOptions.runtimeBudgetPolicy
  });
  let lastAgentRunTimestampMs = 0;
  let lastAgentJobTimestampMs = 0;

  function nextAgentRunTimestamp(): string {
    const current = Date.now();
    const next = current <= lastAgentRunTimestampMs ? lastAgentRunTimestampMs + 1 : current;
    lastAgentRunTimestampMs = next;
    return new Date(next).toISOString();
  }

  function nextAgentJobTimestamp(preferred?: string): string {
    const preferredMs = preferred ? Date.parse(preferred) : NaN;
    const current = Number.isFinite(preferredMs) ? preferredMs : Date.now();
    const next = current <= lastAgentJobTimestampMs ? lastAgentJobTimestampMs + 1 : current;
    lastAgentJobTimestampMs = next;
    return new Date(next).toISOString();
  }

  function contextCompactionByteLength(compaction: NonNullable<PlatformAgentJobProgress["contextCompaction"]>): number {
    return Buffer.byteLength(JSON.stringify(compaction), "utf8");
  }

  async function externalizeAgentRunContextCompaction(job: PlatformAgentJobRecord): Promise<PlatformAgentJobRecord> {
    const compaction = job.progress?.contextCompaction;
    if (job.jobType !== "agent_run" || compaction?.status !== "compacted" || !runtimeOptions.contextCompactionStore) {
      return job;
    }
    const tenant = requireAgentTenantScope(job);
    const pointer = await runtimeOptions.contextCompactionStore.saveCompaction({
      ...tenant,
      namespace,
      jobId: job.jobId,
      compaction,
      updatedAt: compaction.updatedAt
    });
    const inlineMaxBytes = Math.max(0, Math.trunc(runtimeOptions.contextCompactionInlineMaxBytes ?? 0));
    if (!pointer || contextCompactionByteLength(compaction) <= inlineMaxBytes) {
      return job;
    }
    return {
      ...job,
      progress: job.progress
        ? {
            ...job.progress,
            contextCompaction: {
              version: compaction.version,
              status: compaction.status,
              updatedAt: compaction.updatedAt,
              storeRef: pointer,
              reason: compaction.reason,
              sourceEventCount: compaction.sourceEventCount,
              retainedEventCount: compaction.retainedEventCount,
              budget: compaction.budget
            }
          }
        : job.progress
    };
  }

  async function loadAgentRunContextCompaction(
    job: PlatformAgentJobRecord
  ): Promise<NonNullable<PlatformAgentJobProgress["contextCompaction"]> | undefined> {
    if (isUsablePlatformAgentContextCompaction(job.progress?.contextCompaction)) {
      return job.progress.contextCompaction;
    }
    const stored = await runtimeOptions.contextCompactionStore?.loadCompaction(
      namespace,
      job.jobId,
      requireAgentTenantScope(job)
    );
    return isUsablePlatformAgentContextCompaction(stored) ? stored : undefined;
  }

  async function defaultModel(tenant: PlatformTenantScope = {}): Promise<string> {
    const resolved = await options.resolveDefaultModel?.(tenant).catch(() => null);
    return stringValue(resolved, stringValue(options.defaultModel, PLATFORM_AGENT_RUNTIME_DEFAULT_MODEL));
  }

  async function runtimeOptionsForDraft(
    draft: PlatformAgentDraftRecord,
    tenant: PlatformTenantScope = {}
  ): Promise<PlatformAgentStudioServiceOptions> {
    const runtimeBudgetPolicy = await effectiveRuntimeBudgetPolicy(draft, tenant);
    return {
      ...runtimeOptions,
      ...(runtimeBudgetPolicy ? { runtimeBudgetPolicy } : { runtimeBudgetPolicy: undefined })
    };
  }

  async function requireDraft(
    agentId: string,
    filters: PlatformAgentProjectResourceFilters = {}
  ): Promise<PlatformAgentDraftRecord> {
    const draft = await load(agentId, filters);
    if (!draft) throw new PlatformAgentError("agent draft not found", 404);
    return draft;
  }

  async function loadPublishedAppDraft(
    appOrAgentId: string,
    filters: PlatformAgentProjectResourceFilters
  ): Promise<PlatformAgentDraftRecord | null> {
    return loadInScope(platformAgentIdFromPublishedAppId(appOrAgentId), filters);
  }

  const { runPublishedAgentFunction, executePublishedAgentRunRecord, executeAgentTestRun } =
    createPlatformAgentRunExecutor({
      namespace,
      storage: {
        ...storage,
        namespace
      },
      persistence,
      options,
      requireDraft,
      saveRun,
      listConversationRunRecords,
      nextAgentRunTimestamp,
      runtimeOptionsForDraft
    });

  async function listRuntimeDynamicNodeQueueResponse(
    limit: number | undefined,
    filters: PlatformAgentProjectResourceFilters = {}
  ): Promise<PlatformAgentRuntimeDynamicNodeQueueResponse> {
    const cappedLimit = boundedLimit(limit ?? 100);
    const dedicated = persistence ? requireAgentDedicatedPersistence(persistence) : undefined;
    const items = dedicated?.listAgentRuntimeDynamicNodeQueueItems
      ? await dedicated.listAgentRuntimeDynamicNodeQueueItems(namespace, cappedLimit, filters)
      : await (async () => {
          const drafts = await listDraftRecords(Math.min(cappedLimit * 2, 100), filters);
          const jobs: PlatformAgentJobRecord[] = [];
          for (const draft of drafts) {
            jobs.push(...(await listJobRecords(draft.agentId, Math.min(cappedLimit * 3, 100), filters)));
          }
          return platformAgentJobsRuntimeDynamicNodeQueueItems(jobs).slice(0, cappedLimit);
        })();
    const backlogSummary = dedicated?.summarizeAgentRuntimeDynamicNodeQueue
      ? await dedicated.summarizeAgentRuntimeDynamicNodeQueue(namespace, filters)
      : undefined;
    const terminalEvidence = dedicated?.listAgentRuntimeDynamicNodeTerminalEvidence
      ? await dedicated.listAgentRuntimeDynamicNodeTerminalEvidence(namespace, cappedLimit, filters)
      : undefined;
    const summary = summarizePlatformAgentRuntimeDynamicNodeQueueItems(items);
    const hasActiveRowLifecycle = items.some((item) => item.lifecycle.kind === "active_runtime_dynamic_node_row");
    const hasTerminalEvidenceRowStorage = Boolean(dedicated?.listAgentRuntimeDynamicNodeTerminalEvidence);
    return {
      ok: true,
      kind: "agent_runtime_dynamic_node_queue",
      generatedAt: nowIso(),
      total: items.length,
      ...(filters.projectId ? { projectId: filters.projectId } : {}),
      ...(filters.resourceId ? { resourceId: filters.resourceId } : {}),
      ...(filters.resourceType === "runtime-agent" ? { resourceType: filters.resourceType } : {}),
      summary,
      ...(backlogSummary ? { backlogSummary } : {}),
      health: platformAgentRuntimeDynamicNodeQueueHealth(backlogSummary ?? summary),
      lifecycleAuthority: platformAgentRuntimeDynamicNodeQueueLifecycleAuthorityForStorage(
        hasActiveRowLifecycle,
        hasTerminalEvidenceRowStorage
      ),
      items,
      ...(terminalEvidence?.length
        ? {
            terminalEvidenceSummary: summarizePlatformAgentRuntimeDynamicNodeTerminalEvidence(terminalEvidence)
          }
        : {}),
      ...(terminalEvidence?.length ? { terminalEvidence } : {})
    };
  }

  const { executeAgentHarness } = createPlatformAgentHarnessExecutor({
    namespace,
    persistence,
    requireDraft,
    executeAgentTestRun,
    saveHarnessRun,
    listRuntimeDynamicNodeQueueResponse
  });

  const { executeNextJob } = createPlatformAgentJobExecutor({
    namespace,
    persistence,
    agentPlanMaxParallelNodes,
    claimNextJob,
    claimNextRuntimeDynamicNodes,
    saveJob,
    loadJobRecord,
    loadInScope,
    loadHarnessSuiteRecord,
    projects: options.projects,
    objectSecurityPrincipalResolver: () => objectSecurityPrincipalResolver,
    recordScheduledJobResult,
    executePublishedAgentRunRecord,
    executeAgentHarness,
    requireAgentDedicatedPersistence,
    externalizeAgentRunContextCompaction,
    loadAgentRunContextCompaction,
    initialAgentRunJobPlan,
    withAgentRunPlanScheduling,
    agentRunPlanNodeIdForRuntimeKind,
    agentRunModelTurnPlanNodeId,
    agentRunToolCallPlanNodeId,
    agentRunPlanNodeKindForRuntimePhase,
    consumeAgentRunJobContext,
    appendAgentRunJobProgressMessage,
    agentRunRuntimeContinuationDispatchMessage,
    agentRunRuntimeContinuationDispatchMetadata,
    updateAgentRunJobPlanNode,
    prepareAgentRunPlanNodesForRunnableStart,
    markAgentRunJobPlanFailure,
    initialAgentRunJobProgress,
    updateAgentRunJobProgressStep,
    completeSuccessfulAgentRunJobProgress
  });

  async function requireAgentSessionDraft(
    agentId: string,
    request:
      | PlatformAgentSessionCreateRequest
      | PlatformAgentSessionFileUploadRequest
      | PlatformAgentSessionProjectFilesImportRequest
      | PlatformAgentSessionFilesListRequest
      | PlatformAgentSessionGetRequest
      | PlatformAgentSessionHeartbeatRequest
      | PlatformAgentSessionCloseRequest,
    action: string,
    optionsForAction: { requirePublished?: boolean } = {}
  ): Promise<PlatformAgentDraftRecord> {
    const draft = await requireDraft(agentId, request as PlatformAgentProjectResourceFilters);
    const actor = requireVerifiedAgentActor(request.actor, action);
    const projectBinding = assertAgentScopeMatchesDraft(request, draft);
    if (optionsForAction.requirePublished && draft.status !== "published") {
      throw new PlatformAgentError("agent must be published before a session can be created", 409);
    }
    if (options.projects && !isPlatformAgentLitePublicRequest(request)) {
      await assertAgentProjectResource(options.projects, projectBinding, actor, request);
    }
    return draft;
  }

  function assertAgentSessionOwner(
    session: PlatformAgentSessionRecord,
    request: PlatformAgentOwnedSessionRequest,
    action: string
  ): void {
    const actor = requireVerifiedAgentActor(request.actor, action);
    if (session.createdBy !== actor) {
      throw new PlatformAgentError("agent session not found", 404);
    }
  }

  async function getOwnedAgentSession(
    agentId: string,
    sessionId: string,
    request: PlatformAgentOwnedSessionRequest,
    action: string
  ): Promise<PlatformAgentSessionRecord> {
    const session = (await getSession(agentId, sessionId, request)).session;
    assertAgentSessionOwner(session, request, action);
    return session;
  }

  async function saveLiteSessionRun(
    run: PlatformAgentRunRecord,
    request: PlatformAgentRunRequest
  ): Promise<PlatformAgentRunRecord> {
    return saveRun(run, requireAgentTenantScope(request));
  }

  function agentSessionMemoryAccessScope(session: PlatformAgentSessionRecord): PlatformLongTurnMemoryAccessScope {
    const tenant = requireAgentTenantScope(session);
    return {
      organizationId: tenant.organizationId,
      spaceId: tenant.spaceId,
      projectId: session.projectId,
      resourceId: session.knowledgeResourceId,
      resourceType: session.knowledgeResourceType,
      indexId: session.indexId
    };
  }

  async function agentSessionIngestJobStatuses(
    session: PlatformAgentSessionRecord,
    files: PlatformAgentSessionFileRecord[]
  ): Promise<Map<string, string>> {
    const memory = runtimeOptions.memory;
    if (!memory || typeof memory.getLongTurnIngestJob !== "function") return new Map();
    const jobIds = Array.from(new Set(files.map((file) => file.ingestJobId).filter(Boolean) as string[]));
    if (!jobIds.length) return new Map();
    const scope = agentSessionMemoryAccessScope(session);
    const statusEntries = await mapWithConcurrency(jobIds, PLATFORM_AGENT_SESSION_STATUS_CONCURRENCY, async (jobId) => {
      try {
        const response = await memory.getLongTurnIngestJob(jobId, scope);
        return [jobId, response.job.status] as const;
      } catch {
        return [jobId, "queued"] as const;
      }
    });
    return new Map(statusEntries);
  }

  async function cleanupAgentSession(
    agentId: string,
    sessionId: string,
    request: PlatformAgentSessionCloseRequest,
    session: PlatformAgentSessionRecord
  ): Promise<PlatformAgentSessionResponse> {
    try {
      await deleteSessionFiles(session, request);
      if (runtimeOptions.memory) {
        await runtimeOptions.memory.deleteLongTurnDataset(
          platformAgentSessionMemoryDatasetId(session),
          agentSessionMemoryAccessScope(session),
          {
            ...(session.vectorCollectionName
              ? {
                  collectionName: session.vectorCollectionName,
                  vectorNamespace: session.vectorCollectionName
                }
              : {})
          }
        );
      }
      return completeSessionCleanup(agentId, sessionId, request);
    } catch (error) {
      await failSessionCleanup(agentId, sessionId, request, error).catch(() => undefined);
      if (error instanceof PlatformAgentError) throw error;
      throw new PlatformAgentError(
        `agent session cleanup failed: ${error instanceof Error ? error.message : String(error)}`,
        502
      );
    }
  }

  async function importSelectedProjectFiles(
    session: PlatformAgentSessionRecord,
    request: PlatformAgentSessionProjectFilesImportRequest
  ): Promise<PlatformAgentSessionFilesResponse> {
    if (!options.projects) {
      throw new PlatformAgentError("project file service is required for agent session imports", 503);
    }
    if (!Array.isArray(request.files) || !request.files.length) {
      throw new PlatformAgentError("agent session project file import requires files", 400);
    }
    if (request.files.length > 10) {
      throw new PlatformAgentError("too many agent session project files", 413);
    }
    const uploadFiles = await mapWithConcurrency(
      request.files,
      PLATFORM_AGENT_PROJECT_FILE_READ_CONCURRENCY,
      async (selection) => {
        const resourceId = stringValue(selection?.resourceId, "");
        const fileId = stringValue(selection?.fileId, "");
        if (!resourceId || !fileId) {
          throw new PlatformAgentError("agent session project file selection is invalid", 400);
        }
        const contentResponse = await options.projects!.readResourceFile(session.projectId, resourceId, fileId, {
          actor: request.actor,
          organizationId: request.organizationId,
          spaceId: request.spaceId
        });
        const content = contentResponse.content;
        if (content.byteLength > 5 * 1024 * 1024) {
          throw new PlatformAgentError("agent session project file is too large", 413);
        }
        return {
          fileName: contentResponse.file.fileName,
          ...(contentResponse.file.mimeType ? { mimeType: contentResponse.file.mimeType } : {}),
          content,
          metadata: {
            source: "project-file",
            sourceResourceId: resourceId,
            sourceFileId: fileId
          }
        };
      }
    );
    return uploadSessionFiles(
      session,
      {
        ...request,
        files: uploadFiles
      },
      runtimeOptions.memory
    );
  }

  function cleanupRequestForSession(
    session: PlatformAgentSessionRecord,
    request: PlatformAgentSessionCleanupRequest
  ): PlatformAgentSessionCloseRequest {
    const tenant = requireAgentTenantScope(session);
    return {
      actor: requireVerifiedAgentActor(request.actor, "session cleanup"),
      organizationId: tenant.organizationId,
      spaceId: tenant.spaceId,
      projectId: session.projectId,
      resourceId: session.resourceId,
      resourceType: session.resourceType,
      projectBinding: session.projectBinding
    };
  }

  async function cleanupSessionsBatch(
    request: PlatformAgentSessionCleanupRequest
  ): Promise<PlatformAgentSessionCleanupResponse> {
    const candidates = await listSessionCleanupCandidates(request);
    const sessions: PlatformAgentSessionCleanupResponse["sessions"] = [];
    for (const session of candidates) {
      const previousStatus = session.status;
      const closeRequest = cleanupRequestForSession(session, request);
      try {
        const closing = await closeSession(session.agentId, session.sessionId, closeRequest);
        const cleaned =
          closing.session.status === "deleted"
            ? closing
            : await cleanupAgentSession(session.agentId, session.sessionId, closeRequest, closing.session);
        sessions.push({
          agentId: session.agentId,
          sessionId: session.sessionId,
          projectId: session.projectId,
          resourceId: session.resourceId,
          resourceType: session.resourceType,
          datasetId: platformAgentSessionMemoryDatasetId(session),
          previousStatus,
          status: cleaned.session.status
        });
      } catch (error) {
        sessions.push({
          agentId: session.agentId,
          sessionId: session.sessionId,
          projectId: session.projectId,
          resourceId: session.resourceId,
          resourceType: session.resourceType,
          datasetId: platformAgentSessionMemoryDatasetId(session),
          previousStatus,
          status: "cleanup_failed",
          error: error instanceof Error ? error.message : String(error)
        });
      }
    }
    return {
      ok: true,
      kind: "agent_session_cleanup",
      generatedAt: nowIso(),
      total: sessions.length,
      cleaned: sessions.filter((session) => session.status === "deleted").length,
      failed: sessions.filter((session) => session.status === "cleanup_failed").length,
      sessions
    };
  }

  async function cleanupSessionsWithLease(
    request: PlatformAgentSessionCleanupRequest
  ): Promise<PlatformAgentSessionCleanupResponse> {
    const tenant = requireAgentTenantScope(request);
    const lockKey = `${namespace}:agents:session-cleanup:${tenant.organizationId}:${tenant.spaceId}`;
    return persistence?.withAdvisoryLock
      ? persistence.withAdvisoryLock(lockKey, () => cleanupSessionsBatch(request))
      : cleanupSessionsBatch(request);
  }

  return {
    attachObjectSecurityPrincipalResolver: (resolver) => {
      objectSecurityPrincipalResolver = resolver;
    },
    ...createPlatformAgentRegistryOperations({
      options,
      save,
      listDraftRecords,
      listDraftRecordsPage,
      listPublishedFunctionDrafts,
      loadPublishedFunctionDraft,
      loadPublishedAppDraft,
      runPublishedAgentFunction
    }),
    ...createPlatformAgentSessionOperations({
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
    }),
    ...createPlatformAgentRuntimeSessionReadOperations({
      requireDraft,
      loadRunRecord,
      loadRuntimeSession
    }),
    ...createPlatformAgentJobOperations({
      namespace,
      persistence,
      options,
      runtimeOptions,
      inProcessProgressHub,
      requireDraft,
      nextAgentJobTimestamp,
      listRuntimeDynamicNodeQueueResponse,
      saveJob,
      loadJobRecord,
      listJobRecords,
      claimNextRuntimeDynamicNodes,
      listHarnessRunRecords,
      loadHarnessRunRecord,
      saveHarnessSuite,
      loadHarnessSuiteRecord,
      listHarnessSuiteRecords,
      claimDueHarnessSuiteRecords,
      normalizeHarnessCases,
      normalizeHarnessSuiteSchedule,
      validIsoDate,
      nextScheduleRunAt,
      recordScheduledJobResult,
      listRunRecords,
      loadInScope,
      loadRuntimeBudgetPolicyRecord,
      runtimeBudgetPolicyResponse,
      saveRuntimeBudgetPolicyRecord,
      executeAgentHarness,
      executeNextJob,
      initialAgentRunJobProgress,
      cancelAgentRunJobProgress
    }),
    ...createPlatformAgentDraftOperations({
      storage,
      persistence,
      options,
      requireDraft,
      defaultModel,
      save,
      load,
      loadInScope,
      loadRunRecord,
      deleteTestRunRecord,
      deleteConversationRunRecords,
      saveRunFeedback,
      agentRunResponseFromRecord,
      executePublishedAgentRunRecord,
      executeAgentTestRun,
      executeAgentHarness
    })
  };
}
