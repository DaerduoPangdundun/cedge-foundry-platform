import {
  type ChatCompletionResponseFormat,
  type ChatCompletionUsage,
  type ChatMessage,
  type LlmToolCall,
  type LlmToolDefinition
} from "#agent";
import type {
  PlatformAgentDraftRecord,
  PlatformAgentJobPlan,
  PlatformAgentTraceEvent
} from "#shared/agents";
import { platformAgentJobRuntimeContinuationWorkItems } from "#shared/agents";
import {
  createPlatformAgentModelToolLoopTurnSubplan,
  executePlatformAgentPlanDag,
  platformAgentRuntimeContinuationDispatch,
  type PlatformAgentPlanDagExecutionOptions
} from "./platform_agent_plan_dag.js";
import {
  addUsage,
  assertEstimatedCostBudget,
  assertProviderTokenRateLimit,
  assertTokenBudget,
  estimateLlmCost,
  usageIfObserved,
  type AgentLlmCost,
  type AgentModelRateLimits,
  type NormalizedAgentRuntimeBudget
} from "./platform_agent_runtime_limits.js";
import {
  finalAgentAnswer,
  looksLikeToolCallMarkup,
  stagedToolDefinitionsForModel
} from "./platform_agent_runtime_messages.js";
import { platformAgentOutputResponseFormat } from "./platform_agent_output_contract.js";
import {
  runAgentModelToolCallBatch
} from "./platform_agent_runtime_tool_calls.js";
import {
  nowIso,
  recordValue,
  runAgentPostQueryCommands,
  runtimeCheckpoint,
  runtimeProgress,
  traceEvent
} from "./platform_agent_runtime_tools.js";
import type {
  AgentChatClient,
  AgentFinalAnswerSynthesisResult,
  AgentModelCompletionTurnResult,
  AgentModelToolCallBatchResult,
  AgentModelToolLoopFinalCandidate,
  AgentModelToolLoopRuntimeDagResult,
  AgentModelToolLoopRuntimeInput,
  AgentModelToolLoopRuntimeResult,
  AgentModelToolLoopTurnDagResult,
  AgentModelToolLoopTurnInput,
  AgentModelToolLoopTurnResult,
  AgentRuntimeErrorSynthesisResult,
  AgentToolCallPreview,
  PlatformAgentRuntimeHooks
} from "./platform_agent_runtime_types.js";
import {
  runAgentModelToolLoopContinuationWorkItems,
  runAgentModelToolLoopDurableDynamicSubplanWorkItems,
  runAgentStandaloneDynamicSubplanWorkItems
} from "./platform_agent_runtime_work_items.js";

const MODEL_TURN_CONTENT_PREVIEW_LIMIT = 8_000;
const MODEL_TURN_REASONING_PREVIEW_LIMIT = 4_000;
const MODEL_TURN_TOOL_ARGUMENT_PREVIEW_LIMIT = 4_000;

function compactModelTurnText(value: string | undefined, limit: number): string | undefined {
  if (!value) return undefined;
  return value.length <= limit ? value : `${value.slice(0, limit)}...`;
}

function compactModelTurnArguments(value: Record<string, unknown>): unknown {
  try {
    const serialized = JSON.stringify(value);
    if (serialized.length <= MODEL_TURN_TOOL_ARGUMENT_PREVIEW_LIMIT) return recordValue(value);
    return {
      truncated: true,
      preview: serialized.slice(0, MODEL_TURN_TOOL_ARGUMENT_PREVIEW_LIMIT)
    };
  } catch {
    return {
      unavailable: "non_serializable_arguments"
    };
  }
}

function modelTurnTraceToolCall(call: LlmToolCall): Record<string, unknown> {
  return {
    id: call.id,
    name: call.name,
    arguments: compactModelTurnArguments(call.arguments),
    ...(call.rawArguments ? { rawArguments: compactModelTurnText(call.rawArguments, MODEL_TURN_TOOL_ARGUMENT_PREVIEW_LIMIT) } : {})
  };
}

