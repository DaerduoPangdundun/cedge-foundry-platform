import {
  type SimulationResourceNetworkRunOptions
} from "./simulationResourceNetworkKernel";
import {
  runSimulationResourceNetworkRegional,
  type SimulationResourceNetworkRegionalRun,
  type SimulationResourceNetworkRegionalScenario
} from "./simulationResourceNetworkRegion";

export interface SimulationResourceNetworkRegionalIntervention {
  id: string;
  label?: string;
  regionInventoryDeltas?: Record<string, Record<string, number>>;
  routeCapacityDeltas?: Record<string, number>;
}

export interface SimulationResourceNetworkBudgetedRegionalIntervention extends SimulationResourceNetworkRegionalIntervention {
  cost: number;
}

export interface SimulationResourceNetworkRegionalComparison {
  baseline: SimulationResourceNetworkRegionalRun;
  candidate: SimulationResourceNetworkRegionalRun;
  intervention: SimulationResourceNetworkRegionalIntervention;
  totalServedDelta: number;
  totalUnmetDemandDelta: number;
}

export interface SimulationResourceNetworkRegionalInterventionScore {
  comparison: SimulationResourceNetworkRegionalComparison;
  id: string;
  label?: string;
  score: number;
  totalServedIncrease: number;
  totalUnmetDemandReduction: number;
}

export interface SimulationResourceNetworkRegionalInterventionSummary {
  selectedId?: string;
  totalServedIncrease: number;
  totalUnmetDemandReduction: number;
}

export interface SimulationResourceNetworkRegionalBudgetPlan {
  budget: number;
  candidates: SimulationResourceNetworkRegionalBudgetCandidate[];
  selected?: SimulationResourceNetworkRegionalBudgetCandidate;
}

export interface SimulationResourceNetworkRegionalBudgetCandidate extends SimulationResourceNetworkRegionalInterventionScore {
  cost: number;
}

export function applySimulationResourceNetworkRegionalIntervention(
  scenario: SimulationResourceNetworkRegionalScenario,
  intervention: SimulationResourceNetworkRegionalIntervention
): SimulationResourceNetworkRegionalScenario {
  return {
    regions: scenario.regions.map((region) => ({
      ...region,
      initialInventory: {
        ...region.initialInventory,
        ...addInventory(region.initialInventory, intervention.regionInventoryDeltas?.[region.id] ?? {})
      }
    })),
    routes: (scenario.routes ?? []).map((route) => ({
      ...route,
      capacity: route.capacity + (intervention.routeCapacityDeltas?.[route.id] ?? 0),
      capacitySchedule: route.capacitySchedule?.map((amount) =>
        amount + (intervention.routeCapacityDeltas?.[route.id] ?? 0)
      )
    }))
  };
}

export function compareSimulationResourceNetworkRegionalIntervention(
  scenario: SimulationResourceNetworkRegionalScenario,
  intervention: SimulationResourceNetworkRegionalIntervention,
  options: SimulationResourceNetworkRunOptions
): SimulationResourceNetworkRegionalComparison {
  const baseline = runSimulationResourceNetworkRegional(scenario, options);
  const candidate = runSimulationResourceNetworkRegional(
    applySimulationResourceNetworkRegionalIntervention(scenario, intervention),
    options
  );
  return {
    baseline,
    candidate,
    intervention,
    totalServedDelta: candidate.summary.totalServed - baseline.summary.totalServed,
    totalUnmetDemandDelta: candidate.summary.totalUnmetDemand - baseline.summary.totalUnmetDemand
  };
}

export function rankSimulationResourceNetworkRegionalInterventions(
  scenario: SimulationResourceNetworkRegionalScenario,
  interventions: SimulationResourceNetworkRegionalIntervention[],
  options: SimulationResourceNetworkRunOptions
): SimulationResourceNetworkRegionalInterventionScore[] {
  return interventions
    .map((intervention) => {
      const comparison = compareSimulationResourceNetworkRegionalIntervention(scenario, intervention, options);
      const totalServedIncrease = Math.max(0, comparison.totalServedDelta);
      const totalUnmetDemandReduction = Math.max(0, -comparison.totalUnmetDemandDelta);
      return {
        comparison,
        id: intervention.id,
        label: intervention.label,
        score: totalUnmetDemandReduction * 10 + totalServedIncrease,
        totalServedIncrease,
        totalUnmetDemandReduction
      };
    })
    .sort((left, right) =>
      right.score - left.score
      || right.totalUnmetDemandReduction - left.totalUnmetDemandReduction
      || left.id.localeCompare(right.id)
    );
}

export function summarizeSimulationResourceNetworkRegionalInterventionScores(
  scores: SimulationResourceNetworkRegionalInterventionScore[]
): SimulationResourceNetworkRegionalInterventionSummary {
  return {
    selectedId: scores[0]?.id,
    totalServedIncrease: scores[0]?.totalServedIncrease ?? 0,
    totalUnmetDemandReduction: scores[0]?.totalUnmetDemandReduction ?? 0
  };
}

export function planSimulationResourceNetworkRegionalBudget(
  scenario: SimulationResourceNetworkRegionalScenario,
  interventions: SimulationResourceNetworkBudgetedRegionalIntervention[],
  budget: number,
  options: SimulationResourceNetworkRunOptions
): SimulationResourceNetworkRegionalBudgetPlan {
  const candidates = interventions
    .map((intervention) => ({
      ...rankSimulationResourceNetworkRegionalInterventions(scenario, [intervention], options)[0],
      cost: intervention.cost
    }))
    .filter((candidate) => candidate.cost <= budget)
    .sort((left, right) =>
      right.score - left.score
      || right.totalUnmetDemandReduction - left.totalUnmetDemandReduction
      || left.cost - right.cost
      || left.id.localeCompare(right.id)
    );
  return {
    budget,
    candidates,
    selected: candidates[0]
  };
}

function addInventory(
  inventory: Record<string, number>,
  deltas: Record<string, number>
): Record<string, number> {
  const resourceIds = new Set([...Object.keys(inventory), ...Object.keys(deltas)]);
  return Object.fromEntries(
    [...resourceIds].map((resourceId) => [resourceId, (inventory[resourceId] ?? 0) + (deltas[resourceId] ?? 0)])
  );
}
