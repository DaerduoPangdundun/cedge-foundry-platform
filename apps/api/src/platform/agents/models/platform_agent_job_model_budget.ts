import type {PlatformAgentDraftRecord,PlatformAgentJobRecord,PlatformAgentRunRequest} from "#shared/agents";
import type {PlatformExecutionKernelPersistence} from "../../executions/platform_execution_kernel.js";
import {requireAgentTenantScope} from "../access/platform_agent_tenant_scope.js";
import {modelExecutionArtifactDigest} from "../../model-resources/platform_model_execution_context.js";
import {createModelExecutionBudget,ModelExecutionBudgetError,SUPERVISED_MODEL_ACCOUNTING_POLICY,type ModelExecutionIdentity,type ModelExecutionLimits} from "../../model-resources/platform_model_execution_budget.js";
import type {NormalizedAgentRuntimeBudget} from "../runtime/platform_agent_runtime_limits.js";
import {agentSupervisionRuntimeDraft} from "../runtime/platform_agent_supervision_profile.js";

export function agentJobModelBudgetIdentity(draft:PlatformAgentDraftRecord,request:Pick<PlatformAgentRunRequest,"organizationId"|"spaceId"|"projectId"|"actor">,jobId:string,meterAdapters=false,notAfter?:string|null):ModelExecutionIdentity{
  return {...requireAgentTenantScope(request),functionId:`agent-job:${draft.agentId}`,runId:jobId,actor:request.actor??"",artifactSha256:modelExecutionArtifactDigest(draft),projectId:request.projectId,
    expiresAt:notAfter??"9999-12-31T23:59:59.999Z",...(meterAdapters?{accountingPolicy:SUPERVISED_MODEL_ACCOUNTING_POLICY}:{})};
}
export function agentModelExecutionLimits(limits:NormalizedAgentRuntimeBudget):ModelExecutionLimits{
  const maxInputTokens=limits.maxInputTokens??limits.maxTotalTokens??65_536,maxOutputTokens=limits.maxOutputTokens??limits.maxTotalTokens??32_768;
  return {maxProviderCalls:limits.maxProviderCalls,maxInputTokens,maxOutputTokens,maxTotalTokens:limits.maxTotalTokens??maxInputTokens+maxOutputTokens};
}
/** Exact native Job ownership and its admission ceilings precede any ledger mutation.
 * A terminal Job closes new spending, while pending requests may still settle. */
export async function closedAgentJobModelUsage(input:{kernel:PlatformExecutionKernelPersistence|undefined;namespace:string;draft:PlatformAgentDraftRecord;job:PlatformAgentJobRecord;notAfter?:string|null}){
  const {kernel,namespace,draft,job}=input,request={...job.request,organizationId:job.organizationId,spaceId:job.spaceId,projectId:job.projectId},budget=request.runtimeBudget;
  if(!kernel||!request.supervisionRole||!["completed","failed","canceled"].includes(job.status)||!budget?.maxProviderCalls||!budget.maxTotalTokens)throw new ModelExecutionBudgetError("Native supervised model accounting is unavailable.",503);
  const identity=agentJobModelBudgetIdentity(agentSupervisionRuntimeDraft(draft,request.supervisionRole),request,job.jobId,true,input.notAfter),scope=requireAgentTenantScope(request);
  const probe=createModelExecutionBudget(kernel,namespace,identity,{maxProviderCalls:budget.maxProviderCalls,maxInputTokens:budget.maxTotalTokens,maxOutputTokens:budget.maxOutputTokens??budget.maxTotalTokens,maxTotalTokens:budget.maxTotalTokens});
  const record=await kernel.getExecution<{identity:ModelExecutionIdentity;limits:ModelExecutionLimits}>(namespace,probe.executionId,scope),limits=record?.body?.limits;
  const rejected=job.modelExecutionState;
  if(!record&&rejected?.version===1&&rejected.phase==="rejected_before_entry"&&rejected.attempt===1&&job.attempts===1&&!job.result?.runId&&job.executionSafety?.state==="not_started"
    &&(job.status==="canceled"&&!!job.cancellationCompletedAt||job.status==="failed"&&!!job.completedAt))return {version:"supervised_model_usage_v1" as const,providerCalls:0,totalTokens:0,complete:true};
  if(!record||!limits||limits.maxProviderCalls>budget.maxProviderCalls||limits.maxTotalTokens>budget.maxTotalTokens
    ||budget.maxInputTokens!==undefined&&limits.maxInputTokens>budget.maxInputTokens||budget.maxOutputTokens!==undefined&&limits.maxOutputTokens>budget.maxOutputTokens)throw new ModelExecutionBudgetError("Original supervised accounting coverage or ceilings cannot be proved.",409);
  const store=createModelExecutionBudget(kernel,namespace,identity,limits);await store.closeAdmission();const result=await store.snapshot();
  return {version:"supervised_model_usage_v1" as const,providerCalls:result.providerCalls,totalTokens:result.usage.totalTokens,
    complete:Object.values(result.pendingAllowance).every(v=>v===0)&&Object.values(result.unconfirmedAllowance).every(v=>v===0)};
}
