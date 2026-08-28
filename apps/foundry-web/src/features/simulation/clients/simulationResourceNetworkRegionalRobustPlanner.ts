import {
  type SimulationResourceNetworkRunOptions
} from "./simulationResourceNetworkKernel";
import {
  applySimulationResourceNetworkRegionalIntervention,
  type SimulationResourceNetworkBudgetedRegionalIntervention
} from "./simulationResourceNetworkRegionalIntervention";
import {
  runSimulationResourceNetworkRegional,
  type SimulationResourceNetworkRegionalRun,
  type SimulationResourceNetworkRegionalScenario
} from "./simulationResourceNetworkRegion";
import {
  applySimulationResourceNetworkRegionalShocks,
  runSimulationResourceNetworkRegionalStress,
  type SimulationResourceNetworkRegionalShockSet
} from "./simulationResourceNetworkRegionalStress";

export interface SimulationResourceNetworkRegionalRobustPlanOptions extends SimulationResourceNetworkRunOptions {
  budget: number;
  maxInterventions?: number;
}

export interface SimulationResourceNetworkRegionalRobustOutcome {
  recovered: SimulationResourceNetworkRegionalRun;
  shockSetId: string;
  stressed: SimulationResourceNetworkRegionalRun;
  worstRecoveredRegionId?: string;
}

export interface SimulationResourceNetworkRegionalRobustCandidate {
  cost: number;
  interventionIds: string[];
  interventions: SimulationResourceNetworkBudgetedRegionalIntervention[];
  outcomes: SimulationResourceNetworkRegionalRobustOutcome[];
  totalServed: number;
  totalUnmetDemand: number;
  worstRegionFulfillmentRate: number;
}

export interface SimulationResourceNetworkRegionalRobustPlan {
  budget: number;
  candidates: SimulationResourceNetworkRegionalRobustCandidate[];
  selected?: SimulationResourceNetworkRegionalRobustCandidate;
  shockSetCount: number;
}

export interface SimulationResourceNetworkRegionalRobustSummary {
  budget: number;
  selectedCost: number;
  selectedInterventionIds: string[];
  shockSetCount: number;
  totalServed: number;
  totalUnmetDemand: number;
  weakestRegionIds: string[];
  worstRegionFulfillmentRate: number;
}

export interface SimulationResourceNetworkRegionalRobustBudgetCurvePoint {
  budget: number;
  selectedInterventionIds: string[];
  totalUnmetDemand: number;
  worstRegionFulfillmentRate: number;
}

export interface SimulationResourceNetworkRegionalRobustOutcomeDelta {
  servedDelta: number;
  shockSetId: string;
  unmetDemandDelta: number;
}

