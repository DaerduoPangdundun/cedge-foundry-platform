import {publicAgentJobRecord, agentJobPublishedSnapshot} from "../registry/platform_agent_publication.js";
import { publicAgentRunRecord } from "../runs/platform_agent_run_projection.js";
import type { AgentHistoryAccess } from "../../agent-supervision/platform_agent_supervision.js";
import type {
  PlatformAgentDraftRecord,
  PlatformAgentHarnessRunRecord,
  PlatformAgentHarnessRunRequest,
  PlatformAgentHarnessSuiteRecord,
  PlatformAgentJobExecutionResponse,
  PlatformAgentJobPlan,
  PlatformAgentJobPlanNodeKind,
  PlatformAgentJobProgress,
  PlatformAgentJobRecord,
  PlatformAgentRunRecord,
  PlatformAgentRunRequest,
  PlatformAgentTestRunResponse,
  PlatformAgentValidationResult
} from "#shared/agents";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type {
  PlatformAgentJobClaimFilters,
  PlatformAgentObjectSecurityPrincipalResolver,
  PlatformAgentOperationContext,
  PlatformAgentProjectResourceFilters
} from "../platform_agent_contract.js";
import type { PlatformProjectService } from "../../projects/platform_project_contract.js";
import { backgroundAgentOperationContext, refreshBackgroundAgentOperationContext } from "../access/platform_agent_background_object_access.js";
import type { PlatformAgentPersistence } from "../support/platform_agent_persistence.js";
import type { PlatformAgentJobStore } from "./platform_agent_job_store.js";
import {
  appendProgressEvent,
  progressWithCounts,
  updateHarnessSuiteProgressStage
} from "./platform_agent_job_progress_model.js";
import { assertProjectAccessElevation } from "../../projects/access/platform_project_access_elevation.js";
import type { createPlatformAgentRunJobProgressModel } from "./platform_agent_job_progress_model.js";
import {
  appendAgentJobAttemptHistory,
  finalizeAgentJobAttemptHistory
} from "./platform_agent_job_attempts.js";
import {
  executeClaimedHarnessSuiteJob
} from "./platform_agent_harness_suite_job_execution.js";
import {
  AgentJobCanceledError
} from "./platform_agent_job_execution_errors.js";
import type { PlatformAgentHarnessExecutionHooks } from "../harness/platform_agent_harness_execution.js";
import {
  PlatformAgentError,
  nowIso,
  stringValue
} from "../models/platform_agent_model.js";
import type { PlatformAgentRunExecutionHooks } from "../runtime/platform_agent_run_execution.js";
import type {
  AgentModelToolCallCheckpoint,
  AgentObjectSchemaContext,
  AgentReadToolCheckpoint,
  PlatformAgentRuntimeProgressEvent
} from "../runtime/platform_agent_runtime_types.js";
import type { runAgentWithToolRuntime } from "../runtime/platform_agent_runtime.js";
import {
  executePlatformAgentPlanDag,
  isPlatformAgentDynamicRuntimeNodeId,
  mergePlatformAgentRuntimeSubplanIntoJobPlan
} from "../tools/platform_agent_plan_dag.js";
import {
  prepareClaimedAgentRunJobResume
} from "./platform_agent_run_job_resume.js";
import { requireAgentTenantScope as platformTenantScope } from "../access/platform_agent_tenant_scope.js";

type PlatformAgentRunJobProgressModel = ReturnType<typeof createPlatformAgentRunJobProgressModel>;

interface PlatformAgentJobExecutorDependencies {
  historyAccess?:AgentHistoryAccess;
  /** Server-owned fence checked before admission and every model/tool checkpoint. */
  validateSupervisionJob?: (job: PlatformAgentJobRecord) => Promise<boolean>;
  namespace: string;
  persistence: PlatformPersistenceService | undefined;
  agentPlanMaxParallelNodes: number;
  claimNextJob: PlatformAgentJobStore["claimNextJob"];
  claimNextRuntimeDynamicNodes: PlatformAgentJobStore["claimNextRuntimeDynamicNodes"];
  saveJob: PlatformAgentJobStore["saveJob"];
  loadJobRecord: PlatformAgentJobStore["loadJobRecord"];
  loadInScope: (agentId: string, filters?: PlatformAgentProjectResourceFilters) => Promise<PlatformAgentDraftRecord | null>;
  loadHarnessSuiteRecord: (suiteId: string, filters?: PlatformAgentProjectResourceFilters) => Promise<PlatformAgentHarnessSuiteRecord | null>;
  projects?: PlatformProjectService;
  objectSecurityPrincipalResolver: () => PlatformAgentObjectSecurityPrincipalResolver | undefined;
  resolveModelAuthorityCredential?: import("./platform_agent_job_model_authority.js").AgentModelCredentialResolver;
  recordScheduledJobResult: (
    job: PlatformAgentJobRecord,
    completedAt: string,
    harnessRun?: PlatformAgentHarnessRunRecord
  ) => Promise<void>;
  executePublishedAgentRunRecord: (
    agentId: string,
    request: PlatformAgentRunRequest,
    context?: PlatformAgentOperationContext,
    hooks?: PlatformAgentRunExecutionHooks
  ) => Promise<PlatformAgentRunRecord>;
  executeAgentHarness: (
    agentId: string,
    request: PlatformAgentHarnessRunRequest,
    context?: PlatformAgentOperationContext,
    hooks?: PlatformAgentHarnessExecutionHooks
  ) => Promise<PlatformAgentHarnessRunRecord>;
  requireAgentDedicatedPersistence: (persistence: PlatformPersistenceService) => PlatformAgentPersistence;
  externalizeAgentRunContextCompaction: (job: PlatformAgentJobRecord) => Promise<PlatformAgentJobRecord>;
  loadAgentRunContextCompaction: (
    job: PlatformAgentJobRecord
  ) => Promise<NonNullable<PlatformAgentJobProgress["contextCompaction"]> | undefined>;
  initialAgentRunJobPlan: PlatformAgentRunJobProgressModel["initialAgentRunJobPlan"];
  withAgentRunPlanScheduling: PlatformAgentRunJobProgressModel["withAgentRunPlanScheduling"];
  agentRunPlanNodeIdForRuntimeKind: PlatformAgentRunJobProgressModel["agentRunPlanNodeIdForRuntimeKind"];
  agentRunModelTurnPlanNodeId: PlatformAgentRunJobProgressModel["agentRunModelTurnPlanNodeId"];
  agentRunToolCallPlanNodeId: PlatformAgentRunJobProgressModel["agentRunToolCallPlanNodeId"];
  agentRunPlanNodeKindForRuntimePhase: PlatformAgentRunJobProgressModel["agentRunPlanNodeKindForRuntimePhase"];
  consumeAgentRunJobContext: PlatformAgentRunJobProgressModel["consumeAgentRunJobContext"];
  appendAgentRunJobProgressMessage: PlatformAgentRunJobProgressModel["appendAgentRunJobProgressMessage"];
  agentRunRuntimeContinuationDispatchMessage: PlatformAgentRunJobProgressModel["agentRunRuntimeContinuationDispatchMessage"];
  agentRunRuntimeContinuationDispatchMetadata: PlatformAgentRunJobProgressModel["agentRunRuntimeContinuationDispatchMetadata"];
  updateAgentRunJobPlanNode: PlatformAgentRunJobProgressModel["updateAgentRunJobPlanNode"];
  prepareAgentRunPlanNodesForRunnableStart: PlatformAgentRunJobProgressModel["prepareAgentRunPlanNodesForRunnableStart"];
  markAgentRunJobPlanFailure: PlatformAgentRunJobProgressModel["markAgentRunJobPlanFailure"];
  initialAgentRunJobProgress: PlatformAgentRunJobProgressModel["initialAgentRunJobProgress"];
  updateAgentRunJobProgressStep: PlatformAgentRunJobProgressModel["updateAgentRunJobProgressStep"];
  completeSuccessfulAgentRunJobProgress: PlatformAgentRunJobProgressModel["completeSuccessfulAgentRunJobProgress"];
}

