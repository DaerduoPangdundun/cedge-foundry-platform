import type { AgentGoalAssignment, AgentGoalBudget, PlatformAgentLlmAudit } from "#shared/agents";
import type { AgentGoalState } from "./supervisor_repository.js";
import { PlatformAgentError } from "../../agents/platform_agent_contract.js";
import { goalEvent } from "./supervisor_model.js";
import { assignmentAgent } from "./supervisor_specialists.js";

export const DEFAULT_GOAL_BUDGET: AgentGoalBudget = { maxProviderCalls: 80, maxTotalTokens: 300_000, maxWorkers: 3 };

export function validateGoalBudget(input: Partial<AgentGoalBudget> = {}, previous = DEFAULT_GOAL_BUDGET): AgentGoalBudget {
  const budget = { ...previous, ...input };
  if (!Number.isSafeInteger(budget.maxProviderCalls) || budget.maxProviderCalls < 3 || budget.maxProviderCalls > 1_000
    || !Number.isSafeInteger(budget.maxTotalTokens) || budget.maxTotalTokens < 3_000 || budget.maxTotalTokens > 10_000_000
    || !Number.isSafeInteger(budget.maxWorkers) || budget.maxWorkers < 1 || budget.maxWorkers > 8
    || budget.maxEstimatedCostUsd !== undefined && (!Number.isFinite(budget.maxEstimatedCostUsd) || budget.maxEstimatedCostUsd <= 0)
    || budget.maxDurationMs !== undefined && (!Number.isSafeInteger(budget.maxDurationMs) || budget.maxDurationMs < 1_000 || budget.maxDurationMs > 86400_000)) {
    throw new PlatformAgentError("Invalid goal budget", 400);
  }
  return budget;
}

export function goalTimeExpired(state: AgentGoalState, now = new Date()): boolean {
  return state.goal.budget.maxDurationMs !== undefined
    && now.getTime() - Date.parse(state.goal.createdAt) >= state.goal.budget.maxDurationMs;
}

export function hasUnknownUsage(state: AgentGoalState): boolean {
  return state.assignments.some(assignment => assignment.usageState === "unknown");
}

/** Skip a temporarily held leaf allowance so another registered specialist can use a free worker slot. */
export function specialistBudgetIsWaiting(state: AgentGoalState, assignment: AgentGoalAssignment): boolean {
  const budget = assignmentAgent(state, assignment).definition?.budget;
  if (!budget || assignment.usageState === "reserved" || assignment.reservedCalls > 0 && assignment.usageState === undefined) return false;
  const siblings = state.assignments.filter(a => a.id !== assignment.id && a.specialistId === assignment.specialistId);
  const calls = budget.maxProviderCalls - siblings.reduce((n, a) => n + (a.usage?.providerCalls ?? 0), 0);
  const tokens = budget.maxTotalTokens - siblings.reduce((n, a) => n + (a.usage?.totalTokens ?? 0), 0);
  return calls >= 1 && tokens >= 1000 && (calls - siblings.reduce((n, a) => n + (a.usageState === "settled" ? 0 : a.reservedCalls), 0) < 1
    || tokens - siblings.reduce((n, a) => n + (a.usageState === "settled" ? 0 : a.reservedTokens), 0) < 1000);
}

