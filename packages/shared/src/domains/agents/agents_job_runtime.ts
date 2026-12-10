import type {
  PlatformAgentContextCompactionReadiness,
  PlatformAgentDraftRecord,
  PlatformAgentProjectBinding,
  PlatformAgentResourceType,
  PlatformAgentResumeRecoveryPolicy,
  PlatformAgentRuntimeBudget
} from "./agents_core.js";
import type { PlatformAgentRunnerHandoffIntegrity } from "./agents_handoff.js";
import type { PlatformSecretActor } from "../../secrets.js";
import type {
  PlatformAgentHarnessRunRecord,
  PlatformAgentJobAttemptHistoryItem,
  PlatformAgentJobProgress,
  PlatformAgentJobProgressEvent,
  PlatformAgentJobStatus,
  PlatformAgentJobTrigger,
  PlatformAgentJobType,
  PlatformAgentRunRecord
} from "./agents_runtime.js";

export interface PlatformAgentPublicationPin {version: number; digest: string}
export interface PlatformAgentJobRecord {
  /** Private, monotonic executor milestone; never accepted from public run JSON. */
  modelExecutionState?: {version:1;phase:"queued"|"entered"|"rejected_before_entry";attempt:number};
  /** Private admission credential ceiling. Server-owned queue data; excluded from public job projections. */
  modelAdmission?: {actorId: string; organizationId: string; spaceId: string; principal: import("../../identity.js").PlatformPrincipal};
  /** Private root ownership of a supervised assignment; never accepted from public run JSON. */
  supervisionOwner?: { scope: import("./agents_supervision.js").AgentGoalScope; goalId: string; assignmentId: string };
  publication?: PlatformAgentPublicationPin;
  /** Private immutable execution snapshot. Never include in public job projections. */
  publishedSnapshot?: PlatformAgentDraftRecord;
  executionSafety?: {state: "not_started" | "running" | "known_not_committed" | "committed" | "unknown"};
  enqueueIdentity?: { keyDigest: string; requestDigest: string };
  organizationId?: string;
  spaceId?: string;
  jobId: string;
  agentId: string;
  jobType: PlatformAgentJobType;
  status: PlatformAgentJobStatus;
  projectId: string;
  resourceId: string;
  resourceType: PlatformAgentResourceType;
  projectBinding: PlatformAgentProjectBinding;
  suiteId?: string;
  harnessRunId?: string;
  trigger?: PlatformAgentJobTrigger;
  createdAt: string;
  updatedAt: string;
  queuedAt: string;
  startedAt?: string;
  completedAt?: string;
  canceledAt?: string;
  cancellationCompletedAt?: string;
  createdBy: string;
  updatedBy: string;
  priority: number;
  attempts: number;
  maxAttempts: number;
  workerId?: string;
  leaseToken?: string;
  leaseUntil?: string;
  request: {
    actor: string;
    conversationId?: string;
    sessionId?: string;
    disabledRuntimeToolNames?: string[];
    supervisionRole?: "planner" | "worker" | "reviewer";
    input?: string;
    credentialActor?: PlatformSecretActor;
    variables?: Record<string, unknown>;
    dryRun?: boolean;
    runtimeBudget?: PlatformAgentRuntimeBudget;
    maxAnswerWords?: number;
    requiredToolResults?: string[];
  };
  result?: {
    harnessRunId?: string;
    runId?: string;
  };
  progress?: PlatformAgentJobProgress;
  attemptHistory?: PlatformAgentJobAttemptHistoryItem[];
  error?: string;
  cancelReason?: string;
}

