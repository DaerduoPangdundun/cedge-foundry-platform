import {
  type SimulationResourceNetworkRunOptions
} from "./simulationResourceNetworkKernel";
import {
  type SimulationResourceNetworkRegionalRun,
  type SimulationResourceNetworkRegionalScenario,
  runSimulationResourceNetworkRegional
} from "./simulationResourceNetworkRegion";
import {
  applySimulationResourceNetworkRegionalIntervention,
  planSimulationResourceNetworkRegionalBudget,
  type SimulationResourceNetworkBudgetedRegionalIntervention,
  type SimulationResourceNetworkRegionalBudgetPlan
} from "./simulationResourceNetworkRegionalIntervention";
import {
  runSimulationResourceNetworkRegionalStress,
  type SimulationResourceNetworkRegionalShock,
  type SimulationResourceNetworkRegionalStressRun
} from "./simulationResourceNetworkRegionalStress";

export interface SimulationResourceNetworkRegionalRecoveryOptions extends SimulationResourceNetworkRunOptions {
  budget: number;
}

export interface SimulationResourceNetworkRegionalRecoveryPlan {
  budgetPlan: SimulationResourceNetworkRegionalBudgetPlan;
  recovered?: SimulationResourceNetworkRegionalRun;
  recoverySummary: SimulationResourceNetworkRegionalRecoverySummary;
  shockIds: string[];
  stressed: SimulationResourceNetworkRegionalStressRun;
}

export interface SimulationResourceNetworkRegionalRecoverySummary {
  selectedCost: number;
  selectedId?: string;
  totalServedIncrease: number;
  totalUnmetDemandReduction: number;
  worstRecoveredRegionId?: string;
}

export interface SimulationResourceNetworkRegionalRecoveryBudgetCurvePoint {
  budget: number;
  selectedId?: string;
  totalServedIncrease: number;
  totalUnmetDemandReduction: number;
}

export function planSimulationResourceNetworkRegionalRecovery(
  scenario: SimulationResourceNetworkRegionalScenario,
  shocks: SimulationResourceNetworkRegionalShock[],
  interventions: SimulationResourceNetworkBudgetedRegionalIntervention[],
  options: SimulationResourceNetworkRegionalRecoveryOptions
): SimulationResourceNetworkRegionalRecoveryPlan {
  const stressed = runSimulationResourceNetworkRegionalStress(scenario, shocks, options);
  const budgetPlan = planSimulationResourceNetworkRegionalBudget(
    stressed.regionalScenario,
    interventions,
    options.budget,
    options
  );
  const recovered = recoverRegionalNetwork(stressed.regionalScenario, budgetPlan, options);
  return {
    budgetPlan,
    recovered,
    recoverySummary: summarizeRegionalRecovery(budgetPlan, recovered),
    shockIds: stressed.shockIds,
    stressed
  };
}

export function buildSimulationResourceNetworkRegionalRecoveryBudgetCurve(
  scenario: SimulationResourceNetworkRegionalScenario,
  shocks: SimulationResourceNetworkRegionalShock[],
  interventions: SimulationResourceNetworkBudgetedRegionalIntervention[],
  budgets: number[],
  options: SimulationResourceNetworkRunOptions
): SimulationResourceNetworkRegionalRecoveryBudgetCurvePoint[] {
  return budgets.map((budget) => {
    const plan = planSimulationResourceNetworkRegionalRecovery(scenario, shocks, interventions, {
      ...options,
      budget
    });
    return {
      budget,
      selectedId: plan.recoverySummary.selectedId,
      totalServedIncrease: plan.recoverySummary.totalServedIncrease,
      totalUnmetDemandReduction: plan.recoverySummary.totalUnmetDemandReduction
    };
  });
}

function recoverRegionalNetwork(
  stressedScenario: SimulationResourceNetworkRegionalScenario,
  budgetPlan: SimulationResourceNetworkRegionalBudgetPlan,
  options: SimulationResourceNetworkRunOptions
): SimulationResourceNetworkRegionalRun | undefined {
  if (!budgetPlan.selected) return undefined;
  return runSimulationResourceNetworkRegional(
    applySimulationResourceNetworkRegionalIntervention(stressedScenario, budgetPlan.selected.comparison.intervention),
    options
  );
}

function summarizeRegionalRecovery(
  budgetPlan: SimulationResourceNetworkRegionalBudgetPlan,
  recovered: SimulationResourceNetworkRegionalRun | undefined
): SimulationResourceNetworkRegionalRecoverySummary {
  const worstRecoveredRegion = recovered
    ? [...recovered.summary.regions].sort((left, right) =>
      right.unmetDemand - left.unmetDemand
      || left.averageFulfillmentRate - right.averageFulfillmentRate
      || left.id.localeCompare(right.id)
    )[0]
    : undefined;
  return {
    selectedCost: budgetPlan.selected?.cost ?? 0,
    selectedId: budgetPlan.selected?.id,
    totalServedIncrease: budgetPlan.selected?.totalServedIncrease ?? 0,
    totalUnmetDemandReduction: budgetPlan.selected?.totalUnmetDemandReduction ?? 0,
    worstRecoveredRegionId: worstRecoveredRegion?.unmetDemand ? worstRecoveredRegion.id : undefined
  };
}
