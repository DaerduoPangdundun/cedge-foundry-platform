import {
  applySimulationResourceNetworkIntervention,
  compareSimulationResourceNetworkScenarios,
  type SimulationResourceNetworkComparison,
  type SimulationResourceNetworkIntervention,
  type SimulationResourceNetworkRunOptions,
  type SimulationResourceNetworkScenario
} from "./simulationResourceNetworkKernel";

export interface SimulationResourceNetworkBudgetedIntervention extends SimulationResourceNetworkIntervention {
  cost: number;
}

export interface SimulationResourceNetworkPlanCandidate {
  comparison: SimulationResourceNetworkComparison;
  cost: number;
  interventionIds: string[];
  interventions: SimulationResourceNetworkBudgetedIntervention[];
  score: number;
  totalBlockedReduction: number;
  totalServedIncrease: number;
  totalUnmetDemandReduction: number;
}

export interface SimulationResourceNetworkBudgetPlan {
  budget: number;
  candidates: SimulationResourceNetworkPlanCandidate[];
  selected?: SimulationResourceNetworkPlanCandidate;
}

export interface SimulationResourceNetworkBudgetCurvePoint {
  budget: number;
  selected?: SimulationResourceNetworkPlanCandidate;
  score: number;
  totalBlockedReduction: number;
  totalServedIncrease: number;
  totalUnmetDemandReduction: number;
}

export interface SimulationResourceNetworkBudgetPlanSummary {
  budget: number;
  candidateCount: number;
  selectedCost: number;
  selectedInterventionIds: string[];
  remainingBudget: number;
  score: number;
  totalBlockedReduction: number;
  totalServedIncrease: number;
  totalUnmetDemandReduction: number;
}

export interface SimulationResourceNetworkBudgetPlanOptions extends SimulationResourceNetworkRunOptions {
  budget: number;
  maxInterventions?: number;
}

export function planSimulationResourceNetworkBudget(
  scenario: SimulationResourceNetworkScenario,
  interventions: SimulationResourceNetworkBudgetedIntervention[],
  options: SimulationResourceNetworkBudgetPlanOptions
): SimulationResourceNetworkBudgetPlan {
  const candidates = interventionCombinations(interventions, options.maxInterventions ?? interventions.length)
    .map((combination) => scoreCombination(scenario, combination, options))
    .filter((candidate) => candidate.cost <= options.budget)
    .sort((left, right) =>
      right.score - left.score
      || right.totalUnmetDemandReduction - left.totalUnmetDemandReduction
      || right.totalBlockedReduction - left.totalBlockedReduction
      || left.cost - right.cost
      || left.interventionIds.join("|").localeCompare(right.interventionIds.join("|"))
    );
  return {
    budget: options.budget,
    candidates,
    selected: candidates[0]
  };
}

export function buildSimulationResourceNetworkBudgetCurve(
  scenario: SimulationResourceNetworkScenario,
  interventions: SimulationResourceNetworkBudgetedIntervention[],
  budgets: number[],
  options: SimulationResourceNetworkRunOptions & { maxInterventions?: number }
): SimulationResourceNetworkBudgetCurvePoint[] {
  return budgets.map((budget) => {
    const plan = planSimulationResourceNetworkBudget(scenario, interventions, {
      ...options,
      budget
    });
    return {
      budget,
      selected: plan.selected,
      score: plan.selected?.score ?? 0,
      totalBlockedReduction: plan.selected?.totalBlockedReduction ?? 0,
      totalServedIncrease: plan.selected?.totalServedIncrease ?? 0,
      totalUnmetDemandReduction: plan.selected?.totalUnmetDemandReduction ?? 0
    };
  });
}

export function summarizeSimulationResourceNetworkBudgetPlan(
  plan: SimulationResourceNetworkBudgetPlan
): SimulationResourceNetworkBudgetPlanSummary {
  return {
    budget: plan.budget,
    candidateCount: plan.candidates.length,
    remainingBudget: plan.budget - (plan.selected?.cost ?? 0),
    score: plan.selected?.score ?? 0,
    selectedCost: plan.selected?.cost ?? 0,
    selectedInterventionIds: plan.selected?.interventionIds ?? [],
    totalBlockedReduction: plan.selected?.totalBlockedReduction ?? 0,
    totalServedIncrease: plan.selected?.totalServedIncrease ?? 0,
    totalUnmetDemandReduction: plan.selected?.totalUnmetDemandReduction ?? 0
  };
}

export function applySimulationResourceNetworkInterventions(
  scenario: SimulationResourceNetworkScenario,
  interventions: SimulationResourceNetworkIntervention[]
): SimulationResourceNetworkScenario {
  return interventions.reduce(
    (current, intervention) => applySimulationResourceNetworkIntervention(current, intervention),
    scenario
  );
}

function scoreCombination(
  scenario: SimulationResourceNetworkScenario,
  interventions: SimulationResourceNetworkBudgetedIntervention[],
  options: SimulationResourceNetworkRunOptions
): SimulationResourceNetworkPlanCandidate {
  const candidateScenario = applySimulationResourceNetworkInterventions(scenario, interventions);
  const comparison = compareSimulationResourceNetworkScenarios(scenario, candidateScenario, options);
  const totalBlockedReduction = Math.max(0, -comparison.summaryDelta.totalBlockedActivityCapacityDelta);
  const totalServedIncrease = Math.max(0, comparison.summaryDelta.totalServedDelta);
  const totalUnmetDemandReduction = Math.max(0, -comparison.summaryDelta.totalUnmetDemandDelta);
  return {
    comparison,
    cost: sum(interventions, (intervention) => intervention.cost),
    interventionIds: interventions.map((intervention) => intervention.id),
    interventions,
    score: totalUnmetDemandReduction * 10 + totalBlockedReduction * 2 + totalServedIncrease,
    totalBlockedReduction,
    totalServedIncrease,
    totalUnmetDemandReduction
  };
}

function interventionCombinations(
  interventions: SimulationResourceNetworkBudgetedIntervention[],
  maxInterventions: number
): SimulationResourceNetworkBudgetedIntervention[][] {
  const combinations: SimulationResourceNetworkBudgetedIntervention[][] = [];
  const visit = (startIndex: number, current: SimulationResourceNetworkBudgetedIntervention[]) => {
    if (current.length > 0) combinations.push([...current]);
    if (current.length >= maxInterventions) return;
    for (let index = startIndex; index < interventions.length; index += 1) {
      current.push(interventions[index]);
      visit(index + 1, current);
      current.pop();
    }
  };
  visit(0, []);
  return combinations;
}

function sum<TItem>(items: TItem[], select: (item: TItem) => number): number {
  return items.reduce((total, item) => total + select(item), 0);
}
