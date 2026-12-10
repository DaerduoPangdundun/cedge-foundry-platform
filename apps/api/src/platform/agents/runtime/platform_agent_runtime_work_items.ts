import type {
  PlatformAgentJobRuntimeContinuationWorkItem,
  PlatformAgentJobRuntimeDynamicSubplanWorkItem
} from "#shared/agents";
import {
  assistantToolCallMessage
} from "./platform_agent_runtime_messages.js";
import {
  runAgentModelToolCallBatch,
  runAgentModelToolCallWorkItem
} from "./platform_agent_runtime_tool_calls.js";
import type {
  AgentModelToolCallBatchResult,
  AgentModelToolCallCheckpoint,
  AgentModelToolCallWorkItemResult,
  AgentModelToolLoopContinuationWorkItemsResult,
  AgentModelToolLoopDurableDynamicSubplanWorkItemsResult,
  AgentModelToolLoopRuntimeInput,
  AgentStandaloneDynamicSubplanWorkItemsResult
} from "./platform_agent_runtime_types.js";

function resumeRuntimeSessionModelResponse(
  input: AgentModelToolLoopRuntimeInput,
  checkpoint: AgentModelToolCallCheckpoint
): void {
  input.hooks?.kernel?.service("session.events")?.resumeModelResponse({
    step: checkpoint.turn,
    messages: input.messages,
    content: checkpoint.content ?? "",
    ...(checkpoint.finishReason ? { finishReason: checkpoint.finishReason } : {}),
    toolCalls: checkpoint.toolCalls
  });
}

export async function runAgentModelToolLoopContinuationWorkItems(
  input: AgentModelToolLoopRuntimeInput & {
    workItems: PlatformAgentJobRuntimeContinuationWorkItem[];
  }
): Promise<AgentModelToolLoopContinuationWorkItemsResult> {
  const executedWorkItems: PlatformAgentJobRuntimeContinuationWorkItem[] = [];
  const modelTurnWorkItem = input.workItems.find((item) => item.kind === "model_turn");
  let startTurn = modelTurnWorkItem
    ? Math.max(1, Math.floor(modelTurnWorkItem.turn))
    : undefined;
  const toolBatchWorkItem = input.workItems.find((item) => item.kind === "tool_batch");
  let toolBatch: AgentModelToolCallBatchResult | undefined;
  let toolCall: AgentModelToolCallWorkItemResult | undefined;
  if (toolBatchWorkItem) {
    const checkpoint = input.hooks?.resumeContext?.summary?.modelToolCallCheckpoints?.find((candidate) =>
      candidate.turn === toolBatchWorkItem.turn
    );
    if (checkpoint?.toolCalls.length) {
      resumeRuntimeSessionModelResponse(input, checkpoint);
      toolBatch = await runAgentModelToolCallBatch({
        result: {
          content: checkpoint.content ?? "",
          finishReason: checkpoint.finishReason ?? "tool_calls",
          toolCalls: checkpoint.toolCalls
        },
        turn: checkpoint.turn,
        draft: input.draft,
        input: input.userInput,
        variables: input.variables,
        request: input.request,
        tools: input.tools,
        providerNameToToolName: input.providerNameToToolName,
        bindingByToolName: input.bindingByToolName,
        descriptorByToolName: input.descriptorByToolName,
        messages: input.messages,
        toolCalls: input.toolCalls,
        trace: input.trace,
        runtimeBudget: input.runtimeBudget,
        hooks: input.hooks
      });
      executedWorkItems.push(toolBatchWorkItem);
      startTurn = Math.max(startTurn ?? 1, checkpoint.turn + 1);
    }
  }
  const toolCallWorkItem = input.workItems.find((item) => item.kind === "tool_call");
  if (!toolBatch && toolCallWorkItem) {
    const checkpoint = runtimeDynamicToolCallCheckpoint(
      toolCallWorkItem.nodeId,
      input.hooks?.resumeContext?.summary?.modelToolCallCheckpoints,
      input.providerNameToToolName
    );
    if (checkpoint && checkpoint.toolCalls.length === 1) {
      resumeRuntimeSessionModelResponse(input, checkpoint);
      const result = {
        content: checkpoint.content ?? "",
        finishReason: checkpoint.finishReason ?? "tool_calls",
        toolCalls: checkpoint.toolCalls
      };
      input.messages.push(assistantToolCallMessage(result));
      toolCall = await runAgentModelToolCallWorkItem({
        result,
        turn: checkpoint.turn,
        draft: input.draft,
        input: input.userInput,
        variables: input.variables,
        request: input.request,
        tools: input.tools,
        providerNameToToolName: input.providerNameToToolName,
        bindingByToolName: input.bindingByToolName,
        descriptorByToolName: input.descriptorByToolName,
        messages: input.messages,
        toolCalls: input.toolCalls,
        trace: input.trace,
        runtimeBudget: input.runtimeBudget,
        hooks: input.hooks
      }, checkpoint.toolCalls[0]);
      executedWorkItems.push(toolCallWorkItem);
      startTurn = Math.max(startTurn ?? 1, checkpoint.turn + 1);
    }
  }
  if (modelTurnWorkItem) {
    executedWorkItems.push(modelTurnWorkItem);
  }
  return {
    ...(startTurn ? { startTurn } : {}),
    executedWorkItems,
    ...(toolBatch ? { toolBatch } : {}),
    ...(toolCall ? { toolCall } : {})
  };
}

