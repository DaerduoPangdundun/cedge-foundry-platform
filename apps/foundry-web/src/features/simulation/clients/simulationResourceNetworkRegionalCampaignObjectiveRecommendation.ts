import {
  planSimulationResourceNetworkRegionalCampaignObjectiveBranches,
  type SimulationResourceNetworkRegionalCampaignObjectiveBranchPlan,
  type SimulationResourceNetworkRegionalCampaignObjectiveBranchResult
} from "./simulationResourceNetworkRegionalCampaignObjectiveBranch";
import {
  type SimulationResourceNetworkRegionalCampaignBranch
} from "./simulationResourceNetworkRegionalCampaignBranch";
import {
  type SimulationResourceNetworkRegionalCampaignObjective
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
import {
  type SimulationResourceNetworkRegionalShock
} from "./simulationResourceNetworkRegionalStress";

export interface SimulationResourceNetworkRegionalCampaignObjectiveRecommendation {
  expectedGovernanceScore: number;
  expectedObjectiveScore: number;
  expectedStars: number;
  expectedTotalUnmetDemand: number;
  kind: "simulation_resource_network_regional_campaign_objective_recommendation";
  nextTurn?: SimulationResourceNetworkRegionalCampaignObjectiveRecommendationTurn;
  rationale: SimulationResourceNetworkRegionalCampaignObjectiveRecommendationRationale;
  selectedBranchId?: string;
  status: "achieved" | "failed" | "unavailable";
}

export interface SimulationResourceNetworkRegionalCampaignObjectiveRecommendationTurn {
  budget: number;
  id: string;
  selectedInterventionIds: string[];
  shocks?: SimulationResourceNetworkRegionalShock[];
}

export interface SimulationResourceNetworkRegionalCampaignObjectiveRecommendationRationale {
  achievedObjectiveIds: string[];
  failedObjectiveIds: string[];
  primaryFailedObjectiveId?: string;
}

export interface SimulationResourceNetworkRegionalCampaignObjectiveRecommendationBundle {
  plan: SimulationResourceNetworkRegionalCampaignObjectiveBranchPlan;
  recommendation: SimulationResourceNetworkRegionalCampaignObjectiveRecommendation;
}

export function recommendSimulationResourceNetworkRegionalCampaignObjectiveBranch(
  scenario: SimulationResourceNetworkRegionalScenario,
  policy: SimulationResourceNetworkRegionalPolicy,
  interventions: SimulationResourceNetworkBudgetedRegionalIntervention[],
  branches: SimulationResourceNetworkRegionalCampaignBranch[],
  objectives: SimulationResourceNetworkRegionalCampaignObjective[]
): SimulationResourceNetworkRegionalCampaignObjectiveRecommendationBundle {
  const plan = planSimulationResourceNetworkRegionalCampaignObjectiveBranches(
    scenario,
    policy,
    interventions,
    branches,
    objectives
  );
  return {
    plan,
    recommendation: buildSimulationResourceNetworkRegionalCampaignObjectiveRecommendation(plan.selected)
  };
}

export function buildSimulationResourceNetworkRegionalCampaignObjectiveRecommendation(
  selected: SimulationResourceNetworkRegionalCampaignObjectiveBranchResult | undefined
): SimulationResourceNetworkRegionalCampaignObjectiveRecommendation {
  if (!selected) {
    return {
      expectedGovernanceScore: 0,
      expectedObjectiveScore: 0,
      expectedStars: 0,
      expectedTotalUnmetDemand: 0,
      kind: "simulation_resource_network_regional_campaign_objective_recommendation",
      rationale: {
        achievedObjectiveIds: [],
        failedObjectiveIds: []
      },
      status: "unavailable"
    };
  }
  return {
    expectedGovernanceScore: selected.branchResult.viewModel.finalGovernanceScore,
    expectedObjectiveScore: selected.evaluation.objectiveScore,
    expectedStars: selected.objectiveViewModel.stars,
    expectedTotalUnmetDemand: selected.branchResult.viewModel.totalUnmetDemand,
    kind: "simulation_resource_network_regional_campaign_objective_recommendation",
    nextTurn: nextTurnRecommendation(selected),
    rationale: {
      achievedObjectiveIds: selected.evaluation.achievedObjectiveIds,
      failedObjectiveIds: selected.evaluation.failedObjectiveIds,
      primaryFailedObjectiveId: selected.objectiveViewModel.primaryFailedObjectiveId
    },
    selectedBranchId: selected.branchResult.branch.id,
    status: selected.objectiveViewModel.status
  };
}

function nextTurnRecommendation(
  selected: SimulationResourceNetworkRegionalCampaignObjectiveBranchResult
): SimulationResourceNetworkRegionalCampaignObjectiveRecommendationTurn | undefined {
  const turnOption = selected.branchResult.branch.options.turns[0];
  const turnResult = selected.branchResult.campaign.turns[0];
  if (!turnOption || !turnResult) return undefined;
  return {
    budget: turnOption.budget,
    id: turnResult.id,
    selectedInterventionIds: turnResult.viewModel.selectedInterventionIds,
    ...(turnOption.shocks ? { shocks: turnOption.shocks } : {})
  };
}