export async function runAgentModelCompletionTurn(input: {
  client: AgentChatClient;
  messages: ChatMessage[];
  definitions: LlmToolDefinition[];
  toolChoice: "auto" | "none";
  responseFormat?: ChatCompletionResponseFormat;
  turn: number;
  progressMessage: string;
  accumulatedUsage: Required<ChatCompletionUsage>;
  providerCalls: number;
  runtimeBudget: NormalizedAgentRuntimeBudget;
  trace?: PlatformAgentTraceEvent[];
  rateLimits?: AgentModelRateLimits;
  pricing?: {
    currency?: string;
    inputUsdPerMillionTokens?: number;
    outputUsdPerMillionTokens?: number;
  };
  stagedToolNames?: string[];
  configuredToolNames?: string[];
  hooks?: PlatformAgentRuntimeHooks;
  reserveProviderCall: () => Promise<number>;
  releaseProviderCall: () => Promise<void>;
  recordProviderUsage: (usage: ChatCompletionUsage | undefined, cost: AgentLlmCost | undefined) => Promise<void>;
}): Promise<AgentModelCompletionTurnResult> {
  await runtimeCheckpoint(input.hooks);
  await runtimeProgress(input.hooks, {
    phase: "model_turn",
    status: "running",
    turn: input.turn,
    message: input.progressMessage,
    ...(input.stagedToolNames || input.configuredToolNames ? {
      metadata: {
        configuredToolCount: input.configuredToolNames?.length ?? input.stagedToolNames?.length ?? 0,
        configuredToolNames: input.configuredToolNames ?? input.stagedToolNames ?? [],
        stagedToolCount: input.stagedToolNames?.length ?? 0,
        stagedToolNames: input.stagedToolNames ?? []
      }
    } : {})
  });
  const runtimeSession = input.hooks?.kernel?.service("session.events");
  const configuredToolNames = input.configuredToolNames ?? input.stagedToolNames ?? [];
  const stagedToolNames = input.stagedToolNames ?? [];
  runtimeSession?.startModelRequest({
    step: input.turn,
    messages: input.messages,
    configuredToolNames,
    stagedToolNames
  });
  await input.hooks?.kernel?.emit("model/pre-request", {
    turn: input.turn,
    messageCount: input.messages.length,
    configuredToolNames,
    stagedToolNames
  });
  let providerCalls: number;
  let result: Awaited<ReturnType<AgentChatClient["completeWithTools"]>>;
  try {
    providerCalls = await input.reserveProviderCall();
    result = await input.client.completeWithTools(input.messages, {
      tools: input.definitions,
      toolChoice: input.toolChoice,
      parallelToolCalls: false,
      ...(input.responseFormat ? { responseFormat: input.responseFormat } : {}),
      signal: input.hooks?.signal
    }).finally(input.releaseProviderCall);
  } catch (error) {
    runtimeSession?.recordModelError(input.turn, error);
    throw error;
  }
  const accumulatedUsage = addUsage(input.accumulatedUsage, result.usage);
  const observedUsage = usageIfObserved(accumulatedUsage);
  const estimatedCost = estimateLlmCost(observedUsage, input.pricing);
  runtimeSession?.recordModelResponse({
    step: input.turn,
    content: result.content,
    ...(result.reasoningContent ? { reasoningContent: result.reasoningContent } : {}),
    ...(result.finishReason ? { finishReason: result.finishReason } : {}),
    toolCalls: result.toolCalls,
    ...(result.usage ? { usage: result.usage } : {}),
    ...(estimatedCost ? { cost: estimatedCost } : {})
  });
  await input.hooks?.kernel?.emit("model/post-response", {
    turn: input.turn,
    ...(result.finishReason ? { finishReason: result.finishReason } : {}),
    toolCallCount: result.toolCalls.length
  });
  assertTokenBudget(accumulatedUsage, input.runtimeBudget);
  assertProviderTokenRateLimit(accumulatedUsage, input.rateLimits);
  assertEstimatedCostBudget(estimatedCost, input.runtimeBudget);
  await input.recordProviderUsage(result.usage, estimatedCost);
  await runtimeProgress(input.hooks, {
    phase: "model_turn",
    status: "completed",
    turn: input.turn,
    message: result.toolCalls.length
      ? `Model turn ${input.turn} requested ${result.toolCalls.length} tool call(s).`
      : `Model turn ${input.turn} returned an answer.`
  });
  input.trace?.push(traceEvent("model_turn", result.toolCalls.length
    ? `Model turn ${input.turn} requested ${result.toolCalls.length} tool call(s).`
    : `Model turn ${input.turn} returned an answer.`, {
    status: "completed",
    output: {
      ...(result.content ? { content: compactModelTurnText(result.content, MODEL_TURN_CONTENT_PREVIEW_LIMIT) } : {}),
      ...(result.reasoningContent ? { reasoningContent: compactModelTurnText(result.reasoningContent, MODEL_TURN_REASONING_PREVIEW_LIMIT) } : {}),
      ...(result.finishReason ? { finishReason: result.finishReason } : {}),
      toolCalls: result.toolCalls.map(modelTurnTraceToolCall)
    },
    metadata: {
      turn: input.turn,
      providerCalls,
      finishReason: result.finishReason,
      toolCallCount: result.toolCalls.length,
      toolNames: result.toolCalls.map((call) => call.name),
      ...(input.configuredToolNames ? {
        configuredToolCount: input.configuredToolNames.length,
        configuredToolNames: input.configuredToolNames
      } : {}),
      ...(input.stagedToolNames ? {
        stagedToolCount: input.stagedToolNames.length,
        stagedToolNames: input.stagedToolNames
      } : {}),
      ...(observedUsage ? { usage: observedUsage } : {}),
      ...(estimatedCost ? { cost: estimatedCost } : {})
    }
  }));
  if (result.toolCalls.length) {
    await input.hooks?.modelToolCallCheckpoint?.({
      turn: input.turn,
      ...(result.content ? { content: result.content } : {}),
      ...(result.finishReason ? { finishReason: result.finishReason } : {}),
      toolCalls: result.toolCalls.map((call) => ({
        id: call.id,
        name: call.name,
        arguments: recordValue(call.arguments)
      }))
    });
  }
  return {
    result,
    accumulatedUsage,
    providerCalls,
    ...(observedUsage ? { observedUsage } : {}),
    ...(estimatedCost ? { estimatedCost } : {})
  };
}

