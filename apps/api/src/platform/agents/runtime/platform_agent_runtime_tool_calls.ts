import type {
  LlmToolCall
} from "#agent";
import type { RegisteredToolDescriptor } from "#shared";
import type {
  PlatformAgentDraftRecord,
  PlatformAgentRunRequest,
  PlatformAgentToolBinding,
  PlatformAgentTraceEvent
} from "#shared/agents";
import type {
  PlatformToolService
} from "../../../core/runtime/platform_runtime_services.js";
import { validateDynamicQueryObjectTypeSelection } from "./platform_agent_runtime_context.js";
import {
  assistantToolCallMessage,
  toolResultMessagePayload
} from "./platform_agent_runtime_messages.js";
import { platformAgentGovernedWritePolicyReason } from "./platform_agent_runtime_kernel_plugins.js";
import { cadToolInputForConversation } from "../../cad/agent-tools/platform_agent_cad_preview_policy.js";
import {cadModelSurfaceArguments,cadModelSurfaceResult,cadModelSurfaceArgumentError} from "../../cad/agent-tools/platform_agent_cad_model_surfaces.js";
import {bindAgentOperationArguments} from "../../operations/platform_operation_agent_arguments.js";
import {
  agentToolExecutionTitle,
  agentRequestToolArguments,
  agentToolResultScope,
  agentToolRunInput,
  bindingAllowedObjectTypeIds,
  checkpointHash,
  runtimeCheckpoint,
  runtimeProgress,
  runtimeShouldRethrow,
  traceEvent
} from "./platform_agent_runtime_tools.js";
import type {
  AgentModelToolCallBatchInput,
  AgentModelToolCallBatchResult,
  AgentModelToolCallWorkItemResult,
  AgentToolCallPreview,
  PlatformAgentRuntimeHooks
} from "./platform_agent_runtime_types.js";

function sameRunReadToolAlreadyCompleted(
  input: AgentModelToolCallBatchInput,
  call: LlmToolCall
): boolean {
  if(cadModelSurfaceArgumentError(call.name,call.arguments))return false;
  const toolName = input.providerNameToToolName.get(call.name);
  if (!toolName) return false;
  const descriptor = input.descriptorByToolName.get(toolName) ?? input.tools?.describe(toolName);
  if (descriptor?.permission !== "read") return false;
  const binding = input.bindingByToolName.get(toolName) ?? { toolName };
  const toolInput = agentToolRunInput(
    input.draft,
    input.input,
    input.variables,
    "agent_studio_run",
    binding,
    {
      ...cadModelSurfaceArguments(call.name,call.arguments),
      ...agentRequestToolArguments(input.request),
      ...(toolName === "agent.cad" ? { query: input.input, message: input.input, cadConversationHistory: input.request.conversationHistory ?? [] } : {})
    },
    input.toolCalls
  );
  return Boolean(findReusableReadToolResult(toolName, sameRunToolInputHash(toolInput), input.trace));
}

function sequencedModelToolCalls(
  input: AgentModelToolCallBatchInput
): { selected: LlmToolCall[]; omittedCount: number; selectedIndex?: number } {
  const calls = input.result.toolCalls;
  if (calls.length <= 1) return { selected: calls, omittedCount: 0 };
  const selectedIndex = calls.findIndex((call) => !sameRunReadToolAlreadyCompleted(input, call));
  const selected = calls[selectedIndex >= 0 ? selectedIndex : 0];
  return {
    selected: selected ? [selected] : [],
    omittedCount: selected ? calls.length - 1 : calls.length,
    ...(selected ? { selectedIndex: selectedIndex >= 0 ? selectedIndex : 0 } : {})
  };
}

function sameRunToolInputHash(toolInput: Record<string, unknown>): string {
  const { previousToolCalls: _previousToolCalls, ...stableToolInput } = toolInput;
  return checkpointHash(stableToolInput);
}

