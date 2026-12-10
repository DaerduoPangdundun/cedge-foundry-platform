import type {
  PlatformAgentJobContextCompaction,
  PlatformAgentJobPlan,
  PlatformAgentJobPlanNodeKind,
  PlatformAgentJobPlanNode,
  PlatformAgentJobPlanReadiness,
  PlatformAgentJobPlanScheduling,
  PlatformAgentJobProgressStepStatus
} from "#shared/agents";

export interface PlatformAgentPlanDagRunnableOptions {
  maxParallelNodes?: number;
}

export const PLATFORM_AGENT_PLAN_DEFAULT_MAX_PARALLEL_NODES = 1;
export const PLATFORM_AGENT_PLAN_MAX_PARALLEL_NODES = 16;

export interface PlatformAgentPlanDagRunnableBatch {
  runnableNodeIds: string[];
  deferredReadyNodeIds: string[];
  runningNodeIds: string[];
  availableSlots: number;
  concurrencySaturated: boolean;
  maxParallelNodes?: number;
  readiness: PlatformAgentJobPlanReadiness;
}

export interface PlatformAgentPlanDagExecutionHandlerResult {
  status?: Extract<PlatformAgentJobProgressStepStatus, "completed" | "failed" | "canceled">;
  message?: string;
  patch?: Partial<Pick<PlatformAgentJobPlanNode, "kind" | "label" | "stepId">>;
}

export type PlatformAgentPlanDagExecutionHandler = (
  node: PlatformAgentJobPlanNode,
  plan: PlatformAgentJobPlan
) => PlatformAgentPlanDagExecutionHandlerResult | Promise<PlatformAgentPlanDagExecutionHandlerResult | void> | void;

export interface PlatformAgentPlanDagExecutionOptions extends PlatformAgentPlanDagRunnableOptions {
  now?: () => string;
  stopOnFailure?: boolean;
  maxWaves?: number;
  prepareRunnablePlan?: (
    plan: PlatformAgentJobPlan,
    runnableNodeIds: string[],
    startedAt: string
  ) => PlatformAgentJobPlan;
  onPlanUpdate?: (plan: PlatformAgentJobPlan) => Promise<void> | void;
}

export interface PlatformAgentPlanDagExecutionSummary {
  plan: PlatformAgentJobPlan;
  executedNodeIds: string[];
  failedNodeIds: string[];
  canceledNodeIds: string[];
  waves: Array<{
    nodeIds: string[];
    runnableNodeIds: string[];
    deferredReadyNodeIds: string[];
    runningNodeIds: string[];
    availableSlots: number;
    concurrencySaturated: boolean;
    maxParallelNodes?: number;
    completedNodeIds: string[];
    failedNodeIds: string[];
    canceledNodeIds: string[];
    startedAt: string;
    completedAt: string;
  }>;
}

export interface PlatformAgentRuntimeSubplanMergeOptions extends PlatformAgentPlanDagRunnableOptions {
  updatedAt?: string;
  runtimeStepId?: string;
}

export interface PlatformAgentRuntimeContinuationSelection {
  plan: PlatformAgentJobPlan;
  resumeNodeId?: string;
  resumeNodeStatus?: "runnable" | "running" | "waiting" | "blocked" | "completed" | "failed" | "canceled" | "missing" | "not_dynamic";
  runnableNodeIds: string[];
  runningNodeIds: string[];
  waitingNodeIds: string[];
  blockedNodeIds: string[];
}

export type PlatformAgentRuntimeContinuationDispatch =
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

type PlatformAgentModelToolCallCheckpoint = NonNullable<NonNullable<PlatformAgentJobContextCompaction["summary"]>["modelToolCallCheckpoints"]>[number];
type PlatformAgentReadToolCheckpoint = NonNullable<NonNullable<PlatformAgentJobContextCompaction["summary"]>["readToolCheckpoints"]>[number];

export interface PlatformAgentRuntimeContinuationDispatchOptions {
  modelToolCallCheckpoints?: PlatformAgentModelToolCallCheckpoint[];
}