export async function runAgentModelToolLoopDurableDynamicSubplanWorkItems(
  input: AgentModelToolLoopRuntimeInput & {
    workItems: PlatformAgentJobRuntimeDynamicSubplanWorkItem[];
  }
): Promise<AgentModelToolLoopDurableDynamicSubplanWorkItemsResult> {
  const executedWorkItems: PlatformAgentJobRuntimeDynamicSubplanWorkItem[] = [];
  const modelTurnWorkItem = input.workItems.find((item) => item.kind === "model_turn");
  const modelTurn = runtimeDynamicModelTurnNumber(modelTurnWorkItem?.nodeId);
  const toolBatchWorkItem = input.workItems.find((item) => item.kind === "tool_batch");
  const toolBatchTurn = runtimeDynamicToolBatchTurnNumber(toolBatchWorkItem?.nodeId);
  let toolBatch: AgentModelToolCallBatchResult | undefined;
  let toolCall: AgentModelToolCallWorkItemResult | undefined;
  let startTurn = modelTurn;
  if (toolBatchWorkItem && toolBatchTurn !== undefined && modelTurn === undefined) {
    const checkpoint = input.hooks?.resumeContext?.summary?.modelToolCallCheckpoints?.find((candidate) =>
      candidate.turn === toolBatchTurn
    );
    if (checkpoint?.toolCalls.length) {
      resumeRuntimeSessionModelResponse(input, checkpoint);
      toolBatch = await runAgentModelToolCallBatch({
        result: {
          content: checkpoint.content ?? "",
          finishReason: checkpoint.finishReason ?? "tool_calls",
          toolCalls: checkpoint.toolCalls
        },
        turn: checkpoint.turn,
        draft: input.draft,
        input: input.userInput,
        variables: input.variables,
        request: input.request,
        tools: input.tools,
        providerNameToToolName: input.providerNameToToolName,
        bindingByToolName: input.bindingByToolName,
        descriptorByToolName: input.descriptorByToolName,
        messages: input.messages,
        toolCalls: input.toolCalls,
        trace: input.trace,
        runtimeBudget: input.runtimeBudget,
        hooks: input.hooks
      });
      executedWorkItems.push(toolBatchWorkItem);
      startTurn = checkpoint.turn + 1;
    }
  }
  const toolCallWorkItem = input.workItems.find((item) => item.kind === "tool_call");
  if (!toolBatch && toolCallWorkItem && modelTurn === undefined) {
    const checkpoint = runtimeDynamicToolCallCheckpoint(
      toolCallWorkItem.nodeId,
      input.hooks?.resumeContext?.summary?.modelToolCallCheckpoints,
      input.providerNameToToolName
    );
    if (checkpoint && checkpoint.toolCalls.length === 1) {
      resumeRuntimeSessionModelResponse(input, checkpoint);
      const result = {
        content: checkpoint.content ?? "",
        finishReason: checkpoint.finishReason ?? "tool_calls",
        toolCalls: checkpoint.toolCalls
      };
      input.messages.push(assistantToolCallMessage(result));
      toolCall = await runAgentModelToolCallWorkItem({
        result,
        turn: checkpoint.turn,
        draft: input.draft,
        input: input.userInput,
        variables: input.variables,
        request: input.request,
        tools: input.tools,
        providerNameToToolName: input.providerNameToToolName,
        bindingByToolName: input.bindingByToolName,
        descriptorByToolName: input.descriptorByToolName,
        messages: input.messages,
        toolCalls: input.toolCalls,
        trace: input.trace,
        runtimeBudget: input.runtimeBudget,
        hooks: input.hooks
      }, checkpoint.toolCalls[0]);
      executedWorkItems.push(toolCallWorkItem);
      startTurn = checkpoint.turn + 1;
    }
  }
  if (modelTurnWorkItem && modelTurn !== undefined) {
    executedWorkItems.push(modelTurnWorkItem);
  }
  return {
    ...(startTurn !== undefined ? { startTurn } : {}),
    executedWorkItems,
    ...(toolBatch ? { toolBatch } : {}),
    ...(toolCall ? { toolCall } : {})
  };
}