export interface PlatformAgentJobResponse {
  ok: true;
  kind: "agent_job";
  generatedAt: string;
  job: PlatformAgentJobRecord;
  contextCompactionReadiness?: PlatformAgentContextCompactionReadiness;
  runnerHandoffIntegrity?: PlatformAgentRunnerHandoffIntegrity;
  resumeRecovery?: PlatformAgentResumeRecoveryPolicy;
  runtimeContinuation?: PlatformAgentJobRuntimeContinuationSnapshot;
  runtimeContinuationExecution?: PlatformAgentJobRuntimeContinuationExecution;
  runtimeDynamicSubplan?: PlatformAgentJobRuntimeDynamicSubplanSnapshot;
  runtimeDynamicNodeQueueItems?: PlatformAgentRuntimeDynamicNodeQueueItem[];
}

export interface PlatformAgentJobListCursor {
  updatedAt: string;
  jobId: string;
}

export interface PlatformAgentJobProgressResponse {
  ok: true;
  kind: "agent_job_progress";
  generatedAt: string;
  jobId: string;
  agentId: string;
  status: PlatformAgentJobStatus;
  progress?: PlatformAgentJobProgress;
  events?: PlatformAgentJobProgressEvent[];
  cursor?: PlatformAgentJobProgressCursor;
  snapshotRequired?: boolean;
  contextCompactionReadiness?: PlatformAgentContextCompactionReadiness;
  runnerHandoffIntegrity?: PlatformAgentRunnerHandoffIntegrity;
  resumeRecovery?: PlatformAgentResumeRecoveryPolicy;
  runtimeContinuation?: PlatformAgentJobRuntimeContinuationSnapshot;
  runtimeContinuationExecution?: PlatformAgentJobRuntimeContinuationExecution;
  runtimeDynamicSubplan?: PlatformAgentJobRuntimeDynamicSubplanSnapshot;
  runtimeDynamicNodeQueueItems?: PlatformAgentRuntimeDynamicNodeQueueItem[];
}

export interface PlatformAgentJobsDiagnostics {
  status: "idle" | "active" | "warning" | "critical";
  reasons: string[];
  totalJobs: number;
  queuedJobs: number;
  runningJobs: number;
  terminalJobs: number;
  compactionPackets: number;
  usableCompactionPackets: number;
  referenceOnlyCompactionPackets: number;
  nonRenderableCompactionPackets: number;
  runtimeContinuationJobs: number;
  consumedRuntimeContinuationJobs: number;
  dynamicSubplanJobs: number;
  dynamicQueueItems: number;
  executableDynamicQueueItems: number;
  claimedDynamicQueueItems: number;
  payloadMissingDynamicQueueItems: number;
}

export interface PlatformAgentJobRuntimeDynamicSubplanSnapshot {
  dynamicNodeIds: string[];
  modelTurnNodeIds: string[];
  toolBatchNodeIds: string[];
  toolCallNodeIds: string[];
  runnableNodeIds: string[];
  readyNodeIds: string[];
  waitingNodeIds: string[];
  blockedNodeIds: string[];
  runningNodeIds: string[];
  completedNodeIds: string[];
  failedNodeIds: string[];
  currentNodeId?: string;
  schedulerCandidate?: PlatformAgentJobRuntimeDynamicSubplanSchedulerCandidate;
  latestMerge?: {
    eventId: string;
    createdAt: string;
    runtimeSubplanDynamicNodeIds: string[];
    currentNodeId?: string;
    runnableDynamicNodeIds: string[];
    readyDynamicNodeIds: string[];
    waitingDynamicNodeIds: string[];
    blockedDynamicNodeIds: string[];
    runningDynamicNodeIds: string[];
  };
  latestClaim?: {
    eventId: string;
    createdAt: string;
    workerId?: string;
    leaseToken?: string;
    leaseUntil?: string;
    claimedAt?: string;
    nodeIds: string[];
    workItems: PlatformAgentJobRuntimeDynamicSubplanWorkItem[];
  };
}

export interface PlatformAgentJobRuntimeDynamicSubplanSchedulerCandidate {
  executable: boolean;
  reason:
    | "worker_consumable"
    | "requires_model_tool_call_payload"
    | "running_dynamic_nodes"
    | "blocked_dynamic_nodes"
    | "no_runnable_dynamic_nodes";
  runnableNodeIds: string[];
  workItems: PlatformAgentJobRuntimeDynamicSubplanWorkItem[];
  executableWorkItems: PlatformAgentJobRuntimeDynamicSubplanWorkItem[];
}

