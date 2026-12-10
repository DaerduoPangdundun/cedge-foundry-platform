import { randomUUID } from "node:crypto";
import type {
  PlatformAgentJobProgress,
  PlatformAgentJobRecord,
  PlatformAgentJobRuntimeDynamicSubplanSchedulerCandidate,
  PlatformAgentJobRuntimeDynamicSubplanSnapshot,
  PlatformAgentJobRuntimeDynamicSubplanWorkItem,
  PlatformAgentRuntimeDynamicNodeQueueItem,
  PlatformAgentRuntimeDynamicNodeQueueLifecycleAuthority,
  PlatformAgentRuntimeDynamicNodeQueueHealth,
  PlatformAgentRuntimeDynamicNodeQueueSummary,
  PlatformAgentRuntimeDynamicNodeTerminalEvidenceItem,
  PlatformAgentRuntimeDynamicNodeTerminalEvidenceSummary,
  PlatformAgentRuntimeDynamicNodeStandaloneExecutionEligibility
} from "#shared/agents";
import {
  PLATFORM_AGENT_PLAN_DEFAULT_MAX_PARALLEL_NODES,
  PLATFORM_AGENT_PLAN_MAX_PARALLEL_NODES,
  withPlatformAgentPlanDagReadiness
} from "../tools/platform_agent_plan_dag.js";

export function platformAgentRuntimeDynamicNodeQueueLifecycleAuthority(): PlatformAgentRuntimeDynamicNodeQueueLifecycleAuthority {
  return platformAgentRuntimeDynamicNodeQueueLifecycleAuthorityForStorage(false);
}

export function platformAgentRuntimeDynamicNodeQueueLifecycleAuthorityForStorage(
  activeRowStorage: boolean,
  terminalEvidenceRowStorage = false
): PlatformAgentRuntimeDynamicNodeQueueLifecycleAuthority {
  if (activeRowStorage) {
    return {
      kind: "active_runtime_dynamic_node_rows",
      itemLifecycleKind: "active_runtime_dynamic_node_row",
      storageAuthority: "platform_agent_runtime_dynamic_nodes",
      queueRows: "active_row_storage",
      terminalRows: terminalEvidenceRowStorage ? "terminal_evidence_row_storage" : "not_available",
      terminalAuthority: "owning_agent_run_job",
      independentLifecycle: false
    };
  }
  return {
    kind: "owning_agent_run_job_projection",
    itemLifecycleKind: "owning_agent_run_job",
    storageAuthority: "platform_agent_jobs_payload",
    queueRows: "rebuildable_projection",
    terminalRows: terminalEvidenceRowStorage ? "terminal_evidence_row_storage" : "not_available",
    terminalAuthority: "owning_agent_run_job",
    independentLifecycle: false
  };
}

export function platformAgentRuntimeDynamicNodeQueueItemWithActiveRowLifecycle(
  item: PlatformAgentRuntimeDynamicNodeQueueItem
): PlatformAgentRuntimeDynamicNodeQueueItem {
  return {
    ...item,
    lifecycle: {
      kind: "active_runtime_dynamic_node_row",
      ownerJobId: item.jobId,
      storage: "platform_agent_runtime_dynamic_nodes",
      terminalAuthority: "owning_agent_run_job"
    }
  };
}

export interface PlatformAgentRuntimeDynamicSubplanLeaseClaimOptions {
  workerId: string;
  leaseMs: number;
  now?: () => string;
  leaseToken?: string;
  maxWorkItems?: number;
  workItems?: PlatformAgentJobRuntimeDynamicSubplanWorkItem[];
}

export interface PlatformAgentRuntimeDynamicSubplanLeaseClaimResult {
  progress: PlatformAgentJobProgress;
  claimedWorkItems: PlatformAgentJobRuntimeDynamicSubplanWorkItem[];
  lease?: {
    workerId: string;
    leaseToken: string;
    leaseUntil: string;
    claimedAt: string;
  };
}

