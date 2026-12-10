import type {
  PlatformAgentJobProgress,
  PlatformAgentJobRecord,
  PlatformAgentJobRuntimeContinuationSnapshot
} from "#shared/agents";
import { platformAgentJobRuntimeContinuationSchedulerCandidate } from "#shared/agents";
import { isUsablePlatformAgentContextCompaction } from "../context/platform_agent_context_compaction.js";
import {
  isPlatformAgentDynamicRuntimeNodeId,
  platformAgentRuntimeContinuationDispatch,
  platformAgentRuntimeContinuationRunnableDispatches,
  selectPlatformAgentRuntimeContinuation
} from "../tools/platform_agent_plan_dag.js";

export { platformAgentJobRuntimeContinuationExecution } from "#shared/agents";

export function platformAgentJobRuntimeContinuationSnapshot(
  progress: PlatformAgentJobProgress | undefined
): PlatformAgentJobRuntimeContinuationSnapshot | undefined {
  if (!progress?.plan?.resumeHint) return undefined;
  const selection = selectPlatformAgentRuntimeContinuation(progress.plan, {
    maxParallelNodes: progress.plan.scheduling?.maxParallelNodes,
    completedNodeIds: progress.contextCompaction?.summary?.completedNodeIds,
    modelToolCallCheckpoints: progress.contextCompaction?.summary?.modelToolCallCheckpoints,
    readToolCheckpoints: progress.contextCompaction?.summary?.readToolCheckpoints
  });
  const dispatch = platformAgentRuntimeContinuationDispatch(selection, {
    modelToolCallCheckpoints: progress.contextCompaction?.summary?.modelToolCallCheckpoints
  });
  const runnableDispatches = platformAgentRuntimeContinuationRunnableDispatches(selection, {
    modelToolCallCheckpoints: progress.contextCompaction?.summary?.modelToolCallCheckpoints
  });
  const schedulerCandidate = platformAgentJobRuntimeContinuationSchedulerCandidate(
    {
      dispatch,
      runnableDispatches,
      referenceOnlyStore: Boolean(
        progress.contextCompaction?.storeRef &&
        !isUsablePlatformAgentContextCompaction(progress.contextCompaction)
      )
    }
  );
  return {
    ...(selection.resumeNodeId ? { resumeNodeId: selection.resumeNodeId } : {}),
    ...(selection.resumeNodeStatus ? { resumeNodeStatus: selection.resumeNodeStatus } : {}),
    runnableNodeIds: selection.runnableNodeIds,
    runningNodeIds: selection.runningNodeIds,
    waitingNodeIds: selection.waitingNodeIds,
    blockedNodeIds: selection.blockedNodeIds,
    dispatch,
    runnableDispatches,
    ...(schedulerCandidate ? { schedulerCandidate } : {})
  };
}

export function platformAgentJobHasRuntimeContinuationClaimAffinity(
  job: { jobType: PlatformAgentJobRecord["jobType"]; progress?: PlatformAgentJobProgress }
): boolean {
  const progress = job.progress;
  const resumeHint = progress?.plan?.resumeHint;
  if (job.jobType !== "agent_run" || !resumeHint?.retryable || !resumeHint.nodeId) return false;
  if (!isPlatformAgentDynamicRuntimeNodeId(resumeHint.nodeId)) return false;
  if (progress?.contextCompaction?.status !== "compacted") return false;

  const snapshot = platformAgentJobRuntimeContinuationSnapshot(progress);
  if (snapshot?.schedulerCandidate?.executable) return true;

  return Boolean(
    progress.contextCompaction.storeRef &&
    !isUsablePlatformAgentContextCompaction(progress.contextCompaction)
  );
}