export interface PlatformAgentRuntimeContinuationOptions extends PlatformAgentPlanDagRunnableOptions {
  completedNodeIds?: string[];
  modelToolCallCheckpoints?: PlatformAgentModelToolCallCheckpoint[];
  readToolCheckpoints?: PlatformAgentReadToolCheckpoint[];
}

export function createPlatformAgentModelToolLoopTurnSubplan(
  turn: number,
  updatedAt: string
): PlatformAgentJobPlan {
  const normalizedTurn = Math.max(1, Math.floor(turn));
  const modelNodeId = `agent-plan:model:turn:${normalizedTurn}`;
  const toolNodeId = `agent-plan:tools:turn:${normalizedTurn}`;
  return {
    planId: `agent-run-model-turn:${normalizedTurn}:v1`,
    version: 1,
    updatedAt,
    nodes: [{
      nodeId: modelNodeId,
      kind: "model_turn",
      status: "pending",
      label: `Model turn ${normalizedTurn}`
    }, {
      nodeId: toolNodeId,
      kind: "tool_execution",
      status: "pending",
      label: `Tool batch ${normalizedTurn}`
    }],
    edges: [{
      fromNodeId: modelNodeId,
      toNodeId: toolNodeId
    }]
  };
}

export function isPlatformAgentDynamicModelTurnNodeId(nodeId: string): boolean {
  return nodeId.startsWith("agent-plan:model:turn:");
}

export function platformAgentDynamicModelTurnNumber(nodeId: string | undefined): number | undefined {
  if (!nodeId || !isPlatformAgentDynamicModelTurnNodeId(nodeId)) return undefined;
  const turn = Number.parseInt(nodeId.slice("agent-plan:model:turn:".length), 10);
  return Number.isFinite(turn) && turn > 0 ? turn : undefined;
}

export function isPlatformAgentDynamicToolBatchNodeId(nodeId: string): boolean {
  return nodeId.startsWith("agent-plan:tools:turn:");
}

export function platformAgentDynamicToolBatchTurnNumber(nodeId: string | undefined): number | undefined {
  if (!nodeId || !isPlatformAgentDynamicToolBatchNodeId(nodeId)) return undefined;
  const turn = Number.parseInt(nodeId.slice("agent-plan:tools:turn:".length), 10);
  return Number.isFinite(turn) && turn > 0 ? turn : undefined;
}

export function isPlatformAgentDynamicToolCallNodeId(nodeId: string): boolean {
  return nodeId.startsWith("agent-plan:tool:");
}

export function isPlatformAgentDynamicToolNodeId(nodeId: string): boolean {
  return isPlatformAgentDynamicToolBatchNodeId(nodeId) || isPlatformAgentDynamicToolCallNodeId(nodeId);
}

export function isPlatformAgentDynamicRuntimeNodeId(nodeId: string): boolean {
  return isPlatformAgentDynamicModelTurnNodeId(nodeId) || isPlatformAgentDynamicToolNodeId(nodeId);
}

export function platformAgentRuntimeSubplanParentNodeId(
  nodeId: string,
  kind: PlatformAgentJobPlanNodeKind | undefined
): string | undefined {
  if (isPlatformAgentDynamicModelTurnNodeId(nodeId) || (kind === "model_turn" && nodeId !== "agent-plan:model")) {
    return "agent-plan:model";
  }
  if (isPlatformAgentDynamicToolNodeId(nodeId) || (kind === "tool_execution" && nodeId !== "agent-plan:tools")) {
    return "agent-plan:tools";
  }
  return undefined;
}

