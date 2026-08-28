import {
  type SimulationResourceNetworkRegionalCampaignObjectiveDraft
} from "./simulationResourceNetworkRegionalCampaignObjectiveDraft";
import {
  applySimulationResourceNetworkRegionalIntervention
} from "./simulationResourceNetworkRegionalIntervention";
import {
  type SimulationResourceNetworkRegionalScenario
} from "./simulationResourceNetworkRegion";
import {
  applySimulationResourceNetworkRegionalShocks,
  type SimulationResourceNetworkRegionalShock
} from "./simulationResourceNetworkRegionalStress";

export interface SimulationResourceNetworkRegionalCampaignObjectiveDraftExecution {
  appliedInterventionIds: string[];
  beforeScenario: SimulationResourceNetworkRegionalScenario;
  kind: "simulation_resource_network_regional_campaign_objective_draft_execution";
  receipt: SimulationResourceNetworkRegionalCampaignObjectiveDraftExecutionReceipt;
  scenario: SimulationResourceNetworkRegionalScenario;
  status: "applied" | "blocked";
}

export interface SimulationResourceNetworkRegionalCampaignObjectiveDraftExecutionReceipt {
  expectedGovernanceScore: number;
  expectedObjectiveScore: number;
  expectedStars: number;
  expectedTotalUnmetDemand: number;
  selectedBranchId?: string;
  turnId?: string;
}

export function executeSimulationResourceNetworkRegionalCampaignObjectiveDraft(
  scenario: SimulationResourceNetworkRegionalScenario,
  draft: SimulationResourceNetworkRegionalCampaignObjectiveDraft
): SimulationResourceNetworkRegionalCampaignObjectiveDraftExecution {
  if (draft.status === "blocked") {
    return {
      appliedInterventionIds: [],
      beforeScenario: scenario,
      kind: "simulation_resource_network_regional_campaign_objective_draft_execution",
      receipt: receiptFromDraft(draft),
      scenario,
      status: "blocked"
    };
  }
  const workingScenario = applyDraftShocks(scenario, draft.recommendation.nextTurn?.shocks ?? []);
  const appliedScenario = draft.selectedInterventions.reduce(
    (currentScenario, intervention) => applySimulationResourceNetworkRegionalIntervention(currentScenario, intervention),
    workingScenario
  );
  return {
    appliedInterventionIds: draft.selectedInterventions.map((intervention) => intervention.id),
    beforeScenario: scenario,
    kind: "simulation_resource_network_regional_campaign_objective_draft_execution",
    receipt: receiptFromDraft(draft),
    scenario: appliedScenario,
    status: "applied"
  };
}

function applyDraftShocks(
  scenario: SimulationResourceNetworkRegionalScenario,
  shocks: SimulationResourceNetworkRegionalShock[]
): SimulationResourceNetworkRegionalScenario {
  if (shocks.length === 0) return scenario;
  return applySimulationResourceNetworkRegionalShocks(scenario, shocks, {
    tickCount: Math.max(...shocks.map((shock) => shock.endTick), 1)
  });
}

function receiptFromDraft(
  draft: SimulationResourceNetworkRegionalCampaignObjectiveDraft
): SimulationResourceNetworkRegionalCampaignObjectiveDraftExecutionReceipt {
  return {
    expectedGovernanceScore: draft.expected.governanceScore,
    expectedObjectiveScore: draft.expected.objectiveScore,
    expectedStars: draft.expected.stars,
    expectedTotalUnmetDemand: draft.expected.totalUnmetDemand,
    selectedBranchId: draft.recommendation.selectedBranchId,
    turnId: draft.recommendation.nextTurn?.id
  };
}
