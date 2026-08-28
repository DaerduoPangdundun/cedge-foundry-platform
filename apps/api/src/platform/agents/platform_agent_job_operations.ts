import { randomUUID } from "node:crypto";
import type {
  PlatformAgentDraftRecord,
  PlatformAgentHarnessRunResponse,
  PlatformAgentHarnessRunsResponse,
  PlatformAgentHarnessSuiteRecord,
  PlatformAgentHarnessSuiteResponse,
  PlatformAgentHarnessSuiteScheduleRecord,
  PlatformAgentHarnessSuiteScheduleRunResponse,
  PlatformAgentHarnessSuitesResponse,
  PlatformAgentJobProgress,
  PlatformAgentJobRecord,
  PlatformAgentJobsResponse,
  PlatformAgentProviderUsageAlertsResponse,
  PlatformAgentRunnerHandoffRecordRequest,
  PlatformAgentRunJobEnqueueRequest,
  PlatformAgentRuntimeBudgetPolicyUpsertRequest,
  PlatformAgentRuntimeDynamicNodeQueueResponse,
  PlatformAgentSessionLogEvent
} from "#shared/agents";
import {
  platformAgentRunnerHandoffPacketSchemas,
  platformAgentRunnerHandoffValidationErrors
} from "#shared/agents";
import type { PlatformPersistenceService } from "../../core/persistence/platform_persistence_service.js";
import type {
  PlatformAgentJobProgressHandler,
  PlatformAgentJobProgressSubscriptionFilters,
  PlatformAgentProviderUsageScope,
  PlatformAgentProjectResourceFilters,
  PlatformAgentStudioService,
  PlatformAgentStudioServiceOptions
} from "./platform_agent_contract.js";
import type { PlatformTenantScope } from "../tenancy/platform_tenant_scope.js";
import {
  boundedLimit,
  nowIso,
  PlatformAgentError,
  stringValue
} from "./platform_agent_model.js";
import { agentRunWithSessionLogs } from "./platform_agent_session_logging.js";
import {
  appendProgressEvent,
  canceledHarnessSuiteProgress,
  initialHarnessSuiteJobProgress,
  progressWithCounts
} from "./platform_agent_job_progress_model.js";
import { runtimeVariablesFromParameterInputs } from "./platform_agent_parameter_inputs.js";
import { normalizeRuntimeBudgetPolicy } from "./platform_agent_runtime_budget_policy.js";
import {
  platformAgentProviderUsageAlertSummary,
  platformAgentProviderUsagePressure
} from "./platform_agent_provider_usage_diagnostics.js";
import {
  assertAgentProjectResource,
  assertAgentScopeMatchesDraft,
  requireAgentTenantScope,
  requireVerifiedAgentActor
} from "./platform_agent_service_scope.js";
import { requireAgentDedicatedPersistence } from "./platform_agent_service_support.js";
import { projectContextMatches } from "../projects/project_context_filtering.js";
import { createPlatformAgentJobStore } from "./platform_agent_job_store.js";
import { createPlatformAgentHarnessStore } from "./platform_agent_harness_store.js";
import { createPlatformAgentRunStore } from "./platform_agent_run_store.js";
import { createPlatformAgentDraftStore } from "./platform_agent_draft_store.js";
import { createPlatformAgentRuntimeBudgetStore } from "./platform_agent_runtime_budget_store.js";
import { createPlatformAgentHarnessExecutor } from "./platform_agent_harness_execution.js";
import { createPlatformAgentJobExecutor } from "./platform_agent_job_execution.js";
import { createPlatformAgentRunJobProgressModel } from "./platform_agent_job_progress_model.js";
import { createInProcessPlatformAgentJobProgressHub } from "./platform_agent_progress_hub.js";
import { assertProjectAccessElevation } from "../projects/platform_project_access_elevation.js";

type JobStore = ReturnType<typeof createPlatformAgentJobStore>;
type HarnessStore = ReturnType<typeof createPlatformAgentHarnessStore>;
type RunStore = ReturnType<typeof createPlatformAgentRunStore>;
type DraftStore = ReturnType<typeof createPlatformAgentDraftStore>;
type RuntimeBudgetStore = ReturnType<typeof createPlatformAgentRuntimeBudgetStore>;
type HarnessExecutor = ReturnType<typeof createPlatformAgentHarnessExecutor>;
type JobExecutor = ReturnType<typeof createPlatformAgentJobExecutor>;
type RunJobProgressModel = ReturnType<typeof createPlatformAgentRunJobProgressModel>;