export function platformAgentJobRuntimeDynamicSubplanSnapshot(
  progress: PlatformAgentJobProgress | undefined
): PlatformAgentJobRuntimeDynamicSubplanSnapshot | undefined {
  const plan = progress?.plan;
  if (!plan) return undefined;
  const dynamicNodes = plan.nodes.filter((node) => isDynamicRuntimeNodeId(node.nodeId));
  if (!dynamicNodes.length) return undefined;
  const dynamicNodeIds = dynamicNodes.map((node) => node.nodeId);
  const dynamicNodeIdSet = new Set(dynamicNodeIds);
  const runnableNodeIds = (plan.scheduling?.runnableNodeIds ?? []).filter((nodeId) => dynamicNodeIdSet.has(nodeId));
  const runningNodeIds = (plan.readiness?.runningNodeIds ?? []).filter((nodeId) => dynamicNodeIdSet.has(nodeId));
  const blockedNodeIds = (plan.readiness?.blockedNodeIds ?? []).filter((nodeId) => dynamicNodeIdSet.has(nodeId));
  const latestMergeEvent = [...(progress.events ?? [])].reverse().find((event) =>
    event.metadata?.kind === "runtime_dynamic_subplan"
  );
  const latestMerge = latestMergeEvent
    ? {
        eventId: latestMergeEvent.eventId,
        createdAt: latestMergeEvent.createdAt,
        runtimeSubplanDynamicNodeIds: stringArrayValue(latestMergeEvent.metadata?.runtimeSubplanDynamicNodeIds),
        ...(typeof latestMergeEvent.metadata?.currentNodeId === "string"
          ? { currentNodeId: latestMergeEvent.metadata.currentNodeId }
          : {}),
        runnableDynamicNodeIds: stringArrayValue(latestMergeEvent.metadata?.runnableDynamicNodeIds),
        readyDynamicNodeIds: stringArrayValue(latestMergeEvent.metadata?.readyDynamicNodeIds),
        waitingDynamicNodeIds: stringArrayValue(latestMergeEvent.metadata?.waitingDynamicNodeIds),
        blockedDynamicNodeIds: stringArrayValue(latestMergeEvent.metadata?.blockedDynamicNodeIds),
        runningDynamicNodeIds: stringArrayValue(latestMergeEvent.metadata?.runningDynamicNodeIds)
      }
    : undefined;
  const latestClaimEvent = [...(progress.events ?? [])].reverse().find((event) =>
    event.metadata?.kind === "runtime_dynamic_subplan_claim"
  );
  const latestClaim = latestClaimEvent
    ? {
        eventId: latestClaimEvent.eventId,
        createdAt: latestClaimEvent.createdAt,
        ...(typeof latestClaimEvent.metadata?.workerId === "string" ? { workerId: latestClaimEvent.metadata.workerId } : {}),
        ...(typeof latestClaimEvent.metadata?.leaseToken === "string" ? { leaseToken: latestClaimEvent.metadata.leaseToken } : {}),
        ...(typeof latestClaimEvent.metadata?.leaseUntil === "string" ? { leaseUntil: latestClaimEvent.metadata.leaseUntil } : {}),
        ...(typeof latestClaimEvent.metadata?.claimedAt === "string" ? { claimedAt: latestClaimEvent.metadata.claimedAt } : {}),
        nodeIds: stringArrayValue(latestClaimEvent.metadata?.nodeIds),
        workItems: runtimeDynamicSubplanWorkItems(latestClaimEvent.metadata?.workItems)
      }
    : undefined;
  const schedulerCandidate = platformAgentJobRuntimeDynamicSubplanSchedulerCandidate({
    runnableNodeIds,
    runningNodeIds,
    blockedNodeIds,
    progress
  });
  return {
    dynamicNodeIds,
    modelTurnNodeIds: dynamicNodeIds.filter(isDynamicModelTurnNodeId),
    toolBatchNodeIds: dynamicNodeIds.filter(isDynamicToolBatchNodeId),
    toolCallNodeIds: dynamicNodeIds.filter(isDynamicToolCallNodeId),
    runnableNodeIds,
    readyNodeIds: (plan.readiness?.readyNodeIds ?? []).filter((nodeId) => dynamicNodeIdSet.has(nodeId)),
    waitingNodeIds: (plan.readiness?.waitingNodeIds ?? []).filter((nodeId) => dynamicNodeIdSet.has(nodeId)),
    blockedNodeIds,
    runningNodeIds,
    completedNodeIds: (plan.readiness?.completedNodeIds ?? []).filter((nodeId) => dynamicNodeIdSet.has(nodeId)),
    failedNodeIds: (plan.readiness?.failedNodeIds ?? []).filter((nodeId) => dynamicNodeIdSet.has(nodeId)),
    ...(plan.currentNodeId && dynamicNodeIdSet.has(plan.currentNodeId) ? { currentNodeId: plan.currentNodeId } : {}),
    schedulerCandidate,
    ...(latestMerge ? { latestMerge } : {}),
    ...(latestClaim ? { latestClaim } : {})
  };
}