export function planSimulationResourceNetworkRegionalRobustBudget(
  scenario: SimulationResourceNetworkRegionalScenario,
  shockSets: SimulationResourceNetworkRegionalShockSet[],
  interventions: SimulationResourceNetworkBudgetedRegionalIntervention[],
  options: SimulationResourceNetworkRegionalRobustPlanOptions
): SimulationResourceNetworkRegionalRobustPlan {
  const candidates = interventionCombinations(interventions, options.maxInterventions ?? interventions.length)
    .map((combination) => scoreRegionalRobustCombination(scenario, shockSets, combination, options))
    .filter((candidate) => candidate.cost <= options.budget)
    .sort((left, right) =>
      left.totalUnmetDemand - right.totalUnmetDemand
      || right.worstRegionFulfillmentRate - left.worstRegionFulfillmentRate
      || right.totalServed - left.totalServed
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

export function summarizeSimulationResourceNetworkRegionalRobustPlan(
  plan: SimulationResourceNetworkRegionalRobustPlan
): SimulationResourceNetworkRegionalRobustSummary {
  const selected = plan.selected;
  return {
    budget: plan.budget,
    selectedCost: selected?.cost ?? 0,
    selectedInterventionIds: selected?.interventionIds ?? [],
    shockSetCount: plan.shockSetCount,
    totalServed: selected?.totalServed ?? 0,
    totalUnmetDemand: selected?.totalUnmetDemand ?? 0,
    weakestRegionIds: selected ? weakestRegionIds(selected) : [],
    worstRegionFulfillmentRate: selected?.worstRegionFulfillmentRate ?? 0
  };
}

export function buildSimulationResourceNetworkRegionalRobustBudgetCurve(
  scenario: SimulationResourceNetworkRegionalScenario,
  shockSets: SimulationResourceNetworkRegionalShockSet[],
  interventions: SimulationResourceNetworkBudgetedRegionalIntervention[],
  budgets: number[],
  options: SimulationResourceNetworkRunOptions & { maxInterventions?: number }
): SimulationResourceNetworkRegionalRobustBudgetCurvePoint[] {
  return budgets.map((budget) => {
    const summary = summarizeSimulationResourceNetworkRegionalRobustPlan(
      planSimulationResourceNetworkRegionalRobustBudget(scenario, shockSets, interventions, {
        ...options,
        budget
      })
    );
    return {
      budget,
      selectedInterventionIds: summary.selectedInterventionIds,
      totalUnmetDemand: summary.totalUnmetDemand,
      worstRegionFulfillmentRate: summary.worstRegionFulfillmentRate
    };
  });
}

export function explainSimulationResourceNetworkRegionalRobustCandidate(
  candidate: SimulationResourceNetworkRegionalRobustCandidate
): SimulationResourceNetworkRegionalRobustOutcomeDelta[] {
  return candidate.outcomes.map((outcome) => ({
    servedDelta: outcome.recovered.summary.totalServed - outcome.stressed.summary.totalServed,
    shockSetId: outcome.shockSetId,
    unmetDemandDelta: outcome.recovered.summary.totalUnmetDemand - outcome.stressed.summary.totalUnmetDemand
  }));
}

function scoreRegionalRobustCombination(
  scenario: SimulationResourceNetworkRegionalScenario,
  shockSets: SimulationResourceNetworkRegionalShockSet[],
  interventions: SimulationResourceNetworkBudgetedRegionalIntervention[],
  options: SimulationResourceNetworkRunOptions
): SimulationResourceNetworkRegionalRobustCandidate {
  const outcomes = shockSets.map((shockSet) => {
    const stressed = runSimulationResourceNetworkRegionalStress(scenario, shockSet.shocks, options);
    const recoveredScenario = interventions.reduce(
      (current, intervention) => applySimulationResourceNetworkRegionalIntervention(current, intervention),
      applySimulationResourceNetworkRegionalShocks(scenario, shockSet.shocks, options)
    );
    const recovered = runSimulationResourceNetworkRegional(recoveredScenario, options);
    return {
      recovered,
      shockSetId: shockSet.id,
      stressed: stressed.run,
      worstRecoveredRegionId: worstRegion(recovered)?.id
    };
  });
  return {
    cost: sum(interventions, (intervention) => intervention.cost),
    interventionIds: interventions.map((intervention) => intervention.id),
    interventions,
    outcomes,
    totalServed: sum(outcomes, (outcome) => outcome.recovered.summary.totalServed),
    totalUnmetDemand: sum(outcomes, (outcome) => outcome.recovered.summary.totalUnmetDemand),
    worstRegionFulfillmentRate: Math.min(...outcomes.flatMap((outcome) =>
      outcome.recovered.summary.regions.map((region) => region.averageFulfillmentRate)
    ))
  };
}

function weakestRegionIds(candidate: SimulationResourceNetworkRegionalRobustCandidate): string[] {
  return candidate.outcomes.flatMap((outcome) =>
    outcome.recovered.summary.regions
      .filter((region) => region.averageFulfillmentRate === candidate.worstRegionFulfillmentRate)
      .map((region) => region.id)
  );
}

function worstRegion(run: SimulationResourceNetworkRegionalRun) {
  return [...run.summary.regions].sort((left, right) =>
    right.unmetDemand - left.unmetDemand
    || left.averageFulfillmentRate - right.averageFulfillmentRate
    || left.id.localeCompare(right.id)
  )[0];
}

function interventionCombinations(
  interventions: SimulationResourceNetworkBudgetedRegionalIntervention[],
  maxInterventions: number
): SimulationResourceNetworkBudgetedRegionalIntervention[][] {
  const combinations: SimulationResourceNetworkBudgetedRegionalIntervention[][] = [];
  const visit = (startIndex: number, current: SimulationResourceNetworkBudgetedRegionalIntervention[]) => {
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
