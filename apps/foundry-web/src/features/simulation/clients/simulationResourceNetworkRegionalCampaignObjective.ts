import {
  type SimulationResourceNetworkRegionalCampaignSnapshot
} from "./simulationResourceNetworkRegionalCampaignSnapshot";

export type SimulationResourceNetworkRegionalCampaignObjectiveStatus = "achieved" | "failed";

export interface SimulationResourceNetworkRegionalCampaignObjective {
  id: string;
  label?: string;
  maxShortageEvents?: number;
  maxTotalUnmetDemand?: number;
  minGovernanceScore?: number;
  minSelectedInterventionCount?: number;
}

export interface SimulationResourceNetworkRegionalCampaignObjectiveResult {
  actual: number;
  id: string;
  label?: string;
  limit: number;
  status: SimulationResourceNetworkRegionalCampaignObjectiveStatus;
  type: "governance_score" | "selected_intervention_count" | "shortage_events" | "total_unmet_demand";
}

export interface SimulationResourceNetworkRegionalCampaignObjectiveEvaluation {
  achievedObjectiveIds: string[];
  failedObjectiveIds: string[];
  objectiveCount: number;
  objectiveScore: number;
  results: SimulationResourceNetworkRegionalCampaignObjectiveResult[];
  status: SimulationResourceNetworkRegionalCampaignObjectiveStatus;
}

export interface SimulationResourceNetworkRegionalCampaignObjectiveViewModel {
  achievedCount: number;
  failedCount: number;
  objectiveScore: number;
  primaryFailedObjectiveId?: string;
  stars: number;
  status: SimulationResourceNetworkRegionalCampaignObjectiveStatus;
}

export function evaluateSimulationResourceNetworkRegionalCampaignObjectives(
  snapshot: SimulationResourceNetworkRegionalCampaignSnapshot,
  objectives: SimulationResourceNetworkRegionalCampaignObjective[]
): SimulationResourceNetworkRegionalCampaignObjectiveEvaluation {
  const results = objectives.flatMap((objective) => objectiveResults(snapshot, objective));
  const failedObjectiveIds = unique(results.filter((result) => result.status === "failed").map((result) => result.id));
  const achievedObjectiveIds = objectives
    .map((objective) => objective.id)
    .filter((objectiveId) => !failedObjectiveIds.includes(objectiveId));
  return {
    achievedObjectiveIds,
    failedObjectiveIds,
    objectiveCount: objectives.length,
    objectiveScore: objectives.length === 0 ? 100 : (achievedObjectiveIds.length / objectives.length) * 100,
    results,
    status: failedObjectiveIds.length === 0 ? "achieved" : "failed"
  };
}

export function viewModelForSimulationResourceNetworkRegionalCampaignObjectiveEvaluation(
  evaluation: SimulationResourceNetworkRegionalCampaignObjectiveEvaluation
): SimulationResourceNetworkRegionalCampaignObjectiveViewModel {
  return {
    achievedCount: evaluation.achievedObjectiveIds.length,
    failedCount: evaluation.failedObjectiveIds.length,
    objectiveScore: evaluation.objectiveScore,
    primaryFailedObjectiveId: evaluation.failedObjectiveIds[0],
    stars: starsForObjectiveScore(evaluation.objectiveScore),
    status: evaluation.status
  };
}

export function starsForSimulationResourceNetworkRegionalCampaignObjectiveScore(score: number): number {
  return starsForObjectiveScore(score);
}

function objectiveResults(
  snapshot: SimulationResourceNetworkRegionalCampaignSnapshot,
  objective: SimulationResourceNetworkRegionalCampaignObjective
): SimulationResourceNetworkRegionalCampaignObjectiveResult[] {
  return [
    thresholdResult(objective, "governance_score", snapshot.viewModel.finalGovernanceScore, objective.minGovernanceScore, "min"),
    thresholdResult(objective, "total_unmet_demand", snapshot.viewModel.totalUnmetDemand, objective.maxTotalUnmetDemand, "max"),
    thresholdResult(objective, "shortage_events", snapshot.ledgerSummary.shortageEventCount, objective.maxShortageEvents, "max"),
    thresholdResult(
      objective,
      "selected_intervention_count",
      snapshot.selectedInterventionIds.length,
      objective.minSelectedInterventionCount,
      "min"
    )
  ].filter((result): result is SimulationResourceNetworkRegionalCampaignObjectiveResult => result !== undefined);
}

function thresholdResult(
  objective: SimulationResourceNetworkRegionalCampaignObjective,
  type: SimulationResourceNetworkRegionalCampaignObjectiveResult["type"],
  actual: number,
  limit: number | undefined,
  direction: "max" | "min"
): SimulationResourceNetworkRegionalCampaignObjectiveResult | undefined {
  if (limit === undefined) return undefined;
  const passed = direction === "max" ? actual <= limit : actual >= limit;
  return {
    actual,
    id: objective.id,
    label: objective.label,
    limit,
    status: passed ? "achieved" : "failed",
    type
  };
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function starsForObjectiveScore(score: number): number {
  if (score >= 100) return 3;
  if (score >= 66) return 2;
  return score > 0 ? 1 : 0;
}