export async function runAgentModelToolLoopTurn(input: AgentModelToolLoopTurnInput): Promise<AgentModelToolLoopTurnResult> {
  const responseFormat = input.definitions.length === 0
    ? platformAgentOutputResponseFormat(input.draft.outputContract)
    : undefined;
  const completion = await runAgentModelCompletionTurn({
    client: input.client,
    messages: input.messages,
    definitions: input.definitions,
    toolChoice: input.toolChoice,
    ...(responseFormat ? { responseFormat } : {}),
    turn: input.turn,
    progressMessage: input.progressMessage,
    accumulatedUsage: input.accumulatedUsage,
    providerCalls: input.providerCalls,
    runtimeBudget: input.runtimeBudget,
    ...(input.rateLimits ? { rateLimits: input.rateLimits } : {}),
    ...(input.pricing ? { pricing: input.pricing } : {}),
    stagedToolNames: input.definitions.map((definition) =>
      input.providerNameToToolName.get(definition.function.name) ?? definition.function.name
    ),
    ...(input.configuredToolNames ? { configuredToolNames: input.configuredToolNames } : {}),
    trace: input.trace,
    hooks: input.hooks,
    reserveProviderCall: input.reserveProviderCall,
    releaseProviderCall: input.releaseProviderCall,
    recordProviderUsage: input.recordProviderUsage
  });
  if (!completion.result.toolCalls.length) {
    return {
      ...completion,
      hasToolCalls: false
    };
  }
  const toolBatch = await runAgentModelToolCallBatch({
    result: completion.result,
    turn: input.turn,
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
  return {
    ...completion,
    hasToolCalls: true,
    toolBatch
  };
}

export async function runAgentModelToolLoopTurnDag(input: AgentModelToolLoopTurnInput & {
  plan?: PlatformAgentJobPlan;
  maxParallelNodes?: number;
  now?: PlatformAgentPlanDagExecutionOptions["now"];
  onPlanUpdate?: PlatformAgentPlanDagExecutionOptions["onPlanUpdate"];
}): Promise<AgentModelToolLoopTurnDagResult> {
  const modelNodeId = `agent-plan:model:turn:${input.turn}`;
  const toolNodeId = `agent-plan:tools:turn:${input.turn}`;
  let completion: AgentModelCompletionTurnResult | undefined;
  let toolBatch: AgentModelToolCallBatchResult | undefined;
  let runtimeError: unknown;
  const responseFormat = input.definitions.length === 0
    ? platformAgentOutputResponseFormat(input.draft.outputContract)
    : undefined;
  const dag = await executePlatformAgentPlanDag(input.plan ?? createPlatformAgentModelToolLoopTurnSubplan(input.turn, input.now?.() ?? nowIso()), {
    [modelNodeId]: async () => {
      try {
        completion = await runAgentModelCompletionTurn({
          client: input.client,
          messages: input.messages,
          definitions: input.definitions,
          toolChoice: input.toolChoice,
          ...(responseFormat ? { responseFormat } : {}),
          turn: input.turn,
          progressMessage: input.progressMessage,
          accumulatedUsage: input.accumulatedUsage,
          providerCalls: input.providerCalls,
          runtimeBudget: input.runtimeBudget,
          ...(input.rateLimits ? { rateLimits: input.rateLimits } : {}),
          ...(input.pricing ? { pricing: input.pricing } : {}),
          stagedToolNames: input.definitions.map((definition) =>
            input.providerNameToToolName.get(definition.function.name) ?? definition.function.name
          ),
          ...(input.configuredToolNames ? { configuredToolNames: input.configuredToolNames } : {}),
          trace: input.trace,
          hooks: input.hooks,
          reserveProviderCall: input.reserveProviderCall,
          releaseProviderCall: input.releaseProviderCall,
          recordProviderUsage: input.recordProviderUsage
        });
        return {
          status: "completed",
          message: `Model turn ${input.turn} completed.`
        };
      } catch (error) {
        runtimeError = error;
        throw error;
      }
    },
    [toolNodeId]: async () => {
      try {
        if (!completion) {
          throw new Error(`model turn ${input.turn} did not complete before tool batch execution`);
        }
        if (!completion.result.toolCalls.length) {
          return {
            status: "completed",
            message: `No model-requested tools were required for turn ${input.turn}.`
          };
        }
        toolBatch = await runAgentModelToolCallBatch({
          result: completion.result,
          turn: input.turn,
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
        return {
          status: "completed",
          message: `Executed ${toolBatch.executedToolCalls.length} model-requested tool call(s) for turn ${input.turn}.`
        };
      } catch (error) {
        runtimeError = error;
        throw error;
      }
    }
  }, {
    maxParallelNodes: input.maxParallelNodes ?? 1,
    stopOnFailure: true,
    ...(input.now ? { now: input.now } : {}),
    ...(input.onPlanUpdate ? { onPlanUpdate: input.onPlanUpdate } : {})
  });
  if (dag.failedNodeIds.length) {
    if (runtimeError) throw runtimeError;
    throw new Error(`agent model tool-loop turn DAG failed: ${dag.failedNodeIds.join(", ")}`);
  }
  if (!completion) {
    throw new Error(`agent model tool-loop turn DAG did not execute model turn ${input.turn}`);
  }
  return {
    ...completion,
    hasToolCalls: completion.result.toolCalls.length > 0,
    ...(toolBatch ? { toolBatch } : {}),
    dag
  };
}

export async function runAgentFinalAnswerSynthesis(input: {
  draft: PlatformAgentDraftRecord;
  userInput: string;
  toolCalls: AgentToolCallPreview[];
  trace: PlatformAgentTraceEvent[];
  content: string;
  finishReason?: string;
  turn: number;
  providerCalls: number;
  observedUsage?: ChatCompletionUsage;
  estimatedCost?: AgentLlmCost;
  runtimeBudget?: NormalizedAgentRuntimeBudget;
  toolLoopLimitReached?: boolean;
  progressMessage: string;
  traceMessage: string;
  hooks?: PlatformAgentRuntimeHooks;
}): Promise<AgentFinalAnswerSynthesisResult> {
  const resolution = finalAgentAnswer(input.draft, input.userInput, input.toolCalls, input.content);
  const completed = resolution.status === "completed";
  await runtimeProgress(input.hooks, {
    phase: "final_answer",
    status: completed ? "completed" : "failed",
    turn: input.turn,
    message: completed ? input.progressMessage : "Agent run did not produce a final model answer.",
    ...(resolution.error ? { error: resolution.error } : {})
  });
  input.trace.push(traceEvent(completed ? "model_answer" : "incomplete_run", completed ? input.traceMessage : "Agent run incomplete", {
    status: completed ? "completed" : "incomplete",
    output: resolution.answer,
    error: resolution.error,
    metadata: {
      finishReason: input.finishReason,
      turns: input.turn,
      providerCalls: input.providerCalls,
      ...(input.runtimeBudget ? { budget: input.runtimeBudget } : {}),
      ...(input.observedUsage ? { usage: input.observedUsage } : {}),
      ...(input.estimatedCost ? { cost: input.estimatedCost } : {}),
      ...(input.toolLoopLimitReached ? { toolLoopLimitReached: true } : {})
    }
  }));
  return resolution;
}

export async function runAgentRuntimeErrorSynthesis(input: {
  draft: PlatformAgentDraftRecord;
  userInput: string;
  toolCalls: AgentToolCallPreview[];
  trace: PlatformAgentTraceEvent[];
  message: string;
  progressMessage: string;
  traceMessage: string;
  hooks?: PlatformAgentRuntimeHooks;
}): Promise<AgentRuntimeErrorSynthesisResult> {
  await runtimeProgress(input.hooks, {
    phase: "runtime_error",
    status: "failed",
    message: input.progressMessage,
    error: input.message
  });
  input.trace.push(traceEvent("runtime_error", input.traceMessage, {
    status: "failed",
    error: input.message,
    metadata: {
      agentId: input.draft.agentId,
      inputLength: input.userInput.length,
      toolCallCount: input.toolCalls.length
    }
  }));
  return {
    answer: failedAgentRuntimeAnswer(input.message)
  };
}

export function failedAgentRuntimeAnswer(message: string): string {
  return [
    "Agent run failed before producing a final model answer.",
    `Error: ${message}`
  ].join("\n\n");
}

function finalAnswerContentRepairKind(result: AgentModelCompletionTurnResult["result"]): "reasoning_only" | "tool_call_markup" | undefined {
  if (result.toolCalls.length) return undefined;
  if (!result.content.trim() && result.reasoningContent?.trim()) return "reasoning_only";
  if (result.content.trim() && looksLikeToolCallMarkup(result.content)) return "tool_call_markup";
  return undefined;
}

function finalAnswerContentRepairMessages(
  messages: ChatMessage[],
  kind: "reasoning_only" | "tool_call_markup"
): ChatMessage[] {
  const reason = kind === "tool_call_markup"
    ? [
        "The previous assistant turn returned tool-call markup as plain text while tools were disabled, so the run still has no final answer to emit.",
        "Use the available tool outputs already present in this conversation and return the final answer for the user's latest request now."
      ]
    : [
        "The previous assistant turn returned reasoning metadata but no assistant message.content, so the run has no final answer to emit.",
        "Return the final answer for the user's latest request now in assistant message.content."
      ];
  return [
    ...messages,
    {
      role: "user",
      content: [
        ...reason,
        "Do not call tools. Do not include chain-of-thought, analysis, or implementation notes."
      ].join("\n")
    }
  ];
}

export async function runAgentModelToolLoopUntilFinal(input: AgentModelToolLoopRuntimeInput): Promise<AgentModelToolLoopFinalCandidate> {
  let accumulatedUsage = input.accumulatedUsage;
  let providerCalls = input.providerCalls;
  const structuredResponseFormat = platformAgentOutputResponseFormat(input.draft.outputContract);
  const continuationDispatch = platformAgentRuntimeContinuationDispatch(input.hooks?.resumeContinuation, {
    modelToolCallCheckpoints: input.hooks?.resumeContext?.summary?.modelToolCallCheckpoints
  });
  const continuationWorkItems = input.hooks?.resumeContinuationWorkItems ??
    platformAgentJobRuntimeContinuationWorkItems(continuationDispatch, []);
  const continuationWorkItemResult = await runAgentModelToolLoopContinuationWorkItems({
    ...input,
    workItems: continuationWorkItems
  });
  const standaloneDynamicSubplanWorkItemResult = await runAgentStandaloneDynamicSubplanWorkItems({
    ...input,
    workItems: input.hooks?.durableDynamicSubplanWorkItems ?? []
  });
  const durableDynamicSubplanWorkItemResult = standaloneDynamicSubplanWorkItemResult.status === "executed"
    ? standaloneDynamicSubplanWorkItemResult
    : await runAgentModelToolLoopDurableDynamicSubplanWorkItems({
        ...input,
        workItems: input.hooks?.durableDynamicSubplanWorkItems ?? []
      });
  let startTurn = continuationWorkItemResult.startTurn
    ? continuationWorkItemResult.startTurn
    : durableDynamicSubplanWorkItemResult.startTurn
    ? durableDynamicSubplanWorkItemResult.startTurn
    : input.hooks?.modelToolLoopStartTurn && Number.isFinite(input.hooks.modelToolLoopStartTurn)
    ? Math.max(1, Math.floor(input.hooks.modelToolLoopStartTurn))
    : 1;
  const updateState = (completion: AgentModelCompletionTurnResult): void => {
    accumulatedUsage = completion.accumulatedUsage;
    providerCalls = completion.providerCalls;
    input.stateChanged?.({
      accumulatedUsage,
      providerCalls
    });
  };
  const repairReasoningOnlyFinalCandidate = async (candidate: {
    result: AgentModelCompletionTurnResult["result"];
    turn: number;
    observedUsage?: ChatCompletionUsage;
    estimatedCost?: AgentLlmCost;
    toolLoopLimitReached?: boolean;
  }): Promise<AgentModelToolLoopFinalCandidate> => {
    const repairKind = finalAnswerContentRepairKind(candidate.result);
    if (!repairKind) {
      return {
        content: candidate.result.content,
        finishReason: candidate.result.finishReason,
        turn: candidate.turn,
        accumulatedUsage,
        providerCalls,
        ...(candidate.observedUsage ? { observedUsage: candidate.observedUsage } : {}),
        ...(candidate.estimatedCost ? { estimatedCost: candidate.estimatedCost } : {}),
        ...(candidate.toolLoopLimitReached ? { toolLoopLimitReached: true } : {})
      };
    }
    const completion = await runAgentModelCompletionTurn({
      client: input.client,
      messages: finalAnswerContentRepairMessages(input.messages, repairKind),
      definitions: [],
      toolChoice: "none",
      ...(structuredResponseFormat ? { responseFormat: structuredResponseFormat } : {}),
      turn: candidate.turn + 1,
      progressMessage: repairKind === "tool_call_markup"
        ? "Normalizing final answer content from tool-call markup response."
        : "Normalizing final answer content from reasoning-only model response.",
      accumulatedUsage,
      providerCalls,
      runtimeBudget: input.runtimeBudget,
      ...(input.rateLimits ? { rateLimits: input.rateLimits } : {}),
      ...(input.pricing ? { pricing: input.pricing } : {}),
      trace: input.trace,
      hooks: input.hooks,
      reserveProviderCall: input.reserveProviderCall,
      releaseProviderCall: input.releaseProviderCall,
      recordProviderUsage: input.recordProviderUsage
    });
    updateState(completion);
    return {
      content: completion.result.content,
      finishReason: completion.result.finishReason,
      turn: candidate.turn + 1,
      accumulatedUsage,
      providerCalls,
      ...(completion.observedUsage ? { observedUsage: completion.observedUsage } : {}),
      ...(completion.estimatedCost ? { estimatedCost: completion.estimatedCost } : {}),
      ...(candidate.toolLoopLimitReached ? { toolLoopLimitReached: true } : {})
    };
  };
  for (let turn = startTurn; turn <= input.runtimeBudget.maxModelTurns; turn += 1) {
    const stagedDefinitions = stagedToolDefinitionsForModel(
      input.definitions,
      input.providerNameToToolName,
      input.toolCalls,
      input.bindingByToolName
    );
    const configuredToolNames = input.definitions.map((definition) =>
      input.providerNameToToolName.get(definition.function.name) ?? definition.function.name
    );
    const stagedToolNames = stagedDefinitions.map((definition) =>
      input.providerNameToToolName.get(definition.function.name) ?? definition.function.name
    );
    const turnInput: AgentModelToolLoopTurnInput = {
      client: input.client,
      messages: input.messages,
      definitions: stagedDefinitions,
      configuredToolNames,
      toolChoice: stagedDefinitions.length ? "auto" : "none",
      turn,
      progressMessage: `Running model tool loop turn ${turn} with ${stagedDefinitions.length} staged tool definition(s): ${stagedToolNames.join(", ")}.`,
      accumulatedUsage,
      providerCalls,
      runtimeBudget: input.runtimeBudget,
      ...(input.rateLimits ? { rateLimits: input.rateLimits } : {}),
      ...(input.pricing ? { pricing: input.pricing } : {}),
      hooks: input.hooks,
      reserveProviderCall: input.reserveProviderCall,
      releaseProviderCall: input.releaseProviderCall,
      recordProviderUsage: input.recordProviderUsage,
      draft: input.draft,
      userInput: input.userInput,
      variables: input.variables,
      request: input.request,
      tools: input.tools,
      providerNameToToolName: input.providerNameToToolName,
      bindingByToolName: input.bindingByToolName,
      descriptorByToolName: input.descriptorByToolName,
      toolCalls: input.toolCalls,
      trace: input.trace
    };
    const completion = input.hooks?.modelToolLoopTurnDag
      ? await runAgentModelToolLoopTurnDag({
          ...turnInput,
          ...(input.hooks.modelToolLoopTurnDagMaxParallelNodes ? { maxParallelNodes: input.hooks.modelToolLoopTurnDagMaxParallelNodes } : {}),
          ...(input.hooks.modelToolLoopTurnDagPlanUpdate ? { onPlanUpdate: input.hooks.modelToolLoopTurnDagPlanUpdate } : {})
        })
      : await runAgentModelToolLoopTurn(turnInput);
    updateState(completion);
    const { result } = completion;
    const observedUsage = completion.observedUsage;
    const estimatedCost = completion.estimatedCost;
    if (!result.toolCalls.length) {
      return repairReasoningOnlyFinalCandidate({
        result,
        turn,
        ...(observedUsage ? { observedUsage } : {}),
        ...(estimatedCost ? { estimatedCost } : {})
      });
    }
  }
  const completion = await runAgentModelCompletionTurn({
    client: input.client,
    messages: input.messages,
    definitions: [],
    toolChoice: "none",
    ...(structuredResponseFormat ? { responseFormat: structuredResponseFormat } : {}),
    turn: input.runtimeBudget.maxModelTurns + 1,
    progressMessage: "Running final model answer after tool loop limit.",
    accumulatedUsage,
    providerCalls,
    runtimeBudget: input.runtimeBudget,
    ...(input.rateLimits ? { rateLimits: input.rateLimits } : {}),
    ...(input.pricing ? { pricing: input.pricing } : {}),
    trace: input.trace,
    hooks: input.hooks,
    reserveProviderCall: input.reserveProviderCall,
    releaseProviderCall: input.releaseProviderCall,
    recordProviderUsage: input.recordProviderUsage
  });
  updateState(completion);
  const final = completion.result;
  const observedUsage = completion.observedUsage;
  const estimatedCost = completion.estimatedCost;
  return repairReasoningOnlyFinalCandidate({
    result: final,
    turn: input.runtimeBudget.maxModelTurns + 1,
    ...(observedUsage ? { observedUsage } : {}),
    ...(estimatedCost ? { estimatedCost } : {}),
    toolLoopLimitReached: true
  });
}

export async function runAgentModelToolLoopRuntime(input: AgentModelToolLoopRuntimeInput): Promise<AgentModelToolLoopRuntimeResult> {
  const final = await runAgentModelToolLoopUntilFinal(input);
  await runAgentPostQueryCommands({
    draft: input.draft,
    userInput: input.userInput,
    variables: input.variables,
    tools: input.tools,
    bindings: input.bindings,
    toolCalls: input.toolCalls,
    trace: input.trace,
    hooks: input.hooks
  });
  const synthesized = await runAgentFinalAnswerSynthesis({
    draft: input.draft,
    userInput: input.userInput,
    toolCalls: input.toolCalls,
    trace: input.trace,
    content: final.content,
    finishReason: final.finishReason,
    turn: final.turn,
    providerCalls: final.providerCalls,
    ...(final.observedUsage ? { observedUsage: final.observedUsage } : {}),
    ...(final.estimatedCost ? { estimatedCost: final.estimatedCost } : {}),
    ...(final.toolLoopLimitReached ? { runtimeBudget: input.runtimeBudget, toolLoopLimitReached: true } : {}),
    progressMessage: final.toolLoopLimitReached
      ? "Model returned final answer after tool limit."
      : "Model returned final answer.",
    traceMessage: final.toolLoopLimitReached
      ? "Model returned final answer after tool limit"
      : "Model returned final answer",
    hooks: input.hooks
  });
  return {
    status: synthesized.status,
    answer: synthesized.answer,
    ...(synthesized.error ? { error: synthesized.error } : {}),
    accumulatedUsage: final.accumulatedUsage,
    providerCalls: final.providerCalls,
    ...(final.observedUsage ? { observedUsage: final.observedUsage } : {}),
    ...(final.estimatedCost ? { estimatedCost: final.estimatedCost } : {})
  };
}

export async function runAgentModelToolLoopRuntimeDag(input: AgentModelToolLoopRuntimeInput & {
  plan: PlatformAgentJobPlan;
  maxParallelNodes?: number;
  now?: PlatformAgentPlanDagExecutionOptions["now"];
  onPlanUpdate?: PlatformAgentPlanDagExecutionOptions["onPlanUpdate"];
}): Promise<AgentModelToolLoopRuntimeDagResult> {
  let final: AgentModelToolLoopFinalCandidate | undefined;
  let synthesized: AgentFinalAnswerSynthesisResult | undefined;
  let runtimeError: unknown;
  const dag = await executePlatformAgentPlanDag(input.plan, {
    "agent-plan:model": async () => {
      try {
        final = await runAgentModelToolLoopUntilFinal(input);
        return {
          status: "completed",
          message: final.toolLoopLimitReached
            ? "Model tool loop reached the configured turn limit."
            : "Model returned a final answer candidate."
        };
      } catch (error) {
        runtimeError = error;
        throw error;
      }
    },
    "agent-plan:post-query": async () => {
      try {
        await runAgentPostQueryCommands({
          draft: input.draft,
          userInput: input.userInput,
          variables: input.variables,
          tools: input.tools,
          bindings: input.bindings,
          toolCalls: input.toolCalls,
          trace: input.trace,
          hooks: input.hooks
        });
        return {
          status: "completed",
          message: "Post-query commands completed."
        };
      } catch (error) {
        runtimeError = error;
        throw error;
      }
    },
    "agent-plan:final": async () => {
      try {
        if (!final) {
          throw new Error("model final candidate was not produced before final synthesis");
        }
        synthesized = await runAgentFinalAnswerSynthesis({
          draft: input.draft,
          userInput: input.userInput,
          toolCalls: input.toolCalls,
          trace: input.trace,
          content: final.content,
          finishReason: final.finishReason,
          turn: final.turn,
          providerCalls: final.providerCalls,
          ...(final.observedUsage ? { observedUsage: final.observedUsage } : {}),
          ...(final.estimatedCost ? { estimatedCost: final.estimatedCost } : {}),
          ...(final.toolLoopLimitReached ? { runtimeBudget: input.runtimeBudget, toolLoopLimitReached: true } : {}),
          progressMessage: final.toolLoopLimitReached
            ? "Model returned final answer after tool limit."
            : "Model returned final answer.",
          traceMessage: final.toolLoopLimitReached
            ? "Model returned final answer after tool limit"
            : "Model returned final answer",
          hooks: input.hooks
        });
        return {
          status: "completed",
          message: synthesized.status === "completed"
            ? "Final answer synthesized."
            : "Final answer synthesis completed with incomplete run status."
        };
      } catch (error) {
        runtimeError = error;
        throw error;
      }
    }
  }, {
    maxParallelNodes: input.maxParallelNodes ?? 1,
    stopOnFailure: true,
    ...(input.now ? { now: input.now } : {}),
    ...(input.onPlanUpdate ? { onPlanUpdate: input.onPlanUpdate } : {})
  });
  if (dag.failedNodeIds.length) {
    if (runtimeError) throw runtimeError;
    throw new Error(`agent model tool-loop DAG failed: ${dag.failedNodeIds.join(", ")}`);
  }
  if (!final || synthesized === undefined) {
    throw new Error("agent model tool-loop DAG did not synthesize an answer");
  }
  return {
    status: synthesized.status,
    answer: synthesized.answer,
    ...(synthesized.error ? { error: synthesized.error } : {}),
    accumulatedUsage: final.accumulatedUsage,
    providerCalls: final.providerCalls,
    ...(final.observedUsage ? { observedUsage: final.observedUsage } : {}),
    ...(final.estimatedCost ? { estimatedCost: final.estimatedCost } : {}),
    dag
  };
}