export function platformAgentJobRuntimeDynamicSubplanSnapshots(
  jobs: Array<{ jobId: string; progress?: PlatformAgentJobProgress }>
): Record<string, PlatformAgentJobRuntimeDynamicSubplanSnapshot> | undefined {
  const snapshots: Record<string, PlatformAgentJobRuntimeDynamicSubplanSnapshot> = {};
  for (const job of jobs) {
    const snapshot = platformAgentJobRuntimeDynamicSubplanSnapshot(job.progress);
    if (snapshot) {
      snapshots[job.jobId] = snapshot;
    }
  }
  return Object.keys(snapshots).length ? snapshots : undefined;
}

export function platformAgentJobHasRuntimeDynamicSubplanClaimAffinity(
  job: Pick<PlatformAgentJobRecord, "jobType" | "progress">
): boolean {
  if (job.jobType !== "agent_run") return false;
  return platformAgentJobRuntimeDynamicSubplanClaimableWorkItems(job.progress).length > 0;
}

export function platformAgentJobRuntimeDynamicSubplanClaimableWorkItems(
  progress: PlatformAgentJobProgress | undefined,
  now?: string
): PlatformAgentJobRuntimeDynamicSubplanWorkItem[] {
  const itemsByNodeId = new Map<string, PlatformAgentJobRuntimeDynamicSubplanWorkItem>();
  for (const item of platformAgentJobRuntimeDynamicSubplanSnapshot(progress)?.schedulerCandidate?.executableWorkItems ?? []) {
    itemsByNodeId.set(item.nodeId, item);
  }
  for (const item of platformAgentJobRuntimeDynamicSubplanExpiredRunningWorkItems(progress, now)) {
    itemsByNodeId.set(item.nodeId, item);
  }
  return [...itemsByNodeId.values()];
}

