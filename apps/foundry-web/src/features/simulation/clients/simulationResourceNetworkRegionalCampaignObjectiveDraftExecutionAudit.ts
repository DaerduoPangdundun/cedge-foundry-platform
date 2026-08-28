import {
  type SimulationResourceNetworkRunOptions
} from "./simulationResourceNetworkKernel";
import {
  type SimulationResourceNetworkRegionalCampaignObjectiveDraftExecution
} from "./simulationResourceNetworkRegionalCampaignObjectiveDraftExecutor";
import {
  evaluateSimulationResourceNetworkRegionalPolicy,
  summarizeSimulationResourceNetworkRegionalPolicyEvaluation,
  type SimulationResourceNetworkRegionalPolicy
} from "./simulationResourceNetworkRegionalPolicy";
import {
  runSimulationResourceNetworkRegional
} from "./simulationResourceNetworkRegion";

export interface SimulationResourceNetworkRegionalCampaignObjectiveDraftExecutionAudit {
  actualGovernanceScore: number;
  actualTotalUnmetDemand: number;
  expectedGovernanceScore: number;
  expectedTotalUnmetDemand: number;
  governanceScoreDelta: number;
  kind: "simulation_resource_network_regional_campaign_objective_draft_execution_audit";
  status: "matched" | "drifted" | "skipped";
  totalUnmetDemandDelta: number;
}

export function auditSimulationResourceNetworkRegionalCampaignObjectiveDraftExecution(
  execution: SimulationResourceNetworkRegionalCampaignObjectiveDraftExecution,
  policy: SimulationResourceNetworkRegionalPolicy,
  options: SimulationResourceNetworkRunOptions
): SimulationResourceNetworkRegionalCampaignObjectiveDraftExecutionAudit {
  if (execution.status === "blocked") {
    return skippedAudit(execution);
  }
  const run = runSimulationResourceNetworkRegional(execution.scenario, options);
  const summary = summarizeSimulationResourceNetworkRegionalPolicyEvaluation(
    evaluateSimulationResourceNetworkRegionalPolicy(run, policy)
  );
  const actualGovernanceScore = summary.governanceScore;
  const actualTotalUnmetDemand = run.summary.totalUnmetDemand;
  const governanceScoreDelta = actualGovernanceScore - execution.receipt.expectedGovernanceScore;
  const totalUnmetDemandDelta = actualTotalUnmetDemand - execution.receipt.expectedTotalUnmetDemand;
  return {
    actualGovernanceScore,
    actualTotalUnmetDemand,
    expectedGovernanceScore: execution.receipt.expectedGovernanceScore,
    expectedTotalUnmetDemand: execution.receipt.expectedTotalUnmetDemand,
    governanceScoreDelta,
    kind: "simulation_resource_network_regional_campaign_objective_draft_execution_audit",
    status: governanceScoreDelta === 0 && totalUnmetDemandDelta === 0 ? "matched" : "drifted",
    totalUnmetDemandDelta
  };
}

function skippedAudit(
  execution: SimulationResourceNetworkRegionalCampaignObjectiveDraftExecution
): SimulationResourceNetworkRegionalCampaignObjectiveDraftExecutionAudit {
  return {
    actualGovernanceScore: 0,
    actualTotalUnmetDemand: 0,
    expectedGovernanceScore: execution.receipt.expectedGovernanceScore,
    expectedTotalUnmetDemand: execution.receipt.expectedTotalUnmetDemand,
    governanceScoreDelta: 0,
    kind: "simulation_resource_network_regional_campaign_objective_draft_execution_audit",
    status: "skipped",
    totalUnmetDemandDelta: 0
  };
}
