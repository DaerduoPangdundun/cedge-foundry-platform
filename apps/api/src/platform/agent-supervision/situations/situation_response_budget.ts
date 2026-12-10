import type {AgentGoalBudget} from "#shared/agents";
import {validateGoalBudget} from "../goals/supervisor_budget.js";
import {PlatformAgentError} from "../../agents/platform_agent_contract.js";

/** Reserve disjoint proposal/verification ceilings once; a new Goal cannot reset the response budget. */
export function responseBudgetPartition(budget:AgentGoalBudget){
  if(budget.maxProviderCalls<8||budget.maxTotalTokens<6000)throw new PlatformAgentError("Response and independent verification require a shared budget of at least 8 calls and 6000 tokens",422);
  const calls=Math.max(4,Math.floor(budget.maxProviderCalls*.6)),tokens=Math.min(budget.maxTotalTokens-3000,Math.max(3000,Math.floor(budget.maxTotalTokens*.6))),cost=budget.maxEstimatedCostUsd;
  const proposal=validateGoalBudget({...budget,maxProviderCalls:calls,maxTotalTokens:tokens,...(cost?{maxEstimatedCostUsd:cost*.6}:{})});
  const verification=validateGoalBudget({...budget,maxWorkers:1,maxProviderCalls:budget.maxProviderCalls-calls,maxTotalTokens:budget.maxTotalTokens-tokens,
    ...(cost?{maxEstimatedCostUsd:cost-cost*.6}:{})});return {proposal,verification};
}