export function mergePlatformAgentRuntimeSubplanIntoJobPlan(
  currentPlan: PlatformAgentJobPlan,
  runtimeSubplan: PlatformAgentJobPlan,
  options: PlatformAgentRuntimeSubplanMergeOptions = {}
): PlatformAgentJobPlan {
  const updatedAt = options.updatedAt ?? runtimeSubplan.updatedAt ?? currentPlan.updatedAt;
  const runtimeStepId = options.runtimeStepId ?? "agent-run:runtime";
  const mergedNodes = [...currentPlan.nodes];
  for (const node of runtimeSubplan.nodes) {
    const nodeWithRuntimeStep = {
      ...node,
      stepId: node.stepId ?? runtimeStepId
    };
    const index = mergedNodes.findIndex((candidate) => candidate.nodeId === node.nodeId);
    if (index < 0) {
      mergedNodes.push(nodeWithRuntimeStep);
      continue;
    }
    const existing = mergedNodes[index];
    mergedNodes[index] = existing.status !== "pending" && node.status === "pending"
      ? existing
      : {
          ...existing,
          ...nodeWithRuntimeStep
        };
  }

  const mergedEdges = [...currentPlan.edges];
  const appendEdge = (fromNodeId: string, toNodeId: string, label?: string): void => {
    if (mergedEdges.some((candidate) =>
      candidate.fromNodeId === fromNodeId && candidate.toNodeId === toNodeId
    )) {
      return;
    }
    mergedEdges.push({
      fromNodeId,
      toNodeId,
      ...(label ? { label } : {})
    });
  };

  for (const node of runtimeSubplan.nodes) {
    const parentNodeId = platformAgentRuntimeSubplanParentNodeId(node.nodeId, node.kind);
    if (parentNodeId) {
      appendEdge(
        parentNodeId,
        node.nodeId,
        parentNodeId === "agent-plan:model" ? "model turn" : "tool call"
      );
    }
  }
  for (const edge of runtimeSubplan.edges) {
    appendEdge(edge.fromNodeId, edge.toNodeId, edge.label);
  }
  for (const node of runtimeSubplan.nodes) {
    const turn = platformAgentDynamicModelTurnNumber(node.nodeId);
    if (turn === undefined || turn <= 1) continue;
    const previousToolBatchNodeId = `agent-plan:tools:turn:${turn - 1}`;
    if (mergedNodes.some((candidate) => candidate.nodeId === previousToolBatchNodeId)) {
      appendEdge(previousToolBatchNodeId, node.nodeId, "previous turn tool batch");
    }
  }

  return withPlatformAgentPlanDagReadiness({
    ...currentPlan,
    updatedAt,
    currentNodeId: runtimeSubplan.currentNodeId ?? currentPlan.currentNodeId,
    nodes: mergedNodes,
    edges: mergedEdges
  }, options);
}

export function selectPlatformAgentRuntimeContinuation(
  plan: PlatformAgentJobPlan,
  options: PlatformAgentRuntimeContinuationOptions = {}
): PlatformAgentRuntimeContinuationSelection {
  const continuationPlan = projectCheckpointedRuntimeToolBatches(
    projectSequentialRuntimePrerequisitesForResume(reopenRetryableRuntimeContinuationAggregates(plan)),
    options
  );
  const evaluated = withPlatformAgentPlanDagReadiness(continuationPlan, options);
  const readiness = evaluated.readiness ?? evaluatePlatformAgentPlanDagReadiness(evaluated);
  const scheduling = evaluated.scheduling ?? platformAgentPlanSchedulingFromRunnableBatch(
    selectRunnablePlatformAgentPlanNodes(evaluated, options)
  );
  const dynamicNodeIds = new Set(evaluated.nodes
    .filter((node) => isPlatformAgentDynamicRuntimeNodeId(node.nodeId))
    .map((node) => node.nodeId));
  const runnableNodeIds = scheduling.runnableNodeIds.filter((nodeId) => dynamicNodeIds.has(nodeId));
  const runningNodeIds = readiness.runningNodeIds.filter((nodeId) => dynamicNodeIds.has(nodeId));
  const waitingNodeIds = readiness.waitingNodeIds.filter((nodeId) => dynamicNodeIds.has(nodeId));
  const blockedNodeIds = readiness.blockedNodeIds.filter((nodeId) => dynamicNodeIds.has(nodeId));
  const resumeNodeId = plan.resumeHint?.nodeId;
  const resumeNodeStatus = resumeNodeId
    ? runtimeContinuationNodeStatus(resumeNodeId, dynamicNodeIds, {
        runnableNodeIds,
        runningNodeIds,
        waitingNodeIds,
        blockedNodeIds,
        completedNodeIds: readiness.completedNodeIds,
        failedNodeIds: readiness.failedNodeIds,
        canceledNodeIds: readiness.canceledNodeIds
      })
    : undefined;

  return {
    plan: evaluated,
    ...(resumeNodeId ? { resumeNodeId } : {}),
    ...(resumeNodeStatus ? { resumeNodeStatus } : {}),
    runnableNodeIds,
    runningNodeIds,
    waitingNodeIds,
    blockedNodeIds
  };
}

