import {
  runSimulationResourceNetwork,
  scoreSimulationResourceNetworkRun,
  type SimulationResourceNetworkRunOptions,
  type SimulationResourceNetworkScenario,
  type SimulationResourceNetworkScorecard
} from "./simulationResourceNetworkKernel";
import {
  applySimulationResourceNetworkInterventions,
  type SimulationResourceNetworkBudgetedIntervention
} from "./simulationResourceNetworkPlanner";
import {
  applySimulationResourceNetworkShocks,
  runSimulationResourceNetworkStress,
  type SimulationResourceNetworkShockSet
} from "./simulationResourceNetworkShock";

export interface SimulationResourceNetworkRobustPlanOptions extends SimulationResourceNetworkRunOptions {
  budget: number;
  maxInterventions?: number;
}

export interface SimulationResourceNetworkRobustOutcome {
  recoveredScorecard: SimulationResourceNetworkScorecard;
  shockIds: string[];
  shockSetId: string;
  stressedScorecard: SimulationResourceNetworkScorecard;
}

export interface SimulationResourceNetworkRobustCandidate {
  averageViabilityScore: number;
  cost: number;
  interventionIds: string[];
  interventions: SimulationResourceNetworkBudgetedIntervention[];
  outcomes: SimulationResourceNetworkRobustOutcome[];
  totalUnmetDemand: number;
  worstViabilityScore: number;
}

export interface SimulationResourceNetworkRobustPlan {
  budget: number;
  candidates: SimulationResourceNetworkRobustCandidate[];
  selected?: SimulationResourceNetworkRobustCandidate;
  shockSetCount: number;
}

export interface SimulationResourceNetworkRobustPlanSummary {
  averageViabilityScore: number;
  budget: number;
  selectedCost: number;
  selectedInterventionIds: string[];
  shockSetCount: number;
  weakestShockSetIds: string[];
  totalUnmetDemand: number;
  worstViabilityScore: number;
}

export interface SimulationResourceNetworkRobustBudgetCurvePoint {
  averageViabilityScore: number;
  budget: number;
  selectedInterventionIds: string[];
  totalUnmetDemand: number;
  worstViabilityScore: number;
}

export function planSimulationResourceNetworkRobustBudget(
  scenario: SimulationResourceNetworkScenario,
  shockSets: SimulationResourceNetworkShockSet[],
  interventions: SimulationResourceNetworkBudgetedIntervention[],
  options: SimulationResourceNetworkRobustPlanOptions
): SimulationResourceNetworkRobustPlan {
  const candidates = interventionCombinations(interventions, options.maxInterventions ?? interventions.length)
    .map((combination) => scoreRobustCombination(scenario, shockSets, combination, options))
    .filter((candidate) => candidate.cost <= options.budget)
    .sort((left, right) =>
      right.worstViabilityScore - left.worstViabilityScore
      || right.averageViabilityScore - left.averageViabilityScore
      || left.totalUnmetDemand - right.totalUnmetDemand
      || left.cost - right.cost
      || left.interventionIds.join("|").localeCompare(right.interventionIds.join("|"))
    );
  return {
    budget: options.budget,
    candidates,
    selected: candidates[0],
    shockSetCount: shockSets.length
  };
}

export function summarizeSimulationResourceNetworkRobustPlan(
  plan: SimulationResourceNetworkRobustPlan
): SimulationResourceNetworkRobustPlanSummary {
  return {
    averageViabilityScore: plan.selected?.averageViabilityScore ?? 0,
    budget: plan.budget,
    selectedCost: plan.selected?.cost ?? 0,
    selectedInterventionIds: plan.selected?.interventionIds ?? [],
    shockSetCount: plan.shockSetCount,
    weakestShockSetIds: plan.selected?.outcomes
      .filter((outcome) => outcome.recoveredScorecard.viabilityScore === plan.selected?.worstViabilityScore)
      .map((outcome) => outcome.shockSetId) ?? [],
    totalUnmetDemand: plan.selected?.totalUnmetDemand ?? 0,
    worstViabilityScore: plan.selected?.worstViabilityScore ?? 0
  };
}

export function buildSimulationResourceNetworkRobustBudgetCurve(
  scenario: SimulationResourceNetworkScenario,
  shockSets: SimulationResourceNetworkShockSet[],
  interventions: SimulationResourceNetworkBudgetedIntervention[],
  budgets: number[],
  options: SimulationResourceNetworkRunOptions & { maxInterventions?: number }
): SimulationResourceNetworkRobustBudgetCurvePoint[] {
  return budgets.map((budget) => {
    const summary = summarizeSimulationResourceNetworkRobustPlan(
      planSimulationResourceNetworkRobustBudget(scenario, shockSets, interventions, {
        ...options,
        budget
      })
    );
    return {
      averageViabilityScore: summary.averageViabilityScore,
      budget,
      selectedInterventionIds: summary.selectedInterventionIds,
      totalUnmetDemand: summary.totalUnmetDemand,
      worstViabilityScore: summary.worstViabilityScore
    };
  });
}

function scoreRobustCombination(
  scenario: SimulationResourceNetworkScenario,
  shockSets: SimulationResourceNetworkShockSet[],
  interventions: SimulationResourceNetworkBudgetedIntervention[],
  options: SimulationResourceNetworkRunOptions
): SimulationResourceNetworkRobustCandidate {
  const outcomes = shockSets.map((shockSet) => {
    const stressed = runSimulationResourceNetworkStress(scenario, shockSet.shocks, options);
    const recoveredScenario = applySimulationResourceNetworkInterventions(
      applySimulationResourceNetworkShocks(scenario, shockSet.shocks, options),
      interventions
    );
    const recoveredRun = runSimulationResourceNetwork(recoveredScenario, options);
    return {
      recoveredScorecard: scoreSimulationResourceNetworkRun(recoveredRun),
      shockIds: shockSet.shocks.map((shock) => shock.id),
      shockSetId: shockSet.id,
      stressedScorecard: stressed.scorecard
    };
  });
  return {
    averageViabilityScore: average(outcomes.map((outcome) => outcome.recoveredScorecard.viabilityScore)),
    cost: sum(interventions, (intervention) => intervention.cost),
    interventionIds: interventions.map((intervention) => intervention.id),
    interventions,
    outcomes,
    totalUnmetDemand: sum(outcomes, (outcome) => outcome.recoveredScorecard.summary.totalUnmetDemand),
    worstViabilityScore: Math.min(...outcomes.map((outcome) => outcome.recoveredScorecard.viabilityScore))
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

function average(values: number[]): number {
  return values.length === 0 ? 0 : sum(values, (value) => value) / values.length;
}

function sum<TItem>(items: TItem[], select: (item: TItem) => number): number {
  return items.reduce((total, item) => total + select(item), 0);
}
