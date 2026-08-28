import {
  recommendSimulationResourceNetworkRegionalCampaignObjectiveBranch,
  type SimulationResourceNetworkRegionalCampaignObjectiveRecommendation
} from "./simulationResourceNetworkRegionalCampaignObjectiveRecommendation";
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

export interface SimulationResourceNetworkRegionalCampaignObjectiveDraft {
  expected: SimulationResourceNetworkRegionalCampaignObjectiveDraftExpected;
  kind: "simulation_resource_network_regional_campaign_objective_draft";
  recommendation: SimulationResourceNetworkRegionalCampaignObjectiveRecommendation;
  selectedInterventions: SimulationResourceNetworkBudgetedRegionalIntervention[];
  status: "ready" | "blocked";
}

export interface SimulationResourceNetworkRegionalCampaignObjectiveDraftExpected {
  governanceScore: number;
  objectiveScore: number;
  stars: number;
  totalUnmetDemand: number;
}

export function draftSimulationResourceNetworkRegionalCampaignObjectiveAction(
  scenario: SimulationResourceNetworkRegionalScenario,
  policy: SimulationResourceNetworkRegionalPolicy,
  interventions: SimulationResourceNetworkBudgetedRegionalIntervention[],
  branches: SimulationResourceNetworkRegionalCampaignBranch[],
  objectives: SimulationResourceNetworkRegionalCampaignObjective[]
): SimulationResourceNetworkRegionalCampaignObjectiveDraft {
  const { recommendation } = recommendSimulationResourceNetworkRegionalCampaignObjectiveBranch(
    scenario,
    policy,
    interventions,
    branches,
    objectives
  );
  return buildSimulationResourceNetworkRegionalCampaignObjectiveDraft(recommendation, interventions);
}

export function buildSimulationResourceNetworkRegionalCampaignObjectiveDraft(
  recommendation: SimulationResourceNetworkRegionalCampaignObjectiveRecommendation,
  interventions: SimulationResourceNetworkBudgetedRegionalIntervention[]
): SimulationResourceNetworkRegionalCampaignObjectiveDraft {
  const selectedInterventions = selectDraftInterventions(
    recommendation.nextTurn?.selectedInterventionIds ?? [],
    interventions
  );
  return {
    expected: {
      governanceScore: recommendation.expectedGovernanceScore,
      objectiveScore: recommendation.expectedObjectiveScore,
      stars: recommendation.expectedStars,
      totalUnmetDemand: recommendation.expectedTotalUnmetDemand
    },
    kind: "simulation_resource_network_regional_campaign_objective_draft",
    recommendation,
    selectedInterventions,
    status: recommendation.status === "unavailable" ? "blocked" : "ready"
  };
}

function selectDraftInterventions(
  selectedInterventionIds: string[],
  interventions: SimulationResourceNetworkBudgetedRegionalIntervention[]
): SimulationResourceNetworkBudgetedRegionalIntervention[] {
  return selectedInterventionIds
    .map((interventionId) => interventions.find((intervention) => intervention.id === interventionId))
    .filter((intervention): intervention is SimulationResourceNetworkBudgetedRegionalIntervention => intervention !== undefined);
}
