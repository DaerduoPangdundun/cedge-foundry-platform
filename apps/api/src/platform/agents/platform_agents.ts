import { sessionFilesGoalEvent } from "../agent-supervision/platform_agent_supervision.js";
import {createAgentMemoryMaintenanceAuthority} from "./support/platform_agent_memory_maintenance.js";
import {createAgentSupervisionService} from "../agent-supervision/platform_agent_supervision.js";
import { createSupervisorJobControl } from "./jobs/platform_agent_supervisor_job_control.js";
import { createAgentHistoryAccess } from "../agent-supervision/platform_agent_supervision.js";
import {createPlatformAgentSessionToolService} from "./sessions/platform_agent_session_tools.js";
import {agentLiteSessionRuntimeContext} from "./support/platform_agent_service_support.js";
import {createAgentMemorySourceAuthority} from "./access/platform_agent_memory_source_authority.js";
import {agentMemoryInvocation, registerAgentMemorySourceAuthority} from "./access/platform_agent_memory_access.js";
import {sessionFileDocument} from "./sessions/platform_agent_session_file_store.js";
import {createPlatformAgentSessionCleanup} from "./sessions/platform_agent_session_cleanup.js";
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
import { platformAgentIdFromPublishedAppId } from "./support/platform_agent_apps.js";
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
  PlatformAgentSessionFileBufferUploadRequest,
  PlatformAgentStudioService,
  PlatformAgentStudioServiceOptions
} from "./platform_agent_contract.js";
import { mapWithConcurrency } from "../../core/limits/platform_concurrency.js";
import { boundedLimit, nowIso, PlatformAgentError, stringValue } from "./models/platform_agent_model.js";
import { createPlatformAgentRunJobProgressModel } from "./jobs/platform_agent_job_progress_model.js";
import { createPlatformAgentJobStore } from "./jobs/platform_agent_job_store.js";
import { createPlatformAgentJobExecutor } from "./jobs/platform_agent_job_execution.js";
import { createPlatformAgentHarnessStore } from "./harness/platform_agent_harness_store.js";
import { createPlatformAgentRunStore } from "./runs/platform_agent_run_store.js";
import {
  createPlatformAgentSessionStore,
  platformAgentSessionRetrievalContext,
  platformAgentSessionMemoryDatasetId
} from "./sessions/platform_agent_session_store.js";
import { isPlatformAgentLitePublicRequest } from "./access/platform_agent_lite_public_access.js";
import { createPlatformAgentSessionFileStore, PROJECT_FILE_REFERENCES } from "./sessions/platform_agent_session_file_store.js";
import { createPlatformAgentDraftStore } from "./registry/platform_agent_draft_store.js";
import { createPlatformAgentRuntimeBudgetStore } from "./runtime/platform_agent_runtime_budget_store.js";
import {
  createPlatformAgentPersistenceContextCompactionStore,
  defaultPlatformAgentContextCompactionPolicy,
  isUsablePlatformAgentContextCompaction
} from "./context/platform_agent_context_compaction.js";
import type { PlatformTenantScope } from "../tenancy/platform_tenant_scope.js";
import type { PlatformProjectAccessOptions } from "../projects/platform_project_contract.js";
import {
  createInMemoryPlatformAgentProviderUsageLedger,
  createPlatformAgentPersistenceProviderUsageLedger
} from "./models/platform_agent_provider_usage_ledger.js";
import { createInProcessPlatformAgentJobProgressHub } from "./jobs/platform_agent_progress_hub.js";
import {
  platformAgentRuntimeDynamicNodeQueueHealth,
  platformAgentRuntimeDynamicNodeQueueLifecycleAuthorityForStorage,
  platformAgentJobsRuntimeDynamicNodeQueueItems,
  summarizePlatformAgentRuntimeDynamicNodeQueueItems,
  summarizePlatformAgentRuntimeDynamicNodeTerminalEvidence
} from "./runtime/platform_agent_runtime_dynamic_subplan.js";
import { createPlatformAgentHarnessExecutor } from "./harness/platform_agent_harness_execution.js";
import { createPlatformAgentRunExecutor } from "./runtime/platform_agent_run_execution.js";
import {
  assertAgentProjectResource,
  assertAgentScopeMatchesDraft,
  PLATFORM_AGENT_AREA,
  requireAgentTenantScope,
  requireVerifiedAgentActor
} from "./access/platform_agent_service_scope.js";
import {
  boundedAgentPlanMaxParallelNodes,
  DEFAULT_AGENT_CONTEXT_COMPACTION_INLINE_MAX_BYTES,
  type PlatformAgentOwnedSessionRequest,
  PLATFORM_AGENT_RUNTIME_DEFAULT_MODEL,
  providerUsageAlertRecord,
  requireAgentDedicatedPersistence
} from "./support/platform_agent_service_support.js";
import { createPlatformAgentSessionOperations } from "./sessions/platform_agent_session_operations.js";
import { createPlatformAgentJobOperations } from "./jobs/platform_agent_job_operations.js";
import { createPlatformAgentDraftOperations } from "./registry/platform_agent_draft_operations.js";
import { createPlatformAgentRegistryOperations } from "./registry/platform_agent_registry_operations.js";
import { createPlatformAgentRuntimeSessionReadOperations } from "./runtime/platform_agent_runtime_session_read.js";