function projectSequentialRuntimePrerequisitesForResume(plan: PlatformAgentJobPlan): PlatformAgentJobPlan {
  const resumeTurn = platformAgentDynamicModelTurnNumber(plan.resumeHint?.nodeId);
  if (resumeTurn === undefined || resumeTurn <= 1) return plan;
  let changed = false;
  const nodes = plan.nodes.map((node) => {
    const toolBatchTurn = platformAgentDynamicToolBatchTurnNumber(node.nodeId);
    if (toolBatchTurn === undefined || toolBatchTurn >= resumeTurn || node.status !== "pending") {
      return node;
    }
    changed = true;
    return {
      ...node,
      status: "completed" as const,
      message: node.message
        ? `${node.message} Reused sequential prerequisite for runtime continuation.`
        : "Reused sequential prerequisite for runtime continuation."
    };
  });
  return changed ? { ...plan, nodes } : plan;
}

function projectCheckpointedRuntimeToolBatches(
  plan: PlatformAgentJobPlan,
  options: PlatformAgentRuntimeContinuationOptions
): PlatformAgentJobPlan {
  const checkpointedCompletedNodeIds = new Set(options.completedNodeIds ?? []);
  const readCheckpointCount = options.readToolCheckpoints?.length ?? 0;
  if (!readCheckpointCount && !checkpointedCompletedNodeIds.size) return plan;
  const checkpointedToolBatchTurns = new Set(options.modelToolCallCheckpoints
    ?.filter((checkpoint) =>
      checkpoint.toolCalls.length > 0 &&
      checkpoint.toolCalls.length <= readCheckpointCount
    )
    .map((checkpoint) => checkpoint.turn) ?? []);
  if (!checkpointedToolBatchTurns.size && !checkpointedCompletedNodeIds.size) return plan;
  let changed = false;
  const nodes = plan.nodes.map((node) => {
    const turn = platformAgentDynamicToolBatchTurnNumber(node.nodeId);
    const checkpointCompleted = checkpointedCompletedNodeIds.has(node.nodeId);
    const readToolCheckpointCompleted = turn !== undefined && checkpointedToolBatchTurns.has(turn);
    if ((!checkpointCompleted && !readToolCheckpointCompleted) || node.status !== "pending") {
      return node;
    }
    changed = true;
    return {
      ...node,
      status: "completed" as const,
      message: node.message
        ? `${node.message} Reused checkpointed runtime node for continuation.`
        : "Reused checkpointed runtime node for continuation."
    };
  });
  return changed ? { ...plan, nodes } : plan;
}

export function platformAgentRuntimeContinuationStartTurn(
  selection: PlatformAgentRuntimeContinuationSelection | undefined
): number | undefined {
  const dispatch = platformAgentRuntimeContinuationDispatch(selection);
  return dispatch.kind === "model_turn" ? dispatch.turn : undefined;
}