export type PlatformAgentJobRuntimeDynamicSubplanWorkItem =
  | {
      kind: "model_turn";
      nodeId: string;
      source: "durable_dynamic_subplan";
    }
  | {
      kind: "tool_batch";
      nodeId: string;
      source: "durable_dynamic_subplan";
    }
  | {
      kind: "tool_call";
      nodeId: string;
      source: "durable_dynamic_subplan";
    };

export interface PlatformAgentRuntimeDynamicNodeQueueItem {
  queueItemId: string;
  lifecycle: PlatformAgentRuntimeDynamicNodeQueueItemLifecycle;
  jobId: string;
  agentId: string;
  projectId: string;
  resourceId: string;
  resourceType: PlatformAgentResourceType;
  priority: number;
  queuedAt: string;
  nodeId: string;
  kind: PlatformAgentJobRuntimeDynamicSubplanWorkItem["kind"];
  reason: PlatformAgentJobRuntimeDynamicSubplanSchedulerCandidate["reason"];
  executable: boolean;
  claimed: boolean;
  standaloneExecution: PlatformAgentRuntimeDynamicNodeStandaloneExecutionEligibility;
  workItem: PlatformAgentJobRuntimeDynamicSubplanWorkItem;
  claim?: {
    eventId: string;
    workerId?: string;
    leaseToken?: string;
    leaseUntil?: string;
    claimedAt?: string;
  };
}

export interface PlatformAgentRuntimeDynamicNodeTerminalEvidenceItem {
  queueItemId: string;
  ownerJobId: string;
  agentId: string;
  projectId: string;
  resourceId: string;
  resourceType: PlatformAgentResourceType;
  nodeId: string;
  kind: PlatformAgentJobRuntimeDynamicSubplanWorkItem["kind"];
  status: "completed" | "failed" | "canceled";
  reason: PlatformAgentJobRuntimeDynamicSubplanSchedulerCandidate["reason"];
  priority: number;
  queuedAt: string;
  updatedAt: string;
  storage: "platform_agent_runtime_dynamic_nodes";
  terminalAuthority: "owning_agent_run_job";
}

export type PlatformAgentRuntimeDynamicNodeQueueItemLifecycle =
  | {
      kind: "owning_agent_run_job";
      ownerJobId: string;
      storage: "platform_agent_jobs_payload";
    }
  | {
      kind: "active_runtime_dynamic_node_row";
      ownerJobId: string;
      storage: "platform_agent_runtime_dynamic_nodes";
      terminalAuthority: "owning_agent_run_job";
    };

export interface PlatformAgentRuntimeDynamicNodeQueueLifecycleAuthority {
  kind: "owning_agent_run_job_projection" | "active_runtime_dynamic_node_rows";
  itemLifecycleKind: PlatformAgentRuntimeDynamicNodeQueueItem["lifecycle"]["kind"];
  storageAuthority: "platform_agent_jobs_payload" | "platform_agent_runtime_dynamic_nodes";
  queueRows: "rebuildable_projection" | "active_row_storage";
  terminalRows: "not_available" | "terminal_evidence_row_storage";
  terminalAuthority: "owning_agent_run_job";
  independentLifecycle: false;
}

export interface PlatformAgentRuntimeDynamicNodeStandaloneExecutionEligibility {
  eligible: boolean;
  reason:
    | "tool_batch_checkpoint_ready"
    | "single_tool_call_checkpoint_ready"
    | "requires_model_loop_context"
    | "requires_model_tool_call_payload"
    | "already_claimed"
    | "not_executable";
}

