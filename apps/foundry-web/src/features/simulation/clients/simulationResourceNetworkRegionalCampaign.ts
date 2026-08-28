import {
  type SimulationResourceNetworkRunOptions
} from "./simulationResourceNetworkKernel";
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
import {
  runSimulationResourceNetworkRegionalGovernanceTurn,
  viewModelForSimulationResourceNetworkRegionalTurn,
  type SimulationResourceNetworkRegionalTurnResult,
  type SimulationResourceNetworkRegionalTurnViewModel
} from "./simulationResourceNetworkRegionalTurn";

export interface SimulationResourceNetworkRegionalCampaignTurn {
  budget: number;
  id: string;
  shocks?: SimulationResourceNetworkRegionalShock[];
}

export interface SimulationResourceNetworkRegionalCampaignOptions extends SimulationResourceNetworkRunOptions {
  turns: SimulationResourceNetworkRegionalCampaignTurn[];
}

export interface SimulationResourceNetworkRegionalCampaignTurnResult {
  endingScenario: SimulationResourceNetworkRegionalScenario;
  id: string;
  result: SimulationResourceNetworkRegionalTurnResult;
  startingScenario: SimulationResourceNetworkRegionalScenario;
  viewModel: SimulationResourceNetworkRegionalTurnViewModel;
}

export interface SimulationResourceNetworkRegionalCampaignResult {
  finalScenario: SimulationResourceNetworkRegionalScenario;
  summary: SimulationResourceNetworkRegionalCampaignSummary;
  turns: SimulationResourceNetworkRegionalCampaignTurnResult[];
}

export interface SimulationResourceNetworkRegionalCampaignSummary {
  finalGovernanceScore: number;
  selectedInterventionIds: string[];
  totalScoreDelta: number;
  totalServed: number;
  totalUnmetDemand: number;
  turnCount: number;
}

export interface SimulationResourceNetworkRegionalCampaignViewModel {
  finalGovernanceScore: number;
  selectedInterventionIds: string[];
  status: "passed" | "failed";
  totalServed: number;
  totalUnmetDemand: number;
  turns: SimulationResourceNetworkRegionalCampaignTurnViewModel[];
}

export interface SimulationResourceNetworkRegionalCampaignTurnViewModel {
  governanceScore: number;
  id: string;
  selectedInterventionIds: string[];
  status: "passed" | "failed";
  totalServed: number;
  totalUnmetDemand: number;
}

export function runSimulationResourceNetworkRegionalCampaign(
  scenario: SimulationResourceNetworkRegionalScenario,
  policy: SimulationResourceNetworkRegionalPolicy,
  interventions: SimulationResourceNetworkBudgetedRegionalIntervention[],
  options: SimulationResourceNetworkRegionalCampaignOptions
): SimulationResourceNetworkRegionalCampaignResult {
  const turns: SimulationResourceNetworkRegionalCampaignTurnResult[] = [];
  let currentScenario = scenario;
  for (const turn of options.turns) {
    const result = runSimulationResourceNetworkRegionalGovernanceTurn(
      currentScenario,
      policy,
      interventions,
      {
        budget: turn.budget,
        shocks: turn.shocks,
        tickCount: options.tickCount
      }
    );
    const endingScenario = carryForwardRegionalInventory(result.finalRun.regionalScenario, result.finalRun.summary);
    turns.push({
      endingScenario,
      id: turn.id,
      result,
      startingScenario: currentScenario,
      viewModel: viewModelForSimulationResourceNetworkRegionalTurn(result)
    });
    currentScenario = endingScenario;
  }
  return {
    finalScenario: currentScenario,
    summary: summarizeSimulationResourceNetworkRegionalCampaign(turns),
    turns
  };
}

export function summarizeSimulationResourceNetworkRegionalCampaign(
  turns: SimulationResourceNetworkRegionalCampaignTurnResult[]
): SimulationResourceNetworkRegionalCampaignSummary {
  return {
    finalGovernanceScore: turns.at(-1)?.viewModel.governanceScore ?? 0,
    selectedInterventionIds: turns.flatMap((turn) => turn.viewModel.selectedInterventionIds),
    totalScoreDelta: turns.reduce((total, turn) => total + turn.viewModel.scoreDelta, 0),
    totalServed: turns.reduce((total, turn) => total + turn.viewModel.totalServed, 0),
    totalUnmetDemand: turns.reduce((total, turn) => total + turn.viewModel.totalUnmetDemand, 0),
    turnCount: turns.length
  };
}

export function viewModelForSimulationResourceNetworkRegionalCampaign(
  campaign: SimulationResourceNetworkRegionalCampaignResult
): SimulationResourceNetworkRegionalCampaignViewModel {
  return {
    finalGovernanceScore: campaign.summary.finalGovernanceScore,
    selectedInterventionIds: campaign.summary.selectedInterventionIds,
    status: campaign.turns.at(-1)?.viewModel.status ?? "failed",
    totalServed: campaign.summary.totalServed,
    totalUnmetDemand: campaign.summary.totalUnmetDemand,
    turns: campaign.turns.map((turn) => ({
      governanceScore: turn.viewModel.governanceScore,
      id: turn.id,
      selectedInterventionIds: turn.viewModel.selectedInterventionIds,
      status: turn.viewModel.status,
      totalServed: turn.viewModel.totalServed,
      totalUnmetDemand: turn.viewModel.totalUnmetDemand
    }))
  };
}

function carryForwardRegionalInventory(
  scenario: SimulationResourceNetworkRegionalScenario,
  summary: SimulationResourceNetworkRegionalTurnResult["finalRun"]["summary"]
): SimulationResourceNetworkRegionalScenario {
  return {
    regions: scenario.regions.map((region) => ({
      ...region,
      initialInventory: summary.regions.find((item) => item.id === region.id)?.finalInventory ?? region.initialInventory
    })),
    routes: scenario.routes
  };
}
