import type {
  PlatformAgentJobPlan,
  PlatformAgentJobPlanNode,
  PlatformAgentJobPlanNodeKind,
  PlatformAgentJobProgress,
  PlatformAgentJobRuntimeContinuationDispatch,
  PlatformAgentJobRuntimeContinuationWorkItem,
  PlatformAgentTestRunResponse
} from "#shared/agents";
import {
  platformAgentJobRuntimeContinuationWorkItems
} from "#shared/agents";
import {
  compactPlatformAgentRunJobContext,
  consumePlatformAgentRunJobContext,
  type PlatformAgentContextCompactionPatch,
  type PlatformAgentContextCompactionPolicy
} from "../context/platform_agent_context_compaction.js";
import {
  isPlatformAgentDynamicModelTurnNodeId,
  isPlatformAgentDynamicRuntimeNodeId,
  isPlatformAgentDynamicToolBatchNodeId,
  isPlatformAgentDynamicToolCallNodeId,
  isPlatformAgentDynamicToolNodeId,
  platformAgentRuntimeSubplanParentNodeId,
  withPlatformAgentPlanDagReadiness
} from "../tools/platform_agent_plan_dag.js";
import { PlatformAgentError } from "../models/platform_agent_model.js";
import {
  appendProgressEvent,
  progressWithCounts
} from "./platform_agent_job_progress_events.js";
import type {
  AgentObjectSchemaContext,
  AgentReadToolCheckpoint,
  PlatformAgentRuntimeProgressPhase
} from "../runtime/platform_agent_runtime_types.js";

type AgentRunContextCompactionPatch = PlatformAgentContextCompactionPatch & {
  schemaContext?: AgentObjectSchemaContext[];
  longTurnMemoryToolCalls?: PlatformAgentTestRunResponse["toolCalls"];
  readToolCheckpoints?: AgentReadToolCheckpoint[];
};

export interface PlatformAgentRunJobProgressModelOptions {
  agentPlanMaxParallelNodes: number;
  contextCompactionPolicy: PlatformAgentContextCompactionPolicy;
}

export interface PlatformAgentRunJobProgressModel {
  initialAgentRunJobPlan(updatedAt: string): PlatformAgentJobPlan;
  withAgentRunPlanScheduling(plan: PlatformAgentJobPlan): PlatformAgentJobPlan;
  agentRunPlanNodeIdForRuntimeKind(kind: PlatformAgentJobPlanNodeKind): string;
  agentRunModelTurnPlanNodeId(turn: number | undefined): string | undefined;
  agentRunToolCallPlanNodeId(toolName: string | undefined, toolCallId: string | undefined): string | undefined;
  agentRunPlanNodeKindForRuntimePhase(phase: PlatformAgentRuntimeProgressPhase): PlatformAgentJobPlanNodeKind;
  compactAgentRunJobContext(
    progress: PlatformAgentJobProgress,
    reason: string,
    updatedAt: string,
    retryable: boolean,
    patch?: AgentRunContextCompactionPatch
  ): PlatformAgentJobProgress;
  consumeAgentRunJobContext(
    progress: PlatformAgentJobProgress | undefined,
    consumedAt: string,
    attempt: number,
    consumedDispatch?: PlatformAgentJobRuntimeContinuationDispatch,
    consumedWorkItems?: PlatformAgentJobRuntimeContinuationWorkItem[]
  ): PlatformAgentJobProgress | undefined;
  appendAgentRunJobProgressMessage(
    progress: PlatformAgentJobProgress | undefined,
    message: string,
    updatedAt: string,
    metadata?: Record<string, unknown>
  ): PlatformAgentJobProgress;
  agentRunRuntimeContinuationDispatchMessage(dispatch: PlatformAgentJobRuntimeContinuationDispatch): string;
  agentRunRuntimeContinuationDispatchMetadata(
    dispatch: PlatformAgentJobRuntimeContinuationDispatch,
    runnableDispatches?: PlatformAgentJobRuntimeContinuationDispatch[]
  ): Record<string, unknown>;
  updateAgentRunJobPlanNode(
    progress: PlatformAgentJobProgress,
    nodeId: string,
    status: PlatformAgentJobProgress["steps"][number]["status"],
    message: string,
    updatedAt: string,
    patch?: Partial<Pick<PlatformAgentJobPlanNode, "kind" | "label" | "stepId">>,
    options?: { requireRunnable?: boolean }
  ): PlatformAgentJobProgress;
  prepareAgentRunPlanNodesForRunnableStart(
    nodes: PlatformAgentJobPlanNode[],
    targetNodeId: string,
    updatedAt: string
  ): PlatformAgentJobPlanNode[];
  markAgentRunJobPlanFailure(
    progress: PlatformAgentJobProgress,
    message: string,
    retryable: boolean,
    failedAt: string,
    attempt: number,
    maxAttempts: number,
    compactionPatch?: AgentRunContextCompactionPatch
  ): PlatformAgentJobProgress;
  initialAgentRunJobProgress(updatedAt: string): PlatformAgentJobProgress;
  updateAgentRunJobProgressStep(
    progress: PlatformAgentJobProgress | undefined,
    stepId: string,
    status: PlatformAgentJobProgress["steps"][number]["status"],
    stage: PlatformAgentJobProgress["stage"],
    message: string,
    updatedAt: string,
    metadata?: Record<string, unknown>
  ): PlatformAgentJobProgress;
  completeSuccessfulAgentRunJobProgress(
    progress: PlatformAgentJobProgress,
    completedAt: string
  ): PlatformAgentJobProgress;
  cancelAgentRunJobProgress(
    progress: PlatformAgentJobProgress | undefined,
    canceledAt: string,
    reason: string
  ): PlatformAgentJobProgress | undefined;
}

