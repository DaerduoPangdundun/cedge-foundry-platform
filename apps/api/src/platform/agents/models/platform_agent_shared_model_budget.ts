import { withLlmExecutionBudget, type LlmExecutionBudgetSnapshot } from "#agent";
import type { AgentToolRuntimeResult, PlatformAgentRuntimeHooks } from "../runtime/platform_agent_runtime_types.js";
import type { PlatformAgentDraftRecord, PlatformAgentRunRequest } from "#shared/agents";
import type { PlatformAgentStudioServiceOptions } from "../platform_agent_contract.js";
import type { PlatformStorageOptions } from "../../../core/persistence/platform_storage.js";
import type { PlatformPersistenceService } from "../../../core/persistence/platform_persistence_service.js";
import { persistenceNamespace } from "../../../core/persistence/platform_persistence_helpers.js";
import { annotateAgentRuntimeGovernanceBudgetError, applyRuntimeBudgetPolicy, boundedRuntimeBudget, type NormalizedAgentRuntimeBudget } from "../runtime/platform_agent_runtime_limits.js";
import {withPersistentModelExecution} from "../../model-resources/platform_model_execution_context.js";
import {SUPERVISED_MODEL_ACCOUNTING_POLICY,type ModelExecutionIdentity} from "../../model-resources/platform_model_execution_budget.js";
import {agentJobModelBudgetIdentity,agentModelExecutionLimits} from "./platform_agent_job_model_budget.js";
import type {PlatformExecutionKernelPersistence} from "../../executions/platform_execution_kernel.js";

/** Budget assembly belongs with its owner; the main Agent driver only supplies the native run. */
export function withAgentRuntimeModelBudget(input: {
  draft: PlatformAgentDraftRecord; request: PlatformAgentRunRequest; options: PlatformAgentStudioServiceOptions;
  storage: PlatformStorageOptions; persistence?: PlatformPersistenceService; hooks?: PlatformAgentRuntimeHooks;
}, run: () => Promise<AgentToolRuntimeResult>): Promise<AgentToolRuntimeResult> {
  const {draft, request, options, storage, persistence, hooks} = input;
  const limits = boundedRuntimeBudget(applyRuntimeBudgetPolicy(request.runtimeBudget, options.runtimeBudgetPolicy));
  const durable = hooks?.modelExecution ? {
    kernel: persistence?.executions,
    namespace: persistenceNamespace(storage.namespace),
    identity:agentJobModelBudgetIdentity(draft,request,hooks.modelExecution.jobId,hooks.modelExecution.meterAdapters,hooks.modelExecution.notAfter)
  } : undefined;
  return withAgentSharedModelBudget(limits, hooks?.signal, run, durable);
}

/** The ambient scope follows asynchronous tool calls into independent Logic clients. */
export async function withAgentSharedModelBudget(
  limits: NormalizedAgentRuntimeBudget,
  signal: AbortSignal | undefined,
  run: () => Promise<AgentToolRuntimeResult>,
  durable?: {kernel:PlatformExecutionKernelPersistence|undefined;namespace:string;identity:ModelExecutionIdentity}
): Promise<AgentToolRuntimeResult> {
  try {
    const { result, budget } = await withLlmExecutionBudget({
      maxProviderCalls: limits.maxProviderCalls,
      ...(limits.maxInputTokens !== undefined ? { maxInputTokens: limits.maxInputTokens } : {}),
      ...(limits.maxOutputTokens !== undefined ? { maxOutputTokens: limits.maxOutputTokens } : {}),
      ...(limits.maxTotalTokens !== undefined ? { maxTotalTokens: limits.maxTotalTokens } : {}),
      maxWallClockMs: limits.maxWallClockMs,
      ...(signal ? { signal } : {})
    }, durable ? () => {
      if(!durable.kernel)throw new Error("Durable Agent model budget storage is unavailable");
      return withPersistentModelExecution({...durable,kernel:durable.kernel,limits:agentModelExecutionLimits(limits),closeOnExit:durable.identity.accountingPolicy===SUPERVISED_MODEL_ACCOUNTING_POLICY},run);
    } : run);
    const event = [...result.trace].reverse().find(event => event.type === "runtime_session");
    if (event) event.metadata = { ...event.metadata, sharedModelBudget: budget,
      sharedModelBudgetAccounting: "Includes all SDK chat clients in this execution, including nested Logic. Existing llm.usage and llm.cost retain their original primary-Agent scope." };
    return result;
  } catch (error) {
    const budget = error && typeof error === "object"
      ? (error as { details?: { sharedModelBudget?: LlmExecutionBudgetSnapshot } }).details?.sharedModelBudget
      : undefined;
    if (budget) annotateAgentRuntimeGovernanceBudgetError(error, {
      providerCalls: budget.logicalCalls,
      ...(budget.responsesWithUsage ? { usage: budget.usage } : {})
    });
    throw error;
  }
}
