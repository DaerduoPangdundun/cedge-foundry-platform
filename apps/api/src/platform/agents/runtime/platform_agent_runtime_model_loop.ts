import {runAgentModelCompletionTurn} from "./platform_agent_runtime_model_request.js";
export {runAgentModelCompletionTurn} from "./platform_agent_runtime_model_request.js";
import {
  type ChatCompletionUsage,
  type ChatMessage,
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
} from "../tools/platform_agent_plan_dag.js";
import {
  type AgentLlmCost,
  type NormalizedAgentRuntimeBudget
} from "./platform_agent_runtime_limits.js";
import {
  cadToolOperationClaimInstruction,
  finalAgentAnswer,
  looksLikeToolCallMarkup,
  stagedToolDefinitionsForModel
} from "./platform_agent_runtime_messages.js";
import { platformAgentOutputResponseFormat } from "../tools/platform_agent_output_contract.js";
import { requiredBoundLogicToolResults } from "../tools/platform_agent_task_planner.js";
import {PlatformAgentError} from "../models/platform_agent_model.js";
import {checkCadFinalDelivery} from "../../cad/agent-tools/platform_agent_cad_delivery_gate.js";
import {cadDirectSourceDelivery,cadDirectSourceRequestEligible} from "../../cad/agent-tools/platform_agent_cad_direct_source_delivery.js";
import {runCadReferenceSourceReads} from "../../cad/agent-tools/platform_agent_cad_reference_reads.js";
import { cadConversationCandidateFilter } from "../../../presets/core/platform_core_runtime_cad_conversation_filter.js";
import {
  authorizedReusableCadToolResults,
  historicalCadAnswerContinuityInstruction
} from "../context/platform_agent_conversation_evidence.js";
import {normalizeRequiredToolResults, assertRequiredToolResultsAvailable, requiredToolResultEvidence,
  requiredToolResultInstruction} from "../tools/platform_agent_required_tool_results.js";