export type PlatformAgentJobRuntimeContinuationDispatch =
  | {
      kind: "model_turn";
      nodeId: string;
      turn: number;
    }
  | {
      kind: "tool_batch";
      nodeId: string;
      turn: number;
      status: "ready";
      toolCallCount: number;
    }
  | {
      kind: "tool_batch";
      nodeId: string;
      turn: number;
      status: "requires_model_tool_call_payload";
    }
  | {
      kind: "tool_call";
      nodeId: string;
      turn: number;
      toolCallId: string;
      status: "ready";
    }
  | {
      kind: "tool_call";
      nodeId: string;
      status: "requires_model_tool_call_payload";
    }
  | {
      kind: "none";
      status: "not_runnable" | "missing_resume_node" | "unsupported_resume_node";
    };

export interface PlatformAgentJobRuntimeContinuationSnapshot {
  resumeNodeId?: string;
  resumeNodeStatus?: "runnable" | "running" | "waiting" | "blocked" | "completed" | "failed" | "canceled" | "missing" | "not_dynamic";
  runnableNodeIds: string[];
  runningNodeIds: string[];
  waitingNodeIds: string[];
  blockedNodeIds: string[];
  dispatch: PlatformAgentJobRuntimeContinuationDispatch;
  runnableDispatches: PlatformAgentJobRuntimeContinuationDispatch[];
  schedulerCandidate?: PlatformAgentJobRuntimeContinuationSchedulerCandidate;
}

export interface PlatformAgentJobRuntimeContinuationSchedulerCandidate {
  executable: boolean;
  reason:
    | "dispatch_executable"
    | "runnable_dispatch_executable"
    | "tool_batch_missing_payload"
    | "tool_call_missing_payload"
    | "not_runnable"
    | "missing_resume_node"
    | "unsupported_resume_node"
    | "reference_only_store";
  dispatch?: PlatformAgentJobRuntimeContinuationDispatch;
  executableDispatches: PlatformAgentJobRuntimeContinuationDispatch[];
  workItems: PlatformAgentJobRuntimeContinuationWorkItem[];
}

export type PlatformAgentJobRuntimeContinuationWorkItem =
  | {
      kind: "model_turn";
      nodeId: string;
      turn: number;
      source: "dispatch" | "runnable_dispatch";
    }
  | {
      kind: "tool_batch";
      nodeId: string;
      turn: number;
      toolCallCount: number;
      source: "dispatch" | "runnable_dispatch";
    }
  | {
      kind: "tool_call";
      nodeId: string;
      turn: number;
      toolCallId: string;
      source: "dispatch" | "runnable_dispatch";
    };

export type PlatformAgentRuntimeContinuationExecutionDispatchKind =
  | "model_turn"
  | "tool_batch"
  | "tool_call"
  | "none"
  | "unknown";

export interface PlatformAgentJobRuntimeContinuationExecution {
  consumed: boolean;
  dispatchKind?: PlatformAgentRuntimeContinuationExecutionDispatchKind;
}

export function platformAgentJobRuntimeContinuationDispatchIsExecutable(
  dispatch: PlatformAgentJobRuntimeContinuationDispatch | undefined
): boolean {
  return dispatch?.kind === "model_turn" ||
    (dispatch?.kind === "tool_batch" && dispatch.status === "ready") ||
    (dispatch?.kind === "tool_call" && dispatch.status === "ready");
}

export function platformAgentJobRuntimeContinuationWorkItemFromDispatch(
  dispatch: PlatformAgentJobRuntimeContinuationDispatch | undefined,
  source: PlatformAgentJobRuntimeContinuationWorkItem["source"]
): PlatformAgentJobRuntimeContinuationWorkItem | undefined {
  if (dispatch?.kind === "model_turn") {
    return {
      kind: "model_turn",
      nodeId: dispatch.nodeId,
      turn: dispatch.turn,
      source
    };
  }
  if (dispatch?.kind === "tool_batch" && dispatch.status === "ready") {
    return {
      kind: "tool_batch",
      nodeId: dispatch.nodeId,
      turn: dispatch.turn,
      toolCallCount: dispatch.toolCallCount,
      source
    };
  }
  if (dispatch?.kind === "tool_call" && dispatch.status === "ready") {
    return {
      kind: "tool_call",
      nodeId: dispatch.nodeId,
      turn: dispatch.turn,
      toolCallId: dispatch.toolCallId,
      source
    };
  }
  return undefined;
}

