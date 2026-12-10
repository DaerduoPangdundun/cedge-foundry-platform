import type {AgentGoalBudget} from "#shared/agents";
import type {SituationVerificationHistory} from "./situation_verification_contracts.js";
import {validateGoalBudget} from "../goals/supervisor_budget.js";
import {PlatformAgentError} from "../../agents/platform_agent_contract.js";

export function spentVerificationBudget(history:SituationVerificationHistory[]){
  return {providerCalls:history.reduce((n,h)=>n+h.usage.providerCalls,0),totalTokens:history.reduce((n,h)=>n+h.usage.totalTokens,0),
    estimatedCostUsd:history.reduce((n,h)=>n+h.usage.estimatedCostUsd,0),costKnown:history.every(h=>h.usage.costKnown!==false)};
}
/** Every recheck spends the same original reservation and absolute deadline. */
export function remainingVerificationBudget(reserved:AgentGoalBudget,history:SituationVerificationHistory[],requestedAt:string,now:Date){
  const spent=spentVerificationBudget(history),deadline=reserved.maxDurationMs!==undefined?new Date(Date.parse(requestedAt)+reserved.maxDurationMs).toISOString():undefined;
  const maxDurationMs=deadline?Date.parse(deadline)-now.getTime():undefined;
  if(history.length>=3||history.some(h=>h.usage.reservedCalls||h.usage.reservedTokens||h.usage.reservedCostUsd)
    ||reserved.maxProviderCalls-spent.providerCalls<4||reserved.maxTotalTokens-spent.totalTokens<3000
    ||maxDurationMs!==undefined&&maxDurationMs<1000
    ||reserved.maxEstimatedCostUsd!==undefined&&(!spent.costKnown||reserved.maxEstimatedCostUsd<=spent.estimatedCostUsd))throw new PlatformAgentError("Original verification reservation or deadline is exhausted",422);
  const budget=validateGoalBudget({...reserved,maxWorkers:1,maxProviderCalls:reserved.maxProviderCalls-spent.providerCalls,maxTotalTokens:reserved.maxTotalTokens-spent.totalTokens,
    ...(reserved.maxEstimatedCostUsd!==undefined?{maxEstimatedCostUsd:reserved.maxEstimatedCostUsd-spent.estimatedCostUsd}:{}),...(maxDurationMs!==undefined?{maxDurationMs}:{})});
  return {spent,budget,...(deadline?{deadline}:{})};
}
