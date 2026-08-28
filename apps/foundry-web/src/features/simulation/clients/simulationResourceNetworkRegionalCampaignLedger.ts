import {
  type SimulationResourceNetworkRegionalCampaignResult
} from "./simulationResourceNetworkRegionalCampaign";

export type SimulationResourceNetworkRegionalCampaignLedgerEventKind =
  | "interventions_selected"
  | "policy_scored"
  | "shortage_detected"
  | "turn_started";

export interface SimulationResourceNetworkRegionalCampaignLedgerEvent {
  kind: SimulationResourceNetworkRegionalCampaignLedgerEventKind;
  message: string;
  score?: number;
  turnId: string;
  value?: number;
}

export interface SimulationResourceNetworkRegionalCampaignLedger {
  events: SimulationResourceNetworkRegionalCampaignLedgerEvent[];
  summary: SimulationResourceNetworkRegionalCampaignLedgerSummary;
}

export interface SimulationResourceNetworkRegionalCampaignLedgerSummary {
  eventCount: number;
  interventionCount: number;
  shortageEventCount: number;
  turnCount: number;
}

export interface SimulationResourceNetworkRegionalCampaignLedgerViewModel {
  hasShortage: boolean;
  latestMessages: string[];
  lastGovernanceScore?: number;
  summary: SimulationResourceNetworkRegionalCampaignLedgerSummary;
}

export function buildSimulationResourceNetworkRegionalCampaignLedger(
  campaign: SimulationResourceNetworkRegionalCampaignResult
): SimulationResourceNetworkRegionalCampaignLedger {
  const events = campaign.turns.flatMap((turn) => turnEvents(turn.id, turn.viewModel));
  return {
    events,
    summary: summarizeSimulationResourceNetworkRegionalCampaignLedgerEvents(events)
  };
}

export function summarizeSimulationResourceNetworkRegionalCampaignLedgerEvents(
  events: SimulationResourceNetworkRegionalCampaignLedgerEvent[]
): SimulationResourceNetworkRegionalCampaignLedgerSummary {
  return {
    eventCount: events.length,
    interventionCount: events.filter((event) => event.kind === "interventions_selected")
      .reduce((total, event) => total + (event.value ?? 0), 0),
    shortageEventCount: events.filter((event) => event.kind === "shortage_detected").length,
    turnCount: new Set(events.map((event) => event.turnId)).size
  };
}

export function filterSimulationResourceNetworkRegionalCampaignLedgerEvents(
  events: SimulationResourceNetworkRegionalCampaignLedgerEvent[],
  kind: SimulationResourceNetworkRegionalCampaignLedgerEventKind
): SimulationResourceNetworkRegionalCampaignLedgerEvent[] {
  return events.filter((event) => event.kind === kind);
}

export function viewModelForSimulationResourceNetworkRegionalCampaignLedger(
  ledger: SimulationResourceNetworkRegionalCampaignLedger
): SimulationResourceNetworkRegionalCampaignLedgerViewModel {
  const policyScores = ledger.events.filter((event) => event.kind === "policy_scored");
  return {
    hasShortage: ledger.summary.shortageEventCount > 0,
    latestMessages: ledger.events.slice(-3).map((event) => event.message),
    lastGovernanceScore: policyScores.at(-1)?.score,
    summary: ledger.summary
  };
}

function turnEvents(
  turnId: string,
  viewModel: SimulationResourceNetworkRegionalCampaignResult["turns"][number]["viewModel"]
): SimulationResourceNetworkRegionalCampaignLedgerEvent[] {
  return [
    {
      kind: "turn_started",
      message: `${turnId} started`,
      turnId
    },
    {
      kind: "interventions_selected",
      message: `${turnId} selected ${viewModel.selectedInterventionIds.length} interventions`,
      turnId,
      value: viewModel.selectedInterventionIds.length
    },
    {
      kind: "policy_scored",
      message: `${turnId} governance score ${viewModel.governanceScore}`,
      score: viewModel.governanceScore,
      turnId
    },
    ...(
      viewModel.totalUnmetDemand > 0
        ? [{
          kind: "shortage_detected" as const,
          message: `${turnId} unmet demand ${viewModel.totalUnmetDemand}`,
          turnId,
          value: viewModel.totalUnmetDemand
        }]
        : []
    )
  ];
}