import {
  runAgentModelToolCallBatch
} from "./platform_agent_runtime_tool_calls.js";
import {
  nowIso,
  runAgentPostQueryCommands,
  runtimeCheckpoint,
  runtimeProgress,
  traceEvent
} from "./platform_agent_runtime_tools.js";
import type {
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


function directSourceCompletionMessage(reason:string|undefined,trace=false):string|undefined {
  if(reason==="server_reference_incomplete")return trace?"Server reported incomplete referenced source evidence":"The requested source-reference read is incomplete.";
  if(reason==="server_reference_delivery")return trace?"Server delivered the referenced source BOM tables":"Delivered the referenced source BOM tables.";
  if(reason==="server_source_unavailable")return trace?"Server reported the source table limitation":"The current source reader cannot supply the requested table.";
  if(reason==="server_source_delivery")return trace?"Server delivered the verified complete source table":"Delivered the verified complete source table.";
  return;
}

function explicitlyRequiresPriceToolCall(input: string): boolean {
  const tool = String.raw`(?:BoQ\s*价格计算工具|BoQ\s*價格計算工具|agent\.calculate_price)`;
  const negative = new RegExp(String.raw`(?:不要|不必|无需|無需|不得|do\s+not|don't)\s*.{0,20}(?:调用|調用|使用|call|use)\s*.{0,12}${tool}`, "iu");
  if (negative.test(input)) return false;
  return new RegExp(String.raw`(?:必须|必須|务必|務必)?\s*(?:调用|調用|使用|call|use)\s*.{0,12}${tool}`, "iu").test(input);
}

export async function runAgentModelToolLoopTurn(input: AgentModelToolLoopTurnInput): Promise<AgentModelToolLoopTurnResult> {
  const responseFormat = input.definitions.length === 0
    ? input.hooks?.modelFinalResponseFormat ?? platformAgentOutputResponseFormat(input.draft.outputContract)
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
    ? input.hooks?.modelFinalResponseFormat ?? platformAgentOutputResponseFormat(input.draft.outputContract)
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
  let resolution = finalAgentAnswer(input.draft, input.userInput, input.toolCalls, input.content);
  if(input.finishReason==="server_source_unavailable"||input.finishReason==="server_reference_incomplete"){
    const delivery=checkCadFinalDelivery(input.userInput,input.content,input.toolCalls,true);
    if(delivery.applied&&!delivery.ok)resolution={status:"incomplete",answer:delivery.answer!,error:delivery.errors.join(" ")};
  }
  const completed = resolution.status === "completed";
  await runtimeProgress(input.hooks, {
    phase: "final_answer",
    status: completed ? "completed" : "failed",
    turn: input.turn,
    message: completed ? input.progressMessage : directSourceCompletionMessage(input.finishReason)??"Agent run did not produce a final model answer.",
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

function finalAnswerContentRepairKind(result: AgentModelCompletionTurnResult["result"]): "empty" | "reasoning_only" | "tool_call_markup" | undefined {
  if (result.toolCalls.length) return undefined;
  if (!result.content.trim() && result.reasoningContent?.trim()) return "reasoning_only";
  if (result.content.trim() && looksLikeToolCallMarkup(result.content)) return "tool_call_markup";
  if (!result.content.trim()) return "empty";
  return undefined;
}

function finalAnswerContentRepairMessages(
  messages: ChatMessage[],
  kind: "empty" | "reasoning_only" | "tool_call_markup"
): ChatMessage[] {
  const reason = kind === "tool_call_markup"
    ? [
        "The previous assistant turn returned tool-call markup as plain text while tools were disabled, so the run still has no final answer to emit.",
        "Use the available tool outputs already present in this conversation and return the final answer for the user's latest request now."
      ]
    : kind === "reasoning_only"
    ? [
        "The previous assistant turn returned reasoning metadata but no assistant message.content, so the run has no final answer to emit.",
        "Return the final answer for the user's latest request now in assistant message.content."
      ]
    : [
        "The previous assistant turn returned no visible answer content, so the run has no final answer to emit.",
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
  if (input.descriptorByToolName.has("agent.cad") && /(?:候[选選]|\bcandidates?\b)/iu.test(input.userInput)) {
    try {
      const resolved = cadConversationCandidateFilter(input.userInput, input.request.conversationHistory);
      if (resolved.authoritative) {
        input.messages.push({role: "user", content: "Runtime-resolved CAD follow-up conditions from user requests only: "
          + JSON.stringify(resolved.constraints) + ". Omitted quantity bounds are absent, not inherited from older results. "
          + "Call agent.cad operation=boq_candidates for the active drawing using these conditions before answering. "
          + "Historical candidate tables are not current query results. Do not copy their rows or counts. "
          + "The tool applies the user conditions and the final delivery gate requires fresh, complete sealed pages. "
          + "If the drawing cannot be resolved, state that gap instead of guessing."});
        input.trace.push(traceEvent("output_validation", "Resolved CAD follow-up quantity intent", {
          status: "completed", metadata: {candidateFilter: resolved.constraints, evidenceRead: false, budgetExpanded: false}
        }));
      }
    } catch {
      // The tool and final gate retain the same fail-closed resolver. Do not
      // manufacture a resolved context from ambiguous or missing user history.
    }
  }
  const explicitRequired = normalizeRequiredToolResults(input.request.requiredToolResults);
  const required = normalizeRequiredToolResults([...new Set([
    ...explicitRequired,
    ...requiredBoundLogicToolResults(input.userInput, input.bindings)
  ])]);
  const reusable = normalizeRequiredToolResults(input.request.reusableRequiredToolResults);
  if (reusable.some(name => !required.includes(name))) {
    throw new PlatformAgentError("reusableRequiredToolResults must be a subset of requiredToolResults", 500);
  }
  assertRequiredToolResultsAvailable(required, input.descriptorByToolName);
  const historicalResults = authorizedReusableCadToolResults(input.hooks?.conversationEvidenceCheckpoints)
    .filter(result => reusable.includes(result.toolName));
  const requiredEvidence = () => {
    const current = requiredToolResultEvidence(required, input.toolCalls);
    const results = required.flatMap(name => {
      const fresh = current.results.find(result => result.toolName === name);
      const historical = historicalResults.find(result => result.toolName === name);
      return fresh ? [fresh] : historical ? [historical] : [];
    });
    return {missing: required.filter(name => !results.some(result => result.toolName === name)), results};
  };
  const initiallyMissing = requiredEvidence().missing;
  if (initiallyMissing.length) input.messages.push({role: "user", content: requiredToolResultInstruction(initiallyMissing)});
  const checkRequired = (turn: number) => {
    const evidence = requiredEvidence();
    if (required.length) input.trace.push(traceEvent("output_validation", "Checked explicit tool-result prerequisites", {
      status: evidence.missing.length ? "failed" : "completed",
      metadata: {turn, requiredToolResults: required, missingToolResults: evidence.missing, sealedResults: evidence.results}
    }));
    return evidence.missing;
  };
  let accumulatedUsage = input.accumulatedUsage;
  let providerCalls = input.providerCalls;
  const structuredResponseFormat = input.hooks?.modelFinalResponseFormat ?? platformAgentOutputResponseFormat(input.draft.outputContract);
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
    const directCadAnswer = !input.draft.outputContract
      && input.draft.toolBindings?.some((binding) => binding.toolName === "agent.cad");
    if (!repairKind || directCadAnswer) {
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
    const repairFormat = input.hooks?.modelFinalResponseFormat?.type === "json_schema"
      ? { type: "json_object" as const }
      : structuredResponseFormat;
    const completion = await runAgentModelCompletionTurn({
      client: input.client,
      messages: finalAnswerContentRepairMessages(input.messages, repairKind),
      definitions: [],
      toolChoice: "none",
      ...(repairFormat ? { responseFormat: repairFormat } : {}),
      turn: candidate.turn + 1,
      progressMessage: repairKind === "tool_call_markup"
        ? "Normalizing final answer content from tool-call markup response."
        : repairKind === "empty"
        ? "Retrying the final answer after an empty model response."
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
  let finalTurn = startTurn;
  let cadFreshReadRepairAttempts = 0;
  const directSourceCandidate = async (turn:number,completion?:AgentModelCompletionTurnResult):Promise<AgentModelToolLoopFinalCandidate|undefined> => {
    if(structuredResponseFormat || requiredEvidence().missing.length)return undefined;
    const direct=cadDirectSourceDelivery(input);
    const referenced=direct?undefined:await runCadReferenceSourceReads(input,turn);
    const delivery=direct??referenced?.delivery;
    if(!delivery)return undefined;
    await runtimeCheckpoint(input.hooks);
    checkRequired(turn);
    const unavailable=!delivery.ok;
    input.trace.push(traceEvent("output_validation", unavailable?"Reported the source delivery limitation without another model call":"Delivered complete source rows without another model call", {
      status:unavailable?"incomplete":"completed",metadata:{turn,serverRendered:true,modelConfirmationSkipped:true,referenceReads:referenced?.executedReads,
        deliveredRowCount:delivery.deliveredRowCount,scope:delivery.scope,providerCalls,budgetExpanded:false,sourceAvailability:delivery.sourceAvailability}
    }));
    const finishReason=referenced?(unavailable?"server_reference_incomplete":"server_reference_delivery"):(unavailable?"server_source_unavailable":"server_source_delivery");
    return {content:delivery.answer!,finishReason,turn,accumulatedUsage,providerCalls,
      ...(completion?.observedUsage?{observedUsage:completion.observedUsage}:{}),
      ...(completion?.estimatedCost?{estimatedCost:completion.estimatedCost}:{})};
  };
  // Resumed, governed tool results may already satisfy the literal request.
  const resumedSource=await directSourceCandidate(startTurn);
  if(resumedSource)return resumedSource;
  for (let turn = startTurn; turn <= input.runtimeBudget.maxModelTurns; turn += 1) {
    finalTurn = turn;
    // Stop offering tools when none can run, and preserve the last provider
    // call for an answer based on the evidence already collected.
    if (input.toolCalls.length >= input.runtimeBudget.maxToolCalls
      || providerCalls >= input.runtimeBudget.maxProviderCalls - 1
        && !(providerCalls===0&&input.runtimeBudget.maxProviderCalls===1
          && cadDirectSourceRequestEligible(input))) break;
    const stagedDefinitions = stagedToolDefinitionsForModel(
      input.definitions,
      input.providerNameToToolName,
      input.toolCalls,
      input.bindingByToolName,
      input.userInput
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
    if(result.toolCalls.length&&completion.toolBatch?.skippedToolCallCount===0){
      const direct=await directSourceCandidate(turn,completion);
      if(direct)return direct;
    }
    if (!result.toolCalls.length) {
      const missing = checkRequired(turn);
      if (missing.length) {
        input.messages.push({role: "user", content: requiredToolResultInstruction(missing)});
        // Do not publish the rejected candidate or spend the final synthesis
        // reserve on it. The next bounded turn still has actual tools enabled.
        continue;
      }
      // Complete follow-ups need current evidence, even if the previous answer
      // happened to contain every row for a narrower filter. Give the model one
      // bounded chance to issue a real read before the final fail-closed gate.
      // This consumes the existing budgets and never retries a decoder failure.
      if (cadFreshReadRepairAttempts === 0
        && stagedToolNames.includes("agent.cad")
        && !input.toolCalls.some(call => call.name === "agent.cad")
        && turn < input.runtimeBudget.maxModelTurns
        && providerCalls < input.runtimeBudget.maxProviderCalls - 1) {
        const delivery = checkCadFinalDelivery(input.userInput, result.content, input.toolCalls, true);
        if (delivery.applied && delivery.state === "incomplete") {
          cadFreshReadRepairAttempts += 1;
          const instruction = "The current complete CAD request has no fresh agent.cad evidence. Previous conversation rows are historical, not a new query result. Call agent.cad for the active drawing with the user's updated conditions, preserving only conditions the user kept. Removing a bound can expand the matching set: do not copy the old subset or claim it is complete. Read the matching pages before answering. If the drawing or inherited conditions cannot be resolved, state the gap instead of guessing.";
          input.trace.push(traceEvent("output_validation", "Requested a fresh CAD read before complete follow-up delivery", {
            status: "failed", error: delivery.errors.join(" "),
            metadata: {turn, cadFreshReadRepairAttempt: cadFreshReadRepairAttempts, budgetExpanded: false}
          }));
          input.messages.push({role: "assistant", content: result.content});
          input.messages.push({role: "user", content: instruction});
          continue;
        }
      }
      const priceCallRequired = explicitlyRequiresPriceToolCall(input.userInput)
        && input.descriptorByToolName.has("agent.calculate_price");
      if (priceCallRequired && !input.toolCalls.some(call => call.name === "agent.calculate_price")) {
        const instruction = "The user explicitly required an agent.calculate_price tool call. Invoke that configured tool before answering. If its deterministic validation rejects the lines, preserve and report the tool rejection; do not replace it with mental arithmetic.";
        input.trace.push(traceEvent("output_validation", "Rejected a final answer that skipped an explicitly requested price-tool call", {
          status: "failed", error: instruction, metadata: {turn, requiredToolCall: "agent.calculate_price"}
        }));
        input.messages.push({role: "assistant", content: result.content});
        input.messages.push({role: "user", content: instruction});
        continue;
      }
      const operationInstruction = cadToolOperationClaimInstruction(result.content, input.toolCalls);
      const hasFreshCadResult = input.toolCalls.some(call => call.name === "agent.cad" && call.ok !== false);
      const continuityInstruction = operationInstruction ?? (!hasFreshCadResult
        ? historicalCadAnswerContinuityInstruction(result.content, input.hooks?.conversationEvidenceCheckpoints)
        : null);
      if (continuityInstruction) {
        input.trace.push(traceEvent("output_validation", operationInstruction
          ? "Rejected a final answer that misstated the executed CAD operation"
          : "Rejected a CAD follow-up that changed the sealed candidate set", {
          status: "failed",
          error: continuityInstruction,
          metadata: {turn, cadAnswerFidelity: true, historicalCadContinuity: !operationInstruction}
        }));
        input.messages.push({role: "assistant", content: result.content});
        input.messages.push({role: "user", content: continuityInstruction});
        continue;
      }
      return repairReasoningOnlyFinalCandidate({
        result,
        turn,
        ...(observedUsage ? { observedUsage } : {}),
        ...(estimatedCost ? { estimatedCost } : {})
      });
    }
    finalTurn = turn + 1;
  }
  const missingRequired = checkRequired(finalTurn);
  if (missingRequired.length) throw new Error(`Required tool results missing after the tool-loop budget: ${missingRequired.join(", ")}. No final answer was accepted.`);
  const completion = await runAgentModelCompletionTurn({
    client: input.client,
    messages: [...input.messages, {
      role: "user",
      content: "Tool exploration is now complete. Answer the user's original request directly using the evidence already in this conversation. If evidence is missing, say what is missing. Return the answer in assistant message content; do not emit another tool call or tool-call markup."
    }],
    definitions: [],
    toolChoice: "none",
    ...(structuredResponseFormat ? { responseFormat: structuredResponseFormat } : {}),
    turn: finalTurn,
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
  if (final.toolCalls.length) {
    throw new Error("Model returned tool calls when a final answer was required after the runtime budget limit.");
  }
  const observedUsage = completion.observedUsage;
  const estimatedCost = completion.estimatedCost;
  return repairReasoningOnlyFinalCandidate({
    result: final,
    turn: finalTurn,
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
    progressMessage: directSourceCompletionMessage(final.finishReason) ?? (final.toolLoopLimitReached
      ? "Model returned final answer after tool limit."
      : "Model returned final answer."),
    traceMessage: directSourceCompletionMessage(final.finishReason,true) ?? (final.toolLoopLimitReached
      ? "Model returned final answer after tool limit"
      : "Model returned final answer"),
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
          message: directSourceCompletionMessage(final.finishReason) ?? (final.toolLoopLimitReached
            ? "Model tool loop reached the configured turn limit."
            : "Model returned a final answer candidate.")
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
          progressMessage: directSourceCompletionMessage(final.finishReason) ?? (final.toolLoopLimitReached
            ? "Model returned final answer after tool limit."
            : "Model returned final answer."),
          traceMessage: directSourceCompletionMessage(final.finishReason,true) ?? (final.toolLoopLimitReached
            ? "Model returned final answer after tool limit"
            : "Model returned final answer"),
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
