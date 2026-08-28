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

export interface SimulationResourceNetworkRegionalPolicyPlanOptions extends SimulationResourceNetworkRunOptions {
  budget: number;
  maxInterventions?: number;
}

export interface SimulationResourceNetworkRegionalPolicyCandidate {
  cost: number;
  evaluation: SimulationResourceNetworkRegionalPolicyEvaluation;
  governanceScore: number;
  interventionIds: string[];
  interventions: SimulationResourceNetworkBudgetedRegionalIntervention[];
  run: SimulationResourceNetworkRegionalRun;
  violationCount: number;
}

export interface SimulationResourceNetworkRegionalPolicyPlan {
  baseline: SimulationResourceNetworkRegionalPolicyEvaluation;
  budget: number;
  candidates: SimulationResourceNetworkRegionalPolicyCandidate[];
  selected?: SimulationResourceNetworkRegionalPolicyCandidate;
}

export interface SimulationResourceNetworkRegionalPolicyPlanSummary {
  baselineScore: number;
  budget: number;
  scoreDelta: number;
  selectedCost: number;
  selectedInterventionIds: string[];
  selectedPolicySummary?: SimulationResourceNetworkRegionalPolicySummary;
}

export interface SimulationResourceNetworkRegionalPolicyBudgetCurvePoint {
  budget: number;
  governanceScore: number;
  selectedInterventionIds: string[];
  violationCount: number;
}

export interface SimulationResourceNetworkRegionalPolicyPlanExplanation {
  remainingViolationIds: string[];
  resolvedViolationIds: string[];
  selectedInterventionIds: string[];
}

export function planSimulationResourceNetworkRegionalPolicyBudget(
  scenario: SimulationResourceNetworkRegionalScenario,
  policy: SimulationResourceNetworkRegionalPolicy,
  interventions: SimulationResourceNetworkBudgetedRegionalIntervention[],
  options: SimulationResourceNetworkRegionalPolicyPlanOptions
): SimulationResourceNetworkRegionalPolicyPlan {
  const baselineRun = runSimulationResourceNetworkRegional(scenario, options);
  const baseline = evaluateSimulationResourceNetworkRegionalPolicy(baselineRun, policy);
  const candidates = interventionCombinations(interventions, options.maxInterventions ?? interventions.length)
    .map((combination) => scorePolicyCombination(scenario, policy, combination, options))
    .filter((candidate) => candidate.cost <= options.budget)
    .sort((left, right) =>
      right.governanceScore - left.governanceScore
      || left.violationCount - right.violationCount
      || right.run.summary.totalServed - left.run.summary.totalServed
      || left.cost - right.cost
      || left.interventionIds.join("|").localeCompare(right.interventionIds.join("|"))
    );
  return {
    baseline,
    budget: options.budget,
    candidates,
    selected: candidates[0]
  };
}

export function summarizeSimulationResourceNetworkRegionalPolicyPlan(
  plan: SimulationResourceNetworkRegionalPolicyPlan
): SimulationResourceNetworkRegionalPolicyPlanSummary {
  const baselineScore = scoreSimulationResourceNetworkRegionalPolicyEvaluation(plan.baseline);
  return {
    baselineScore,
    budget: plan.budget,
    scoreDelta: (plan.selected?.governanceScore ?? baselineScore) - baselineScore,
    selectedCost: plan.selected?.cost ?? 0,
    selectedInterventionIds: plan.selected?.interventionIds ?? [],
    selectedPolicySummary: plan.selected
      ? summarizeSimulationResourceNetworkRegionalPolicyEvaluation(plan.selected.evaluation)
      : undefined
  };
}

export function buildSimulationResourceNetworkRegionalPolicyBudgetCurve(
  scenario: SimulationResourceNetworkRegionalScenario,
  policy: SimulationResourceNetworkRegionalPolicy,
  interventions: SimulationResourceNetworkBudgetedRegionalIntervention[],
  budgets: number[],
  options: SimulationResourceNetworkRunOptions & { maxInterventions?: number }
): SimulationResourceNetworkRegionalPolicyBudgetCurvePoint[] {
  return budgets.map((budget) => {
    const plan = planSimulationResourceNetworkRegionalPolicyBudget(scenario, policy, interventions, {
      ...options,
      budget
    });
    return {
      budget,
      governanceScore: plan.selected?.governanceScore ?? scoreSimulationResourceNetworkRegionalPolicyEvaluation(plan.baseline),
      selectedInterventionIds: plan.selected?.interventionIds ?? [],
      violationCount: plan.selected?.violationCount ?? plan.baseline.violationCount
    };
  });
}

export function explainSimulationResourceNetworkRegionalPolicyPlan(
  plan: SimulationResourceNetworkRegionalPolicyPlan
): SimulationResourceNetworkRegionalPolicyPlanExplanation {
  const selectedViolationIds = new Set(plan.selected?.evaluation.violations.map((violation) => violation.id) ?? []);
  return {
    remainingViolationIds: [...selectedViolationIds],
    resolvedViolationIds: plan.baseline.violations
      .map((violation) => violation.id)
      .filter((violationId) => !selectedViolationIds.has(violationId)),
    selectedInterventionIds: plan.selected?.interventionIds ?? []
  };
}

function scorePolicyCombination(
  scenario: SimulationResourceNetworkRegionalScenario,
  policy: SimulationResourceNetworkRegionalPolicy,
  interventions: SimulationResourceNetworkBudgetedRegionalIntervention[],
  options: SimulationResourceNetworkRunOptions
): SimulationResourceNetworkRegionalPolicyCandidate {
  const candidateScenario = interventions.reduce(
    (current, intervention) => applySimulationResourceNetworkRegionalIntervention(current, intervention),
    scenario
  );
  const run = runSimulationResourceNetworkRegional(candidateScenario, options);
  const evaluation = evaluateSimulationResourceNetworkRegionalPolicy(run, policy);
  return {
    cost: sum(interventions, (intervention) => intervention.cost),
    evaluation,
    governanceScore: scoreSimulationResourceNetworkRegionalPolicyEvaluation(evaluation),
    interventionIds: interventions.map((intervention) => intervention.id),
    interventions,
    run,
    violationCount: evaluation.violationCount
  };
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
