import type {
  PlatformAgentDraftRecord,
  PlatformAgentJobProgress,
  PlatformAgentJobRecord,
  PlatformAgentJobRuntimeContinuationWorkItem,
  PlatformAgentJobRuntimeDynamicSubplanWorkItem,
  PlatformAgentTestRunResponse,
  PlatformAgentValidationResult
} from "#shared/agents";
import {
  isUsablePlatformAgentContextCompaction,
  platformAgentJobRuntimeContinuationWorkItems
} from "#shared/agents";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import type {
  PlatformAgentProjectResourceFilters
} from "../platform_agent_contract.js";
import type { PlatformAgentPersistence } from "../support/platform_agent_persistence.js";
import type { createPlatformAgentRunJobProgressModel } from "./platform_agent_job_progress_model.js";
import type {
  AgentObjectSchemaContext,
  AgentReadToolCheckpoint
} from "../runtime/platform_agent_runtime_types.js";
import {
  nowIso
} from "../models/platform_agent_model.js";
import { requireAgentTenantScope as platformTenantScope } from "../access/platform_agent_tenant_scope.js";
import {
  platformAgentRuntimeContinuationDispatch,
  platformAgentRuntimeContinuationRunnableDispatches,
  platformAgentRuntimeContinuationStartTurn,
  selectPlatformAgentRuntimeContinuation
} from "../tools/platform_agent_plan_dag.js";
import {
  claimPlatformAgentRuntimeDynamicSubplanLease,
  platformAgentJobRuntimeDynamicSubplanClaimableWorkItems
} from "../runtime/platform_agent_runtime_dynamic_subplan.js";

type PlatformAgentRunJobProgressModel = ReturnType<typeof createPlatformAgentRunJobProgressModel>;
type AgentRunJobContextCompaction = NonNullable<PlatformAgentJobProgress["contextCompaction"]>;

interface PrepareClaimedAgentRunJobResumeDependencies {
  namespace: string;
  persistence: PlatformPersistenceService | undefined;
  agentPlanMaxParallelNodes: number;
  claimedWithAttempt: PlatformAgentJobRecord;
  claimedDynamicSubplanWorkItems: PlatformAgentJobRuntimeDynamicSubplanWorkItem[];
  resolvedWorkerId: string;
  leaseMs: number;
  projectAccess: PlatformAgentProjectResourceFilters;
  loadAgentRunContextCompaction: (job: PlatformAgentJobRecord) => Promise<AgentRunJobContextCompaction | undefined>;
  loadInScope: (agentId: string, filters?: PlatformAgentProjectResourceFilters) => Promise<PlatformAgentDraftRecord | null>;
  loadClaimedJob: () => Promise<PlatformAgentJobRecord | null>;
  saveJob: (job: PlatformAgentJobRecord) => Promise<PlatformAgentJobRecord>;
  requireAgentDedicatedPersistence: (persistence: PlatformPersistenceService) => PlatformAgentPersistence;
  initialAgentRunJobPlan: PlatformAgentRunJobProgressModel["initialAgentRunJobPlan"];
  initialAgentRunJobProgress: PlatformAgentRunJobProgressModel["initialAgentRunJobProgress"];
  consumeAgentRunJobContext: PlatformAgentRunJobProgressModel["consumeAgentRunJobContext"];
  appendAgentRunJobProgressMessage: PlatformAgentRunJobProgressModel["appendAgentRunJobProgressMessage"];
  agentRunRuntimeContinuationDispatchMessage: PlatformAgentRunJobProgressModel["agentRunRuntimeContinuationDispatchMessage"];
  agentRunRuntimeContinuationDispatchMetadata: PlatformAgentRunJobProgressModel["agentRunRuntimeContinuationDispatchMetadata"];
}

interface PreparedClaimedAgentRunJobResume {
  resumeContext?: AgentRunJobContextCompaction;
  resumeValidation?: PlatformAgentValidationResult;
  resumeSchemaContext?: AgentObjectSchemaContext[];
  resumeLongTurnMemoryToolCalls?: PlatformAgentTestRunResponse["toolCalls"];
  resumeReadToolCheckpoints?: AgentReadToolCheckpoint[];
  resumeContinuation?: ReturnType<typeof selectPlatformAgentRuntimeContinuation>;
  resumeContinuationWorkItems: PlatformAgentJobRuntimeContinuationWorkItem[];
  resumeModelToolLoopStartTurn?: ReturnType<typeof platformAgentRuntimeContinuationStartTurn>;
  durableDynamicSubplanWorkItems: PlatformAgentJobRuntimeDynamicSubplanWorkItem[];
}