function runtimeSessionVariableUpdates(
  value: unknown
): Array<{ variableName: string; value: unknown }> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  const patch = "patch" in value ? (value as { patch?: unknown }).patch : undefined;
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) return [];
  const record = patch as Record<string, unknown>;
  return typeof record.variableId === "string"
    ? [{ variableName: record.variableId, value: record.value }]
    : [];
}

function traceSameRunInputHash(event: PlatformAgentTraceEvent): string | undefined {
  const metadataHash = event.metadata?.sameRunInputHash;
  if (typeof metadataHash === "string" && metadataHash) return metadataHash;
  if (event.input && typeof event.input === "object" && !Array.isArray(event.input)) {
    return sameRunToolInputHash(event.input as Record<string, unknown>);
  }
  return undefined;
}

function findReusableReadToolResult(
  toolName: string,
  sameRunInputHash: string,
  trace: PlatformAgentTraceEvent[]
): { resultSummary: string; resultRef?: AgentToolCallPreview["resultRef"] } | undefined {
  for (let index = trace.length - 1; index >= 0; index -= 1) {
    const event = trace[index];
    if (!event) continue;
    if (event.type !== "tool_result") continue;
    if (event.toolName !== toolName) continue;
    if (event.status !== "completed") continue;
    if (event.metadata?.sameRunDuplicateReuse === true) continue;
    if (traceSameRunInputHash(event) !== sameRunInputHash) continue;
    return {
      resultSummary: event.title,
      ...(event.resultRef ? { resultRef: event.resultRef } : {})
    };
  }
  return undefined;
}

type CadSourceReferenceOrigin={kind:"cad_source_reference";parentResultId:string;targetDrawingNumber:string};