export function platformAgentJobRuntimeDynamicNodeQueueItems(
  job: Pick<PlatformAgentJobRecord,
    "jobId" | "agentId" | "projectId" | "resourceId" | "resourceType" | "priority" | "queuedAt" | "progress">
): PlatformAgentRuntimeDynamicNodeQueueItem[] {
  const snapshot = platformAgentJobRuntimeDynamicSubplanSnapshot(job.progress);
  const candidate = snapshot?.schedulerCandidate;
  if (!snapshot || !candidate) return [];
  const executableNodeIds = new Set(candidate.executableWorkItems.map((item) => item.nodeId));
  const runningNodeIds = new Set(snapshot.runningNodeIds);
  const planNodesByNodeId = new Map((job.progress?.plan?.nodes ?? []).map((node) => [node.nodeId, node]));
  const workItemsByNodeId = new Map<string, PlatformAgentJobRuntimeDynamicSubplanWorkItem>();
  for (const item of candidate.workItems) {
    workItemsByNodeId.set(item.nodeId, item);
  }
  for (const nodeId of runningNodeIds) {
    const item = platformAgentJobRuntimeDynamicSubplanWorkItem(nodeId);
    if (item) workItemsByNodeId.set(nodeId, item);
  }
  return [...workItemsByNodeId.values()].map((item) => {
    const node = planNodesByNodeId.get(item.nodeId);
    const claimed = runningNodeIds.has(item.nodeId) && Boolean(node?.lease);
    const latestClaimIncludesNode = snapshot.latestClaim?.nodeIds.includes(item.nodeId) ?? false;
    return ({
    queueItemId: platformAgentRuntimeDynamicNodeQueueItemId(job.jobId, item.nodeId),
    lifecycle: {
      kind: "owning_agent_run_job",
      ownerJobId: job.jobId,
      storage: "platform_agent_jobs_payload"
    },
    jobId: job.jobId,
    agentId: job.agentId,
    projectId: job.projectId,
    resourceId: job.resourceId,
    resourceType: job.resourceType,
    priority: job.priority,
    queuedAt: job.queuedAt,
    nodeId: item.nodeId,
    kind: item.kind,
    reason: claimed
      ? "running_dynamic_nodes"
      : candidate.reason,
    executable: executableNodeIds.has(item.nodeId),
    claimed,
    standaloneExecution: platformAgentRuntimeDynamicNodeStandaloneExecutionEligibility({
      kind: item.kind,
      executable: executableNodeIds.has(item.nodeId),
      claimed,
      reason: claimed
        ? "running_dynamic_nodes"
        : candidate.reason
    }),
    workItem: item,
    ...(claimed && node?.lease
      ? {
          claim: {
            eventId: latestClaimIncludesNode && snapshot.latestClaim
              ? snapshot.latestClaim.eventId
              : `runtime-dynamic-lease:${node.lease.leaseToken}`,
            workerId: node.lease.workerId,
            leaseToken: node.lease.leaseToken,
            leaseUntil: node.lease.leaseUntil,
            claimedAt: node.lease.claimedAt
          }
        }
      : {})
    });
  });
}

export function platformAgentRuntimeDynamicNodeQueueItemId(jobId: string, nodeId: string): string {
  return `agent-run-dynamic-node:${jobId}:${nodeId}`;
}

export function sortPlatformAgentRuntimeDynamicNodeQueueItems(
  items: PlatformAgentRuntimeDynamicNodeQueueItem[]
): PlatformAgentRuntimeDynamicNodeQueueItem[] {
  return [...items].sort((left, right) =>
    right.priority - left.priority ||
    left.queuedAt.localeCompare(right.queuedAt) ||
    left.jobId.localeCompare(right.jobId) ||
    left.nodeId.localeCompare(right.nodeId)
  );
}

export function summarizePlatformAgentRuntimeDynamicNodeQueueItems(
  items: PlatformAgentRuntimeDynamicNodeQueueItem[]
): PlatformAgentRuntimeDynamicNodeQueueSummary {
  const queuedAtValues = items.map((item) => item.queuedAt).sort();
  const nowMs = Date.now();
  const runningLeaseUntilValues = items
    .filter((item) => item.claimed && item.claim?.leaseUntil)
    .map((item) => item.claim?.leaseUntil)
    .filter((value): value is string => typeof value === "string")
    .sort();
  const priorities = items.map((item) => item.priority);
  return {
    itemCount: items.length,
    queuedItems: items.filter((item) => !item.claimed).length,
    runningItems: items.filter((item) => item.claimed).length,
    terminalItems: 0,
    completedItems: 0,
    failedItems: 0,
    canceledItems: 0,
    expiredRunningItems: items.filter((item) =>
      item.claimed &&
      typeof item.claim?.leaseUntil === "string" &&
      Date.parse(item.claim.leaseUntil) <= nowMs
    ).length,
    executableItems: items.filter((item) => item.executable).length,
    claimedItems: items.filter((item) => item.claimed).length,
    standaloneEligibleItems: items.filter((item) => item.standaloneExecution.eligible).length,
    modelTurnItems: items.filter((item) => item.kind === "model_turn").length,
    toolBatchItems: items.filter((item) => item.kind === "tool_batch").length,
    toolCallItems: items.filter((item) => item.kind === "tool_call").length,
    payloadMissingItems: items.filter((item) => item.reason === "requires_model_tool_call_payload").length,
    ...(queuedAtValues[0] ? { oldestQueuedAt: queuedAtValues[0] } : {}),
    ...(queuedAtValues.at(-1) ? { newestQueuedAt: queuedAtValues.at(-1) } : {}),
    ...(runningLeaseUntilValues[0] ? { oldestLeaseUntil: runningLeaseUntilValues[0] } : {}),
    ...(runningLeaseUntilValues.at(-1) ? { newestLeaseUntil: runningLeaseUntilValues.at(-1) } : {}),
    ...(priorities.length ? { highestPriority: Math.max(...priorities) } : {}),
    ...(priorities.length ? { lowestPriority: Math.min(...priorities) } : {})
  };
}

