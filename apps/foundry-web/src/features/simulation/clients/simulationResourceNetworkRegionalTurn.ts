import {
  type SimulationResourceNetworkRunOptions
} from "./simulationResourceNetworkKernel";
import {
  applySimulationResourceNetworkRegionalIntervention,
  type SimulationResourceNetworkBudgetedRegionalIntervention
} from "./simulationResourceNetworkRegionalIntervention";
import {
  evaluateSimulationResourceNetworkRegionalPolicy,
  scoreSimulationResourceNetworkRegionalPolicyEvaluation,
  summarizeSimulationResourceNetworkRegionalPolicyEvaluation,
  type SimulationResourceNetworkRegionalPolicy,
  type SimulationResourceNetworkRegionalPolicyEvaluation,
  type SimulationResourceNetworkRegionalPolicySummary
} from "./simulationResourceNetworkRegionalPolicy";
import {
  planSimulationResourceNetworkRegionalPolicyBudget,
  summarizeSimulationResourceNetworkRegionalPolicyPlan,
  type SimulationResourceNetworkRegionalPolicyPlanSummary
} from "./simulationResourceNetworkRegionalPolicyPlanner";
import {
  runSimulationResourceNetworkRegional,
  type SimulationResourceNetworkRegionalRun,
  type SimulationResourceNetworkRegionalScenario
} from "./simulationResourceNetworkRegion";
import {
  applySimulationResourceNetworkRegionalShocks,
  type SimulationResourceNetworkRegionalShock
} from "./simulationResourceNetworkRegionalStress";
import {
  detectSimulationResourceNetworkRegionalTimelineKeyframes,
  summarizeSimulationResourceNetworkRegionalTimeline,
  timelineSimulationResourceNetworkRegionalRun,
  type SimulationResourceNetworkRegionalTimelineKeyframes,
  type SimulationResourceNetworkRegionalTimelineSummary
} from "./simulationResourceNetworkRegionalTimeline";

export interface SimulationResourceNetworkRegionalTurnOptions extends SimulationResourceNetworkRunOptions {
  budget: number;
  shocks?: SimulationResourceNetworkRegionalShock[];
}

export interface SimulationResourceNetworkRegionalTurnResult {
  baselinePolicy: SimulationResourceNetworkRegionalPolicyEvaluation;
  baselineRun: SimulationResourceNetworkRegionalRun;
  finalPolicy: SimulationResourceNetworkRegionalPolicyEvaluation;
  finalPolicySummary: SimulationResourceNetworkRegionalPolicySummary;
  finalRun: SimulationResourceNetworkRegionalRun;
  keyframes: SimulationResourceNetworkRegionalTimelineKeyframes;
  policyPlanSummary: SimulationResourceNetworkRegionalPolicyPlanSummary;
  scoreDelta: number;
  selectedInterventionIds: string[];
  timelineSummary: SimulationResourceNetworkRegionalTimelineSummary;
  workingScenario: SimulationResourceNetworkRegionalScenario;
}

export interface SimulationResourceNetworkRegionalTurnViewModel {
  firstShortageTick?: number;
  governanceScore: number;
  scoreDelta: number;
  selectedInterventionIds: string[];
  status: "passed" | "failed";
  totalServed: number;
  totalUnmetDemand: number;
  violationCount: number;
}

export function runSimulationResourceNetworkRegionalGovernanceTurn(
  scenario: SimulationResourceNetworkRegionalScenario,
  policy: SimulationResourceNetworkRegionalPolicy,
  interventions: SimulationResourceNetworkBudgetedRegionalIntervention[],
  options: SimulationResourceNetworkRegionalTurnOptions
): SimulationResourceNetworkRegionalTurnResult {
  const workingScenario = options.shocks?.length
    ? applySimulationResourceNetworkRegionalShocks(scenario, options.shocks, options)
    : scenario;
  const baselineRun = runSimulationResourceNetworkRegional(workingScenario, options);
  const baselinePolicy = evaluateSimulationResourceNetworkRegionalPolicy(baselineRun, policy);
  const policyPlan = planSimulationResourceNetworkRegionalPolicyBudget(
    workingScenario,
    policy,
    interventions,
    options
  );
  const finalScenario = policyPlan.selected
    ? policyPlan.selected.interventions.reduce(
      (current, intervention) => applySimulationResourceNetworkRegionalIntervention(current, intervention),
      workingScenario
    )
    : workingScenario;
  const finalRun = runSimulationResourceNetworkRegional(finalScenario, options);
  const finalPolicy = evaluateSimulationResourceNetworkRegionalPolicy(finalRun, policy);
  const timeline = timelineSimulationResourceNetworkRegionalRun(finalRun);
  return {
    baselinePolicy,
    baselineRun,
    finalPolicy,
    finalPolicySummary: summarizeSimulationResourceNetworkRegionalPolicyEvaluation(finalPolicy),
    finalRun,
    keyframes: detectSimulationResourceNetworkRegionalTimelineKeyframes(timeline),
    policyPlanSummary: summarizeSimulationResourceNetworkRegionalPolicyPlan(policyPlan),
    scoreDelta: scoreSimulationResourceNetworkRegionalPolicyEvaluation(finalPolicy)
      - scoreSimulationResourceNetworkRegionalPolicyEvaluation(baselinePolicy),
    selectedInterventionIds: policyPlan.selected?.interventionIds ?? [],
    timelineSummary: summarizeSimulationResourceNetworkRegionalTimeline(timeline),
    workingScenario
  };
}

export function viewModelForSimulationResourceNetworkRegionalTurn(
  turn: SimulationResourceNetworkRegionalTurnResult
): SimulationResourceNetworkRegionalTurnViewModel {
  return {
    firstShortageTick: turn.keyframes.firstShortageTick,
    governanceScore: turn.finalPolicySummary.governanceScore,
    scoreDelta: turn.scoreDelta,
    selectedInterventionIds: turn.selectedInterventionIds,
    status: turn.finalPolicySummary.status,
    totalServed: turn.timelineSummary.totalServed,
    totalUnmetDemand: turn.timelineSummary.totalUnmetDemand,
    violationCount: turn.finalPolicySummary.violationCount
  };
}
