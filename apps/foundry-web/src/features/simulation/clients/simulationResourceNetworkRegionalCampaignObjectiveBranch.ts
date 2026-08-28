import {
  planSimulationResourceNetworkRegionalCampaignBranches,
  type SimulationResourceNetworkRegionalCampaignBranch,
  type SimulationResourceNetworkRegionalCampaignBranchResult
} from "./simulationResourceNetworkRegionalCampaignBranch";
import {
  evaluateSimulationResourceNetworkRegionalCampaignObjectives,
  viewModelForSimulationResourceNetworkRegionalCampaignObjectiveEvaluation,
  type SimulationResourceNetworkRegionalCampaignObjective,
  type SimulationResourceNetworkRegionalCampaignObjectiveEvaluation,
  type SimulationResourceNetworkRegionalCampaignObjectiveViewModel
} from "./simulationResourceNetworkRegionalCampaignObjective";
import {
  type SimulationResourceNetworkBudgetedRegionalIntervention
} from "./simulationResourceNetworkRegionalIntervention";
import {
  type SimulationResourceNetworkRegionalPolicy
} from "./simulationResourceNetworkRegionalPolicy";
import {
  type SimulationResourceNetworkRegionalScenario
} from "./simulationResourceNetworkRegion";

export interface SimulationResourceNetworkRegionalCampaignObjectiveBranchResult {
  branchResult: SimulationResourceNetworkRegionalCampaignBranchResult;
  evaluation: SimulationResourceNetworkRegionalCampaignObjectiveEvaluation;
  objectiveViewModel: SimulationResourceNetworkRegionalCampaignObjectiveViewModel;
}

export interface SimulationResourceNetworkRegionalCampaignObjectiveBranchPlan {
  branches: SimulationResourceNetworkRegionalCampaignObjectiveBranchResult[];
  selected?: SimulationResourceNetworkRegionalCampaignObjectiveBranchResult;
  summary: SimulationResourceNetworkRegionalCampaignObjectiveBranchSummary;
}

export interface SimulationResourceNetworkRegionalCampaignObjectiveBranchSummary {
  branchCount: number;
  selectedBranchId?: string;
  selectedObjectiveScore: number;
  selectedStars: number;
  selectedStatus?: "achieved" | "failed";
}

export interface SimulationResourceNetworkRegionalCampaignObjectiveBranchGap {
  branchId: string;
  objectiveScoreGap: number;
  starsGap: number;
  totalUnmetDemandGap: number;
}

export function planSimulationResourceNetworkRegionalCampaignObjectiveBranches(
  scenario: SimulationResourceNetworkRegionalScenario,
  policy: SimulationResourceNetworkRegionalPolicy,
  interventions: SimulationResourceNetworkBudgetedRegionalIntervention[],
  branches: SimulationResourceNetworkRegionalCampaignBranch[],
  objectives: SimulationResourceNetworkRegionalCampaignObjective[]
): SimulationResourceNetworkRegionalCampaignObjectiveBranchPlan {
  const branchPlan = planSimulationResourceNetworkRegionalCampaignBranches(
    scenario,
    policy,
    interventions,
    branches
  );
  const evaluatedBranches = branchPlan.branches
    .map((branchResult) => evaluateBranchObjectives(branchResult, objectives))
    .sort(compareObjectiveBranchResults);
  return {
    branches: evaluatedBranches,
    selected: evaluatedBranches[0],
    summary: summarizeSimulationResourceNetworkRegionalCampaignObjectiveBranchResults(evaluatedBranches)
  };
}

export function summarizeSimulationResourceNetworkRegionalCampaignObjectiveBranchResults(
  results: SimulationResourceNetworkRegionalCampaignObjectiveBranchResult[]
): SimulationResourceNetworkRegionalCampaignObjectiveBranchSummary {
  const selected = results[0];
  return {
    branchCount: results.length,
    selectedBranchId: selected?.branchResult.branch.id,
    selectedObjectiveScore: selected?.evaluation.objectiveScore ?? 0,
    selectedStars: selected?.objectiveViewModel.stars ?? 0,
    selectedStatus: selected?.objectiveViewModel.status
  };
}

export function explainSimulationResourceNetworkRegionalCampaignObjectiveBranchGaps(
  results: SimulationResourceNetworkRegionalCampaignObjectiveBranchResult[]
): SimulationResourceNetworkRegionalCampaignObjectiveBranchGap[] {
  const selected = results[0];
  if (!selected) return [];
  return results.slice(1).map((result) => ({
    branchId: result.branchResult.branch.id,
    objectiveScoreGap: selected.evaluation.objectiveScore - result.evaluation.objectiveScore,
    starsGap: selected.objectiveViewModel.stars - result.objectiveViewModel.stars,
    totalUnmetDemandGap: result.branchResult.viewModel.totalUnmetDemand - selected.branchResult.viewModel.totalUnmetDemand
  }));
}

function evaluateBranchObjectives(
  branchResult: SimulationResourceNetworkRegionalCampaignBranchResult,
  objectives: SimulationResourceNetworkRegionalCampaignObjective[]
): SimulationResourceNetworkRegionalCampaignObjectiveBranchResult {
  const evaluation = evaluateSimulationResourceNetworkRegionalCampaignObjectives(branchResult.snapshot, objectives);
  return {
    branchResult,
    evaluation,
    objectiveViewModel: viewModelForSimulationResourceNetworkRegionalCampaignObjectiveEvaluation(evaluation)
  };
}

function compareObjectiveBranchResults(
  left: SimulationResourceNetworkRegionalCampaignObjectiveBranchResult,
  right: SimulationResourceNetworkRegionalCampaignObjectiveBranchResult
): number {
  return right.objectiveViewModel.stars - left.objectiveViewModel.stars
    || right.evaluation.objectiveScore - left.evaluation.objectiveScore
    || right.branchResult.viewModel.finalGovernanceScore - left.branchResult.viewModel.finalGovernanceScore
    || left.branchResult.viewModel.totalUnmetDemand - right.branchResult.viewModel.totalUnmetDemand
    || left.branchResult.branch.id.localeCompare(right.branchResult.branch.id);
}