export function platformAgentRuntimeContinuationDispatch(
  selection: PlatformAgentRuntimeContinuationSelection | undefined,
  options: PlatformAgentRuntimeContinuationDispatchOptions = {}
): PlatformAgentRuntimeContinuationDispatch {
  if (!selection?.resumeNodeId) {
    return {
      kind: "none",
      status: "missing_resume_node"
    };
  }
  if (selection.resumeNodeStatus !== "runnable") {
    return {
      kind: "none",
      status: "not_runnable"
    };
  }
  const modelTurn = platformAgentDynamicModelTurnNumber(selection.resumeNodeId);
  if (modelTurn !== undefined) {
    return {
      kind: "model_turn",
      nodeId: selection.resumeNodeId,
      turn: modelTurn
    };
  }
  const toolBatchTurn = platformAgentDynamicToolBatchTurnNumber(selection.resumeNodeId);
  if (toolBatchTurn !== undefined) {
    const checkpoint = options.modelToolCallCheckpoints?.find((candidate) => candidate.turn === toolBatchTurn);
    if (checkpoint?.toolCalls.length) {
      return {
        kind: "tool_batch",
        nodeId: selection.resumeNodeId,
        turn: toolBatchTurn,
        status: "ready",
        toolCallCount: checkpoint.toolCalls.length
      };
    }
    return {
      kind: "tool_batch",
      nodeId: selection.resumeNodeId,
      turn: toolBatchTurn,
      status: "requires_model_tool_call_payload"
    };
  }
  if (isPlatformAgentDynamicToolCallNodeId(selection.resumeNodeId)) {
    const checkpoint = platformAgentDynamicToolCallCheckpoint(selection.resumeNodeId, options.modelToolCallCheckpoints);
    if (checkpoint && checkpoint.toolCalls.length === 1) {
      return {
        kind: "tool_call",
        nodeId: selection.resumeNodeId,
        turn: checkpoint.turn,
        toolCallId: checkpoint.toolCalls[0].id,
        status: "ready"
      };
    }
    return {
      kind: "tool_call",
      nodeId: selection.resumeNodeId,
      status: "requires_model_tool_call_payload"
    };
  }
  return {
    kind: "none",
    status: "unsupported_resume_node"
  };
}

function platformAgentDynamicToolCallCheckpoint(
  nodeId: string,
  checkpoints: PlatformAgentModelToolCallCheckpoint[] | undefined
): PlatformAgentModelToolCallCheckpoint | undefined {
  const toolCallId = platformAgentDynamicToolCallIdPart(nodeId);
  if (!toolCallId) return undefined;
  return checkpoints?.find((checkpoint) =>
    checkpoint.toolCalls.length === 1 &&
    platformAgentDynamicNodeIdPart(checkpoint.toolCalls[0].id) === toolCallId
  );
}

function platformAgentDynamicToolCallIdPart(nodeId: string): string | undefined {
  if (!isPlatformAgentDynamicToolCallNodeId(nodeId)) return undefined;
  const parts = nodeId.slice("agent-plan:tool:".length).split(":").filter(Boolean);
  return parts.length >= 2 ? parts[parts.length - 1] : undefined;
}

function platformAgentDynamicNodeIdPart(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9_.:-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
}

export function platformAgentRuntimeContinuationRunnableDispatches(
  selection: PlatformAgentRuntimeContinuationSelection | undefined,
  options: PlatformAgentRuntimeContinuationDispatchOptions = {}
): PlatformAgentRuntimeContinuationDispatch[] {
  if (!selection) return [];
  return selection.runnableNodeIds.map((nodeId) =>
    platformAgentRuntimeContinuationDispatch({
      ...selection,
      resumeNodeId: nodeId,
      resumeNodeStatus: "runnable"
    }, options)
  );
}

function reopenRetryableRuntimeContinuationAggregates(plan: PlatformAgentJobPlan): PlatformAgentJobPlan {
  const resumeNodeId = plan.resumeHint?.nodeId;
  if (!resumeNodeId || !plan.resumeHint?.retryable || !isPlatformAgentDynamicRuntimeNodeId(resumeNodeId)) {
    return plan;
  }
  const nodes = nodeIndex(plan);
  if (!nodes.has(resumeNodeId)) return plan;
  const inbound = inboundDependencies(plan);
  const upstreamNodeIds = new Set<string>();
  const visit = (nodeId: string): void => {
    for (const dependencyId of inbound.get(nodeId) ?? []) {
      if (upstreamNodeIds.has(dependencyId)) continue;
      upstreamNodeIds.add(dependencyId);
      visit(dependencyId);
    }
  };
  visit(resumeNodeId);
  const reopenedNodeIds = new Set(Array.from(upstreamNodeIds).filter((nodeId) => {
    const node = nodes.get(nodeId);
    return Boolean(node &&
      ["agent-plan:runtime", "agent-plan:model", "agent-plan:tools"].includes(node.nodeId) &&
      node.status !== "completed");
  }));
  if (!reopenedNodeIds.size) return plan;
  return {
    ...plan,
    nodes: plan.nodes.map((node) => reopenedNodeIds.has(node.nodeId)
      ? {
          ...node,
          status: "completed",
          message: node.message
            ? `${node.message} Reopened for retryable runtime continuation.`
            : "Reopened for retryable runtime continuation."
        }
      : node)
  };
}

