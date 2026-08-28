import {
  type SimulationResourceNetworkRegionalCampaignObjectiveActionCycle
} from "./simulationResourceNetworkRegionalCampaignObjectiveActionCycle";
import {
  type SimulationResourceNetworkRegionalCampaignObjectiveActionRun
} from "./simulationResourceNetworkRegionalCampaignObjectiveActionRunner";

export interface SimulationResourceNetworkRegionalCampaignObjectiveActionCycleViewModel {
  appliedInterventionIds: string[];
  finalGovernanceScore: number;
  finalTotalUnmetDemand: number;
  kind: "simulation_resource_network_regional_campaign_objective_action_cycle_view_model";
  matchedRoundCount: number;
  rounds: SimulationResourceNetworkRegionalCampaignObjectiveActionCycleRoundViewModel[];
  status: "completed" | "stopped";
  stopReason: "max_rounds" | "blocked" | "drifted" | "objective_achieved";
}

export interface SimulationResourceNetworkRegionalCampaignObjectiveActionCycleRoundViewModel {
  actualGovernanceScore: number;
  actualTotalUnmetDemand: number;
  appliedInterventionIds: string[];
  expectedGovernanceScore: number;
  expectedObjectiveScore: number;
  expectedStars: number;
  governanceScoreDelta: number;
  objectiveStatus: "achieved" | "failed" | "unavailable";
  roundIndex: number;
  selectedBranchId?: string;
  status: "matched" | "drifted" | "blocked";
  totalUnmetDemandDelta: number;
  turnId?: string;
}

export function viewModelForSimulationResourceNetworkRegionalCampaignObjectiveActionCycle(
  cycle: SimulationResourceNetworkRegionalCampaignObjectiveActionCycle
): SimulationResourceNetworkRegionalCampaignObjectiveActionCycleViewModel {
  return {
    appliedInterventionIds: cycle.summary.appliedInterventionIds,
    finalGovernanceScore: cycle.summary.finalGovernanceScore,
    finalTotalUnmetDemand: cycle.summary.finalTotalUnmetDemand,
    kind: "simulation_resource_network_regional_campaign_objective_action_cycle_view_model",
    matchedRoundCount: cycle.summary.matchedRoundCount,
    rounds: cycle.rounds.map((round, index) => viewModelForRound(round, index)),
    status: cycle.status,
    stopReason: cycle.stopReason
  };
}

function viewModelForRound(
  round: SimulationResourceNetworkRegionalCampaignObjectiveActionRun,
  roundIndex: number
): SimulationResourceNetworkRegionalCampaignObjectiveActionCycleRoundViewModel {
  return {
    actualGovernanceScore: round.audit.actualGovernanceScore,
    actualTotalUnmetDemand: round.audit.actualTotalUnmetDemand,
    appliedInterventionIds: round.execution.appliedInterventionIds,
    expectedGovernanceScore: round.draft.expected.governanceScore,
    expectedObjectiveScore: round.draft.expected.objectiveScore,
    expectedStars: round.draft.expected.stars,
    governanceScoreDelta: round.audit.governanceScoreDelta,
    objectiveStatus: round.draft.recommendation.status,
    roundIndex,
    selectedBranchId: round.draft.recommendation.selectedBranchId,
    status: round.status,
    totalUnmetDemandDelta: round.audit.totalUnmetDemandDelta,
    turnId: round.draft.recommendation.nextTurn?.id
  };
}
