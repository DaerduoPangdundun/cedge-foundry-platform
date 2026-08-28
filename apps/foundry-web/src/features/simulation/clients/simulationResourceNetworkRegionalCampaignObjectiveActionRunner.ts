import {
  type SimulationResourceNetworkRunOptions
} from "./simulationResourceNetworkKernel";
import {
  draftSimulationResourceNetworkRegionalCampaignObjectiveAction,
  type SimulationResourceNetworkRegionalCampaignObjectiveDraft
} from "./simulationResourceNetworkRegionalCampaignObjectiveDraft";
import {
  executeSimulationResourceNetworkRegionalCampaignObjectiveDraft,
  type SimulationResourceNetworkRegionalCampaignObjectiveDraftExecution
} from "./simulationResourceNetworkRegionalCampaignObjectiveDraftExecutor";
import {
  auditSimulationResourceNetworkRegionalCampaignObjectiveDraftExecution,
  type SimulationResourceNetworkRegionalCampaignObjectiveDraftExecutionAudit
} from "./simulationResourceNetworkRegionalCampaignObjectiveDraftExecutionAudit";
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

export interface SimulationResourceNetworkRegionalCampaignObjectiveActionRun {
  audit: SimulationResourceNetworkRegionalCampaignObjectiveDraftExecutionAudit;
  draft: SimulationResourceNetworkRegionalCampaignObjectiveDraft;
  execution: SimulationResourceNetworkRegionalCampaignObjectiveDraftExecution;
  kind: "simulation_resource_network_regional_campaign_objective_action_run";
  status: "matched" | "drifted" | "blocked";
}

export function runSimulationResourceNetworkRegionalCampaignObjectiveAction(
  scenario: SimulationResourceNetworkRegionalScenario,
  policy: SimulationResourceNetworkRegionalPolicy,
  interventions: SimulationResourceNetworkBudgetedRegionalIntervention[],
  branches: SimulationResourceNetworkRegionalCampaignBranch[],
  objectives: SimulationResourceNetworkRegionalCampaignObjective[],
  options: SimulationResourceNetworkRunOptions
): SimulationResourceNetworkRegionalCampaignObjectiveActionRun {
  const draft = draftSimulationResourceNetworkRegionalCampaignObjectiveAction(
    scenario,
    policy,
    interventions,
    branches,
    objectives
  );
  const execution = executeSimulationResourceNetworkRegionalCampaignObjectiveDraft(scenario, draft);
  const audit = auditSimulationResourceNetworkRegionalCampaignObjectiveDraftExecution(execution, policy, options);
  return {
    audit,
    draft,
    execution,
    kind: "simulation_resource_network_regional_campaign_objective_action_run",
    status: actionRunStatus(audit.status)
  };
}

function actionRunStatus(
  auditStatus: SimulationResourceNetworkRegionalCampaignObjectiveDraftExecutionAudit["status"]
): SimulationResourceNetworkRegionalCampaignObjectiveActionRun["status"] {
  if (auditStatus === "skipped") return "blocked";
  return auditStatus;
}