export function platformAgentJobRuntimeContinuationWorkItems(
  dispatch: PlatformAgentJobRuntimeContinuationDispatch,
  runnableDispatches: PlatformAgentJobRuntimeContinuationDispatch[]
): PlatformAgentJobRuntimeContinuationWorkItem[] {
  const items = [
    platformAgentJobRuntimeContinuationWorkItemFromDispatch(dispatch, "dispatch"),
    ...runnableDispatches.map((candidate) =>
      platformAgentJobRuntimeContinuationWorkItemFromDispatch(candidate, "runnable_dispatch")
    )
  ].filter((item): item is PlatformAgentJobRuntimeContinuationWorkItem => Boolean(item));
  return uniquePlatformAgentRuntimeContinuationWorkItems(items);
}

export function platformAgentJobRuntimeContinuationSchedulerCandidate(options: {
  dispatch: PlatformAgentJobRuntimeContinuationDispatch;
  runnableDispatches: PlatformAgentJobRuntimeContinuationDispatch[];
  referenceOnlyStore?: boolean;
}): PlatformAgentJobRuntimeContinuationSchedulerCandidate | undefined {
  const { dispatch, runnableDispatches } = options;
  const executableDispatches = uniquePlatformAgentRuntimeContinuationDispatches([
    dispatch,
    ...runnableDispatches
  ].filter(platformAgentJobRuntimeContinuationDispatchIsExecutable));
  const workItems = platformAgentJobRuntimeContinuationWorkItems(dispatch, runnableDispatches);
  if (options.referenceOnlyStore) {
    return {
      executable: false,
      reason: "reference_only_store",
      dispatch,
      executableDispatches: [],
      workItems: []
    };
  }
  if (platformAgentJobRuntimeContinuationDispatchIsExecutable(dispatch)) {
    return {
      executable: true,
      reason: "dispatch_executable",
      dispatch,
      executableDispatches,
      workItems
    };
  }
  if (executableDispatches.length) {
    return {
      executable: true,
      reason: "runnable_dispatch_executable",
      dispatch,
      executableDispatches,
      workItems
    };
  }
  if (dispatch.kind === "tool_batch" && dispatch.status === "requires_model_tool_call_payload") {
    return {
      executable: false,
      reason: "tool_batch_missing_payload",
      dispatch,
      executableDispatches,
      workItems
    };
  }
  if (dispatch.kind === "tool_call" && dispatch.status === "requires_model_tool_call_payload") {
    return {
      executable: false,
      reason: "tool_call_missing_payload",
      dispatch,
      executableDispatches,
      workItems
    };
  }
  if (dispatch.kind === "none") {
    return {
      executable: false,
      reason: dispatch.status,
      dispatch,
      executableDispatches,
      workItems
    };
  }
  return undefined;
}

export function platformAgentJobRuntimeContinuationExecution(
  job: { progress?: PlatformAgentJobProgress } | null | undefined
): PlatformAgentJobRuntimeContinuationExecution {
  const progress = job?.progress;
  if (!progress) {
    return { consumed: false };
  }
  const dispatchKind = platformAgentJobRuntimeContinuationConsumedDispatchKind(progress) ??
    platformAgentJobRuntimeContinuationDispatchKind(progress);
  return {
    consumed: progress.contextCompaction?.status === "consumed" || dispatchKind !== undefined,
    ...(dispatchKind ? { dispatchKind } : {})
  };
}