export type {
  PlatformAgentOperationContext,
  PlatformAgentStudioService,
  PlatformAgentStudioServiceOptions
} from "./platform_agent_contract.js";
export { PlatformAgentError } from "./models/platform_agent_model.js";
export { evaluateAgentHarnessCase } from "./harness/platform_agent_harness_evaluation.js";

export const PLATFORM_AGENT_SESSION_STATUS_CONCURRENCY = 4;
const PLATFORM_AGENT_PROJECT_FILE_READ_CONCURRENCY = 4;

export function createPlatformAgentStudioService(
  storage: PlatformStorageOptions,
  persistence: PlatformPersistenceService | undefined,
  options: PlatformAgentStudioServiceOptions
): PlatformAgentStudioService {
  const namespace = persistenceNamespace(storage.namespace);
  const historyAccess=createAgentHistoryAccess(namespace,persistence?.agentGoals,persistence?.agentSituations,options,()=>service);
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
  const { saveJob, loadJobRecord, listJobRecords, listJobRecordsPage, claimNextJob, claimNextRuntimeDynamicNodes } =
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
  const memoryMaintenance = createAgentMemoryMaintenanceAuthority({
    load: async session => (await getSession(session.agentId, session.sessionId, {
      ...requireAgentTenantScope(session), ...session.projectBinding, projectBinding: session.projectBinding, actor: session.createdBy
    })).session,
    now: runtimeOptions.sessionNow
  });
  const { uploadSessionFiles, listSessionFiles, readSessionFile, deleteSessionFiles } =
    createPlatformAgentSessionFileStore({
      area: PLATFORM_AGENT_AREA,
      namespace,
      persistence,
      blobStore: sessionBlobStore,
      readProjectFile: async (session, reference, request) => {
        if (!options.projects) throw new PlatformAgentError("project file service is unavailable", 503);
        const response = await options.projects.readResourceFile(session.projectId, reference.resourceId, reference.fileId,
          projectAccessForSession(session, request));
        return response.content;
      },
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
    // A terminal recovery starts a new execution window. Do not resurrect an
    // external checkpoint from the earlier, exhausted execution.
    return isUsablePlatformAgentContextCompaction(stored)
      && Date.parse(stored.updatedAt) >= Date.parse(job.queuedAt) ? stored : undefined;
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
      historyAccess,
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
    historyAccess,
    validateSupervisionJob: async job => await service.supervision?.validateJob(job) === true,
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
    resolveModelAuthorityCredential: options.resolveModelAuthorityCredential,
    recordScheduledJobResult,
    executePublishedAgentRunRecord: async (agentId, request, context, hooks) => {
      if (!request.sessionId || context?.supervisionRole !== "worker") return executePublishedAgentRunRecord(agentId, request, context, hooks);
      const session = await getOwnedAgentSession(agentId, request.sessionId, request, "run goal worker session");
      if (session.status !== "active") throw new PlatformAgentError("goal file session is no longer active", 410);
      const files = await listSessionFiles(session, request);
      const statuses = await agentSessionIngestJobStatuses(session, files.files, agentMemoryInvocation(request));
      const sessionTools = createPlatformAgentSessionToolService({base: context?.tools ?? runtimeOptions.tools, session,
        listSessionFiles: async () => (await listSessionFiles(session, request)).files,
        readSessionFile: r => readSessionFile(session, {...request, ...r}), memory: runtimeOptions.memory, modelAccess: context?.modelAccess});
      return executePublishedAgentRunRecord(agentId, {...request, runtimeSessionContext: agentLiteSessionRuntimeContext(session, files.files, statuses),
        runtimeRetrievalContexts: [platformAgentSessionRetrievalContext(session)], runtimeRetrievalMode: "append"}, {...context, tools: sessionTools}, hooks);
    },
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
      | PlatformAgentSessionFileBufferUploadRequest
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
    files: PlatformAgentSessionFileRecord[],
    invocation?: import("../../memory/retrieval/memory_runtime_authority.js").MemoryInvocationOptions
  ): Promise<Map<string, string>> {
    const memory = runtimeOptions.memory;
    if (!memory || typeof memory.getLongTurnIngestJob !== "function") return new Map();
    const jobIds = Array.from(new Set(files.map((file) => file.ingestJobId).filter(Boolean) as string[]));
    if (!jobIds.length) return new Map();
    const scope = agentSessionMemoryAccessScope(session);
    const statusEntries = await mapWithConcurrency(jobIds, PLATFORM_AGENT_SESSION_STATUS_CONCURRENCY, async (jobId) => {
      try {
        const response = await memory.getLongTurnIngestJob(jobId, scope, invocation);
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
            ...agentMemoryInvocation(request),
            ...(!agentMemoryInvocation(request).modelAccess ? {indexMaintenanceDeletion: memoryMaintenance.issue(session)} : {}),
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
          ...projectAccessForSession(session, request)
        });
        const content = contentResponse.content;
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
        files: uploadFiles,
        [PROJECT_FILE_REFERENCES]: request.files.map(file => ({ resourceId: file.resourceId, fileId: file.fileId }))
      },
      runtimeOptions.memory
    );
  }

  function projectAccessForSession(
    session: PlatformAgentSessionRecord,
    request: { actor?: string; organizationId?: string; spaceId?: string }
  ): PlatformProjectAccessOptions {
    const candidate = request as PlatformProjectAccessOptions;
    const tenant = requireAgentTenantScope(session);
    return {
      actor: request.actor,
      ...tenant,
      ...(candidate.actorGroups?.length ? { actorGroups: candidate.actorGroups } : {}),
      ...(candidate.actorPermissions?.length ? { actorPermissions: candidate.actorPermissions } : {}),
      ...(candidate.actorMarkingIds?.length ? { actorMarkingIds: candidate.actorMarkingIds } : {}),
      ...(candidate.elevation ? { elevation: candidate.elevation } : {}),
      ...(candidate.unrestricted !== undefined ? { unrestricted: candidate.unrestricted } : {})
    };
  }

  const {cleanupSessionsWithLease, cleanupAgentSessionsForDeletion} = createPlatformAgentSessionCleanup({
    namespace, persistence, listSessionCleanupCandidates, closeSession, cleanupAgentSession
  });

  const registryOperations = createPlatformAgentRegistryOperations({
      options,
      save,
      listDraftRecords,
      listDraftRecordsPage,
      listPublishedFunctionDrafts,
      loadPublishedFunctionDraft,
      loadPublishedAppDraft,
      runPublishedAgentFunction
  });
  const service: PlatformAgentStudioService = {
    attachObjectSecurityPrincipalResolver: (resolver) => {
      objectSecurityPrincipalResolver = resolver;
    },
    ...registryOperations,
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
      uploadSessionFilesBinary: uploadSessionFiles,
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
      historyAccess,
      requireDraft,
      loadRunRecord,
      loadRuntimeSession
    }),
    ...createPlatformAgentJobOperations({
      historyAccess,
      resultAuthorityServices: () => ({projects: options.projects, tools: options.tools, agents: registryOperations,
        auth: {resolveObjectSecurityPrincipal: objectSecurityPrincipalResolver} as import("../identity/platform_auth.js").PlatformAuthService}),
      loadRunRecord,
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
      listJobRecordsPage,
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
      historyAccess,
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
      executeAgentHarness,
      cleanupAgentSessionsForDeletion
    })
  };
  if (persistence?.agentGoals && options.supervisionEnabled !== false) {
    service.supervision = createAgentSupervisionService(namespace, persistence.agentGoals, () => service, options, persistence.agentSituations,
      createSupervisorJobControl(namespace,{loadJobRecord,saveJob,loadRunRecord,cancelProgress:cancelAgentRunJobProgress,modelKernel:persistence.executions}));
    const notifyFiles = async (agentId: string, request: PlatformAgentProjectResourceFilters, result: PlatformAgentSessionFilesResponse) => {
      const tenant = requireAgentTenantScope(request);
      if (!request.actor || !request.projectId || !request.resourceId) return;
      try {
        await service.supervision!.receive({...tenant, projectId:request.projectId, resourceId:request.resourceId, agentId, actor:request.actor}, sessionFilesGoalEvent(result));
      } catch {
        // Upload already committed. The supervisor's trusted manifest reconciliation retries admission.
        console.warn("Agent session upload committed; supervision file notification is pending reconciliation.");
      }
    };
    const previousUpload=service.uploadSessionFiles;
    if(previousUpload)service.uploadSessionFiles=async(a,id,r)=>{const result=await previousUpload(a,id,r);await notifyFiles(a,r,result);return result;};
    const previousBinaryUpload=service.uploadSessionFilesBinary;
    if(previousBinaryUpload)service.uploadSessionFilesBinary=async(a,id,r)=>{const result=await previousBinaryUpload(a,id,r);await notifyFiles(a,r,result);return result;};
  }
  registerAgentMemorySourceAuthority(service, {...createAgentMemorySourceAuthority({
    session: async (agentId, sessionId, request) => {
      const draft = await requireDraft(agentId, request);
      const binding = assertAgentScopeMatchesDraft({...request, resourceId: request.resourceId ?? draft.resourceId, resourceType: draft.resourceType}, draft);
      const scoped = {...request, ...binding, projectBinding: binding};
      await requireAgentSessionDraft(agentId, scoped, "read Agent memory source");
      return getOwnedAgentSession(agentId, sessionId, scoped, "read Agent memory source");
    },
    read: readSessionFile,
    extract: (session, file) => sessionFileDocument(session, file, runtimeOptions.sessionFileTextExtractor)
  }), authorizeIndexMaintenanceDeletion: memoryMaintenance.authorize});
  return service;
}