function runtimeContinuationNodeStatus(
  nodeId: string,
  dynamicNodeIds: Set<string>,
  groups: {
    runnableNodeIds: string[];
    runningNodeIds: string[];
    waitingNodeIds: string[];
    blockedNodeIds: string[];
    completedNodeIds: string[];
    failedNodeIds: string[];
    canceledNodeIds: string[];
  }
): NonNullable<PlatformAgentRuntimeContinuationSelection["resumeNodeStatus"]> {
  if (!dynamicNodeIds.has(nodeId)) {
    return groups.completedNodeIds.includes(nodeId) ||
      groups.failedNodeIds.includes(nodeId) ||
      groups.canceledNodeIds.includes(nodeId)
      ? "not_dynamic"
      : "missing";
  }
  if (groups.runnableNodeIds.includes(nodeId)) return "runnable";
  if (groups.runningNodeIds.includes(nodeId)) return "running";
  if (groups.waitingNodeIds.includes(nodeId)) return "waiting";
  if (groups.blockedNodeIds.includes(nodeId)) return "blocked";
  if (groups.completedNodeIds.includes(nodeId)) return "completed";
  if (groups.failedNodeIds.includes(nodeId)) return "failed";
  if (groups.canceledNodeIds.includes(nodeId)) return "canceled";
  return "missing";
}

function nodeIndex(plan: PlatformAgentJobPlan): Map<string, PlatformAgentJobPlanNode> {
  return new Map(plan.nodes.map((node) => [node.nodeId, node]));
}

function inboundDependencies(plan: PlatformAgentJobPlan): Map<string, string[]> {
  const inbound = new Map(plan.nodes.map((node) => [node.nodeId, [] as string[]]));
  for (const edge of plan.edges) {
    if (!inbound.has(edge.toNodeId)) {
      inbound.set(edge.toNodeId, []);
    }
    inbound.get(edge.toNodeId)?.push(edge.fromNodeId);
  }
  return inbound;
}

export function evaluatePlatformAgentPlanDagReadiness(
  plan: PlatformAgentJobPlan
): PlatformAgentJobPlanReadiness {
  const nodes = nodeIndex(plan);
  const inbound = inboundDependencies(plan);
  const hasBlockedAncestor = (nodeId: string, visiting = new Set<string>()): boolean => {
    if (visiting.has(nodeId)) return false;
    visiting.add(nodeId);
    for (const dependencyId of inbound.get(nodeId) ?? []) {
      const dependency = nodes.get(dependencyId);
      if (!dependency || dependency.status === "failed" || dependency.status === "canceled") {
        return true;
      }
      if (hasBlockedAncestor(dependencyId, visiting)) {
        return true;
      }
    }
    return false;
  };
  const hasUnfinishedAncestor = (nodeId: string, visiting = new Set<string>()): boolean => {
    if (visiting.has(nodeId)) return false;
    visiting.add(nodeId);
    for (const dependencyId of inbound.get(nodeId) ?? []) {
      const dependency = nodes.get(dependencyId);
      if (!dependency || dependency.status !== "completed") {
        return true;
      }
      if (hasUnfinishedAncestor(dependencyId, visiting)) {
        return true;
      }
    }
    return false;
  };
  const readiness: PlatformAgentJobPlanReadiness = {
    readyNodeIds: [],
    waitingNodeIds: [],
    blockedNodeIds: [],
    runningNodeIds: [],
    completedNodeIds: [],
    failedNodeIds: [],
    canceledNodeIds: []
  };

  for (const node of plan.nodes) {
    if (node.status === "completed") {
      readiness.completedNodeIds.push(node.nodeId);
      continue;
    }
    if (node.status === "failed") {
      readiness.failedNodeIds.push(node.nodeId);
      continue;
    }
    if (node.status === "canceled") {
      readiness.canceledNodeIds.push(node.nodeId);
      continue;
    }
    if (node.status === "running") {
      readiness.runningNodeIds.push(node.nodeId);
      continue;
    }

    const dependencies = inbound.get(node.nodeId) ?? [];
    if (hasBlockedAncestor(node.nodeId)) {
      readiness.blockedNodeIds.push(node.nodeId);
      continue;
    }
    const allDependenciesCompleted = dependencies.every((dependencyId) =>
      nodes.get(dependencyId)?.status === "completed"
    );
    if (allDependenciesCompleted && !hasUnfinishedAncestor(node.nodeId)) {
      readiness.readyNodeIds.push(node.nodeId);
    } else {
      readiness.waitingNodeIds.push(node.nodeId);
    }
  }

  return readiness;
}