export function platformAgentRuntimeDynamicNodeQueueHealth(
  summary: PlatformAgentRuntimeDynamicNodeQueueSummary
): PlatformAgentRuntimeDynamicNodeQueueHealth {
  const reasons: PlatformAgentRuntimeDynamicNodeQueueHealth["reasons"] = [];
  if (summary.runningItems > 0) reasons.push("running_work");
  if (summary.payloadMissingItems > 0) reasons.push("payload_missing_work");
  if (summary.expiredRunningItems > 0) reasons.push("expired_running_leases");
  const status: PlatformAgentRuntimeDynamicNodeQueueHealth["status"] = summary.expiredRunningItems > 0
    ? "critical"
    : summary.payloadMissingItems > 0
      ? "warning"
      : summary.runningItems > 0
        ? "info"
        : "ok";
  return {
    status,
    reasons
  };
}

export function summarizePlatformAgentRuntimeDynamicNodeTerminalEvidence(
  evidence: PlatformAgentRuntimeDynamicNodeTerminalEvidenceItem[]
): PlatformAgentRuntimeDynamicNodeTerminalEvidenceSummary {
  const ownerJobIds = new Set<string>();
  let completedItems = 0;
  let failedItems = 0;
  let canceledItems = 0;
  let modelTurnItems = 0;
  let toolBatchItems = 0;
  let toolCallItems = 0;
  let newestUpdatedAt: string | undefined;
  for (const item of evidence) {
    ownerJobIds.add(item.ownerJobId);
    if (item.status === "completed") completedItems += 1;
    if (item.status === "failed") failedItems += 1;
    if (item.status === "canceled") canceledItems += 1;
    if (item.kind === "model_turn") modelTurnItems += 1;
    if (item.kind === "tool_batch") toolBatchItems += 1;
    if (item.kind === "tool_call") toolCallItems += 1;
    if (!newestUpdatedAt || item.updatedAt > newestUpdatedAt) {
      newestUpdatedAt = item.updatedAt;
    }
  }
  const reasons: PlatformAgentRuntimeDynamicNodeTerminalEvidenceSummary["reasons"] = [];
  if (completedItems > 0) reasons.push("completed_terminal_evidence");
  if (failedItems > 0) reasons.push("failed_terminal_evidence");
  if (canceledItems > 0) reasons.push("canceled_terminal_evidence");
  const status: PlatformAgentRuntimeDynamicNodeTerminalEvidenceSummary["status"] = failedItems > 0
    ? "critical"
    : canceledItems > 0
      ? "warning"
      : completedItems > 0
        ? "info"
        : "none";
  return {
    status,
    reasons,
    terminalEvidenceItems: evidence.length,
    ownerJobs: ownerJobIds.size,
    completedItems,
    failedItems,
    canceledItems,
    modelTurnItems,
    toolBatchItems,
    toolCallItems,
    ...(newestUpdatedAt ? { newestUpdatedAt } : {})
  };
}

