import {
  type SimulationResourceNetworkRunOptions
} from "./simulationResourceNetworkKernel";
import {
  runSimulationResourceNetworkRegionalCampaignObjectiveAction,
  type SimulationResourceNetworkRegionalCampaignObjectiveActionRun
} from "./simulationResourceNetworkRegionalCampaignObjectiveActionRunner";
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

export interface SimulationResourceNetworkRegionalCampaignObjectiveActionCycleOptions extends SimulationResourceNetworkRunOptions {
  maxRounds: number;
  stopWhenObjectiveAchieved?: boolean;
}

export interface SimulationResourceNetworkRegionalCampaignObjectiveActionCycle {
  finalScenario: SimulationResourceNetworkRegionalScenario;
  kind: "simulation_resource_network_regional_campaign_objective_action_cycle";
  rounds: SimulationResourceNetworkRegionalCampaignObjectiveActionRun[];
  status: "completed" | "stopped";
  stopReason: "max_rounds" | "blocked" | "drifted" | "objective_achieved";
  summary: SimulationResourceNetworkRegionalCampaignObjectiveActionCycleSummary;
}

export interface SimulationResourceNetworkRegionalCampaignObjectiveActionCycleSummary {
  appliedInterventionIds: string[];
  finalGovernanceScore: number;
  finalTotalUnmetDemand: number;
  matchedRoundCount: number;
  roundCount: number;
}

export function runSimulationResourceNetworkRegionalCampaignObjectiveActionCycle(
  scenario: SimulationResourceNetworkRegionalScenario,
  policy: SimulationResourceNetworkRegionalPolicy,
  interventions: SimulationResourceNetworkBudgetedRegionalIntervention[],
  branches: SimulationResourceNetworkRegionalCampaignBranch[],
  objectives: SimulationResourceNetworkRegionalCampaignObjective[],
  options: SimulationResourceNetworkRegionalCampaignObjectiveActionCycleOptions
): SimulationResourceNetworkRegionalCampaignObjectiveActionCycle {
  const rounds: SimulationResourceNetworkRegionalCampaignObjectiveActionRun[] = [];
  let currentScenario = scenario;
  let stopReason: SimulationResourceNetworkRegionalCampaignObjectiveActionCycle["stopReason"] = "max_rounds";
  for (let roundIndex = 0; roundIndex < options.maxRounds; roundIndex += 1) {
    const run = runSimulationResourceNetworkRegionalCampaignObjectiveAction(
      currentScenario,
      policy,
      interventions,
      branches,
      objectives,
      options
    );
    rounds.push(run);
    currentScenario = run.execution.scenario;
    if (run.status === "blocked" || run.status === "drifted") {
      stopReason = run.status;
      break;
    }
    if (options.stopWhenObjectiveAchieved && run.draft.recommendation.status === "achieved") {
      stopReason = "objective_achieved";
      break;
    }
  }
  return {
    finalScenario: currentScenario,
    kind: "simulation_resource_network_regional_campaign_objective_action_cycle",
    rounds,
    status: stopReason === "max_rounds" ? "completed" : "stopped",
    stopReason,
    summary: summarizeSimulationResourceNetworkRegionalCampaignObjectiveActionCycle(rounds)
  };
}

export function summarizeSimulationResourceNetworkRegionalCampaignObjectiveActionCycle(
  rounds: SimulationResourceNetworkRegionalCampaignObjectiveActionRun[]
): SimulationResourceNetworkRegionalCampaignObjectiveActionCycleSummary {
  const finalAudit = rounds.at(-1)?.audit;
  return {
    appliedInterventionIds: rounds.flatMap((round) => round.execution.appliedInterventionIds),
    finalGovernanceScore: finalAudit?.actualGovernanceScore ?? 0,
    finalTotalUnmetDemand: finalAudit?.actualTotalUnmetDemand ?? 0,
    matchedRoundCount: rounds.filter((round) => round.status === "matched").length,
    roundCount: rounds.length
  };
}
