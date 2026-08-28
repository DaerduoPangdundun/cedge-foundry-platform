import type { TownDecisionSignal, TownRecommendation, TownSimulationSnapshot } from "./townSimulationTypes";

export interface TownPolicyAffordabilitySummary {
  readonly affordableCount: number;
  readonly budgetCurrent: number;
  readonly budgetWarningLevel: number;
  readonly recommendationCount: number;
  readonly state: "clear" | "watch" | "critical";
  readonly topCost: number;
  readonly totalCost: number;
  readonly unaffordableCount: number;
}

export function summarizeTownPolicyAffordability(
  snapshot: Pick<TownSimulationSnapshot, "policyAffordability" | "recommendations" | "resources">
): TownPolicyAffordabilitySummary {
  if (snapshot.policyAffordability) return snapshot.policyAffordability;
  const budget = snapshot.resources.find((resource) => resource.kind === "budget");
  const budgetCurrent = budget?.current ?? 0;
  const budgetWarningLevel = budget ? budget.capacity * budget.warningAt : 0;
  const costs = snapshot.recommendations.map((recommendation) => recommendationCost(recommendation));
  const topCost = costs.reduce((max, cost) => Math.max(max, cost), 0);
  const totalCost = round(costs.reduce((sum, cost) => sum + cost, 0));
  const unaffordableCount = costs.filter((cost) => cost > budgetCurrent).length;
  const affordableCount = costs.length - unaffordableCount;

  return {
    affordableCount,
    budgetCurrent,
    budgetWarningLevel: round(budgetWarningLevel),
    recommendationCount: costs.length,
    state: affordabilityState({
      budgetCurrent,
      budgetWarningLevel,
      topCost,
      totalCost,
      unaffordableCount
    }),
    topCost: round(topCost),
    totalCost,
    unaffordableCount
  };
}

export function townPolicyAffordabilitySignal(summary: TownPolicyAffordabilitySummary): TownDecisionSignal {
  return {
    label: "Policy budget",
    tone: summary.state === "clear" ? "good" : summary.state === "watch" ? "neutral" : "warn",
    value: `${summary.state}:${summary.affordableCount}/${summary.recommendationCount} affordable / cost ${summary.totalCost} / budget ${summary.budgetCurrent}`
  };
}

function affordabilityState(input: {
  readonly budgetCurrent: number;
  readonly budgetWarningLevel: number;
  readonly topCost: number;
  readonly totalCost: number;
  readonly unaffordableCount: number;
}): TownPolicyAffordabilitySummary["state"] {
  if (input.unaffordableCount > 0 || input.budgetCurrent <= 0) return "critical";
  if (input.budgetCurrent <= input.budgetWarningLevel || input.totalCost > input.budgetCurrent * 0.4 || input.topCost > input.budgetCurrent * 0.25) return "watch";
  return "clear";
}

function recommendationCost(recommendation: TownRecommendation): number {
  return typeof recommendation.estimatedCost === "number" && Number.isFinite(recommendation.estimatedCost) && recommendation.estimatedCost > 0
    ? recommendation.estimatedCost
    : 0;
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