async function executeModelToolCall(
  call: LlmToolCall,
  draft: PlatformAgentDraftRecord,
  input: string,
  variables: Record<string, unknown> | undefined,
  request: Pick<PlatformAgentRunRequest, "actor" | "credentialActor" | "conversationHistory">,
  tools: PlatformToolService | undefined,
  providerNameToToolName: Map<string, string>,
  bindingByToolName: Map<string, PlatformAgentToolBinding>,
  descriptorByToolName: Map<string, RegisteredToolDescriptor>,
  previousToolCalls: AgentToolCallPreview[],
  trace: PlatformAgentTraceEvent[],
  hooks?: PlatformAgentRuntimeHooks,
  origin?: CadSourceReferenceOrigin
): Promise<AgentToolCallPreview> {
  await runtimeCheckpoint(hooks);
  const toolName = providerNameToToolName.get(call.name);
  await runtimeProgress(hooks, {
    phase: "tool_call",
    status: "running",
    toolName: toolName ?? call.name,
    toolCallId: call.id,
    message: `Executing tool ${toolName ?? call.name}.`
  });
  trace.push(traceEvent(origin?"tool_execution":"model_tool_call", origin?`Read referenced source ${origin.targetDrawingNumber}`:`Requested ${toolName ?? call.name}`, {
    status: toolName ? "completed" : "failed",
    toolName,
    providerToolName: call.name,
    input: call.arguments,
    error: toolName ? undefined : "tool call is not bound to this agent",
    ...(origin?{metadata:{invocationOrigin:origin.kind,parentResultId:origin.parentResultId,targetDrawingNumber:origin.targetDrawingNumber}}:{})
  }));
  if (!toolName) {
    await runtimeProgress(hooks, {
      phase: "tool_call",
      status: "failed",
      toolName: call.name,
      toolCallId: call.id,
      message: "Model requested a tool that is not bound to this agent.",
      error: "unbound tool call"
    });
    return {
      name: call.name,
      permission: "read",
      ok: false,
      resultSummary: "Model requested a tool that is not bound to this agent.",
      error: "unbound tool call"
    };
  }
  const descriptor = descriptorByToolName.get(toolName) ?? tools?.describe(toolName);
  if (!descriptor || !tools) {
    await runtimeProgress(hooks, {
      phase: "tool_call",
      status: "failed",
      toolName,
      toolCallId: call.id,
      message: "Tool service is unavailable or the tool is not registered.",
      error: "tool unavailable"
    });
    return {
      name: toolName,
      permission: "read",
      ok: false,
      resultSummary: "Tool service is unavailable or the tool is not registered.",
      error: "tool unavailable"
    };
  }
  const binding = bindingByToolName.get(toolName) ?? { toolName };
  const cadInputError=cadModelSurfaceArgumentError(call.name,call.arguments);
  if(cadInputError){
    trace.push(traceEvent("tool_result",cadInputError,{status:"failed",toolName,providerToolName:call.name,error:cadInputError}));
    return {name:toolName,permission:descriptor.permission,ok:false,resultSummary:cadInputError,error:cadInputError,
      resultPreview:{ok:false,kind:"cad_source_contract_error",error:cadInputError}};
  }
  const dynamicObjectTypeError = validateDynamicQueryObjectTypeSelection(toolName, binding, call.arguments);
  if (dynamicObjectTypeError) {
    trace.push(traceEvent("tool_result", dynamicObjectTypeError, {
      status: "failed",
      toolName,
      providerToolName: call.name,
      input: call.arguments,
      error: dynamicObjectTypeError,
      metadata: {
        allowedObjectTypeIds: bindingAllowedObjectTypeIds(binding)
      }
    }));
    await runtimeProgress(hooks, {
      phase: "tool_call",
      status: "failed",
      toolName,
      toolCallId: call.id,
      message: dynamicObjectTypeError,
      error: dynamicObjectTypeError
    });
    return {
      name: toolName,
      permission: descriptor.permission,
      ok: false,
      resultSummary: dynamicObjectTypeError,
      error: dynamicObjectTypeError
    };
  }
  const requestedToolInput = agentToolRunInput(
    draft,
    input,
    variables,
    "agent_studio_run",
    binding,
    {
      ...cadModelSurfaceArguments(call.name,call.arguments),
      ...agentRequestToolArguments(request),
      ...(toolName === "agent.cad" ? { query: input, message: input, cadConversationHistory: request.conversationHistory ?? [] } : {})
    },
    previousToolCalls
  );
  // Presentation never changes the requested CAD operation. Conversation
  // calls are evidence-only; the dedicated top-bar preview opts into scenes
  // through the same tool endpoint outside the model loop.
  const toolInput = toolName === "agent.cad"
    ? cadToolInputForConversation(requestedToolInput)
    : requestedToolInput;
  if(descriptor.category==="operation"){
    const args={...cadModelSurfaceArguments(call.name,call.arguments)},properties=descriptor.inputSchema?.properties as Record<string,unknown>|undefined;
    for(const key of ["objectTypeId","limit"])if(properties&&Object.hasOwn(properties,key)&&toolInput[key]!==undefined)args[key]=toolInput[key];
    bindAgentOperationArguments(toolInput,toolName,args);
  }
  const fallbackPolicyReason = platformAgentGovernedWritePolicyReason({ draft, toolName, descriptor });
  const toolPolicyDecision = hooks?.kernel
    ? await hooks.kernel.authorizeTool({
        draft,
        toolName,
        providerToolName: call.name,
        toolCallId: call.id,
        descriptor,
        binding,
        arguments: call.arguments,
        input: toolInput
      })
    : fallbackPolicyReason
      ? {
          kind: "deny" as const,
          reason: fallbackPolicyReason
        }
      : { kind: "allow" as const };
  if (toolPolicyDecision.kind === "deny") {
    const blocked = {
      name: toolName,
      permission: descriptor.permission,
      ok: false,
      resultSummary: "Tool execution was blocked by Agent runtime policy.",
      error: toolPolicyDecision.reason ?? "tool execution denied"
    } satisfies AgentToolCallPreview;
    trace.push(traceEvent("tool_execution", `Blocked ${toolName}`, {
      status: "skipped",
      toolName,
      providerToolName: call.name,
      input: toolInput,
      error: blocked.error,
      metadata: {
        ...(toolPolicyDecision.pluginId ? { policyPluginId: toolPolicyDecision.pluginId } : {}),
        policyDecision: "deny"
      }
    }));
    await runtimeProgress(hooks, {
      phase: "tool_call",
      status: "skipped",
      toolName,
      toolCallId: call.id,
      message: blocked.resultSummary,
      error: blocked.error,
      metadata: {
        ...(toolPolicyDecision.pluginId ? { policyPluginId: toolPolicyDecision.pluginId } : {}),
        policyDecision: "deny"
      }
    });
    return blocked;
  }
  const resultScope = agentToolResultScope(draft);
  const inputHash = checkpointHash(toolInput);
  const sameRunInputHash = sameRunToolInputHash(toolInput);
  const reusableCheckpoint = descriptor.permission === "read"
    ? hooks?.resumeReadToolCheckpoints?.find((checkpoint) =>
        checkpoint.toolName === toolName &&
        checkpoint.inputHash === inputHash &&
        checkpoint.scope.projectId === resultScope.projectId &&
        checkpoint.scope.resourceId === resultScope.resourceId &&
        checkpoint.scope.resourceType === resultScope.resourceType
      )
    : undefined;
  if (reusableCheckpoint) {
    trace.push(traceEvent("tool_result", `Reused read tool checkpoint for ${toolName}`, {
      status: "skipped",
      toolName,
      providerToolName: call.name,
      input: toolInput,
      output: reusableCheckpoint.call.resultPreview,
      resultRef: reusableCheckpoint.call.resultRef
    }));
    await runtimeProgress(hooks, {
      phase: "tool_call",
      status: "skipped",
      toolName,
      toolCallId: call.id,
      message: `Reused read tool checkpoint for ${toolName}.`
    });
    return reusableCheckpoint.call;
  }
  const startedAt = Date.now();
  const reusableSameRunReadResult = descriptor.permission === "read"
    ? findReusableReadToolResult(toolName, sameRunInputHash, trace)
    : undefined;
  if (reusableSameRunReadResult) {
    const preview: AgentToolCallPreview = {
      name: toolName,
      permission: descriptor.permission,
      ok: true,
      resultSummary: `Reused previous ${toolName} result for identical tool input.`,
      ...(reusableSameRunReadResult.resultRef ? { resultRef: reusableSameRunReadResult.resultRef } : {}),
      resultPreview: {
        reused: true,
        reason: "identical_tool_input",
        originalResultSummary: reusableSameRunReadResult.resultSummary,
        ...(reusableSameRunReadResult.resultRef
          ? { originalResultId: reusableSameRunReadResult.resultRef.resultId }
          : {})
      }
    };
    trace.push(traceEvent("tool_result", preview.resultSummary, {
      status: "skipped",
      toolName,
      providerToolName: call.name,
      input: toolInput,
      output: preview.resultPreview,
      resultRef: preview.resultRef,
      durationMs: Date.now() - startedAt,
      metadata: {
        inputHash,
        sameRunInputHash,
        sameRunDuplicateReuse: true
      }
    }));
    await runtimeProgress(hooks, {
      phase: "tool_call",
      status: "skipped",
      toolName,
      toolCallId: call.id,
      message: preview.resultSummary,
      metadata: {
        reason: "identical_tool_input"
      }
    });
    return preview;
  }
  trace.push(traceEvent("tool_execution", agentToolExecutionTitle(toolName, descriptor), {
    status: "pending",
    toolName,
    providerToolName: call.name,
    input: toolInput,
    metadata: {
      inputHash,
      sameRunInputHash
    }
  }));
  try {
    await runtimeCheckpoint(hooks);
    const rawResult = await tools.runAndStore(toolName, toolInput, {
      scope: resultScope,
      signal: hooks?.signal
    });
    const result = cadModelSurfaceResult(call.name,rawResult,call.arguments);
    const preview: AgentToolCallPreview = {
      name: toolName,
      permission: descriptor.permission,
      ok: result.ok,
      resultSummary: result.toolCall?.resultSummary ?? result.error ?? "Tool run completed.",
      ...(result.resultRef ? { resultRef: result.resultRef } : {}),
      ...(result.resultPreview !== undefined ? { resultPreview: result.resultPreview } : {}),
      ...(result.error ? { error: result.error } : {})
    };
    trace.push(traceEvent("tool_result", preview.resultSummary, {
      status: preview.ok === false ? "failed" : "completed",
      toolName,
      providerToolName: call.name,
      input: toolInput,
      output: preview.resultPreview,
      resultRef: preview.resultRef,
      durationMs: Date.now() - startedAt,
      error: preview.error,
      metadata: {
        inputHash,
        sameRunInputHash
      }
    }));
    await runtimeProgress(hooks, {
      phase: "tool_call",
      status: preview.ok === false ? "failed" : "completed",
      toolName,
      toolCallId: call.id,
      message: preview.resultSummary,
      ...(preview.resultRef ? { metadata: { resultId: preview.resultRef.resultId } } : {}),
      ...(preview.error ? { error: preview.error } : {})
    });
    if (descriptor.permission === "read" && preview.ok !== false) {
      await hooks?.readToolCheckpoint?.({
        toolName,
        inputHash,
        scope: resultScope,
        call: preview
      });
    }
    return preview;
  } catch (error) {
    if (runtimeShouldRethrow(hooks, error)) throw error;
    const message = error instanceof Error ? error.message : String(error);
    trace.push(traceEvent("tool_result", `Tool ${toolName} failed`, {
      status: "failed",
      toolName,
      providerToolName: call.name,
      input: toolInput,
      durationMs: Date.now() - startedAt,
      error: message
    }));
    await runtimeProgress(hooks, {
      phase: "tool_call",
      status: "failed",
      toolName,
      toolCallId: call.id,
      message,
      error: message
    });
    return {
      name: toolName,
      permission: descriptor.permission,
      ok: false,
      resultSummary: message,
      error: message
    };
  }
}

