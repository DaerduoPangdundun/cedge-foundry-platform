import {
  runSimulationResourceNetworkRegionalCampaign,
  type SimulationResourceNetworkRegionalCampaignOptions,
  type SimulationResourceNetworkRegionalCampaignResult
} from "./simulationResourceNetworkRegionalCampaign";
import {
  type SimulationResourceNetworkBudgetedRegionalIntervention
} from "./simulationResourceNetworkRegionalIntervention";
import {
  type SimulationResourceNetworkRegionalPolicy
} from "./simulationResourceNetworkRegionalPolicy";
import {
  type SimulationResourceNetworkRegionalScenario
} from "./simulationResourceNetworkRegion";
import {
  buildSimulationResourceNetworkRegionalCampaignSnapshot,
  viewModelForSimulationResourceNetworkRegionalCampaignSnapshot,
  type SimulationResourceNetworkRegionalCampaignSnapshot,
  type SimulationResourceNetworkRegionalCampaignSnapshotViewModel
} from "./simulationResourceNetworkRegionalCampaignSnapshot";

export interface SimulationResourceNetworkRegionalCampaignBranch {
  id: string;
  label?: string;
  options: SimulationResourceNetworkRegionalCampaignOptions;
}

export interface SimulationResourceNetworkRegionalCampaignBranchResult {
  branch: SimulationResourceNetworkRegionalCampaignBranch;
  campaign: SimulationResourceNetworkRegionalCampaignResult;
  snapshot: SimulationResourceNetworkRegionalCampaignSnapshot;
  viewModel: SimulationResourceNetworkRegionalCampaignSnapshotViewModel;
}

export interface SimulationResourceNetworkRegionalCampaignBranchPlan {
  branches: SimulationResourceNetworkRegionalCampaignBranchResult[];
  selected?: SimulationResourceNetworkRegionalCampaignBranchResult;
  summary: SimulationResourceNetworkRegionalCampaignBranchSummary;
}

export interface SimulationResourceNetworkRegionalCampaignBranchSummary {
  branchCount: number;
  selectedBranchId?: string;
  selectedGovernanceScore: number;
  selectedTotalUnmetDemand: number;
}

export interface SimulationResourceNetworkRegionalCampaignBranchGap {
  branchId: string;
  governanceScoreGap: number;
  totalUnmetDemandGap: number;
}

export function planSimulationResourceNetworkRegionalCampaignBranches(
  scenario: SimulationResourceNetworkRegionalScenario,
  policy: SimulationResourceNetworkRegionalPolicy,
  interventions: SimulationResourceNetworkBudgetedRegionalIntervention[],
  branches: SimulationResourceNetworkRegionalCampaignBranch[]
): SimulationResourceNetworkRegionalCampaignBranchPlan {
  const results = branches
    .map((branch) => runBranch(scenario, policy, interventions, branch))
    .sort((left, right) =>
      right.viewModel.finalGovernanceScore - left.viewModel.finalGovernanceScore
      || left.viewModel.totalUnmetDemand - right.viewModel.totalUnmetDemand
      || right.campaign.summary.totalServed - left.campaign.summary.totalServed
      || left.branch.id.localeCompare(right.branch.id)
    );
  return {
    branches: results,
    selected: results[0],
    summary: summarizeSimulationResourceNetworkRegionalCampaignBranchResults(results)
  };
}

export function summarizeSimulationResourceNetworkRegionalCampaignBranchResults(
  results: SimulationResourceNetworkRegionalCampaignBranchResult[]
): SimulationResourceNetworkRegionalCampaignBranchSummary {
  return {
    branchCount: results.length,
    selectedBranchId: results[0]?.branch.id,
    selectedGovernanceScore: results[0]?.viewModel.finalGovernanceScore ?? 0,
    selectedTotalUnmetDemand: results[0]?.viewModel.totalUnmetDemand ?? 0
  };
}

export function explainSimulationResourceNetworkRegionalCampaignBranchGaps(
  results: SimulationResourceNetworkRegionalCampaignBranchResult[]
): SimulationResourceNetworkRegionalCampaignBranchGap[] {
  const selected = results[0];
  if (!selected) return [];
  return results.slice(1).map((result) => ({
    branchId: result.branch.id,
    governanceScoreGap: selected.viewModel.finalGovernanceScore - result.viewModel.finalGovernanceScore,
    totalUnmetDemandGap: result.viewModel.totalUnmetDemand - selected.viewModel.totalUnmetDemand
  }));
}

function runBranch(
  scenario: SimulationResourceNetworkRegionalScenario,
  policy: SimulationResourceNetworkRegionalPolicy,
  interventions: SimulationResourceNetworkBudgetedRegionalIntervention[],
  branch: SimulationResourceNetworkRegionalCampaignBranch
): SimulationResourceNetworkRegionalCampaignBranchResult {
  const campaign = runSimulationResourceNetworkRegionalCampaign(
    scenario,
    policy,
    interventions,
    branch.options
  );
  const { snapshot } = buildSimulationResourceNetworkRegionalCampaignSnapshot(campaign);
  return {
    branch,
    campaign,
    snapshot,
    viewModel: viewModelForSimulationResourceNetworkRegionalCampaignSnapshot(snapshot)
  };
}