export async function prepareClaimedAgentRunJobResume({
  namespace,
  persistence,
  agentPlanMaxParallelNodes,
  claimedWithAttempt,
  claimedDynamicSubplanWorkItems,
  resolvedWorkerId,
  leaseMs,
  projectAccess,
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
}: PrepareClaimedAgentRunJobResumeDependencies): Promise<PreparedClaimedAgentRunJobResume> {
  const loadedResumeContext = await loadAgentRunContextCompaction(claimedWithAttempt);
  const resumeDraft = loadedResumeContext?.summary?.draftVersion !== undefined
    ? await loadInScope(claimedWithAttempt.agentId, {
        ...projectAccess,
        ...platformTenantScope(claimedWithAttempt),
        projectId: claimedWithAttempt.projectId,
        resourceId: claimedWithAttempt.resourceId,
        resourceType: claimedWithAttempt.resourceType
      })
    : null;
  const resumeDraftVersionMatches = loadedResumeContext?.summary?.draftVersion !== undefined &&
    resumeDraft?.status === "published" &&
    resumeDraft.version === loadedResumeContext.summary.draftVersion;
  const resumeContext = loadedResumeContext && (
    loadedResumeContext.summary?.draftVersion === undefined ||
    resumeDraftVersionMatches
  )
    ? loadedResumeContext
    : undefined;
  if (loadedResumeContext && !resumeContext) {
    const current = await loadClaimedJob();
    const resetAt = nowIso();
    const baseJob = current ?? claimedWithAttempt;
    await saveJob({
      ...baseJob,
      updatedAt: resetAt,
      updatedBy: resolvedWorkerId,
      progress: appendAgentRunJobProgressMessage(
        {
          ...initialAgentRunJobProgress(resetAt),
          stage: "running",
          message: "Ignored stale compacted resume context because the published agent version changed.",
          updatedAt: resetAt
        },
        "Ignored stale compacted resume context because the published agent version changed.",
        resetAt,
        {
          reason: "draft_version_changed",
          compactedDraftVersion: loadedResumeContext.summary?.draftVersion,
          currentDraftVersion: resumeDraft?.status === "published" ? resumeDraft.version : undefined
        }
      )
    });
  }
  const resumeValidation = resumeDraftVersionMatches
    ? resumeContext?.summary?.validation
    : undefined;
  const resumeSchemaContext = resumeDraftVersionMatches
    ? resumeContext?.summary?.schemaContext
    : undefined;
  const resumeLongTurnMemoryToolCalls = resumeDraftVersionMatches
    ? resumeContext?.summary?.longTurnMemoryToolCalls
    : undefined;
  const resumeReadToolCheckpoints = resumeDraftVersionMatches
    ? resumeContext?.summary?.readToolCheckpoints
    : undefined;
  const resumeContinuation = resumeContext
    ? selectPlatformAgentRuntimeContinuation(
        (claimedWithAttempt.progress?.plan ?? initialAgentRunJobPlan(nowIso())),
        {
          maxParallelNodes: agentPlanMaxParallelNodes,
          completedNodeIds: resumeContext.summary?.completedNodeIds,
          modelToolCallCheckpoints: resumeContext.summary?.modelToolCallCheckpoints,
          readToolCheckpoints: resumeContext.summary?.readToolCheckpoints
        }
      )
    : undefined;
  const resumeContinuationDispatch = platformAgentRuntimeContinuationDispatch(resumeContinuation, {
    modelToolCallCheckpoints: resumeContext?.summary?.modelToolCallCheckpoints
  });
  const resumeContinuationRunnableDispatches = platformAgentRuntimeContinuationRunnableDispatches(resumeContinuation, {
    modelToolCallCheckpoints: resumeContext?.summary?.modelToolCallCheckpoints
  });
  const resumeContinuationWorkItems = platformAgentJobRuntimeContinuationWorkItems(
    resumeContinuationDispatch,
    resumeContinuationRunnableDispatches
  );
  const resumeModelToolLoopStartTurn = platformAgentRuntimeContinuationStartTurn(resumeContinuation);
  if (resumeContext) {
    const current = await loadClaimedJob();
    const consumedAt = nowIso();
    const baseJob = current ?? claimedWithAttempt;
    const baseProgress = baseJob.progress;
    const progressForConsume: PlatformAgentJobProgress | undefined = baseProgress
      ? {
          ...baseProgress,
          contextCompaction: isUsablePlatformAgentContextCompaction(baseProgress.contextCompaction)
            ? baseProgress.contextCompaction
            : resumeContext
        }
      : undefined;
    await saveJob({
      ...baseJob,
      updatedAt: consumedAt,
      updatedBy: resolvedWorkerId,
      progress: appendAgentRunJobProgressMessage(
        consumeAgentRunJobContext(
          progressForConsume,
          consumedAt,
          claimedWithAttempt.attempts,
          resumeContinuationDispatch,
          resumeContinuationWorkItems
        ),
        agentRunRuntimeContinuationDispatchMessage(resumeContinuationDispatch),
        consumedAt,
        agentRunRuntimeContinuationDispatchMetadata(
          resumeContinuationDispatch,
          resumeContinuationRunnableDispatches
        )
      )
    });
  }
  let durableDynamicSubplanWorkItems = claimedDynamicSubplanWorkItems.length
    ? claimedDynamicSubplanWorkItems
    : platformAgentJobRuntimeDynamicSubplanClaimableWorkItems(
        (await loadClaimedJob())?.progress ?? claimedWithAttempt.progress,
        nowIso()
      );
  const dynamicLeaseWorkItems = durableDynamicSubplanWorkItems.length
    ? durableDynamicSubplanWorkItems
    : resumeContinuationWorkItems.map((item) => ({
        kind: item.kind,
        nodeId: item.nodeId,
        source: "durable_dynamic_subplan" as const
      }));
  if (!claimedDynamicSubplanWorkItems.length && dynamicLeaseWorkItems.length) {
    const current = await loadClaimedJob();
    const baseJob = current ?? claimedWithAttempt;
    const dedicatedPersistence = persistence ? requireAgentDedicatedPersistence(persistence) : undefined;
    const persistedDynamicLease = dedicatedPersistence?.claimAgentJobRuntimeDynamicNodes && baseJob.progress
      ? await dedicatedPersistence.claimAgentJobRuntimeDynamicNodes(namespace, {
          ...platformTenantScope(baseJob),
          jobId: baseJob.jobId,
          workerId: resolvedWorkerId,
          leaseMs,
          projectId: baseJob.projectId,
          resourceId: baseJob.resourceId,
          resourceType: baseJob.resourceType,
          maxWorkItems: agentPlanMaxParallelNodes,
          workItems: dynamicLeaseWorkItems
        })
      : undefined;
    if (persistedDynamicLease) {
      if (durableDynamicSubplanWorkItems.length) {
        durableDynamicSubplanWorkItems = persistedDynamicLease.claimedWorkItems;
      }
    } else if (baseJob.progress) {
      const dynamicLease = claimPlatformAgentRuntimeDynamicSubplanLease(baseJob.progress, {
        workerId: resolvedWorkerId,
        leaseMs,
        now: nowIso,
        maxWorkItems: agentPlanMaxParallelNodes,
        workItems: dynamicLeaseWorkItems
      });
      if (durableDynamicSubplanWorkItems.length) {
        durableDynamicSubplanWorkItems = dynamicLease.claimedWorkItems;
      }
      if (dynamicLease.lease && dynamicLease.claimedWorkItems.length) {
        await saveJob({
          ...baseJob,
          updatedAt: dynamicLease.lease.claimedAt,
          updatedBy: resolvedWorkerId,
          leaseUntil: new Date(Date.parse(dynamicLease.lease.claimedAt) + Math.max(1000, leaseMs)).toISOString(),
          progress: dynamicLease.progress
        });
      }
    }
  }
  return {
    resumeContext,
    resumeValidation,
    resumeSchemaContext,
    resumeLongTurnMemoryToolCalls,
    resumeReadToolCheckpoints,
    resumeContinuation,
    resumeContinuationWorkItems,
    resumeModelToolLoopStartTurn,
    durableDynamicSubplanWorkItems
  };
}