export function createPlatformAgentRunJobProgressModel(
  options: PlatformAgentRunJobProgressModelOptions
): PlatformAgentRunJobProgressModel {
  const { agentPlanMaxParallelNodes, contextCompactionPolicy } = options;

  function initialAgentRunJobPlan(updatedAt: string): PlatformAgentJobPlan {
    const nodes: PlatformAgentJobPlanNode[] = [{
      nodeId: "agent-plan:validate",
      kind: "validation",
      status: "pending",
      label: "Validate published agent scope and ontology",
      stepId: "agent-run:validate"
    }, {
      nodeId: "agent-plan:runtime",
      kind: "runtime_aggregation",
      status: "pending",
      label: "Execute runtime aggregation",
      stepId: "agent-run:runtime"
    }, {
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
    }, {
      nodeId: "agent-plan:model",
      kind: "model_turn",
      status: "pending",
      label: "Run model turns",
      stepId: "agent-run:runtime"
    }, {
      nodeId: "agent-plan:tools",
      kind: "tool_execution",
      status: "pending",
      label: "Execute model-requested tools",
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
    }, {
      nodeId: "agent-plan:context",
      kind: "context_compaction",
      status: "pending",
      label: "Compact resumable run context",
      stepId: "agent-run:runtime"
    }, {
      nodeId: "agent-plan:persist",
      kind: "persistence",
      status: "pending",
      label: "Persist run result",
      stepId: "agent-run:persist"
    }];
    const plan: PlatformAgentJobPlan = {
      planId: "agent-run-plan:v1",
      version: 1,
      updatedAt,
      nodes,
      edges: [{
        fromNodeId: "agent-plan:validate",
        toNodeId: "agent-plan:runtime"
      }, {
        fromNodeId: "agent-plan:runtime",
        toNodeId: "agent-plan:schema"
      }, {
        fromNodeId: "agent-plan:runtime",
        toNodeId: "agent-plan:memory"
      }, {
        fromNodeId: "agent-plan:memory",
        toNodeId: "agent-plan:model"
      }, {
        fromNodeId: "agent-plan:schema",
        toNodeId: "agent-plan:model"
      }, {
        fromNodeId: "agent-plan:model",
        toNodeId: "agent-plan:tools"
      }, {
        fromNodeId: "agent-plan:tools",
        toNodeId: "agent-plan:post-query"
      }, {
        fromNodeId: "agent-plan:post-query",
        toNodeId: "agent-plan:final"
      }, {
        fromNodeId: "agent-plan:final",
        toNodeId: "agent-plan:context"
      }, {
        fromNodeId: "agent-plan:context",
        toNodeId: "agent-plan:persist"
      }]
    };
    return withAgentRunPlanScheduling(plan);
  }

  function withAgentRunPlanScheduling(plan: PlatformAgentJobPlan): PlatformAgentJobPlan {
    return withPlatformAgentPlanDagReadiness(plan, {
      maxParallelNodes: agentPlanMaxParallelNodes
    });
  }

  function agentRunPlanNodeIdForStep(stepId: string): string | undefined {
    if (stepId === "agent-run:validate") return "agent-plan:validate";
    if (stepId === "agent-run:persist") return "agent-plan:persist";
    return undefined;
  }

  function agentRunPlanNodeIdForRuntimeKind(kind: PlatformAgentJobPlanNodeKind): string {
    switch (kind) {
      case "runtime_aggregation":
        return "agent-plan:runtime";
      case "schema_context":
        return "agent-plan:schema";
      case "memory_retrieval":
        return "agent-plan:memory";
      case "model_turn":
        return "agent-plan:model";
      case "tool_execution":
        return "agent-plan:tools";
      case "post_query_command":
        return "agent-plan:post-query";
      case "final_answer":
        return "agent-plan:final";
      case "context_compaction":
        return "agent-plan:context";
      case "validation":
        return "agent-plan:validate";
      case "persistence":
        return "agent-plan:persist";
    }
  }

  function safeAgentRunPlanNodeIdPart(value: string): string {
    return value.toLowerCase().replace(/[^a-z0-9_.:-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "tool";
  }

  function agentRunModelTurnPlanNodeId(turn: number | undefined): string | undefined {
    if (turn === undefined || !Number.isFinite(turn)) return undefined;
    const normalizedTurn = Math.max(1, Math.floor(turn));
    return `agent-plan:model:turn:${normalizedTurn}`;
  }

  function agentRunToolCallPlanNodeId(toolName: string | undefined, toolCallId: string | undefined): string | undefined {
    if (!toolName) return undefined;
    const safeToolName = safeAgentRunPlanNodeIdPart(toolName);
    const safeToolCallId = toolCallId ? safeAgentRunPlanNodeIdPart(toolCallId) : "";
    return safeToolCallId
      ? `agent-plan:tool:${safeToolName}:${safeToolCallId}`
      : `agent-plan:tool:${safeToolName}`;
  }

  function agentRunPlanNodeKindForRuntimePhase(
    phase: PlatformAgentRuntimeProgressPhase
  ): PlatformAgentJobPlanNodeKind {
    switch (phase) {
      case "schema_context":
        return "schema_context";
      case "long_turn_memory":
      case "retrieval_context":
        return "memory_retrieval";
      case "model_turn":
        return "model_turn";
      case "tool_call":
        return "tool_execution";
      case "post_query_command":
        return "post_query_command";
      case "final_answer":
      case "runtime_error":
        return "final_answer";
    }
    return "final_answer";
  }

  function compactAgentRunJobContext(
    progress: PlatformAgentJobProgress,
    reason: string,
    updatedAt: string,
    retryable: boolean,
    patch: AgentRunContextCompactionPatch = {}
  ): PlatformAgentJobProgress {
    return compactPlatformAgentRunJobContext(progress, reason, updatedAt, retryable, {
      initialPlan: initialAgentRunJobPlan,
      updatePlanNode: updateAgentRunJobPlanNode,
      appendProgressEvent,
      progressWithCounts
    }, patch, contextCompactionPolicy);
  }

  function consumeAgentRunJobContext(
    progress: PlatformAgentJobProgress | undefined,
    consumedAt: string,
    attempt: number,
    consumedDispatch?: PlatformAgentJobRuntimeContinuationDispatch,
    consumedWorkItems: PlatformAgentJobRuntimeContinuationWorkItem[] = []
  ): PlatformAgentJobProgress | undefined {
    return consumePlatformAgentRunJobContext(progress, consumedAt, attempt, {
      initialPlan: initialAgentRunJobPlan,
      updatePlanNode: updateAgentRunJobPlanNode,
      appendProgressEvent,
      progressWithCounts
    }, {
      ...(consumedDispatch ? { consumedDispatch } : {}),
      ...(consumedWorkItems.length ? { consumedWorkItems } : {})
    });
  }

  function appendAgentRunJobProgressMessage(
    progress: PlatformAgentJobProgress | undefined,
    message: string,
    updatedAt: string,
    metadata?: Record<string, unknown>
  ): PlatformAgentJobProgress {
    const base = progress ?? initialAgentRunJobProgress(updatedAt);
    return progressWithCounts(appendProgressEvent({
      ...base,
      message,
      updatedAt
    }, {
      createdAt: updatedAt,
      stage: base.stage,
      message,
      ...(metadata ? { metadata } : {})
    }));
  }

  function agentRunRuntimeContinuationDispatchMessage(
    dispatch: PlatformAgentJobRuntimeContinuationDispatch
  ): string {
    if (dispatch.kind === "model_turn") {
      return `Selected dynamic runtime continuation dispatch: model_turn turn ${dispatch.turn}.`;
    }
    if (dispatch.kind === "tool_batch") {
      return dispatch.status === "ready"
        ? `Selected dynamic runtime continuation dispatch: tool_batch turn ${dispatch.turn} with ${dispatch.toolCallCount} tool call(s).`
        : `Selected dynamic runtime continuation dispatch: tool_batch turn ${dispatch.turn} requires model tool-call payload.`;
    }
    if (dispatch.kind === "tool_call") {
      return dispatch.status === "ready"
        ? `Selected dynamic runtime continuation dispatch: tool_call turn ${dispatch.turn} (${dispatch.toolCallId}).`
        : "Selected dynamic runtime continuation dispatch: tool_call requires model tool-call payload.";
    }
    return `Selected dynamic runtime continuation dispatch: none (${dispatch.status}).`;
  }

  function agentRunRuntimeContinuationDispatchMetadata(
    dispatch: PlatformAgentJobRuntimeContinuationDispatch,
    runnableDispatches: PlatformAgentJobRuntimeContinuationDispatch[] = []
  ): Record<string, unknown> {
    const workItems = platformAgentJobRuntimeContinuationWorkItems(dispatch, runnableDispatches);
    return {
      kind: dispatch.kind,
      ...("nodeId" in dispatch ? { nodeId: dispatch.nodeId } : {}),
      ...("turn" in dispatch ? { turn: dispatch.turn } : {}),
      ...("status" in dispatch ? { status: dispatch.status } : {}),
      ...("toolCallCount" in dispatch ? { toolCallCount: dispatch.toolCallCount } : {}),
      ...("toolCallId" in dispatch ? { toolCallId: dispatch.toolCallId } : {}),
      ...(workItems.length ? { workItems } : {}),
      runnableDispatches: runnableDispatches.map((candidate) => ({
        kind: candidate.kind,
        ...("nodeId" in candidate ? { nodeId: candidate.nodeId } : {}),
        ...("turn" in candidate ? { turn: candidate.turn } : {}),
        ...("status" in candidate ? { status: candidate.status } : {}),
        ...("toolCallCount" in candidate ? { toolCallCount: candidate.toolCallCount } : {}),
        ...("toolCallId" in candidate ? { toolCallId: candidate.toolCallId } : {})
      }))
    };
  }

  function updateAgentRunJobPlanNode(
    progress: PlatformAgentJobProgress,
    nodeId: string,
    status: PlatformAgentJobProgress["steps"][number]["status"],
    message: string,
    updatedAt: string,
    patch: Partial<Pick<PlatformAgentJobPlanNode, "kind" | "label" | "stepId">> = {},
    options: { requireRunnable?: boolean } = {}
  ): PlatformAgentJobProgress {
    const plan = progress.plan ?? initialAgentRunJobPlan(updatedAt);
    const definedPatch = {
      ...(patch.kind ? { kind: patch.kind } : {}),
      ...(patch.label ? { label: patch.label } : {}),
      ...(patch.stepId ? { stepId: patch.stepId } : {})
    };
    const hasNode = plan.nodes.some((node) => node.nodeId === nodeId);
    const nodes = hasNode
      ? plan.nodes
      : [
          ...plan.nodes,
          {
            nodeId,
            kind: patch.kind ?? "tool_execution",
            status: "pending" as const,
            label: patch.label ?? nodeId,
            ...(patch.stepId ? { stepId: patch.stepId } : {})
          }
        ];
    const dynamicParentNodeId = platformAgentRuntimeSubplanParentNodeId(nodeId, patch.kind);
    const hasEdge = dynamicParentNodeId
      ? plan.edges.some((edge) => edge.fromNodeId === dynamicParentNodeId && edge.toNodeId === nodeId)
      : false;
    const edges = hasNode || !dynamicParentNodeId || hasEdge
      ? plan.edges
      : [
          ...plan.edges,
          {
            fromNodeId: dynamicParentNodeId,
            toNodeId: nodeId,
            label: dynamicParentNodeId === "agent-plan:model" ? "model turn" : "tool call"
          }
        ];
    const preparedPlan = withAgentRunPlanScheduling({
      ...plan,
      updatedAt,
      nodes: status === "running"
        ? prepareAgentRunPlanNodesForRunnableStart(nodes, nodeId, updatedAt)
        : nodes,
      edges
    });
    const targetNode = preparedPlan.nodes.find((node) => node.nodeId === nodeId);
    if (options.requireRunnable && status === "running" && isStaticAgentRunPlanNodeId(nodeId) &&
      targetNode?.status !== "completed" &&
      !preparedPlan.scheduling?.runnableNodeIds.includes(nodeId)) {
      throw new PlatformAgentError(`agent plan node ${nodeId} is not runnable: ${JSON.stringify({
        readyNodeIds: preparedPlan.readiness?.readyNodeIds ?? [],
        waitingNodeIds: preparedPlan.readiness?.waitingNodeIds ?? [],
        blockedNodeIds: preparedPlan.readiness?.blockedNodeIds ?? [],
        runningNodeIds: preparedPlan.readiness?.runningNodeIds ?? []
      })}`, 409);
    }
    const updatedPlan = withAgentRunPlanScheduling({
      ...preparedPlan,
      currentNodeId: status === "running" ? nodeId : preparedPlan.currentNodeId === nodeId ? undefined : preparedPlan.currentNodeId,
      nodes: preparedPlan.nodes.map((node) => {
        if (node.nodeId === nodeId) {
          return {
            ...node,
            ...definedPatch,
            status,
            message,
            ...(status === "running" && !node.startedAt ? { startedAt: updatedAt } : {}),
            ...(status === "completed" || status === "failed" || status === "canceled" ? { completedAt: updatedAt } : {})
          };
        }
        if (nodeId === "agent-plan:final" && status === "completed" && node.nodeId === "agent-plan:model" && node.status === "running") {
          return {
            ...node,
            status: "completed",
            completedAt: updatedAt,
            message: "Model turn completed before final answer."
          };
        }
        return node;
      })
    });
    return {
      ...progress,
      plan: updatedPlan
    };
  }

  function isStaticAgentRunPlanNodeId(nodeId: string): boolean {
    return [
      "agent-plan:validate",
      "agent-plan:runtime",
      "agent-plan:schema",
      "agent-plan:memory",
      "agent-plan:model",
      "agent-plan:tools",
      "agent-plan:post-query",
      "agent-plan:final",
      "agent-plan:context",
      "agent-plan:persist"
    ].includes(nodeId);
  }

  function prepareAgentRunPlanNodesForRunnableStart(
    nodes: PlatformAgentJobPlanNode[],
    targetNodeId: string,
    updatedAt: string
  ): PlatformAgentJobPlanNode[] {
    return nodes.map((node) => {
      if (node.status !== "pending" && node.status !== "running") return node;
      if ((targetNodeId === "agent-plan:tools" || isPlatformAgentDynamicToolNodeId(targetNodeId)) &&
        node.nodeId === "agent-plan:model") {
        return completedSkippedAgentRunPlanNode(node, updatedAt, "Model turn completed before tool execution.");
      }
      if ((targetNodeId === "agent-plan:tools" || isPlatformAgentDynamicToolNodeId(targetNodeId)) &&
        isPlatformAgentDynamicModelTurnNodeId(node.nodeId)) {
        return completedSkippedAgentRunPlanNode(node, updatedAt, "Model turn completed before tool execution.");
      }
      if ((targetNodeId === "agent-plan:schema" || targetNodeId === "agent-plan:memory" ||
        targetNodeId === "agent-plan:model" || isPlatformAgentDynamicModelTurnNodeId(targetNodeId)) &&
        node.nodeId === "agent-plan:runtime") {
        return completedSkippedAgentRunPlanNode(node, updatedAt, "Runtime aggregation started before detailed runtime nodes.");
      }
      if ((targetNodeId === "agent-plan:model" || isPlatformAgentDynamicModelTurnNodeId(targetNodeId)) &&
        node.nodeId === "agent-plan:schema") {
        return completedSkippedAgentRunPlanNode(node, updatedAt, "No ontology schema context collection was required before model execution.");
      }
      if ((targetNodeId === "agent-plan:model" || isPlatformAgentDynamicModelTurnNodeId(targetNodeId)) &&
        node.nodeId === "agent-plan:memory") {
        return completedSkippedAgentRunPlanNode(node, updatedAt, "No long-turn memory retrieval was required before model execution.");
      }
      if (targetNodeId === "agent-plan:post-query" && node.nodeId === "agent-plan:tools") {
        return completedSkippedAgentRunPlanNode(node, updatedAt, "No model-requested tools were required before post-query commands.");
      }
      if (targetNodeId === "agent-plan:post-query" && node.nodeId === "agent-plan:model") {
        return completedSkippedAgentRunPlanNode(node, updatedAt, "Model turn completed before post-query commands.");
      }
      if (targetNodeId === "agent-plan:final" && (node.nodeId === "agent-plan:tools" || node.nodeId === "agent-plan:post-query")) {
        return completedSkippedAgentRunPlanNode(node, updatedAt, node.nodeId === "agent-plan:tools"
          ? "No model-requested tools were required before final answer synthesis."
          : "No post-query commands were required before final answer synthesis.");
      }
      if (targetNodeId === "agent-plan:final" && node.nodeId === "agent-plan:model") {
        return completedSkippedAgentRunPlanNode(node, updatedAt, "Model turn completed before final answer synthesis.");
      }
      if (targetNodeId === "agent-plan:final" && isPlatformAgentDynamicModelTurnNodeId(node.nodeId)) {
        return completedSkippedAgentRunPlanNode(node, updatedAt, "Model turn completed before final answer synthesis.");
      }
      if (targetNodeId === "agent-plan:final" && isPlatformAgentDynamicToolBatchNodeId(node.nodeId)) {
        return completedSkippedAgentRunPlanNode(node, updatedAt, "Model-requested tool batch completed before final answer synthesis.");
      }
      if (targetNodeId === "agent-plan:persist") {
        if (node.nodeId === "agent-plan:runtime") {
          return completedSkippedAgentRunPlanNode(node, updatedAt, "Runtime aggregation completed before persistence.");
        }
        if (node.nodeId === "agent-plan:schema") {
          return completedSkippedAgentRunPlanNode(node, updatedAt, "Ontology schema context collection completed before persistence.");
        }
        if (node.nodeId === "agent-plan:memory") {
          return completedSkippedAgentRunPlanNode(node, updatedAt, "Long-turn memory retrieval completed before persistence.");
        }
        if (node.nodeId === "agent-plan:model") {
          return completedSkippedAgentRunPlanNode(node, updatedAt, "Model turn completed before persistence.");
        }
        if (isPlatformAgentDynamicModelTurnNodeId(node.nodeId)) {
          return completedSkippedAgentRunPlanNode(node, updatedAt, "Model turn completed before persistence.");
        }
        if (isPlatformAgentDynamicToolBatchNodeId(node.nodeId)) {
          return completedSkippedAgentRunPlanNode(node, updatedAt, "Model-requested tool batch completed before persistence.");
        }
        if (node.nodeId === "agent-plan:tools") {
          return completedSkippedAgentRunPlanNode(node, updatedAt, "No model-requested tools were required before persistence.");
        }
        if (node.nodeId === "agent-plan:post-query") {
          return completedSkippedAgentRunPlanNode(node, updatedAt, "No post-query commands were required before persistence.");
        }
        if (node.nodeId === "agent-plan:final") {
          return completedSkippedAgentRunPlanNode(node, updatedAt, "Final answer synthesis completed before persistence.");
        }
        if (node.nodeId === "agent-plan:context") {
          return completedSkippedAgentRunPlanNode(node, updatedAt, "Context compaction was not required before persistence.");
        }
      }
      return node;
    });
  }

  function completedSkippedAgentRunPlanNode(
    node: PlatformAgentJobPlanNode,
    completedAt: string,
    message: string
  ): PlatformAgentJobPlanNode {
    return {
      ...node,
      status: "completed",
      completedAt,
      message
    };
  }

  function agentRunProgressFailureNodeId(progress: PlatformAgentJobProgress | undefined): string {
    const resumableToolBatchNode = progress?.plan?.nodes.find((node) =>
      isPlatformAgentDynamicToolBatchNodeId(node.nodeId) &&
      node.status !== "completed" &&
      node.status !== "canceled"
    );
    const runningDynamicTurnNode = progress?.plan?.nodes.find((node) =>
      node.status === "running" &&
      (isPlatformAgentDynamicModelTurnNodeId(node.nodeId) || isPlatformAgentDynamicToolBatchNodeId(node.nodeId))
    );
    if (runningDynamicTurnNode) return runningDynamicTurnNode.nodeId;
    const runningDynamicNode = progress?.plan?.nodes.find((node) =>
      node.status === "running" &&
      isPlatformAgentDynamicRuntimeNodeId(node.nodeId)
    );
    if (runningDynamicNode && isPlatformAgentDynamicToolCallNodeId(runningDynamicNode.nodeId) && resumableToolBatchNode) {
      return resumableToolBatchNode.nodeId;
    }
    if (runningDynamicNode) return runningDynamicNode.nodeId;
    const failedDynamicTurnNode = progress?.plan?.nodes.find((node) =>
      node.status === "failed" &&
      (isPlatformAgentDynamicModelTurnNodeId(node.nodeId) || isPlatformAgentDynamicToolBatchNodeId(node.nodeId))
    );
    if (failedDynamicTurnNode) return failedDynamicTurnNode.nodeId;
    const failedDynamicNode = progress?.plan?.nodes.find((node) =>
      node.status === "failed" &&
      isPlatformAgentDynamicRuntimeNodeId(node.nodeId)
    );
    if (failedDynamicNode && isPlatformAgentDynamicToolCallNodeId(failedDynamicNode.nodeId) && resumableToolBatchNode) {
      return resumableToolBatchNode.nodeId;
    }
    if (failedDynamicNode) return failedDynamicNode.nodeId;
    if (progress?.plan?.currentNodeId) return progress.plan.currentNodeId;
    const currentStepId = progress?.currentStepId;
    const stepNodeId = currentStepId ? agentRunPlanNodeIdForStep(currentStepId) : undefined;
    return stepNodeId ?? "agent-plan:model";
  }

  function markAgentRunJobPlanFailure(
    progress: PlatformAgentJobProgress,
    message: string,
    retryable: boolean,
    failedAt: string,
    attempt: number,
    maxAttempts: number,
    compactionPatch: AgentRunContextCompactionPatch = {}
  ): PlatformAgentJobProgress {
    const nodeId = agentRunProgressFailureNodeId(progress);
    const plan = progress.plan ?? initialAgentRunJobPlan(failedAt);
    const failedPlan = withAgentRunPlanScheduling({
      ...plan,
      updatedAt: failedAt,
      currentNodeId: undefined,
      resumeHint: {
        nodeId,
        retryable,
        reason: message,
        attempt,
        maxAttempts,
        updatedAt: failedAt
      },
      nodes: plan.nodes.map((node) => node.nodeId === nodeId || node.nodeId === agentRunPlanFailureParentNodeId(nodeId)
        || (isPlatformAgentDynamicToolBatchNodeId(nodeId) && isPlatformAgentDynamicToolCallNodeId(node.nodeId) && node.status === "running")
        || (node.nodeId === "agent-plan:runtime" && agentRunPlanRuntimeNodeFailureAffectsAggregate(nodeId))
        ? failedAgentRunPlanNode(node, message, retryable, failedAt, attempt, maxAttempts)
        : node)
    });
    const failedProgress: PlatformAgentJobProgress = {
      ...progress,
      plan: failedPlan
    };
    return compactAgentRunJobContext(failedProgress, message, failedAt, retryable, compactionPatch);
  }

  function agentRunPlanFailureParentNodeId(nodeId: string): string | undefined {
    if (isPlatformAgentDynamicModelTurnNodeId(nodeId)) return "agent-plan:model";
    if (isPlatformAgentDynamicToolNodeId(nodeId)) return "agent-plan:tools";
    return undefined;
  }

  function agentRunPlanRuntimeNodeFailureAffectsAggregate(nodeId: string): boolean {
    return isPlatformAgentDynamicRuntimeNodeId(nodeId) ||
      [
        "agent-plan:schema",
        "agent-plan:memory",
        "agent-plan:model",
        "agent-plan:tools",
        "agent-plan:post-query",
        "agent-plan:final"
      ].includes(nodeId);
  }

  function failedAgentRunPlanNode(
    node: PlatformAgentJobPlanNode,
    message: string,
    retryable: boolean,
    failedAt: string,
    attempt: number,
    maxAttempts: number
  ): PlatformAgentJobPlanNode {
    return {
      ...node,
      status: retryable ? "pending" : "failed",
      completedAt: failedAt,
      message,
      failure: {
        message,
        retryable,
        attempt,
        maxAttempts,
        failedAt
      }
    };
  }

  function initialAgentRunJobProgress(updatedAt: string): PlatformAgentJobProgress {
    const steps: PlatformAgentJobProgress["steps"] = [{
      stepId: "agent-run:validate",
      kind: "agent_run_validation",
      status: "pending",
      label: "Validate published agent scope and ontology",
      index: 0,
      total: 3
    }, {
      stepId: "agent-run:runtime",
      kind: "agent_run_runtime",
      status: "pending",
      label: "Execute model and configured tools",
      index: 1,
      total: 3
    }, {
      stepId: "agent-run:persist",
      kind: "agent_run_persist",
      status: "pending",
      label: "Persist run result",
      index: 2,
      total: 3
    }];
    return progressWithCounts(appendProgressEvent({
      stage: "queued",
      message: "Queued published agent run job.",
      updatedAt,
      totalSteps: steps.length,
      completedSteps: 0,
      failedSteps: 0,
      steps,
      plan: initialAgentRunJobPlan(updatedAt)
    }, {
      createdAt: updatedAt,
      stage: "queued",
      message: "Queued published agent run job."
    }));
  }

  function updateAgentRunJobProgressStep(
    progress: PlatformAgentJobProgress | undefined,
    stepId: string,
    status: PlatformAgentJobProgress["steps"][number]["status"],
    stage: PlatformAgentJobProgress["stage"],
    message: string,
    updatedAt: string,
    metadata?: Record<string, unknown>
  ): PlatformAgentJobProgress {
    const base = progress ?? initialAgentRunJobProgress(updatedAt);
    let next = progressWithCounts(appendProgressEvent({
      ...base,
      stage,
      message,
      updatedAt,
      currentStepId: status === "running" ? stepId : undefined,
      steps: base.steps.map((step) => step.stepId === stepId
        ? {
          ...step,
          status,
          message,
          ...(status === "running" && !step.startedAt ? { startedAt: updatedAt } : {}),
          ...(status === "completed" || status === "failed" || status === "canceled" ? { completedAt: updatedAt } : {})
        }
        : step)
    }, {
      createdAt: updatedAt,
      stage,
      message,
      stepId,
      stepStatus: status,
      ...(metadata ? { metadata } : {})
    }));
    const planNodeId = agentRunPlanNodeIdForStep(stepId);
    if (planNodeId) {
      next = updateAgentRunJobPlanNode(next, planNodeId, status, message, updatedAt, {}, {
        requireRunnable: status === "running"
      });
    }
    return next;
  }

  function completeSuccessfulAgentRunJobProgress(
    progress: PlatformAgentJobProgress,
    completedAt: string
  ): PlatformAgentJobProgress {
    if (!progress.plan) return progress;
    return {
      ...progress,
      contextCompaction: progress.contextCompaction ?? {
        version: 1,
        status: "not_required",
        updatedAt: completedAt,
        sourceEventCount: progress.events?.length ?? 0,
        retainedEventCount: 0,
        budget: contextCompactionPolicy
      },
      plan: withAgentRunPlanScheduling({
        ...progress.plan,
        updatedAt: completedAt,
        currentNodeId: undefined,
        nodes: progress.plan.nodes.map((node) => node.status === "pending" || node.status === "running"
          ? {
              ...node,
              status: "completed",
              completedAt,
              message: node.nodeId === "agent-plan:context"
                ? "Context compaction was not required for the successful attempt."
                : "Plan node was not required after successful completion."
            }
          : node)
      })
    };
  }

  function cancelAgentRunJobProgress(
    progress: PlatformAgentJobProgress | undefined,
    canceledAt: string,
    reason: string
  ): PlatformAgentJobProgress | undefined {
    if (!progress) return undefined;
    return progressWithCounts(appendProgressEvent({
      ...progress,
      ...(progress.plan
        ? {
            plan: withAgentRunPlanScheduling({
              ...progress.plan,
              updatedAt: canceledAt,
              currentNodeId: undefined,
              nodes: progress.plan.nodes.map((node) => node.status === "pending" || node.status === "running"
                ? {
                  ...node,
                  status: "canceled",
                  completedAt: canceledAt,
                  message: reason
                }
                : node)
            })
          }
        : {}),
      stage: "canceled",
      message: reason,
      updatedAt: canceledAt,
      currentStepId: undefined,
      steps: progress.steps.map((step) => step.status === "pending" || step.status === "running"
        ? {
          ...step,
          status: "canceled",
          completedAt: canceledAt,
          message: reason
        }
        : step)
    }, {
      createdAt: canceledAt,
      stage: "canceled",
      message: reason
    }));
  }

  return {
    initialAgentRunJobPlan,
    withAgentRunPlanScheduling,
    agentRunPlanNodeIdForRuntimeKind,
    agentRunModelTurnPlanNodeId,
    agentRunToolCallPlanNodeId,
    agentRunPlanNodeKindForRuntimePhase,
    compactAgentRunJobContext,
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
  };
}

export {
  appendProgressEvent,
  canceledHarnessSuiteProgress,
  ensureHarnessSuiteJobProgress,
  initialHarnessSuiteJobProgress,
  progressWithCounts,
  updateHarnessSuiteCaseProgress,
  updateHarnessSuiteProgressStage
} from "./platform_agent_job_progress_events.js";