export function platformAgentJobsRuntimeDynamicNodeQueueItems(
  jobs: Array<Pick<PlatformAgentJobRecord,
    "jobId" | "agentId" | "projectId" | "resourceId" | "resourceType" | "priority" | "queuedAt" | "progress">>
): PlatformAgentRuntimeDynamicNodeQueueItem[] {
  return sortPlatformAgentRuntimeDynamicNodeQueueItems(
    jobs.flatMap((job) => platformAgentJobRuntimeDynamicNodeQueueItems(job))
  );
}

export function platformAgentRuntimeDynamicNodeStandaloneExecutionEligibility(
  item: Pick<PlatformAgentRuntimeDynamicNodeQueueItem, "kind" | "executable" | "claimed" | "reason">
): PlatformAgentRuntimeDynamicNodeStandaloneExecutionEligibility {
  if (item.claimed) {
    return {
      eligible: false,
      reason: "already_claimed"
    };
  }
  if (!item.executable) {
    if (item.reason === "requires_model_tool_call_payload") {
      return {
        eligible: false,
        reason: "requires_model_tool_call_payload"
      };
    }
    return {
      eligible: false,
      reason: "not_executable"
    };
  }
  if (item.kind === "model_turn") {
    return {
      eligible: false,
      reason: "requires_model_loop_context"
    };
  }
  if (item.kind === "tool_batch") {
    return {
      eligible: true,
      reason: "tool_batch_checkpoint_ready"
    };
  }
  return {
    eligible: true,
    reason: "single_tool_call_checkpoint_ready"
  };
}

export function claimPlatformAgentRuntimeDynamicSubplanLease(
  progress: PlatformAgentJobProgress,
  options: PlatformAgentRuntimeDynamicSubplanLeaseClaimOptions
): PlatformAgentRuntimeDynamicSubplanLeaseClaimResult {
  const claimedAt = options.now?.() ?? new Date().toISOString();
  const executableWorkItems = (options.workItems ?? platformAgentJobRuntimeDynamicSubplanClaimableWorkItems(progress, claimedAt))
    .filter((item) => platformAgentJobRuntimeDynamicSubplanWorkItemIsExecutable(item, progress));
  const requestedWorkItems = options.maxWorkItems && Number.isFinite(options.maxWorkItems)
    ? Math.max(1, Math.floor(options.maxWorkItems))
    : executableWorkItems.length;
  const pendingNodeIds = new Set(progress.plan?.nodes
    .filter((node) => node.status === "pending")
    .map((node) => node.nodeId) ?? []);
  const expiredRunningNodeIds = platformAgentRuntimeDynamicExpiredRunningNodeIds(progress, claimedAt);
  const configuredParallelNodes = progress.plan?.scheduling?.maxParallelNodes;
  const maxParallelNodes = configuredParallelNodes !== undefined && Number.isFinite(configuredParallelNodes)
    ? Math.min(
        PLATFORM_AGENT_PLAN_MAX_PARALLEL_NODES,
        Math.max(0, Math.floor(configuredParallelNodes))
      )
    : PLATFORM_AGENT_PLAN_DEFAULT_MAX_PARALLEL_NODES;
  const activeRunningNodes = progress.plan?.nodes.filter((node) =>
    node.status === "running" && !expiredRunningNodeIds.has(node.nodeId)
  ).length ?? 0;
  const maxWorkItems = Math.min(requestedWorkItems, Math.max(0, maxParallelNodes - activeRunningNodes));
  const claimedWorkItems = executableWorkItems
    .filter((item) => pendingNodeIds.has(item.nodeId) || expiredRunningNodeIds.has(item.nodeId))
    .slice(0, maxWorkItems);
  if (!progress.plan || !claimedWorkItems.length) {
    return {
      progress,
      claimedWorkItems: []
    };
  }
  const leaseMs = Math.max(1000, Math.min(60 * 60 * 1000, Math.trunc(options.leaseMs)));
  const lease = {
    workerId: options.workerId,
    leaseToken: options.leaseToken ?? randomUUID(),
    leaseUntil: new Date(Date.parse(claimedAt) + leaseMs).toISOString(),
    claimedAt
  };
  const claimedNodeIds = new Set(claimedWorkItems.map((item) => item.nodeId));
  const plan = withPlatformAgentPlanDagReadiness({
    ...progress.plan,
    updatedAt: claimedAt,
    currentNodeId: claimedWorkItems[0]?.nodeId ?? progress.plan.currentNodeId,
    nodes: progress.plan.nodes.map((node) =>
      claimedNodeIds.has(node.nodeId) &&
      (node.status === "pending" || (node.status === "running" && expiredRunningNodeIds.has(node.nodeId)))
        ? {
            ...node,
            status: "running" as const,
            startedAt: node.startedAt ?? claimedAt,
            message: "Leased runtime dynamic node for worker execution.",
            lease
          }
        : node
    )
  }, {
    maxParallelNodes: progress.plan.scheduling?.maxParallelNodes
  });
  return {
    progress: {
      ...progress,
      updatedAt: claimedAt,
      message: "Leased runtime dynamic subplan work item(s).",
      events: [
        ...(progress.events ?? []),
        {
          eventId: randomUUID(),
          createdAt: claimedAt,
          stage: progress.stage,
          message: "Leased runtime dynamic subplan work item(s).",
          metadata: {
            kind: "runtime_dynamic_subplan_claim",
            workerId: lease.workerId,
            leaseToken: lease.leaseToken,
            leaseUntil: lease.leaseUntil,
            claimedAt: lease.claimedAt,
            workItems: claimedWorkItems,
            nodeIds: claimedWorkItems.map((item) => item.nodeId)
          }
        }
      ],
      plan
    },
    claimedWorkItems,
    lease
  };
}