type JobOperationKeys =
  | "listRuns"
  | "listSessionLogEvents"
  | "listHarnessRuns"
  | "getHarnessRun"
  | "listHarnessSuites"
  | "getHarnessSuite"
  | "upsertHarnessSuite"
  | "runHarnessSuite"
  | "enqueueHarnessSuiteJob"
  | "enqueueRunJob"
  | "enqueueDueHarnessSuiteJobs"
  | "listJobs"
  | "listRuntimeDynamicNodeQueueItems"
  | "getJob"
  | "getRuntimeBudgetPolicy"
  | "upsertRuntimeBudgetPolicy"
  | "getProviderUsageSnapshot"
  | "listProviderUsageAlerts"
  | "subscribeJobProgress"
  | "subscribeJobProgressScope"
  | "getProgressFanoutMetrics"
  | "recordJobRunnerHandoff"
  | "cancelJob"
  | "claimNextRuntimeDynamicNodes"
  | "executeNextJob";

export type PlatformAgentJobOperationsContext =
  Pick<JobStore, "saveJob" | "loadJobRecord" | "listJobRecords" | "claimNextRuntimeDynamicNodes"> &
  Pick<HarnessStore,
    "listHarnessRunRecords" | "loadHarnessRunRecord" | "saveHarnessSuite" | "loadHarnessSuiteRecord" |
    "listHarnessSuiteRecords" | "claimDueHarnessSuiteRecords" | "normalizeHarnessCases" |
    "normalizeHarnessSuiteSchedule" | "validIsoDate" | "nextScheduleRunAt" | "recordScheduledJobResult"> &
  Pick<RunStore, "listRunRecords"> &
  Pick<DraftStore, "loadInScope"> &
  Pick<RuntimeBudgetStore,
    "loadRuntimeBudgetPolicyRecord" | "runtimeBudgetPolicyResponse" | "saveRuntimeBudgetPolicyRecord"> &
  Pick<HarnessExecutor, "executeAgentHarness"> &
  Pick<JobExecutor, "executeNextJob"> &
  Pick<RunJobProgressModel, "initialAgentRunJobProgress" | "cancelAgentRunJobProgress"> & {
    namespace: string;
    persistence?: PlatformPersistenceService;
    options: PlatformAgentStudioServiceOptions;
    runtimeOptions: PlatformAgentStudioServiceOptions;
    inProcessProgressHub: ReturnType<typeof createInProcessPlatformAgentJobProgressHub>;
    requireDraft(agentId: string, filters?: PlatformAgentProjectResourceFilters): Promise<PlatformAgentDraftRecord>;
    nextAgentJobTimestamp(preferred?: string): string;
    listRuntimeDynamicNodeQueueResponse(
      limit: number | undefined,
      filters?: PlatformAgentProjectResourceFilters
    ): Promise<PlatformAgentRuntimeDynamicNodeQueueResponse>;
  };