export async function runAgentStandaloneDynamicSubplanWorkItems(
  input: AgentModelToolLoopRuntimeInput & {
    workItems: PlatformAgentJobRuntimeDynamicSubplanWorkItem[];
  }
): Promise<AgentStandaloneDynamicSubplanWorkItemsResult> {
  if (!input.workItems.length) {
    return {
      status: "not_standalone",
      reason: "no_work_items",
      executedWorkItems: []
    };
  }
  if (input.workItems.some((item) => item.kind === "model_turn")) {
    return {
      status: "not_standalone",
      reason: "requires_model_loop_context",
      executedWorkItems: []
    };
  }
  const result = await runAgentModelToolLoopDurableDynamicSubplanWorkItems(input);
  if (!result.executedWorkItems.length) {
    return {
      status: "not_standalone",
      reason: "requires_model_tool_call_payload",
      executedWorkItems: []
    };
  }
  await input.hooks?.progress?.({
    phase: "tool_call",
    status: "completed",
    message: "Executed standalone dynamic subplan tool work items.",
    metadata: {
      kind: "standalone_dynamic_subplan_execution",
      workItems: result.executedWorkItems,
      toolBatchWorkItems: result.executedWorkItems.filter((item) => item.kind === "tool_batch").length,
      toolCallWorkItems: result.executedWorkItems.filter((item) => item.kind === "tool_call").length
    }
  });
  return {
    status: "executed",
    ...result
  };
}

function runtimeDynamicModelTurnNumber(nodeId: string | undefined): number | undefined {
  if (!nodeId?.startsWith("agent-plan:model:turn:")) return undefined;
  const turn = Number.parseInt(nodeId.slice("agent-plan:model:turn:".length), 10);
  return Number.isFinite(turn) && turn > 0 ? turn : undefined;
}

function runtimeDynamicToolBatchTurnNumber(nodeId: string | undefined): number | undefined {
  if (!nodeId?.startsWith("agent-plan:tools:turn:")) return undefined;
  const turn = Number.parseInt(nodeId.slice("agent-plan:tools:turn:".length), 10);
  return Number.isFinite(turn) && turn > 0 ? turn : undefined;
}

function runtimeDynamicToolCallCheckpoint(
  nodeId: string,
  checkpoints: AgentModelToolCallCheckpoint[] | undefined,
  providerNameToToolName: Map<string, string>
): AgentModelToolCallCheckpoint | undefined {
  if (!nodeId.startsWith("agent-plan:tool:")) return undefined;
  const parts = nodeId.slice("agent-plan:tool:".length).split(":").filter(Boolean);
  const nodeToolName = parts[0];
  const nodeToolCallId = parts[1];
  if (!nodeToolName && !nodeToolCallId) return undefined;
  return checkpoints?.find((checkpoint) =>
    checkpoint.toolCalls.some((call) => {
      const platformToolName = providerNameToToolName.get(call.name);
      return (!nodeToolName ||
        runtimeDynamicToolNodeIdPart(call.name) === nodeToolName ||
        (platformToolName ? runtimeDynamicToolNodeIdPart(platformToolName) === nodeToolName : false)) &&
        (!nodeToolCallId || runtimeDynamicToolNodeIdPart(call.id) === nodeToolCallId);
    })
  );
}

function runtimeDynamicToolNodeIdPart(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9_.:-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);
}
