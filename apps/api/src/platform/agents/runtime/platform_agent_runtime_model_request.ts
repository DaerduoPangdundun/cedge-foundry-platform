import {completeChatWithExecutionBudget,type ChatCompletionResponseFormat,type ChatCompletionUsage,type ChatMessage,type LlmToolCall,type LlmToolDefinition} from "#agent";
import type {PlatformAgentTraceEvent} from "#shared/agents";
import {addUsage, annotateAgentRuntimeGovernanceBudgetError, assertEstimatedCostBudget, assertProviderTokenRateLimit, assertTokenBudget, estimateLlmCost, remainingAgentModelOutputTokens, usageIfObserved, type AgentLlmCost, type AgentModelRateLimits, type NormalizedAgentRuntimeBudget} from "./platform_agent_runtime_limits.js";
import {profileAgentModelRequest} from "../models/platform_agent_model_request_profile.js";
import {recordValue, runtimeCheckpoint, runtimeProgress, traceEvent} from "./platform_agent_runtime_tools.js";
import type {AgentChatClient, AgentModelCompletionTurnResult, PlatformAgentRuntimeHooks} from "./platform_agent_runtime_types.js";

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
  const requestProfile=profileAgentModelRequest(input.messages,input.definitions,input.toolChoice,input.responseFormat);
  let maxOutputTokens: number | undefined;
  try {
    maxOutputTokens = remainingAgentModelOutputTokens(input.accumulatedUsage, input.runtimeBudget, requestProfile.estimatedTextTokens);
  } catch (error) {
    const details = recordValue(recordValue(error).details);
    if (details.code === "AGENT_PROMPT_BUDGET_EXCEEDED") {
      Object.assign(error as object, { details: { ...details, providerCalls: input.providerCalls } });
    }
    throw annotateAgentRuntimeGovernanceBudgetError(error, {
      ...(usageIfObserved(input.accumulatedUsage) ? { usage: input.accumulatedUsage } : {}),
      providerCalls: input.providerCalls
    });
  }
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
    const options={
      ...(maxOutputTokens !== undefined ? { maxOutputTokens } : {}),
      tools: input.toolChoice === "none" ? [] : input.definitions,
      toolChoice: input.toolChoice,
      parallelToolCalls: false,
      ...(input.responseFormat ? { responseFormat: input.responseFormat } : {}),
      signal: input.hooks?.signal
    };
    result = await (input.hooks?.modelExecution?.meterAdapters
      ?completeChatWithExecutionBudget(input.client,input.messages,options,maxOutputTokens??4096)
      :input.client.completeWithTools(input.messages,options)).finally(input.releaseProviderCall);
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
  try {
    assertTokenBudget(accumulatedUsage, input.runtimeBudget);
    assertProviderTokenRateLimit(accumulatedUsage, input.rateLimits);
    assertEstimatedCostBudget(estimatedCost, input.runtimeBudget);
    await input.recordProviderUsage(result.usage, estimatedCost);
  } catch (error) {
    throw annotateAgentRuntimeGovernanceBudgetError(error, {
      ...(observedUsage ? { usage: observedUsage } : {}),
      ...(estimatedCost ? { cost: estimatedCost } : {}),
      providerCalls
    });
  }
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
      requestProfile,
      ...(maxOutputTokens !== undefined ? { outputTokenLimit: maxOutputTokens } : {}),
      usageAccounting:"cumulative",
      ...(result.usage?{turnUsage:result.usage}:{}),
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