export function withPlatformAgentPlanDagReadiness(
  plan: PlatformAgentJobPlan,
  options: PlatformAgentPlanDagRunnableOptions = {}
): PlatformAgentJobPlan {
  const batch = selectRunnablePlatformAgentPlanNodes(plan, options);
  return {
    ...plan,
    readiness: batch.readiness,
    scheduling: platformAgentPlanSchedulingFromRunnableBatch(batch)
  };
}

export function selectRunnablePlatformAgentPlanNodes(
  plan: PlatformAgentJobPlan,
  options: PlatformAgentPlanDagRunnableOptions = {}
): PlatformAgentPlanDagRunnableBatch {
  const readiness = evaluatePlatformAgentPlanDagReadiness(plan);
  const requestedMaxParallelNodes = options.maxParallelNodes;
  const maxParallelNodes = requestedMaxParallelNodes !== undefined && Number.isFinite(requestedMaxParallelNodes)
    ? Math.min(
        PLATFORM_AGENT_PLAN_MAX_PARALLEL_NODES,
        Math.max(0, Math.floor(requestedMaxParallelNodes))
      )
    : PLATFORM_AGENT_PLAN_DEFAULT_MAX_PARALLEL_NODES;
  const availableSlots = Math.max(0, maxParallelNodes - readiness.runningNodeIds.length);
  const runnableNodeIds = readiness.readyNodeIds.slice(0, availableSlots);

  return {
    runnableNodeIds,
    deferredReadyNodeIds: readiness.readyNodeIds.slice(runnableNodeIds.length),
    runningNodeIds: readiness.runningNodeIds,
    availableSlots,
    concurrencySaturated: readiness.readyNodeIds.length > runnableNodeIds.length,
    maxParallelNodes,
    readiness
  };
}

function platformAgentPlanSchedulingFromRunnableBatch(
  batch: PlatformAgentPlanDagRunnableBatch
): PlatformAgentJobPlanScheduling {
  return {
    runnableNodeIds: batch.runnableNodeIds,
    deferredReadyNodeIds: batch.deferredReadyNodeIds,
    runningNodeIds: batch.runningNodeIds,
    availableSlots: batch.availableSlots,
    concurrencySaturated: batch.concurrencySaturated,
    ...(batch.maxParallelNodes !== undefined ? { maxParallelNodes: batch.maxParallelNodes } : {})
  };
}