function isDynamicModelTurnNodeId(nodeId: string): boolean {
  return nodeId.startsWith("agent-plan:model:turn:");
}

function isDynamicToolBatchNodeId(nodeId: string): boolean {
  return nodeId.startsWith("agent-plan:tools:turn:");
}

function isDynamicToolCallNodeId(nodeId: string): boolean {
  return nodeId.startsWith("agent-plan:tool:");
}

function isDynamicRuntimeNodeId(nodeId: string): boolean {
  return isDynamicModelTurnNodeId(nodeId) || isDynamicToolBatchNodeId(nodeId) || isDynamicToolCallNodeId(nodeId);
}

export function platformAgentRuntimeDynamicSubplanNodeIsDynamic(nodeId: string): boolean {
  return isDynamicRuntimeNodeId(nodeId);
}

function platformAgentRuntimeDynamicExpiredRunningNodeIds(
  progress: PlatformAgentJobProgress | undefined,
  now: string = new Date().toISOString()
): Set<string> {
  const nowMs = Date.parse(now);
  return new Set((progress?.plan?.nodes ?? [])
    .filter((node) =>
      isDynamicRuntimeNodeId(node.nodeId) &&
      node.status === "running" &&
      typeof node.lease?.leaseUntil === "string" &&
      Date.parse(node.lease.leaseUntil) <= nowMs
    )
    .map((node) => node.nodeId));
}

function platformAgentJobRuntimeDynamicSubplanExpiredRunningWorkItems(
  progress: PlatformAgentJobProgress | undefined,
  now?: string
): PlatformAgentJobRuntimeDynamicSubplanWorkItem[] {
  return [...platformAgentRuntimeDynamicExpiredRunningNodeIds(progress, now)]
    .map(platformAgentJobRuntimeDynamicSubplanWorkItem)
    .filter((item): item is PlatformAgentJobRuntimeDynamicSubplanWorkItem => Boolean(item))
    .filter((item) => platformAgentJobRuntimeDynamicSubplanWorkItemIsExecutable(item, progress));
}