export function createPlatformAgentJobOperations(
  context: PlatformAgentJobOperationsContext
): Pick<PlatformAgentStudioService, JobOperationKeys> {
  const {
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
  } = context;

  return {
    listRuns: async (agentId, limit, filters = {}) => {
      const draft = await requireDraft(agentId, filters);
      if (!projectContextMatches(draft, filters)) {
        throw new PlatformAgentError("agent draft not found in requested project scope", 404);
      }
      const runs = (await listRunRecords(agentId, limit, filters))
        .map((run) => agentRunWithSessionLogs(draft, run, draft.agentId));
      const generatedAt = nowIso();
      return {
        ok: true,
        kind: "agent_runs",
        generatedAt,
        agentId,
        total: runs.length,
        runs
      };
    },
    listSessionLogEvents: async (agentId, limit, filters = {}, options = {}): Promise<PlatformAgentSessionLogEvent[]> => {
      const draft = await requireDraft(agentId, filters);
      if (!projectContextMatches(draft, filters)) {
        throw new PlatformAgentError("agent draft not found in requested project scope", 404);
      }
      const eventLimit = boundedLimit(limit);
      const runLimit = Math.min(100, Math.max(20, Math.ceil(eventLimit / 5)));
      const sessionRid = stringValue(options.sessionRid, "");
      const events = (await listRunRecords(agentId, runLimit, filters))
        .map((run) => agentRunWithSessionLogs(draft, run, draft.agentId))
        .flatMap((run) => run.sessionLogEvents ?? [])
        .filter((event) => !sessionRid || event.content.payload.session_rid === sessionRid)
        .sort((left, right) => left.time.localeCompare(right.time));
      return events.slice(-eventLimit);
    },
    listHarnessRuns: async (agentId, limit, filters = {}): Promise<PlatformAgentHarnessRunsResponse> => {
      const draft = await requireDraft(agentId, filters);
      if (!projectContextMatches(draft, filters)) {
        throw new PlatformAgentError("agent draft not found in requested project scope", 404);
      }
      const runs = await listHarnessRunRecords(agentId, limit, filters);
      return {
        ok: true,
        kind: "agent_harness_runs",
        generatedAt: nowIso(),
        agentId,
        total: runs.length,
        runs
      };
    },
    getHarnessRun: async (agentId, harnessRunId, filters = {}) => {
      const draft = await requireDraft(agentId, filters);
      if (!projectContextMatches(draft, filters)) {
        throw new PlatformAgentError("agent draft not found in requested project scope", 404);
      }
      const run = await loadHarnessRunRecord(harnessRunId, filters);
      if (!run || run.agentId !== agentId) return null;
      return run;
    },
    listHarnessSuites: async (agentId, limit, filters = {}): Promise<PlatformAgentHarnessSuitesResponse> => {
      const draft = await requireDraft(agentId, filters);
      if (!projectContextMatches(draft, filters)) {
        throw new PlatformAgentError("agent draft not found in requested project scope", 404);
      }
      const suites = await listHarnessSuiteRecords(agentId, limit, filters);
      return {
        ok: true,
        kind: "agent_harness_suites",
        generatedAt: nowIso(),
        agentId,
        total: suites.length,
        suites
      };
    },
    getHarnessSuite: async (agentId, suiteId, filters = {}) => {
      const draft = await requireDraft(agentId, filters);
      if (!projectContextMatches(draft, filters)) {
        throw new PlatformAgentError("agent draft not found in requested project scope", 404);
      }
      const suite = await loadHarnessSuiteRecord(suiteId, filters);
      if (!suite || suite.agentId !== agentId || suite.status === "archived") return null;
      return suite;
    },
    upsertHarnessSuite: async (agentId, request): Promise<PlatformAgentHarnessSuiteResponse> => {
      const draft = await requireDraft(agentId, request);
      const actor = requireVerifiedAgentActor(request.actor, "harness suite");
      const projectBinding = assertAgentScopeMatchesDraft(request, draft);
      if (options.projects) {
        await assertAgentProjectResource(
          options.projects,
          projectBinding,
          actor,
          request
        );
      }
      const tenant = requireAgentTenantScope({
        organizationId: request.organizationId ?? request.credentialActor?.organizationId,
        spaceId: request.spaceId ?? request.credentialActor?.spaceId
      });
      const existing = request.suiteId
        ? await loadHarnessSuiteRecord(request.suiteId, {
            ...tenant,
            projectId: draft.projectId,
            resourceId: draft.resourceId,
            resourceType: draft.resourceType
          })
        : null;
      if (existing && existing.agentId !== agentId) {
        throw new PlatformAgentError("agent harness suite not found in requested project scope", 404);
      }
      const updatedAt = nowIso();
      const schedule = normalizeHarnessSuiteSchedule(request, existing, actor, updatedAt);
      const suite: PlatformAgentHarnessSuiteRecord = {
        suiteId: existing?.suiteId ?? stringValue(request.suiteId, randomUUID()),
        agentId,
        ...tenant,
        name: stringValue(request.name, existing?.name ?? "Agent harness suite"),
        description: typeof request.description === "string" ? request.description : existing?.description ?? "",
        projectId: draft.projectId,
        resourceId: draft.resourceId,
        resourceType: draft.resourceType,
        projectBinding: draft.projectBinding,
        status: "active",
        createdAt: existing?.createdAt ?? updatedAt,
        updatedAt,
        createdBy: existing?.createdBy ?? actor,
        updatedBy: actor,
        version: existing ? existing.version + 1 : 1,
        ...(request.aggregateExpect
          ? { aggregateExpect: request.aggregateExpect }
          : existing?.aggregateExpect
            ? { aggregateExpect: existing.aggregateExpect }
            : {}),
        cases: normalizeHarnessCases(request.cases),
        ...(schedule ? { schedule } : {})
      };
      const saved = await saveHarnessSuite(suite);
      return {
        ok: true,
        kind: "agent_harness_suite",
        generatedAt: nowIso(),
        suite: saved
      };
    },
    runHarnessSuite: async (agentId, suiteId, request, context): Promise<PlatformAgentHarnessRunResponse> => {
      const draft = await requireDraft(agentId, request);
      assertAgentScopeMatchesDraft(request, draft);
      const suite = await loadHarnessSuiteRecord(suiteId, {
        ...requireAgentTenantScope({
          organizationId: request.organizationId ?? request.credentialActor?.organizationId,
          spaceId: request.spaceId ?? request.credentialActor?.spaceId
        }),
        projectId: draft.projectId,
        resourceId: draft.resourceId,
        resourceType: draft.resourceType
      });
      if (!suite || suite.agentId !== agentId || suite.status === "archived") {
        throw new PlatformAgentError("agent harness suite not found in requested project scope", 404);
      }
      const aggregateExpect = request.aggregateExpect ?? suite.aggregateExpect;
      return executeAgentHarness(agentId, {
        ...request,
        projectId: draft.projectId,
        resourceId: draft.resourceId,
        resourceType: draft.resourceType,
        projectBinding: draft.projectBinding,
        ...(aggregateExpect ? { aggregateExpect } : {}),
        cases: suite.cases
      }, context);
    },
    enqueueHarnessSuiteJob: async (agentId, suiteId, request) => {
      const draft = await requireDraft(agentId, request);
      const actor = requireVerifiedAgentActor(request.actor, "harness suite job");
      const projectBinding = assertAgentScopeMatchesDraft(request, draft);
      if (options.projects) {
        await assertAgentProjectResource(options.projects, projectBinding, actor, request);
      }
      const suite = await loadHarnessSuiteRecord(suiteId, {
        ...requireAgentTenantScope({
          organizationId: request.organizationId ?? request.credentialActor?.organizationId,
          spaceId: request.spaceId ?? request.credentialActor?.spaceId
        }),
        projectId: draft.projectId,
        resourceId: draft.resourceId,
        resourceType: draft.resourceType
      });
      if (!suite || suite.agentId !== agentId || suite.status === "archived") {
        throw new PlatformAgentError("agent harness suite not found in requested project scope", 404);
      }
      const queuedAt = nextAgentJobTimestamp();
      const priority = Math.max(0, Math.min(100, Math.trunc(Number(request.priority ?? 50))));
      const maxAttempts = Math.max(1, Math.min(5, Math.trunc(Number(request.maxAttempts ?? 1))));
      const tenant = requireAgentTenantScope(request);
      const job: PlatformAgentJobRecord = {
        jobId: randomUUID(),
        agentId,
        ...tenant,
        jobType: "harness_suite_run",
        status: "queued",
        projectId: draft.projectId,
        resourceId: draft.resourceId,
        resourceType: draft.resourceType,
        projectBinding: draft.projectBinding,
        suiteId,
        trigger: "manual",
        createdAt: queuedAt,
        updatedAt: queuedAt,
        queuedAt,
        createdBy: actor,
        updatedBy: actor,
        priority,
        attempts: 0,
        maxAttempts,
        request: {
          actor,
          ...(request.variables ? { variables: request.variables } : {}),
          ...(request.runtimeBudget ? { runtimeBudget: request.runtimeBudget } : {})
        },
        progress: initialHarnessSuiteJobProgress(suite, queuedAt)
      };
      const saved = await saveJob(job);
      return {
        ok: true,
        kind: "agent_job",
        generatedAt: nowIso(),
        job: saved
      };
    },
    enqueueRunJob: async (agentId, request: PlatformAgentRunJobEnqueueRequest) => {
      const draft = await requireDraft(agentId, request);
      if (draft.status !== "published") {
        throw new PlatformAgentError("agent must be published before it can run", 409);
      }
      const actor = requireVerifiedAgentActor(request.actor, "agent run job");
      const runtimeVariables = runtimeVariablesFromParameterInputs(draft, request);
      const projectBinding = assertAgentScopeMatchesDraft(request, draft);
      if (options.projects) {
        await assertAgentProjectResource(options.projects, projectBinding, actor, request);
      }
      const queuedAt = nextAgentJobTimestamp();
      const priority = Math.max(0, Math.min(100, Math.trunc(Number(request.priority ?? 50))));
      const maxAttempts = Math.max(1, Math.min(5, Math.trunc(Number(request.maxAttempts ?? 1))));
      const input = stringValue(request.input, "");
      const tenant = requireAgentTenantScope(request);
      const job: PlatformAgentJobRecord = {
        jobId: randomUUID(),
        agentId,
        ...tenant,
        jobType: "agent_run",
        status: "queued",
        projectId: draft.projectId,
        resourceId: draft.resourceId,
        resourceType: draft.resourceType,
        projectBinding: draft.projectBinding,
        trigger: "manual",
        createdAt: queuedAt,
        updatedAt: queuedAt,
        queuedAt,
        createdBy: actor,
        updatedBy: actor,
        priority,
        attempts: 0,
        maxAttempts,
        request: {
          actor,
          ...(input ? { input } : {}),
          ...(request.credentialActor ? { credentialActor: request.credentialActor } : {}),
          ...(runtimeVariables ? { variables: runtimeVariables } : {}),
          ...(request.dryRun !== undefined ? { dryRun: request.dryRun } : {}),
          ...(request.runtimeBudget ? { runtimeBudget: request.runtimeBudget } : {})
        },
        progress: initialAgentRunJobProgress(queuedAt)
      };
      const saved = await saveJob(job);
      return {
        ok: true,
        kind: "agent_job",
        generatedAt: nowIso(),
        job: saved
      };
    },
    enqueueDueHarnessSuiteJobs: async (
      limit,
      now = nowIso(),
      filters = {},
      scheduleOptions = {}
    ): Promise<PlatformAgentHarnessSuiteScheduleRunResponse> => {
      assertProjectAccessElevation(filters, "agent.execute", filters);
      const schedulerWorkerId = stringValue(scheduleOptions.workerId, "agent-scheduler");
      const scheduleLeaseMs = Math.max(1000, Math.min(60 * 60 * 1000, Math.trunc(Number(scheduleOptions.leaseMs ?? 30000))));
      const dueSuites = await claimDueHarnessSuiteRecords(limit, now, schedulerWorkerId, scheduleLeaseMs, filters);
      const jobs: PlatformAgentJobRecord[] = [];
      for (const suite of dueSuites) {
        const schedule = suite.schedule;
        if (!schedule?.enabled) continue;
        const draft = await loadInScope(suite.agentId, {
          ...filters,
          ...requireAgentTenantScope(suite),
          projectId: suite.projectId,
          resourceId: suite.resourceId,
          resourceType: suite.resourceType
        });
        if (!draft) continue;
        const queuedAt = nextAgentJobTimestamp(validIsoDate(now) ?? undefined);
        const job: PlatformAgentJobRecord = {
          jobId: randomUUID(),
          agentId: suite.agentId,
          ...requireAgentTenantScope(suite),
          jobType: "harness_suite_run",
          status: "queued",
          projectId: suite.projectId,
          resourceId: suite.resourceId,
          resourceType: suite.resourceType,
          projectBinding: suite.projectBinding,
          suiteId: suite.suiteId,
          trigger: "scheduled",
          createdAt: queuedAt,
          updatedAt: queuedAt,
          queuedAt,
          createdBy: schedule.actor,
          updatedBy: "agent-scheduler",
          priority: schedule.priority,
          attempts: 0,
          maxAttempts: schedule.maxAttempts,
          request: {
            actor: schedule.actor,
            ...(schedule.variables ? { variables: schedule.variables } : {}),
            ...(schedule.runtimeBudget ? { runtimeBudget: schedule.runtimeBudget } : {})
          },
          progress: initialHarnessSuiteJobProgress(suite, queuedAt)
        };
        const savedJob = await saveJob(job);
        jobs.push(savedJob);
        const updatedSchedule: PlatformAgentHarnessSuiteScheduleRecord = {
          ...schedule,
          nextRunAt: nextScheduleRunAt(schedule, queuedAt),
          lastQueuedAt: queuedAt,
          lastJobId: savedJob.jobId,
          leaseUntil: undefined,
          leaseToken: undefined,
          leaseWorkerId: undefined,
          updatedAt: queuedAt,
          updatedBy: schedulerWorkerId
        };
        await saveHarnessSuite({
          ...suite,
          schedule: updatedSchedule,
          updatedAt: queuedAt,
          updatedBy: schedulerWorkerId
        });
      }
      return {
        ok: true,
        kind: "agent_harness_suite_schedule_run",
        generatedAt: nowIso(),
        total: jobs.length,
        jobs
      };
    },
    listJobs: async (agentId, limit, filters = {}): Promise<PlatformAgentJobsResponse> => {
      const draft = await requireDraft(agentId, filters);
      if (!projectContextMatches(draft, filters)) {
        throw new PlatformAgentError("agent draft not found in requested project scope", 404);
      }
      const jobs = await listJobRecords(agentId, limit, filters);
      return {
        ok: true,
        kind: "agent_jobs",
        generatedAt: nowIso(),
        agentId,
        total: jobs.length,
        jobs
      };
    },
    listRuntimeDynamicNodeQueueItems: async (limit, filters = {}) => listRuntimeDynamicNodeQueueResponse(limit, filters),
    getJob: async (agentId, jobId, filters = {}) => {
      const draft = await requireDraft(agentId, filters);
      if (!projectContextMatches(draft, filters)) {
        throw new PlatformAgentError("agent draft not found in requested project scope", 404);
      }
      const job = await loadJobRecord(jobId, filters);
      if (!job || job.agentId !== agentId) return null;
      return job;
    },
    getRuntimeBudgetPolicy: async (agentId, filters = {}) => {
      const draft = await requireDraft(agentId, filters);
      if (!projectContextMatches(draft, filters)) {
        throw new PlatformAgentError("agent draft not found in requested project scope", 404);
      }
      const record = await loadRuntimeBudgetPolicyRecord(agentId, {
        ...requireAgentTenantScope(filters),
        projectId: draft.projectId,
        resourceId: draft.resourceId,
        resourceType: draft.resourceType
      });
      return runtimeBudgetPolicyResponse(draft, record);
    },
    upsertRuntimeBudgetPolicy: async (agentId, request: PlatformAgentRuntimeBudgetPolicyUpsertRequest) => {
      const draft = await requireDraft(agentId, request as PlatformAgentProjectResourceFilters);
      const actor = requireVerifiedAgentActor(request.actor, "runtime budget policy");
      const projectBinding = assertAgentScopeMatchesDraft(request, draft);
      if (options.projects) {
        await assertAgentProjectResource(
          options.projects,
          projectBinding,
          actor,
          request
        );
      }
      const now = nowIso();
      const existing = await loadRuntimeBudgetPolicyRecord(agentId, {
        ...requireAgentTenantScope(request as PlatformTenantScope),
        projectId: draft.projectId,
        resourceId: draft.resourceId,
        resourceType: draft.resourceType
      });
      const policy = normalizeRuntimeBudgetPolicy({
        defaultBudget: request.defaultBudget,
        maximumBudget: request.maximumBudget
      }) ?? {};
      const record = await saveRuntimeBudgetPolicyRecord({
        agentId: draft.agentId,
        projectId: draft.projectId,
        resourceId: draft.resourceId,
        resourceType: draft.resourceType,
        projectBinding: draft.projectBinding,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
        updatedBy: actor,
        policy
      }, requireAgentTenantScope(request as PlatformTenantScope));
      return runtimeBudgetPolicyResponse(draft, record);
    },
    getProviderUsageSnapshot: async (agentId, filters = {}, actor = {}) => {
      const tenant = requireAgentTenantScope(filters);
      const draft = await requireDraft(agentId, filters);
      if (!projectContextMatches(draft, filters)) {
        throw new PlatformAgentError("agent draft not found in requested project scope", 404);
      }
      const provider = "openai-compatible";
      const scope: PlatformAgentProviderUsageScope = {
        ...tenant,
        namespace,
        projectId: draft.projectId,
        resourceId: draft.resourceId,
        resourceType: draft.resourceType,
        ...(actor.userId ? { userId: actor.userId } : {}),
        ...(actor.teamId ? { teamId: actor.teamId } : {}),
        agentId: draft.agentId,
        provider,
        model: draft.model,
        ...(runtimeOptions.modelRateLimits?.[draft.model]
          ? { rateLimits: runtimeOptions.modelRateLimits[draft.model] }
          : {})
      };
      const snapshot = await runtimeOptions.providerUsageLedger?.getProviderUsageSnapshot?.(scope);
      return {
        ok: true,
        kind: "agent_provider_usage_snapshot",
        generatedAt: snapshot?.generatedAt ?? nowIso(),
        agentId: draft.agentId,
        projectId: draft.projectId,
        resourceId: draft.resourceId,
        resourceType: draft.resourceType,
        model: draft.model,
        provider,
        windows: snapshot?.windows ?? [],
        pressure: platformAgentProviderUsagePressure(snapshot?.windows ?? [])
      };
    },
    listProviderUsageAlerts: async (agentId, limit, filters = {}): Promise<PlatformAgentProviderUsageAlertsResponse> => {
      const draft = await requireDraft(agentId, filters);
      if (!projectContextMatches(draft, filters)) {
        throw new PlatformAgentError("agent draft not found in requested project scope", 404);
      }
      const alerts = persistence
        ? await requireAgentDedicatedPersistence(persistence).listAgentProviderUsageAlerts(
            namespace,
            agentId,
            boundedLimit(limit),
            {
              ...requireAgentTenantScope(filters),
              projectId: draft.projectId,
              resourceId: draft.resourceId,
              resourceType: draft.resourceType
            }
          )
        : [];
      return {
        ok: true,
        kind: "agent_provider_usage_alerts",
        generatedAt: nowIso(),
        agentId: draft.agentId,
        projectId: draft.projectId,
        resourceId: draft.resourceId,
        resourceType: draft.resourceType,
        total: alerts.length,
        summary: platformAgentProviderUsageAlertSummary(alerts),
        alerts
      };
    },
    subscribeJobProgress: async (
      agentId: string,
      jobId: string,
      filters: PlatformAgentProjectResourceFilters | undefined,
      handler: PlatformAgentJobProgressHandler
    ) => {
      const draft = await requireDraft(agentId, filters ?? {});
      if (!projectContextMatches(draft, filters ?? {})) {
        throw new PlatformAgentError("agent draft not found in requested project scope", 404);
      }
      const job = await loadJobRecord(jobId, filters ?? {});
      if (!job || job.agentId !== agentId) return null;
      return runtimeOptions.jobProgressSubscriber?.subscribe(jobId, handler, {
        ...(filters ?? {}),
        ...requireAgentTenantScope(filters ?? {}),
        agentId,
        jobId
      }) ?? null;
    },
    subscribeJobProgressScope: async (
      filters: PlatformAgentJobProgressSubscriptionFilters,
      handler: PlatformAgentJobProgressHandler
    ) => {
      if (filters.agentId) {
        const draft = await requireDraft(filters.agentId, filters);
        if (!projectContextMatches(draft, filters)) {
          throw new PlatformAgentError("agent draft not found in requested project scope", 404);
        }
      }
      if (filters.jobId) {
        const job = await loadJobRecord(filters.jobId, filters);
        if (!job || (filters.agentId && job.agentId !== filters.agentId)) return null;
      }
      const scopedFilters = {
        ...filters,
        ...requireAgentTenantScope(filters)
      };
      return runtimeOptions.jobProgressSubscriber?.subscribeScope?.(scopedFilters, handler) ??
        (filters.jobId
          ? runtimeOptions.jobProgressSubscriber?.subscribe(filters.jobId, handler, scopedFilters) ?? null
          : null);
    },
    getProgressFanoutMetrics: () => inProcessProgressHub.metrics(),
    recordJobRunnerHandoff: async (
      agentId: string,
      jobId: string,
      request: PlatformAgentRunnerHandoffRecordRequest
    ) => {
      const draft = await requireDraft(agentId, request);
      const actor = requireVerifiedAgentActor(request.actor, "record agent runner handoff");
      const projectBinding = assertAgentScopeMatchesDraft(request, draft);
      if (options.projects) {
        await assertAgentProjectResource(options.projects, projectBinding, actor, request);
      }
      const current = await loadJobRecord(jobId, {
        ...requireAgentTenantScope(request),
        projectId: draft.projectId,
        resourceId: draft.resourceId,
        resourceType: draft.resourceType
      });
      if (!current || current.agentId !== agentId) {
        throw new PlatformAgentError("agent job not found in requested project scope", 404);
      }
      if (!current.progress) {
        throw new PlatformAgentError("agent job progress is required before runner handoff evidence can be recorded", 409);
      }
      const updatedAt = nowIso();
      const runnerHandoff: PlatformAgentJobProgress["runnerHandoff"] = {
        ...request.runnerHandoff,
        updatedAt
      };
      const handoffErrors = platformAgentRunnerHandoffValidationErrors(runnerHandoff);
      if (handoffErrors.length) {
        throw new PlatformAgentError(`agent runner handoff evidence is invalid: ${handoffErrors.join(", ")}`, 400);
      }
      const progress = progressWithCounts(appendProgressEvent({
        ...current.progress,
        runnerHandoff,
        updatedAt,
        message: "Recorded runner handoff evidence."
      }, {
        createdAt: updatedAt,
        stage: current.progress.stage,
        message: "Recorded runner handoff evidence.",
        metadata: {
          source: runnerHandoff.source,
          packetSchemas: platformAgentRunnerHandoffPacketSchemas(runnerHandoff)
        }
      }));
      const saved = await saveJob({
        ...current,
        updatedAt,
        updatedBy: actor,
        progress
      });
      return {
        ok: true,
        kind: "agent_job",
        generatedAt: nowIso(),
        job: saved
      };
    },
    cancelJob: async (agentId, jobId, request) => {
      const draft = await requireDraft(agentId, request);
      const actor = requireVerifiedAgentActor(request.actor, "cancel agent job");
      const projectBinding = assertAgentScopeMatchesDraft(request, draft);
      if (options.projects) {
        await assertAgentProjectResource(options.projects, projectBinding, actor, request);
      }
      const current = await loadJobRecord(jobId, {
        ...requireAgentTenantScope(request),
        projectId: draft.projectId,
        resourceId: draft.resourceId,
        resourceType: draft.resourceType
      });
      if (!current || current.agentId !== agentId) {
        throw new PlatformAgentError("agent job not found in requested project scope", 404);
      }
      if (current.status === "completed" || current.status === "failed" || current.status === "canceled") {
        return {
          ok: true,
          kind: "agent_job",
          generatedAt: nowIso(),
          job: current
        };
      }
      const canceledAt = nowIso();
      const cancelReason = stringValue(request.reason, "canceled by user");
      const canceled: PlatformAgentJobRecord = {
        ...current,
        status: "canceled",
        updatedAt: canceledAt,
        updatedBy: actor,
        canceledAt,
        cancelReason,
        workerId: undefined,
        leaseToken: undefined,
        leaseUntil: undefined,
        progress: current.jobType === "agent_run"
          ? cancelAgentRunJobProgress(current.progress, canceledAt, cancelReason)
          : canceledHarnessSuiteProgress(current.progress, canceledAt, cancelReason)
      };
      const saved = await saveJob(canceled);
      await recordScheduledJobResult(saved, canceledAt);
      return {
        ok: true,
        kind: "agent_job",
        generatedAt: nowIso(),
        job: saved
      };
    },
    claimNextRuntimeDynamicNodes,
    executeNextJob,
  };
}