export function reserveAssignmentBudget(state: AgentGoalState, assignment: AgentGoalAssignment, now = new Date()): boolean {
  if (assignment.usageState === undefined && assignment.reservedCalls > 0 && assignment.reservedTokens > 0) {
    assignment.usageState = "reserved";
  }
  if (assignment.usageState === "reserved") return true;
  const usage = state.goal.usage, budget = state.goal.budget;
  const leaf = assignmentAgent(state, assignment).definition?.budget;
  const siblings = state.assignments.filter(value => value.id !== assignment.id && value.specialistId === assignment.specialistId);
  const held = (field: "reservedCalls" | "reservedTokens") => siblings.reduce((sum, a) => sum + (a.usageState === "settled" ? 0 : a[field]), 0);
  const spent = (field: "providerCalls" | "totalTokens") => siblings.reduce((sum, a) => sum + (a.usage?.[field] ?? 0), 0);
  const calls = Math.min(8, budget.maxProviderCalls - usage.providerCalls - usage.reservedCalls,
    leaf ? leaf.maxProviderCalls - spent("providerCalls") - held("reservedCalls") : Infinity);
  // The default dispatch slice must not silently replace an explicitly frozen
  // specialist allowance. Parent usage and all sibling holds still bound it.
  const tokens = Math.min(leaf?.maxTotalTokens ?? 24_000, budget.maxTotalTokens - usage.totalTokens - usage.reservedTokens,
    leaf ? leaf.maxTotalTokens - spent("totalTokens") - held("reservedTokens") : Infinity);
  if (calls < 1 || tokens < 1_000 || goalTimeExpired(state, now)
    || budget.maxEstimatedCostUsd !== undefined && usage.estimatedCostUsd + usage.reservedCostUsd >= budget.maxEstimatedCostUsd) {
    const leafExhausted = !!leaf && (leaf.maxProviderCalls - spent("providerCalls") < 1 || leaf.maxTotalTokens - spent("totalTokens") < 1000);
    const rootExhausted = budget.maxProviderCalls - usage.providerCalls < 1 || budget.maxTotalTokens - usage.totalTokens < 1000
      || budget.maxEstimatedCostUsd !== undefined && usage.estimatedCostUsd >= budget.maxEstimatedCostUsd || goalTimeExpired(state, now);
    // Reservations are temporary backpressure, not evidence that actual usage exhausted a budget.
    if (!leafExhausted && !rootExhausted) return false;
    state.goal.status = "budget_exhausted";
    state.goal.attention = leafExhausted
      ? `Specialist ${assignment.specialistId} budget exhausted. Its fixed mandate requires a new Goal to expand.`
      : "Goal budget exhausted. Increase its configured limit before resuming.";
    goalEvent(state, "budget.exhausted", state.goal.attention);
    return false;
  }
  assignment.reservedCalls = calls;
  assignment.reservedTokens = tokens;
  assignment.reservedCostUsd = budget.maxEstimatedCostUsd === undefined ? 0
    : Math.min(budget.maxEstimatedCostUsd - usage.estimatedCostUsd - usage.reservedCostUsd, budget.maxEstimatedCostUsd / budget.maxWorkers);
  assignment.usageState = "reserved";
  usage.reservedCalls += calls;
  usage.reservedTokens += tokens;
  usage.reservedCostUsd += assignment.reservedCostUsd;
  return true;
}

const validUsage = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;

/** An unknown execution keeps its reservation; only one authoritative reconciliation can release it. */
export function settleAssignmentBudget(
  state: AgentGoalState,
  assignment: AgentGoalAssignment,
  result: { llm?: PlatformAgentLlmAudit; executionStarted?: boolean;modelUsage?:import("./supervisor_contracts.js").SupervisorModelUsage },
): boolean {
  if (assignment.usageState === "settled") return true;
  const unused = result.executionStarted === false || result.llm?.used === false;
  const measured=result.modelUsage;
  const providerCalls = measured?.providerCalls??result.llm?.providerCalls ?? (unused ? 0 : undefined);
  const totalTokens = measured?.totalTokens??result.llm?.usage?.totalTokens ?? (unused ? 0 : undefined);
  const onlyPrimary=!measured||measured.providerCalls===(result.llm?.providerCalls??0)&&measured.totalTokens===(result.llm?.usage?.totalTokens??0);
  const estimatedCostUsd = onlyPrimary?(result.llm?.cost?.estimatedUsd ?? (unused ? 0 : undefined)):undefined;
  if (measured&&(measured.version!=="supervised_model_usage_v1"||measured.complete!==true)||!validUsage(providerCalls) || !Number.isSafeInteger(providerCalls)
    || !validUsage(totalTokens) || !Number.isSafeInteger(totalTokens)
    || state.goal.budget.maxEstimatedCostUsd !== undefined && !validUsage(estimatedCostUsd)) {
    assignment.usageState = "unknown";
    assignment.unknownReason = "Execution usage is not durably known; its budget reservation remains held.";
    return false;
  }
  const usage = state.goal.usage;
  usage.reservedCalls = Math.max(0, usage.reservedCalls - assignment.reservedCalls);
  usage.reservedTokens = Math.max(0, usage.reservedTokens - assignment.reservedTokens);
  usage.reservedCostUsd = Math.max(0, usage.reservedCostUsd - assignment.reservedCostUsd);
  usage.providerCalls += providerCalls;
  usage.totalTokens += totalTokens;
  usage.estimatedCostUsd += estimatedCostUsd ?? 0;
  const costKnown = estimatedCostUsd !== undefined;
  if (!costKnown) { usage.costKnown = false; usage.unknownCostCalls = (usage.unknownCostCalls ?? 0) + providerCalls; }
  assignment.usage = { providerCalls, totalTokens, costKnown, ...(estimatedCostUsd !== undefined ? { estimatedCostUsd } : {}) };
  assignment.usageState = "settled";
  assignment.settledAt = new Date().toISOString();
  delete assignment.unknownReason;
  return true;
}

export function budgetWasExceeded(state: AgentGoalState): boolean {
  const { usage, budget } = state.goal;
  return usage.providerCalls > budget.maxProviderCalls || usage.totalTokens > budget.maxTotalTokens
    || budget.maxEstimatedCostUsd !== undefined && usage.estimatedCostUsd > budget.maxEstimatedCostUsd;
}