export function createPlatformAgentJobExecutor(dependencies: PlatformAgentJobExecutorDependencies) {
  const {
    namespace,
    persistence,
    agentPlanMaxParallelNodes,
    claimNextJob,
    claimNextRuntimeDynamicNodes,
    saveJob,
    loadJobRecord,
    loadInScope,
    loadHarnessSuiteRecord,
    projects,
    objectSecurityPrincipalResolver,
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
  } = dependencies;

  const executeNextJob = async (
    workerId: string,
    leaseMs: number,
    filters: PlatformAgentJobClaimFilters = {},
    context?: PlatformAgentOperationContext
  ): Promise<PlatformAgentJobExecutionResponse> => {
      assertProjectAccessElevation(filters, "agent.execute", filters);
      const resolvedWorkerId = stringValue(workerId, "agent-worker");
      const dynamicNodeClaim = filters.jobId ? null : await claimNextRuntimeDynamicNodes(resolvedWorkerId, leaseMs, filters);
      const claimedDynamicSubplanWorkItems = dynamicNodeClaim?.claimedWorkItems ?? [];
      const claimed = dynamicNodeClaim?.job ?? await claimNextJob(resolvedWorkerId, leaseMs, filters);
      if (!claimed) {
        return {
          ok: true,
          kind: "agent_job_execution",
          generatedAt: nowIso(),
          workerId: resolvedWorkerId,
          status: "idle",
          job: null
        };
      }
      const claimedWithAttempt = dynamicNodeClaim?.job
        ? claimed
        : await saveJob(appendAgentJobAttemptHistory(
            claimed,
            resolvedWorkerId,
            claimed.startedAt ?? claimed.updatedAt,
            claimed.leaseUntil
          ));
      const claimedScope = {
        ...platformTenantScope(claimedWithAttempt),
        projectId: claimedWithAttempt.projectId,
        resourceId: claimedWithAttempt.resourceId,
        resourceType: claimedWithAttempt.resourceType
      };
      const finish = async (
        job: PlatformAgentJobRecord,
        status: PlatformAgentJobExecutionResponse["status"],
        harnessRun?: PlatformAgentHarnessRunRecord,
        agentRun?: PlatformAgentRunRecord
      ): Promise<PlatformAgentJobExecutionResponse> => {
        const allowed=!dependencies.historyAccess||await dependencies.historyAccess.job(job,claimedScope,context);
        const runAllowed=allowed&&(!agentRun||!dependencies.historyAccess||await dependencies.historyAccess.run(agentRun,claimedScope,context));
        return {
        ok: true,
        kind: "agent_job_execution",
        generatedAt: nowIso(),
        workerId: resolvedWorkerId,
        status,
        job: allowed ? publicAgentJobRecord(job) : null,
        ...(agentRun&&runAllowed ? { agentRun:publicAgentRunRecord(agentRun) } : {}),
        ...(harnessRun ? { harnessRun } : {})
        };
      };
      const loadClaimedJob = async (): Promise<PlatformAgentJobRecord | null> => loadJobRecord(
        claimedWithAttempt.jobId,
        claimedScope
      );
      let lastAgentRunValidation: PlatformAgentValidationResult | undefined;
      let lastAgentRunDraftVersion: number | undefined;
      let lastAgentRunSchemaContext: AgentObjectSchemaContext[] | undefined;
      let lastAgentRunLongTurnMemoryToolCalls: PlatformAgentTestRunResponse["toolCalls"] | undefined;
      const lastAgentRunModelToolCallCheckpoints: AgentModelToolCallCheckpoint[] = [];
      const lastAgentRunReadToolCheckpoints: AgentReadToolCheckpoint[] = [];
      let modelExecutionEntered = false;
      const rejectedBeforeEntry = () => !modelExecutionEntered && claimedWithAttempt.jobType === "agent_run"
        ? {modelExecutionState: {version: 1 as const, phase: "rejected_before_entry" as const, attempt: claimedWithAttempt.attempts}} : {};
      const finishCanceledJob = async (job: PlatformAgentJobRecord): Promise<PlatformAgentJobExecutionResponse> => {
        if (job.leaseToken && (job.leaseToken !== claimedWithAttempt.leaseToken || job.workerId !== resolvedWorkerId)) return finish(job, "idle");
        const canceledAt = job.canceledAt ?? nowIso();
        const saved = await saveJob(finalizeAgentJobAttemptHistory({...job, ...rejectedBeforeEntry(), status: "canceled", updatedAt: nowIso(), cancellationCompletedAt: nowIso(),
          ...(job.executionSafety?.state === "running" ? {executionSafety: {state: "unknown" as const}} : {})}, "canceled", canceledAt, {
          error: job.cancelReason ?? "agent job canceled"
        }));
        if (saved.status !== "canceled") return finish(saved, "idle");
        await recordScheduledJobResult(saved, canceledAt);
        return finish(saved, "canceled");
      };
      const assertClaimedJobNotCanceled = async (): Promise<void> => {
        const current = await loadClaimedJob();
        if ((current?.status === "canceled" || current?.status === "cancel_requested")) {
          throw new AgentJobCanceledError(current);
        }
        if (claimedWithAttempt.request.supervisionRole
          && await dependencies.validateSupervisionJob?.(current ?? claimedWithAttempt) !== true) {
          throw new AgentJobCanceledError({ ...(current ?? claimedWithAttempt), cancelReason: "Goal assignment is no longer authorized" });
        }
        if (claimedWithAttempt.jobType === "agent_run") {
          const fresh = await backgroundAgentOperationContext(current ?? claimedWithAttempt, context, projects, objectSecurityPrincipalResolver(), undefined, dependencies.resolveModelAuthorityCredential);
          refreshBackgroundAgentOperationContext(executionContext, fresh);
          agentJobPublishedSnapshot(current ?? claimedWithAttempt, await loadInScope(claimedWithAttempt.agentId,
            {...claimedScope, actor: claimedWithAttempt.request.actor, actorGroups: fresh?.principal?.groups}));
        }
      };
      const failClaimedJob = async (message: string, retryable: boolean): Promise<PlatformAgentJobExecutionResponse> => {
        const current = await loadClaimedJob();
        if ((current?.status === "canceled" || current?.status === "cancel_requested")) {
          return finishCanceledJob(current);
        }
        const failedAt = nowIso();
        const failedBase = current ?? claimedWithAttempt;
        const shouldRetry = retryable && claimedWithAttempt.attempts < claimedWithAttempt.maxAttempts
          && (failedBase.jobType !== "agent_run" || ["not_started", "known_not_committed"].includes(failedBase.executionSafety?.state ?? ""));
        const failedProgress = failedBase.jobType === "agent_run"
          ? markAgentRunJobPlanFailure(
            updateAgentRunJobProgressStep(
              failedBase.progress,
              failedBase.progress?.currentStepId ?? "agent-run:runtime",
              shouldRetry ? "pending" : "failed",
              shouldRetry ? "requeued" : "failed",
              message,
              failedAt
            ),
            message,
            shouldRetry,
            failedAt,
            claimedWithAttempt.attempts,
            claimedWithAttempt.maxAttempts,
            {
              ...(lastAgentRunDraftVersion !== undefined ? { draftVersion: lastAgentRunDraftVersion } : {}),
              ...(lastAgentRunValidation ? { validation: lastAgentRunValidation } : {}),
              ...(lastAgentRunSchemaContext ? { schemaContext: lastAgentRunSchemaContext } : {}),
              ...(lastAgentRunLongTurnMemoryToolCalls ? { longTurnMemoryToolCalls: lastAgentRunLongTurnMemoryToolCalls } : {}),
              ...(lastAgentRunModelToolCallCheckpoints.length ? { modelToolCallCheckpoints: lastAgentRunModelToolCallCheckpoints } : {}),
              ...(lastAgentRunReadToolCheckpoints.length ? { readToolCheckpoints: lastAgentRunReadToolCheckpoints } : {})
            }
          )
          : failedBase.progress
            ? updateHarnessSuiteProgressStage(
              failedBase.progress,
              shouldRetry ? "requeued" : "failed",
              message,
              failedAt
            )
            : undefined;
        const failed: PlatformAgentJobRecord = finalizeAgentJobAttemptHistory({
          ...failedBase,
          ...rejectedBeforeEntry(),
          status: shouldRetry ? "queued" : "failed",
          updatedAt: failedAt,
          updatedBy: resolvedWorkerId,
          completedAt: shouldRetry ? undefined : failedAt,
          workerId: undefined,
          leaseToken: undefined,
          leaseUntil: undefined,
          error: message,
          progress: failedProgress,
          ...(failedBase.jobType === "agent_run" && failedBase.executionSafety?.state === "running" ? {executionSafety: {state: "unknown" as const}} : {})
        }, shouldRetry ? "requeued" : "failed", failedAt, { error: message });
        const saved = await saveJob(await externalizeAgentRunContextCompaction(failed));
        if (saved.status === "cancel_requested" || saved.status === "canceled") return finishCanceledJob(saved);
        if (!shouldRetry) {
          await recordScheduledJobResult(saved, failedAt);
        }
        return finish(saved, shouldRetry ? "requeued" : "failed");
      };
      const beforeAuthorization = await loadClaimedJob();
      if (beforeAuthorization?.status === "cancel_requested" || beforeAuthorization?.status === "canceled") return finishCanceledJob(beforeAuthorization);
      if (claimedWithAttempt.request.supervisionRole
        && await dependencies.validateSupervisionJob?.(beforeAuthorization ?? claimedWithAttempt) !== true) {
        return finishCanceledJob({ ...(beforeAuthorization ?? claimedWithAttempt), cancelReason: "Goal assignment is no longer authorized" });
      }
      let executionContext = context;
      try {
        executionContext = await backgroundAgentOperationContext(claimedWithAttempt, context, projects, objectSecurityPrincipalResolver(), undefined, dependencies.resolveModelAuthorityCredential);
        if (claimedWithAttempt.jobType === "agent_run") {
          if (!["not_started", "known_not_committed"].includes(claimedWithAttempt.executionSafety?.state ?? ""))
            throw new PlatformAgentError("Agent job has uncertain prior effects and cannot be replayed", 409);
          const snapshot = agentJobPublishedSnapshot(claimedWithAttempt, await loadInScope(claimedWithAttempt.agentId,
            {...claimedScope, actor: claimedWithAttempt.request.actor, actorGroups: executionContext?.principal?.groups}));
          executionContext = {...executionContext, publishedSnapshot: snapshot, expectedPublishedVersion: claimedWithAttempt.publication!.version,
            supervisionOwner:claimedWithAttempt.supervisionOwner,
            supervisionRole: claimedWithAttempt.request.supervisionRole,
            expectedPublishedDigest: claimedWithAttempt.publication!.digest};
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const retryable = error instanceof PlatformAgentError ? error.status >= 500 : true;
        return failClaimedJob(message, retryable);
      }
      if (claimedWithAttempt.jobType === "agent_run") {
        const runtimeAbort = new AbortController();
        let executionNotAfter: string | null | undefined;
        let executionDeadlineTimer: ReturnType<typeof setTimeout> | undefined;
        let runtimeTimeout: ReturnType<typeof setTimeout> | undefined;
        let runtimeLeaseHeartbeatTimer: ReturnType<typeof setInterval> | undefined;
        let runtimeLeaseHeartbeatPending = false;
        let runtimeLeaseHeartbeatError: unknown;
        let runtimeProgressWriteQueue: Promise<void> = Promise.resolve();
        const runtimeTimeoutMs = Math.max(50, Math.trunc(leaseMs * 0.9));
        const runtimeLeaseHeartbeatMs = Math.max(1_000, Math.min(30_000, Math.trunc(leaseMs / 3)));
        const refreshRuntimeLeaseTimeout = (): void => {
          if (runtimeTimeout) clearTimeout(runtimeTimeout);
          runtimeTimeout = setTimeout(
            () => runtimeAbort.abort(new Error("agent job lease expired before completion")),
            runtimeTimeoutMs
          );
        };
        const scheduleRuntimeLeaseHeartbeat = (): void => {
          if (runtimeLeaseHeartbeatPending || runtimeLeaseHeartbeatError) return;
          runtimeLeaseHeartbeatPending = true;
          const heartbeat = runtimeProgressWriteQueue.then(async () => {
            const current = await loadClaimedJob();
            if ((current?.status === "canceled" || current?.status === "cancel_requested")) throw new AgentJobCanceledError(current);
            if (!current || current.status !== "running"
              || current.workerId !== resolvedWorkerId
              || (claimedWithAttempt.leaseToken !== undefined
                && current.leaseToken !== claimedWithAttempt.leaseToken)) {
              throw new PlatformAgentError("agent job lease lost", 409);
            }
            if (current.request.supervisionRole
              && await dependencies.validateSupervisionJob?.(current) !== true) {
              throw new AgentJobCanceledError({ ...current, cancelReason: "Goal assignment is no longer authorized" });
            }
            const updatedAt = nowIso();
            const leaseUntil = new Date(Date.parse(updatedAt) + Math.max(1_000, leaseMs)).toISOString();
            await saveJob({
              ...current,
              updatedAt,
              updatedBy: resolvedWorkerId,
              leaseUntil
            });
            refreshRuntimeLeaseTimeout();
          });
          runtimeProgressWriteQueue = heartbeat
            .catch((error) => {
              runtimeLeaseHeartbeatError = error;
              runtimeAbort.abort(error instanceof Error ? error : new Error(String(error)));
            })
            .finally(() => {
              runtimeLeaseHeartbeatPending = false;
            });
        };
        try {
          if (claimedWithAttempt.request.supervisionRole) {
            if (!dependencies.historyAccess) throw new PlatformAgentError("Native Goal deadline authority is unavailable", 403);
            executionNotAfter = (await dependencies.historyAccess.executionDeadline(claimedWithAttempt)).notAfter;
            if (executionNotAfter !== null) {
              const remaining = Date.parse(executionNotAfter) - Date.now();
              if (remaining <= 0) return finishCanceledJob({...claimedWithAttempt, cancelReason: "Goal assignment execution deadline expired"});
              executionDeadlineTimer = setTimeout(() => runtimeAbort.abort(new Error("Goal assignment execution deadline expired")), remaining);
            }
          }
          refreshRuntimeLeaseTimeout();
          runtimeLeaseHeartbeatTimer = setInterval(scheduleRuntimeLeaseHeartbeat, runtimeLeaseHeartbeatMs);
          runtimeLeaseHeartbeatTimer.unref?.();
          const {
            resumeContext,
            resumeValidation,
            resumeSchemaContext,
            resumeLongTurnMemoryToolCalls,
            resumeReadToolCheckpoints,
            resumeContinuation,
            resumeContinuationWorkItems,
            resumeModelToolLoopStartTurn,
            durableDynamicSubplanWorkItems
          } = await prepareClaimedAgentRunJobResume({
            namespace,
            persistence,
            agentPlanMaxParallelNodes,
            claimedWithAttempt,
            claimedDynamicSubplanWorkItems,
            resolvedWorkerId,
            leaseMs,
            projectAccess: filters,
            loadAgentRunContextCompaction,
            loadInScope,
            loadClaimedJob,
            saveJob,
            requireAgentDedicatedPersistence,
            initialAgentRunJobPlan,
            initialAgentRunJobProgress,
            consumeAgentRunJobContext,
            appendAgentRunJobProgressMessage,
            agentRunRuntimeContinuationDispatchMessage,
            agentRunRuntimeContinuationDispatchMetadata
          });
          await assertClaimedJobNotCanceled();
          const saveAgentRunJobProgressStep = async (
            stepId: string,
            status: PlatformAgentJobProgress["steps"][number]["status"],
            stage: PlatformAgentJobProgress["stage"],
            message: string,
            planNodeKind?: PlatformAgentJobPlanNodeKind,
            planNodeStatus: PlatformAgentJobProgress["steps"][number]["status"] = status,
            planNodeId?: string,
            planNodeLabel?: string,
            metadata?: Record<string, unknown>
          ): Promise<void> => {
            const current = await loadClaimedJob();
            if ((current?.status === "canceled" || current?.status === "cancel_requested")) {
              throw new AgentJobCanceledError(current);
            }
            const updatedAt = nowIso();
            const leaseUntil = new Date(Date.parse(updatedAt) + Math.max(1000, leaseMs)).toISOString();
            const base = current ?? claimedWithAttempt;
            let progress = updateAgentRunJobProgressStep(
              base.progress,
              stepId,
              status,
              stage,
              message,
              updatedAt,
              metadata
            );
            if (planNodeKind) {
              progress = updateAgentRunJobPlanNode(
                progress,
                planNodeId ?? agentRunPlanNodeIdForRuntimeKind(planNodeKind),
                planNodeStatus,
                message,
                updatedAt,
                {
                  kind: planNodeKind,
                  label: planNodeLabel,
                  stepId
                },
                {
                  requireRunnable: planNodeStatus === "running"
                }
              );
            }
            await saveJob({
              ...base,
              updatedAt,
              updatedBy: resolvedWorkerId,
              leaseUntil,
              progress
            });
            refreshRuntimeLeaseTimeout();
          };
      const saveAgentRunJobPlanSnapshot = async (
        plan: PlatformAgentJobPlan,
        stepId: string,
        nodeId: string,
        message: string
      ): Promise<void> => {
        const current = await loadClaimedJob();
        if ((current?.status === "canceled" || current?.status === "cancel_requested")) {
          throw new AgentJobCanceledError(current);
        }
        const updatedAt = plan.updatedAt || nowIso();
        const leaseUntil = new Date(Date.parse(updatedAt) + Math.max(1000, leaseMs)).toISOString();
        const base = current ?? claimedWithAttempt;
        const currentPlan = base.progress?.plan;
        const mergedPlan = currentPlan
          ? withAgentRunPlanScheduling({
              ...plan,
              nodes: [
                ...plan.nodes.map((node) => {
                  const currentNode = currentPlan.nodes.find((candidate) => candidate.nodeId === node.nodeId);
                  return currentNode && node.nodeId !== nodeId && currentNode.status !== "pending"
                    ? currentNode
                    : currentNode?.lease
                    ? { ...node, lease: currentNode.lease }
                    : node;
                }),
                ...currentPlan.nodes.filter((node) =>
                  !plan.nodes.some((candidate) => candidate.nodeId === node.nodeId)
                )
              ],
              edges: [
                ...plan.edges,
                ...currentPlan.edges.filter((edge) =>
                  !plan.edges.some((candidate) =>
                    candidate.fromNodeId === edge.fromNodeId && candidate.toNodeId === edge.toNodeId
                  )
                )
              ]
            })
          : plan;
        const targetNode = mergedPlan.nodes.find((node) => node.nodeId === nodeId);
        const stepStatus = targetNode?.status ?? "running";
        const baseProgress = updateAgentRunJobProgressStep(
          base.progress,
          stepId,
              stepStatus,
              "running",
              targetNode?.message ?? message,
              updatedAt
            );
            const progress = progressWithCounts({
              ...baseProgress,
              message: targetNode?.message ?? message,
              updatedAt,
              currentStepId: stepStatus === "running" ? stepId : baseProgress.currentStepId,
              plan: mergedPlan
            });
            await saveJob({
              ...base,
              updatedAt,
              updatedBy: resolvedWorkerId,
              leaseUntil,
              progress
            });
            refreshRuntimeLeaseTimeout();
          };
          const saveAgentRunRuntimeSubplanSnapshot = async (plan: PlatformAgentJobPlan): Promise<void> => {
            const current = await loadClaimedJob();
            if ((current?.status === "canceled" || current?.status === "cancel_requested")) {
              throw new AgentJobCanceledError(current);
            }
            const updatedAt = plan.updatedAt || nowIso();
            const leaseUntil = new Date(Date.parse(updatedAt) + Math.max(1000, leaseMs)).toISOString();
            const base = current ?? claimedWithAttempt;
            const baseProgress = base.progress ?? initialAgentRunJobProgress(updatedAt);
            const currentPlan = baseProgress.plan ?? initialAgentRunJobPlan(updatedAt);
            const mergedPlan = mergePlatformAgentRuntimeSubplanIntoJobPlan(currentPlan, plan, {
              updatedAt,
              runtimeStepId: "agent-run:runtime",
              maxParallelNodes: agentPlanMaxParallelNodes
            });
            const runtimeSubplanDynamicNodeIds = plan.nodes
              .map((node) => node.nodeId)
              .filter(isPlatformAgentDynamicRuntimeNodeId);
            const dynamicNodeIds = new Set(mergedPlan.nodes
              .map((node) => node.nodeId)
              .filter(isPlatformAgentDynamicRuntimeNodeId));
            const progress = progressWithCounts({
              ...appendProgressEvent(baseProgress, {
                createdAt: updatedAt,
                stage: baseProgress.stage,
                message: "Merged runtime dynamic DAG subplan into durable job plan.",
                metadata: {
                  kind: "runtime_dynamic_subplan",
                  currentNodeId: mergedPlan.currentNodeId,
                  runtimeSubplanDynamicNodeIds,
                  runnableDynamicNodeIds: (mergedPlan.scheduling?.runnableNodeIds ?? [])
                    .filter((nodeId) => dynamicNodeIds.has(nodeId)),
                  readyDynamicNodeIds: (mergedPlan.readiness?.readyNodeIds ?? [])
                    .filter((nodeId) => dynamicNodeIds.has(nodeId)),
                  waitingDynamicNodeIds: (mergedPlan.readiness?.waitingNodeIds ?? [])
                    .filter((nodeId) => dynamicNodeIds.has(nodeId)),
                  blockedDynamicNodeIds: (mergedPlan.readiness?.blockedNodeIds ?? [])
                    .filter((nodeId) => dynamicNodeIds.has(nodeId)),
                  runningDynamicNodeIds: (mergedPlan.readiness?.runningNodeIds ?? [])
                    .filter((nodeId) => dynamicNodeIds.has(nodeId))
                }
              }),
              updatedAt,
              message: "Updated runtime dynamic DAG subplan.",
              plan: mergedPlan
            });
            await saveJob({
              ...base,
              updatedAt,
              updatedBy: resolvedWorkerId,
              leaseUntil,
              progress
            });
            refreshRuntimeLeaseTimeout();
          };
          let validationExecutedByDag = false;
          let runtimeExecutedByDag = false;
          let persistExecutedByDag = false;
          const saveQueuedAgentRunRuntimeProgress = async (event: PlatformAgentRuntimeProgressEvent): Promise<void> => {
            const write = runtimeProgressWriteQueue.then(() => saveAgentRunJobProgressStep(
              "agent-run:runtime",
              "running",
              "running",
              event.toolName
                ? `${event.message} (${event.toolName})`
                : event.message,
              agentRunPlanNodeKindForRuntimePhase(event.phase),
              event.status === "failed"
                ? "failed"
                : event.status === "completed" || event.status === "skipped"
                  ? "completed"
                : "running",
              event.phase === "model_turn"
                ? agentRunModelTurnPlanNodeId(event.turn)
                : event.phase === "tool_call" && event.toolName
                ? agentRunToolCallPlanNodeId(event.toolName, event.toolCallId)
                : undefined,
              event.phase === "model_turn" && event.turn !== undefined
                ? `Model turn ${event.turn}`
                : event.phase === "tool_call" && event.toolName
                ? `Tool: ${event.toolName}`
                : undefined,
              event.metadata
            ));
            runtimeProgressWriteQueue = write.catch(() => undefined);
            return write;
          };
          const saveQueuedAgentRunTurnDagPlanUpdate = async (plan: PlatformAgentJobPlan): Promise<void> => {
            const snapshotWrite = runtimeProgressWriteQueue.then(() => saveAgentRunRuntimeSubplanSnapshot(plan));
            runtimeProgressWriteQueue = snapshotWrite.catch(() => undefined);
            await snapshotWrite;
            for (const node of plan.nodes) {
              if (node.status === "pending") continue;
              const write = runtimeProgressWriteQueue.then(() => saveAgentRunJobProgressStep(
                "agent-run:runtime",
                "running",
                "running",
                node.message ?? node.label,
                node.kind,
                node.status,
                node.nodeId,
                node.label
              ));
              runtimeProgressWriteQueue = write.catch(() => undefined);
              await write;
            }
          };
          await assertClaimedJobNotCanceled();
          const entering = await loadClaimedJob();
          if (!entering || entering.status !== "running" || entering.workerId !== resolvedWorkerId || entering.leaseToken !== claimedWithAttempt.leaseToken)
            throw new PlatformAgentError("agent job lease lost before execution", 409);
          // Record entry before any published execution. A claim alone proves no model spending.
          modelExecutionEntered = true;
          const entered = await saveJob({...entering, modelExecutionState: {version: 1, phase: "entered", attempt: claimedWithAttempt.attempts}});
          if (entered.status === "cancel_requested" || entered.status === "canceled") throw new AgentJobCanceledError(entered);
          const run = await executePublishedAgentRunRecord(claimedWithAttempt.agentId, {
            ...platformTenantScope(claimedWithAttempt),
            projectId: claimedWithAttempt.projectId,
            resourceId: claimedWithAttempt.resourceId,
            resourceType: claimedWithAttempt.resourceType,
            projectBinding: claimedWithAttempt.projectBinding,
            actor: claimedWithAttempt.request.actor,
            ...(claimedWithAttempt.request.conversationId ? {conversationId: claimedWithAttempt.request.conversationId} : {}),
            ...(claimedWithAttempt.request.sessionId ? {sessionId: claimedWithAttempt.request.sessionId} : {}),
            ...(claimedWithAttempt.request.disabledRuntimeToolNames ? {disabledRuntimeToolNames: claimedWithAttempt.request.disabledRuntimeToolNames} : {}),
            ...(claimedWithAttempt.request.input ? { input: claimedWithAttempt.request.input } : {}),
            ...(claimedWithAttempt.request.credentialActor ? { credentialActor: claimedWithAttempt.request.credentialActor } : {}),
            ...(claimedWithAttempt.request.variables ? { variables: claimedWithAttempt.request.variables } : {}),
            ...(claimedWithAttempt.request.maxAnswerWords !== undefined ? { maxAnswerWords: claimedWithAttempt.request.maxAnswerWords } : {}),
            ...(claimedWithAttempt.request.requiredToolResults !== undefined ? { requiredToolResults: claimedWithAttempt.request.requiredToolResults } : {}),
            ...(claimedWithAttempt.request.dryRun !== undefined ? { dryRun: claimedWithAttempt.request.dryRun } : {}),
            ...(claimedWithAttempt.request.runtimeBudget ? { runtimeBudget: claimedWithAttempt.request.runtimeBudget } : {})
          }, executionContext, {
            runtimeProfileId: "headless_job",
            ...(resumeContext
              ? {
                  runtimeResumeState: {
                    kind: "job_checkpoint" as const,
                    runtimeProfileId: "headless_job",
                    sourceId: claimedWithAttempt.jobId,
                    resumedAt: nowIso(),
                    checkpoint: {
                      version: resumeContext.version,
                      updatedAt: resumeContext.updatedAt,
                      sourceEventCount: resumeContext.sourceEventCount,
                      retainedEventCount: resumeContext.retainedEventCount,
                      completedNodeIds: [...(resumeContext.summary?.completedNodeIds ?? [])]
                    }
                  }
                }
              : {}),
            resumeValidation,
            beforeValidation: resumeValidation
              ? async () => saveAgentRunJobProgressStep(
                "agent-run:validate",
                "completed",
                "running",
                "Reused published agent validation checkpoint.",
                "validation",
                "completed",
                "agent-plan:validate"
              )
              : undefined,
            executeValidation: resumeValidation
              ? undefined
              : async (execute, draft) => {
                let validation: PlatformAgentValidationResult | undefined;
                validationExecutedByDag = true;
                // Keep the published version in the retry checkpoint even when
                // validation itself returns an error. Without this marker a
                // resumed job can reuse a completed validation DAG node while
                // having no validation payload, which is indistinguishable
                // from a validation node that never executed.
                lastAgentRunDraftVersion = draft.version;
                const current = await loadClaimedJob();
                const basePlan = current?.progress?.plan ?? claimedWithAttempt.progress?.plan ?? initialAgentRunJobPlan(nowIso());
                const preparedAt = nowIso();
                // Older checkpoints may contain a completed validation node but
                // no serialized validation result. Re-run that node explicitly
                // so resume never turns missing evidence into "did not execute".
                const validationPlan = withAgentRunPlanScheduling({
                  ...basePlan,
                  updatedAt: preparedAt,
                  currentNodeId: undefined,
                  nodes: basePlan.nodes.map((node) => node.nodeId === "agent-plan:validate"
                    ? {
                        ...node,
                        status: "pending" as const,
                        message: undefined,
                        failure: undefined,
                        startedAt: undefined,
                        completedAt: undefined
                      }
                    : node)
                });
                const result = await executePlatformAgentPlanDag(validationPlan, {
                  "agent-plan:validate": async () => {
                    validation = await execute();
                    lastAgentRunValidation = validation;
                    return {
                      status: validation.ok ? "completed" : "failed",
                      message: validation.ok
                        ? "Published agent validation completed."
                        : "Published agent validation failed."
                    };
                  }
                }, {
                  maxParallelNodes: agentPlanMaxParallelNodes,
                  maxWaves: 1,
                  stopOnFailure: true,
                  now: nowIso,
                  onPlanUpdate: async (plan) => {
                    await saveAgentRunJobPlanSnapshot(
                      plan,
                      "agent-run:validate",
                      "agent-plan:validate",
                      plan.nodes.find((node) => node.nodeId === "agent-plan:validate")?.message ??
                        "Validating published agent scope and ontology bindings."
                    );
                  }
                });
                if (result.failedNodeIds.length) {
                  const issue = validation?.issues.find(item => item.severity === "error");
                  throw new PlatformAgentError(issue ? `agent run validation failed: ${issue.message}` : "agent run validation failed", 422);
                }
                if (!validation) {
                  throw new PlatformAgentError("agent run validation did not execute", 500);
                }
                return validation;
              },
            afterValidation: async (validation, draft) => {
              lastAgentRunValidation = validation;
              lastAgentRunDraftVersion = draft.version;
              if (resumeValidation || validationExecutedByDag || !validation.ok) return;
              await saveAgentRunJobProgressStep(
                "agent-run:validate",
                "completed",
                "running",
                "Published agent validation completed."
              );
            },
            beforeRuntime: undefined,
            executeRuntime: async (execute) => {
              let runtimeResult: Awaited<ReturnType<typeof runAgentWithToolRuntime>> | undefined;
              let runtimeError: unknown;
              runtimeExecutedByDag = true;
              const current = await loadClaimedJob();
              const preparedAt = nowIso();
              const basePlan = current?.progress?.plan ?? claimedWithAttempt.progress?.plan ?? initialAgentRunJobPlan(preparedAt);
              const preparedPlan = withAgentRunPlanScheduling({
                ...basePlan,
                updatedAt: preparedAt,
                nodes: prepareAgentRunPlanNodesForRunnableStart(basePlan.nodes, "agent-plan:runtime", preparedAt)
              });
              const result = await executePlatformAgentPlanDag(preparedPlan, {
                "agent-plan:runtime": async () => {
                  try {
                    await assertClaimedJobNotCanceled();
                    const beforeEffect = await loadClaimedJob();
                    if (!beforeEffect) throw new PlatformAgentError("Agent job disappeared before execution", 409);
                    await saveJob({...beforeEffect, executionSafety: {state: "running"}});
                    runtimeResult = await execute();
                    return {
                      status: "completed",
                      message: "Model and tool execution completed."
                    };
                  } catch (error) {
                    runtimeError = error;
                    throw error;
                  }
                }
              }, {
                maxParallelNodes: agentPlanMaxParallelNodes,
                maxWaves: 1,
                stopOnFailure: true,
                now: nowIso,
                onPlanUpdate: async (plan) => {
                  await saveAgentRunJobPlanSnapshot(
                    plan,
                    "agent-run:runtime",
                    "agent-plan:runtime",
                    plan.nodes.find((node) => node.nodeId === "agent-plan:runtime")?.message ??
                      "Executing model and configured tools."
                  );
                }
              });
              if (result.failedNodeIds.length) {
                if (runtimeError) throw runtimeError;
                throw new PlatformAgentError("agent run runtime failed", 500);
              }
              if (!runtimeResult) {
                throw new PlatformAgentError("agent run runtime did not execute", 500);
              }
              return runtimeResult;
            },
            afterRuntime: async () => {
              if (runtimeExecutedByDag) return;
              await saveAgentRunJobProgressStep(
                "agent-run:runtime",
                "completed",
                "running",
                "Model and tool execution completed."
              );
            },
            beforePersist: undefined,
            executePersist: async (execute, run) => {
              // Non-success evidence must survive even when failed runtime nodes
              // block the success DAG. Output-contract repair failures are
              // represented as `incomplete`, not only as `failed`.
              if (run.status !== "completed") {
                const terminalRun = await execute();
                const current = await loadClaimedJob();
                if (current) await saveJob({ ...current, result: { runId: terminalRun.runId } });
                throw new PlatformAgentError(
                  run.llm.error || (run.status === "failed"
                    ? "Agent runtime failed; see the persisted run"
                    : "Agent runtime ended incomplete; see the persisted run"),
                  500
                );
              }
              let savedRun: PlatformAgentRunRecord | undefined;
              persistExecutedByDag = true;
              const current = await loadClaimedJob();
              const preparedAt = nowIso();
              const basePlan = current?.progress?.plan ?? claimedWithAttempt.progress?.plan ?? initialAgentRunJobPlan(preparedAt);
              const preparedPlan = withAgentRunPlanScheduling({
                ...basePlan,
                updatedAt: preparedAt,
                nodes: prepareAgentRunPlanNodesForRunnableStart(basePlan.nodes, "agent-plan:persist", preparedAt)
              });
              const result = await executePlatformAgentPlanDag(preparedPlan, {
                "agent-plan:persist": async () => {
                  savedRun = await execute();
                  return {
                    status: "completed",
                    message: "Published agent run result persisted."
                  };
                }
              }, {
                maxParallelNodes: agentPlanMaxParallelNodes,
                maxWaves: 1,
                stopOnFailure: true,
                now: nowIso,
                onPlanUpdate: async (plan) => {
                  await saveAgentRunJobPlanSnapshot(
                    plan,
                    "agent-run:persist",
                    "agent-plan:persist",
                    plan.nodes.find((node) => node.nodeId === "agent-plan:persist")?.message ??
                      "Persisting published agent run result."
                  );
                }
              });
              if (result.failedNodeIds.length) {
                throw new PlatformAgentError("agent run persistence failed", 500);
              }
              if (!savedRun) {
                throw new PlatformAgentError("agent run persistence did not execute", 500);
              }
              return savedRun;
            },
            afterPersist: async () => {
              if (persistExecutedByDag) return;
              await saveAgentRunJobProgressStep(
              "agent-run:persist",
              "completed",
              "running",
              "Published agent run result persisted."
              );
            },
            runtime: {
              modelExecution: {jobId:claimedWithAttempt.jobId,meterAdapters:Boolean(claimedWithAttempt.request.supervisionRole),notAfter:executionNotAfter},
              checkpoint: assertClaimedJobNotCanceled,
              isCancellationError: (error) => error instanceof AgentJobCanceledError,
              signal: runtimeAbort.signal,
              resumeContext,
              resumeContinuation,
              resumeContinuationWorkItems,
              durableDynamicSubplanWorkItems,
              resumeSchemaContext,
              schemaContext: async (schemas) => {
                lastAgentRunSchemaContext = schemas;
              },
              resumeLongTurnMemoryToolCalls,
              longTurnMemoryToolCalls: async (calls) => {
                lastAgentRunLongTurnMemoryToolCalls = calls;
              },
              modelToolCallCheckpoint: async (checkpoint) => {
                lastAgentRunModelToolCallCheckpoints.push(checkpoint);
              },
              resumeReadToolCheckpoints,
              readToolCheckpoint: async (checkpoint) => {
                lastAgentRunReadToolCheckpoints.push(checkpoint);
              },
              preModelDagPlan: {
                planId: "agent-run-pre-model:v1",
                version: 1,
                updatedAt: nowIso(),
                nodes: [{
                  nodeId: "agent-plan:schema",
                  kind: "schema_context",
                  status: "pending",
                  label: "Collect ontology schema context",
                  stepId: "agent-run:runtime"
                }, {
                  nodeId: "agent-plan:memory",
                  kind: "memory_retrieval",
                  status: "pending",
                  label: "Retrieve configured long-turn memory",
                  stepId: "agent-run:runtime"
                }],
                edges: []
              },
              preModelDagMaxParallelNodes: agentPlanMaxParallelNodes,
              modelToolLoopDagPlan: {
                planId: "agent-run-model-loop:v1",
                version: 1,
                updatedAt: nowIso(),
                nodes: [{
                  nodeId: "agent-plan:model",
                  kind: "model_turn",
                  status: "pending",
                  label: "Execute model loop",
                  stepId: "agent-run:runtime"
                }, {
                  nodeId: "agent-plan:post-query",
                  kind: "post_query_command",
                  status: "pending",
                  label: "Run post-query commands",
                  stepId: "agent-run:runtime"
                }, {
                  nodeId: "agent-plan:final",
                  kind: "final_answer",
                  status: "pending",
                  label: "Synthesize final answer",
                  stepId: "agent-run:runtime"
                }],
                edges: [{
                  fromNodeId: "agent-plan:model",
                  toNodeId: "agent-plan:post-query"
                }, {
                  fromNodeId: "agent-plan:post-query",
                  toNodeId: "agent-plan:final"
                }]
              },
              modelToolLoopDagMaxParallelNodes: agentPlanMaxParallelNodes,
              ...(resumeModelToolLoopStartTurn ? { modelToolLoopStartTurn: resumeModelToolLoopStartTurn } : {}),
              modelToolLoopTurnDag: true,
              modelToolLoopTurnDagMaxParallelNodes: agentPlanMaxParallelNodes,
              modelToolLoopTurnDagPlanUpdate: saveQueuedAgentRunTurnDagPlanUpdate,
              progress: saveQueuedAgentRunRuntimeProgress
            }
          });
          const current = await loadClaimedJob();
          if ((current?.status === "canceled" || current?.status === "cancel_requested")) {
            return finishCanceledJob(current);
          }
          const completedAt = nowIso();
          const completedBase = current ?? claimedWithAttempt;
          const completed: PlatformAgentJobRecord = finalizeAgentJobAttemptHistory({
            ...completedBase,
            status: "completed",
            executionSafety: {state: "committed"},
            updatedAt: completedAt,
            updatedBy: resolvedWorkerId,
            completedAt,
            workerId: undefined,
            leaseToken: undefined,
            leaseUntil: undefined,
            result: {
              runId: run.runId
            },
            progress: completeSuccessfulAgentRunJobProgress(
              updateAgentRunJobProgressStep(
                completedBase.progress,
                "agent-run:persist",
                "completed",
                "completed",
                "Published agent run job completed.",
                completedAt
              ),
              completedAt
            ),
            error: undefined
          }, "completed", completedAt, { result: { runId: run.runId } });
          const saved = await saveJob(completed);
          if (saved.status === "cancel_requested" || saved.status === "canceled") return finishCanceledJob(saved);
          return finish(saved, "completed", undefined, run);
        } catch (error) {
          if (error instanceof AgentJobCanceledError) {
            return finishCanceledJob(error.job);
          }
          await runtimeProgressWriteQueue.catch(() => undefined);
          return failClaimedJob(error instanceof Error ? error.message : String(error), true);
        } finally {
          if (executionDeadlineTimer) clearTimeout(executionDeadlineTimer);
          if (runtimeTimeout) clearTimeout(runtimeTimeout);
          if (runtimeLeaseHeartbeatTimer) clearInterval(runtimeLeaseHeartbeatTimer);
        }
      }
      if (claimedWithAttempt.jobType !== "harness_suite_run" || !claimedWithAttempt.suiteId) {
        return failClaimedJob("unsupported agent job type", false);
      }
      return executeClaimedHarnessSuiteJob({
        claimed,
        claimedWithAttempt,
        resolvedWorkerId,
        context: executionContext,
        loadClaimedJob,
        saveJob,
        loadHarnessSuiteRecord,
        executeAgentHarness,
        recordScheduledJobResult,
        finish,
        finishCanceledJob,
        failClaimedJob
      });
    };

  return { executeNextJob };
}