export function isPlatformAgentRuntimeContinuationWorkItem(
  value: unknown
): value is PlatformAgentJobRuntimeContinuationWorkItem {
  const item = platformAgentRuntimeRecordValue(value);
  if (!item) return false;
  if (item.kind === "model_turn") {
    return typeof item.nodeId === "string" &&
      typeof item.turn === "number" &&
      (item.source === "dispatch" || item.source === "runnable_dispatch");
  }
  if (item.kind === "tool_batch") {
    return typeof item.nodeId === "string" &&
      typeof item.turn === "number" &&
      typeof item.toolCallCount === "number" &&
      (item.source === "dispatch" || item.source === "runnable_dispatch");
  }
  if (item.kind === "tool_call") {
    return typeof item.nodeId === "string" &&
      typeof item.turn === "number" &&
      typeof item.toolCallId === "string" &&
      (item.source === "dispatch" || item.source === "runnable_dispatch");
  }
  return false;
}

function platformAgentRuntimeRecordValue(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function uniquePlatformAgentRuntimeContinuationWorkItems(
  items: PlatformAgentJobRuntimeContinuationWorkItem[]
): PlatformAgentJobRuntimeContinuationWorkItem[] {
  const seen = new Set<string>();
  const unique: PlatformAgentJobRuntimeContinuationWorkItem[] = [];
  for (const item of items) {
    const key = `${item.kind}:${item.nodeId}:${item.turn}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(item);
  }
  return unique;
}

function uniquePlatformAgentRuntimeContinuationDispatches(
  dispatches: PlatformAgentJobRuntimeContinuationDispatch[]
): PlatformAgentJobRuntimeContinuationDispatch[] {
  const seen = new Set<string>();
  const unique: PlatformAgentJobRuntimeContinuationDispatch[] = [];
  for (const dispatch of dispatches) {
    const key = JSON.stringify(dispatch);
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(dispatch);
  }
  return unique;
}

function platformAgentJobRuntimeContinuationConsumedDispatchKind(
  progress: PlatformAgentJobProgress
): PlatformAgentRuntimeContinuationExecutionDispatchKind | undefined {
  const kind = progress.contextCompaction?.consumedDispatch?.kind;
  if (kind === "model_turn" || kind === "tool_batch" || kind === "tool_call" || kind === "none") return kind;
  return undefined;
}

function platformAgentJobRuntimeContinuationDispatchKind(
  progress: PlatformAgentJobProgress
): PlatformAgentRuntimeContinuationExecutionDispatchKind | undefined {
  const event = [...(progress.events ?? [])].reverse().find((candidate) =>
    candidate.message.startsWith("Selected dynamic runtime continuation dispatch:")
  );
  const kind = event?.metadata?.kind;
  if (kind === "model_turn" || kind === "tool_batch" || kind === "tool_call" || kind === "none") return kind;
  return event ? "unknown" : undefined;
}

export interface PlatformAgentJobProgressCursor {
  firstEventId?: string;
  lastEventId?: string;
  eventCount: number;
  eventHistoryLimit: number;
  eventHistoryCapped: boolean;
  afterEventId?: string;
  afterEventIdFound?: boolean;
  replayGap?: boolean;
}

export interface PlatformAgentJobExecutionResponse {
  ok: true;
  kind: "agent_job_execution";
  generatedAt: string;
  workerId: string;
  status: "idle" | "completed" | "failed" | "requeued" | "canceled";
  job: PlatformAgentJobRecord | null;
  agentRun?: PlatformAgentRunRecord;
  harnessRun?: PlatformAgentHarnessRunRecord;
}

export interface PlatformAgentJobsResponse {
  ok: true;
  kind: "agent_jobs";
  generatedAt: string;
  agentId: string;
  total: number;
  jobs: PlatformAgentJobRecord[];
  page?: {
    limit: number;
    nextCursor: PlatformAgentJobListCursor | null;
  };
  diagnostics?: PlatformAgentJobsDiagnostics;
  contextCompactionReadiness?: Record<string, PlatformAgentContextCompactionReadiness>;
  runnerHandoffIntegrity?: Record<string, PlatformAgentRunnerHandoffIntegrity>;
  runtimeContinuations?: Record<string, PlatformAgentJobRuntimeContinuationSnapshot>;
  runtimeContinuationExecutions?: Record<string, PlatformAgentJobRuntimeContinuationExecution>;
  runtimeDynamicSubplans?: Record<string, PlatformAgentJobRuntimeDynamicSubplanSnapshot>;
  runtimeDynamicNodeQueueItems?: PlatformAgentRuntimeDynamicNodeQueueItem[];
}

export interface PlatformAgentRuntimeDynamicNodeQueueResponse {
  ok: true;
  kind: "agent_runtime_dynamic_node_queue";
  generatedAt: string;
  total: number;
  projectId?: string;
  resourceId?: string;
  resourceType?: PlatformAgentResourceType;
  summary: PlatformAgentRuntimeDynamicNodeQueueSummary;
  backlogSummary?: PlatformAgentRuntimeDynamicNodeQueueSummary;
  health: PlatformAgentRuntimeDynamicNodeQueueHealth;
  lifecycleAuthority: PlatformAgentRuntimeDynamicNodeQueueLifecycleAuthority;
  items: PlatformAgentRuntimeDynamicNodeQueueItem[];
  terminalEvidenceSummary?: PlatformAgentRuntimeDynamicNodeTerminalEvidenceSummary;
  terminalEvidence?: PlatformAgentRuntimeDynamicNodeTerminalEvidenceItem[];
}

export interface PlatformAgentRuntimeDynamicNodeArtifactBodyResponse {
  ok: true;
  kind: "agent_runtime_dynamic_node_artifact_body";
  generatedAt: string;
  queueItemId: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: PlatformAgentResourceType;
  source: "terminal_evidence" | "active_queue_item" | "artifact_ref" | "artifact_store";
  bodyKind: "inline_body" | "artifact_ref" | "resolved_artifact";
  artifactBody?: unknown;
  artifactRef?: PlatformAgentRuntimeDynamicNodeArtifactRef;
}

export interface PlatformAgentRuntimeDynamicNodeArtifactRef {
  artifactUri: string;
  queueItemId: string;
  projectId?: string;
  resourceId?: string;
  resourceType?: PlatformAgentResourceType;
}

export interface PlatformAgentRuntimeDynamicNodeTerminalEvidenceSummary {
  status: "none" | "info" | "warning" | "critical";
  reasons: Array<"completed_terminal_evidence" | "failed_terminal_evidence" | "canceled_terminal_evidence">;
  terminalEvidenceItems: number;
  ownerJobs: number;
  completedItems: number;
  failedItems: number;
  canceledItems: number;
  modelTurnItems: number;
  toolBatchItems: number;
  toolCallItems: number;
  newestUpdatedAt?: string;
}

export type PlatformAgentRuntimeDynamicNodeQueueHealthStatus = "ok" | "info" | "warning" | "critical";

export type PlatformAgentRuntimeDynamicNodeQueueHealthReason =
  | "running_work"
  | "payload_missing_work"
  | "expired_running_leases";

export interface PlatformAgentRuntimeDynamicNodeQueueHealth {
  status: PlatformAgentRuntimeDynamicNodeQueueHealthStatus;
  reasons: PlatformAgentRuntimeDynamicNodeQueueHealthReason[];
}

export interface PlatformAgentRuntimeDynamicNodeQueueSummary {
  itemCount: number;
  queuedItems: number;
  runningItems: number;
  terminalItems: number;
  completedItems: number;
  failedItems: number;
  canceledItems: number;
  expiredRunningItems: number;
  executableItems: number;
  claimedItems: number;
  standaloneEligibleItems: number;
  modelTurnItems: number;
  toolBatchItems: number;
  toolCallItems: number;
  payloadMissingItems: number;
  oldestQueuedAt?: string;
  newestQueuedAt?: string;
  oldestLeaseUntil?: string;
  newestLeaseUntil?: string;
  highestPriority?: number;
  lowestPriority?: number;
}