export async function runAgentModelToolCallBatch(
  input: AgentModelToolCallBatchInput
): Promise<AgentModelToolCallBatchResult> {
  const executedToolCalls: AgentToolCallPreview[] = [];
  const sequenced = sequencedModelToolCalls(input);
  let skippedToolCallCount = sequenced.omittedCount;
  const sequencedResult = sequenced.omittedCount
    ? { ...input.result, toolCalls: sequenced.selected }
    : input.result;
  if (sequenced.omittedCount) {
    input.trace.push(traceEvent("model_tool_call", "Sequenced a multi-tool model response into one runtime tool call.", {
      status: "completed",
      metadata: {
        requestedToolCallCount: input.result.toolCalls.length,
        omittedToolCallCount: sequenced.omittedCount,
        selectedToolCallIndex: sequenced.selectedIndex,
        selectedToolName: input.providerNameToToolName.get(sequenced.selected[0]?.name ?? "") ?? sequenced.selected[0]?.name
      }
    }));
  }
  input.messages.push(assistantToolCallMessage(sequencedResult));
  input.hooks?.kernel?.service("session.events")?.synchronizeMessages(input.messages, "assistant");
  for (const call of sequenced.selected) {
    const result = await runAgentModelToolCallWorkItem(input, call);
    if (result.skipped) {
      skippedToolCallCount += 1;
      continue;
    }
    if (result.executedToolCall) executedToolCalls.push(result.executedToolCall);
  }
  if (sequenced.selected.length) {
    input.messages.push({
      role: "user",
      content: [
        "Use the tool evidence above to answer the current user request. Do not continue or repeat an earlier conversation turn.",
        `Current user request: ${input.input}`
      ].join("\n")
    });
  }
  input.hooks?.kernel?.service("session.events")?.endStep(input.turn);
  return {
    executedToolCalls,
    skippedToolCallCount
  };
}

