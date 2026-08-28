import {
  runSimulationResourceNetwork,
  scoreSimulationResourceNetworkRun,
  type SimulationResourceNetworkRunOptions,
  type SimulationResourceNetworkScenario
} from "./simulationResourceNetworkKernel";
import {
  applySimulationResourceNetworkInterventions,
  buildSimulationResourceNetworkBudgetCurve,
  planSimulationResourceNetworkBudget,
  summarizeSimulationResourceNetworkBudgetPlan,
  type SimulationResourceNetworkBudgetCurvePoint,
  type SimulationResourceNetworkBudgetPlan,
  type SimulationResourceNetworkBudgetPlanSummary,
  type SimulationResourceNetworkBudgetedIntervention
} from "./simulationResourceNetworkPlanner";
import {
  runSimulationResourceNetworkStress,
  type SimulationResourceNetworkShock,
  type SimulationResourceNetworkStressRun
} from "./simulationResourceNetworkShock";

export interface SimulationResourceNetworkBudgetedRecoveryOptions extends SimulationResourceNetworkRunOptions {
  budget: number;
  maxInterventions?: number;
}

export interface SimulationResourceNetworkBudgetedRecoveryPlan {
  budgetPlan: SimulationResourceNetworkBudgetPlan;
  recovered?: SimulationResourceNetworkStressRun;
  recoverySummary: SimulationResourceNetworkBudgetPlanSummary;
  scoreDelta?: number;
  shockIds: string[];
  stressed: SimulationResourceNetworkStressRun;
}

export interface SimulationResourceNetworkRecoveryBudgetCurve {
  budgetCurve: SimulationResourceNetworkBudgetCurvePoint[];
  shockIds: string[];
  stressed: SimulationResourceNetworkStressRun;
}

export function planSimulationResourceNetworkBudgetedRecovery(
  scenario: SimulationResourceNetworkScenario,
  shocks: SimulationResourceNetworkShock[],
  interventions: SimulationResourceNetworkBudgetedIntervention[],
  options: SimulationResourceNetworkBudgetedRecoveryOptions
): SimulationResourceNetworkBudgetedRecoveryPlan {
  const stressed = runSimulationResourceNetworkStress(scenario, shocks, options);
  const budgetPlan = planSimulationResourceNetworkBudget(stressed.scenario, interventions, options);
  const recovered = recoverSimulationResourceNetwork(stressed, budgetPlan, options);
  return {
    budgetPlan,
    recovered,
    recoverySummary: summarizeSimulationResourceNetworkBudgetPlan(budgetPlan),
    scoreDelta: recovered ? recovered.scorecard.viabilityScore - stressed.scorecard.viabilityScore : undefined,
    shockIds: stressed.shockIds,
    stressed
  };
}

export function buildSimulationResourceNetworkRecoveryBudgetCurve(
  scenario: SimulationResourceNetworkScenario,
  shocks: SimulationResourceNetworkShock[],
  interventions: SimulationResourceNetworkBudgetedIntervention[],
  budgets: number[],
  options: SimulationResourceNetworkRunOptions & { maxInterventions?: number }
): SimulationResourceNetworkRecoveryBudgetCurve {
  const stressed = runSimulationResourceNetworkStress(scenario, shocks, options);
  return {
    budgetCurve: buildSimulationResourceNetworkBudgetCurve(stressed.scenario, interventions, budgets, options),
    shockIds: stressed.shockIds,
    stressed
  };
}

function recoverSimulationResourceNetwork(
  stressed: SimulationResourceNetworkStressRun,
  budgetPlan: SimulationResourceNetworkBudgetPlan,
  options: SimulationResourceNetworkRunOptions
): SimulationResourceNetworkStressRun | undefined {
  if (!budgetPlan.selected) return undefined;
  const recoveredScenario = applySimulationResourceNetworkInterventions(
    stressed.scenario,
    budgetPlan.selected.interventions
  );
  const run = runSimulationResourceNetwork(recoveredScenario, options);
  return {
    run,
    scenario: recoveredScenario,
    scorecard: scoreSimulationResourceNetworkRun(run),
    shockIds: stressed.shockIds,
    summary: budgetPlan.selected.comparison.candidateSummary
  };
}