function platformAgentJobRuntimeDynamicSubplanSchedulerCandidate(input: {
  runnableNodeIds: string[];
  runningNodeIds: string[];
  blockedNodeIds: string[];
  progress: PlatformAgentJobProgress | undefined;
}): PlatformAgentJobRuntimeDynamicSubplanSchedulerCandidate {
  const workItems = input.runnableNodeIds
    .map(platformAgentJobRuntimeDynamicSubplanWorkItem)
    .filter((item): item is PlatformAgentJobRuntimeDynamicSubplanWorkItem => Boolean(item));
  const executableWorkItems = workItems.filter((item) =>
    platformAgentJobRuntimeDynamicSubplanWorkItemIsExecutable(item, input.progress)
  );
  return {
    executable: executableWorkItems.length > 0,
    reason: executableWorkItems.length
      ? "worker_consumable"
      : workItems.length
      ? "requires_model_tool_call_payload"
      : input.runningNodeIds.length
      ? "running_dynamic_nodes"
      : input.blockedNodeIds.length
      ? "blocked_dynamic_nodes"
      : "no_runnable_dynamic_nodes",
    runnableNodeIds: input.runnableNodeIds,
    workItems,
    executableWorkItems
  };
}

export function platformAgentJobRuntimeDynamicSubplanWorkItem(
  nodeId: string
): PlatformAgentJobRuntimeDynamicSubplanWorkItem | undefined {
  if (isDynamicModelTurnNodeId(nodeId)) {
    return {
      kind: "model_turn",
      nodeId,
      source: "durable_dynamic_subplan"
    };
  }
  if (isDynamicToolBatchNodeId(nodeId)) {
    return {
      kind: "tool_batch",
      nodeId,
      source: "durable_dynamic_subplan"
    };
  }
  if (isDynamicToolCallNodeId(nodeId)) {
    return {
      kind: "tool_call",
      nodeId,
      source: "durable_dynamic_subplan"
    };
  }
  return undefined;
}

function platformAgentJobRuntimeDynamicSubplanWorkItemIsExecutable(
  item: PlatformAgentJobRuntimeDynamicSubplanWorkItem,
  progress: PlatformAgentJobProgress | undefined
): boolean {
  if (item.kind === "model_turn") return true;
  if (item.kind === "tool_batch") {
    const turn = dynamicToolBatchTurn(item.nodeId);
    return turn !== undefined && Boolean(progress?.contextCompaction?.summary?.modelToolCallCheckpoints?.some((checkpoint) =>
      checkpoint.turn === turn && checkpoint.toolCalls.length > 0
    ));
  }
  const callId = dynamicToolCallIdPart(item.nodeId);
  return Boolean(callId && progress?.contextCompaction?.summary?.modelToolCallCheckpoints?.some((checkpoint) =>
    checkpoint.toolCalls.length === 1 &&
    dynamicNodeIdPart(checkpoint.toolCalls[0].id) === callId
  ));
}

function dynamicToolBatchTurn(nodeId: string): number | undefined {
  if (!isDynamicToolBatchNodeId(nodeId)) return undefined;
  const turn = Number.parseInt(nodeId.slice("agent-plan:tools:turn:".length), 10);
  return Number.isFinite(turn) && turn > 0 ? turn : undefined;
}

function dynamicToolCallIdPart(nodeId: string): string | undefined {
  if (!isDynamicToolCallNodeId(nodeId)) return undefined;
  const parts = nodeId.slice("agent-plan:tool:".length).split(":").filter(Boolean);
  return parts.length >= 2 ? parts[parts.length - 1] : undefined;
}

function dynamicNodeIdPart(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9_.:-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
}

function stringArrayValue(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function runtimeDynamicSubplanWorkItems(value: unknown): PlatformAgentJobRuntimeDynamicSubplanWorkItem[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is PlatformAgentJobRuntimeDynamicSubplanWorkItem => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return false;
    const record = item as Record<string, unknown>;
    return (record.kind === "model_turn" || record.kind === "tool_batch" || record.kind === "tool_call") &&
      typeof record.nodeId === "string" &&
      record.source === "durable_dynamic_subplan";
  });
}