export async function executePlatformAgentPlanDag(
  initialPlan: PlatformAgentJobPlan,
  handlers: Record<string, PlatformAgentPlanDagExecutionHandler>,
  options: PlatformAgentPlanDagExecutionOptions = {}
): Promise<PlatformAgentPlanDagExecutionSummary> {
  const now = options.now ?? (() => new Date().toISOString());
  const executedNodeIds: string[] = [];
  const failedNodeIds: string[] = [];
  const canceledNodeIds: string[] = [];
  const waves: PlatformAgentPlanDagExecutionSummary["waves"] = [];
  let plan = withPlatformAgentPlanDagReadiness(initialPlan, options);
  const maxWaves = options.maxWaves === undefined
    ? Number.POSITIVE_INFINITY
    : Math.max(0, Math.floor(options.maxWaves));

  while (waves.length < maxWaves) {
    const batch = selectRunnablePlatformAgentPlanNodes(plan, options);
    if (!batch.runnableNodeIds.length) break;

    const runnableNodes = batch.runnableNodeIds
      .map((nodeId) => plan.nodes.find((node) => node.nodeId === nodeId))
      .filter((node): node is PlatformAgentJobPlanNode => Boolean(node));
    const startedAt = now();
    const preparedPlan = options.prepareRunnablePlan?.(plan, batch.runnableNodeIds, startedAt) ?? plan;
    plan = withPlatformAgentPlanDagReadiness({
      ...preparedPlan,
      updatedAt: startedAt,
      currentNodeId: runnableNodes[0]?.nodeId,
      nodes: preparedPlan.nodes.map((node) => batch.runnableNodeIds.includes(node.nodeId)
        ? {
            ...node,
            status: "running",
            startedAt: node.startedAt ?? startedAt
          }
        : node)
    }, options);
    await options.onPlanUpdate?.(plan);

    const results = await Promise.all(runnableNodes.map(async (node) => {
      const handler = handlers[node.nodeId] ?? handlers[node.kind];
      if (!handler) {
        return {
          nodeId: node.nodeId,
          result: {
            status: "failed" as const,
            message: `No execution handler registered for plan node ${node.nodeId}.`
          }
        };
      }
      try {
        const result = await handler(node, plan);
        return {
          nodeId: node.nodeId,
          result: result ?? {}
        };
      } catch (error) {
        return {
          nodeId: node.nodeId,
          result: {
            status: "failed" as const,
            message: error instanceof Error ? error.message : String(error)
          }
        };
      }
    }));
    const completedAt = now();
    const resultByNodeId = new Map(results.map(({ nodeId, result }) => [nodeId, result]));
    const waveCompletedNodeIds: string[] = [];
    const waveFailedNodeIds: string[] = [];
    const waveCanceledNodeIds: string[] = [];

    plan = withPlatformAgentPlanDagReadiness({
      ...plan,
      updatedAt: completedAt,
      currentNodeId: undefined,
      nodes: plan.nodes.map((node) => {
        const result = resultByNodeId.get(node.nodeId);
        if (!result) return node;
        const status = result.status ?? "completed";
        if (status === "completed") {
          executedNodeIds.push(node.nodeId);
          waveCompletedNodeIds.push(node.nodeId);
        }
        if (status === "failed") {
          failedNodeIds.push(node.nodeId);
          waveFailedNodeIds.push(node.nodeId);
        }
        if (status === "canceled") {
          canceledNodeIds.push(node.nodeId);
          waveCanceledNodeIds.push(node.nodeId);
        }
        return {
          ...node,
          ...result.patch,
          status,
          ...(result.message ? { message: result.message } : {}),
          completedAt
        };
      })
    }, options);
    await options.onPlanUpdate?.(plan);
    waves.push({
      nodeIds: batch.runnableNodeIds,
      runnableNodeIds: batch.runnableNodeIds,
      deferredReadyNodeIds: batch.deferredReadyNodeIds,
      runningNodeIds: batch.runningNodeIds,
      availableSlots: batch.availableSlots,
      concurrencySaturated: batch.concurrencySaturated,
      ...(batch.maxParallelNodes !== undefined ? { maxParallelNodes: batch.maxParallelNodes } : {}),
      completedNodeIds: waveCompletedNodeIds,
      failedNodeIds: waveFailedNodeIds,
      canceledNodeIds: waveCanceledNodeIds,
      startedAt,
      completedAt
    });

    if (options.stopOnFailure && (failedNodeIds.length || canceledNodeIds.length)) break;
  }

  return {
    plan,
    executedNodeIds,
    failedNodeIds,
    canceledNodeIds,
    waves
  };
}