export async function runAgentModelToolCallWorkItem(
  input: Omit<AgentModelToolCallBatchInput,"result">&{result?:AgentModelToolCallBatchInput["result"]},
  call: LlmToolCall,
  origin?: CadSourceReferenceOrigin
): Promise<AgentModelToolCallWorkItemResult> {
  const runtimeSession = input.hooks?.kernel?.service("session.events");
  const requestedToolName = input.providerNameToToolName.get(call.name) ?? call.name;
  runtimeSession?.recordToolCall({
    step: input.turn,
    callId: call.id,
    toolName: requestedToolName,
    providerToolName: call.name,
    arguments: call.arguments
  });
  if (input.toolCalls.length >= input.runtimeBudget.maxToolCalls) {
    const toolName = requestedToolName;
    const message = `Skipped ${toolName} because the agent runtime tool-call budget was exhausted.`;
    input.trace.push(traceEvent("tool_result", message, {
      status: "skipped",
      toolName,
      providerToolName: call.name,
      input: call.arguments,
      error: "agent runtime tool budget exceeded",
      metadata: {
        budget: input.runtimeBudget,
        currentToolCalls: input.toolCalls.length,
        turn: input.turn
      }
    }));
    await runtimeProgress(input.hooks, {
      phase: "tool_call",
      status: "skipped",
      turn: input.turn,
      toolName,
      message,
      error: "agent runtime tool budget exceeded"
    });
    const modelMessage = {
      role: "tool",
      tool_call_id: call.id,
      content: JSON.stringify({
        ok: false,
        error: "agent runtime tool budget exceeded",
        resultSummary: message
      })
    } as const;
    input.messages.push(modelMessage);
    runtimeSession?.recordToolResult({
      step: input.turn,
      callId: call.id,
      toolName,
      ok: false,
      summary: message,
      error: "agent runtime tool budget exceeded",
      modelMessage
    });
    await input.hooks?.kernel?.emit("tool/post-result", {
      turn: input.turn,
      toolName,
      toolCallId: call.id,
      ok: false,
      error: "agent runtime tool budget exceeded"
    });
    return { skipped: true };
  }
  const toolCall = await executeModelToolCall(
    call,
    input.draft,
    input.input,
    input.variables,
    input.request,
    input.tools,
    input.providerNameToToolName,
    input.bindingByToolName,
    input.descriptorByToolName,
    input.toolCalls,
    input.trace,
    input.hooks,
    origin
  );
  input.toolCalls.push(toolCall);
  const modelMessage = {
    role: "tool",
    tool_call_id: call.id,
    content: toolResultMessagePayload(toolCall)
  } as const;
  input.messages.push(modelMessage);
  const resultTrace = [...input.trace].reverse().find((event) =>
    event.type === "tool_result" && event.toolName === toolCall.name
  );
  const variableUpdates = runtimeSessionVariableUpdates(toolCall.resultPreview);
  runtimeSession?.recordToolResult({
    step: input.turn,
    callId: call.id,
    toolName: toolCall.name,
    ok: toolCall.ok !== false,
    summary: toolCall.resultSummary,
    ...(toolCall.error ? { error: toolCall.error } : {}),
    ...(toolCall.resultRef ? { resultRef: toolCall.resultRef } : {}),
    ...(resultTrace?.durationMs !== undefined ? { durationMs: resultTrace.durationMs } : {}),
    ...(variableUpdates.length ? { variableUpdates } : {}),
    modelMessage
  });
  await input.hooks?.kernel?.emit("tool/post-result", {
    turn: input.turn,
    toolName: toolCall.name,
    toolCallId: call.id,
    ok: toolCall.ok !== false,
    ...(toolCall.error ? { error: toolCall.error } : {})
  });
  return {
    executedToolCall: toolCall,
    skipped: false
  };
}
