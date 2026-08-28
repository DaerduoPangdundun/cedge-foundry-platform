import {
  viewModelForSimulationResourceNetworkRegionalCampaign,
  type SimulationResourceNetworkRegionalCampaignResult,
  type SimulationResourceNetworkRegionalCampaignViewModel
} from "./simulationResourceNetworkRegionalCampaign";
import {
  buildSimulationResourceNetworkRegionalCampaignLedger,
  type SimulationResourceNetworkRegionalCampaignLedger,
  type SimulationResourceNetworkRegionalCampaignLedgerSummary
} from "./simulationResourceNetworkRegionalCampaignLedger";

export interface SimulationResourceNetworkRegionalCampaignSnapshot {
  finalInventoryByRegion: Record<string, Record<string, number>>;
  kind: "simulation_resource_network_regional_campaign_snapshot";
  ledgerSummary: SimulationResourceNetworkRegionalCampaignLedgerSummary;
  selectedInterventionIds: string[];
  turnCount: number;
  version: 1;
  viewModel: SimulationResourceNetworkRegionalCampaignViewModel;
}

export interface SimulationResourceNetworkRegionalCampaignSnapshotBundle {
  ledger: SimulationResourceNetworkRegionalCampaignLedger;
  snapshot: SimulationResourceNetworkRegionalCampaignSnapshot;
}

export interface SimulationResourceNetworkRegionalCampaignSnapshotDiff {
  finalGovernanceScoreDelta: number;
  finalInventoryDeltasByRegion: Record<string, Record<string, number>>;
  selectedInterventionDelta: number;
  totalUnmetDemandDelta: number;
}

export interface SimulationResourceNetworkRegionalCampaignSnapshotViewModel {
  eventCount: number;
  finalGovernanceScore: number;
  hasShortage: boolean;
  selectedInterventionCount: number;
  status: "passed" | "failed";
  totalUnmetDemand: number;
  turnCount: number;
}

export function buildSimulationResourceNetworkRegionalCampaignSnapshot(
  campaign: SimulationResourceNetworkRegionalCampaignResult
): SimulationResourceNetworkRegionalCampaignSnapshotBundle {
  const ledger = buildSimulationResourceNetworkRegionalCampaignLedger(campaign);
  return {
    ledger,
    snapshot: {
      finalInventoryByRegion: Object.fromEntries(
        campaign.finalScenario.regions.map((region) => [region.id, region.initialInventory])
      ),
      kind: "simulation_resource_network_regional_campaign_snapshot",
      ledgerSummary: ledger.summary,
      selectedInterventionIds: campaign.summary.selectedInterventionIds,
      turnCount: campaign.summary.turnCount,
      version: 1,
      viewModel: viewModelForSimulationResourceNetworkRegionalCampaign(campaign)
    }
  };
}

export function diffSimulationResourceNetworkRegionalCampaignSnapshots(
  before: SimulationResourceNetworkRegionalCampaignSnapshot,
  after: SimulationResourceNetworkRegionalCampaignSnapshot
): SimulationResourceNetworkRegionalCampaignSnapshotDiff {
  return {
    finalGovernanceScoreDelta: after.viewModel.finalGovernanceScore - before.viewModel.finalGovernanceScore,
    finalInventoryDeltasByRegion: diffInventoryByRegion(before.finalInventoryByRegion, after.finalInventoryByRegion),
    selectedInterventionDelta: after.selectedInterventionIds.length - before.selectedInterventionIds.length,
    totalUnmetDemandDelta: after.viewModel.totalUnmetDemand - before.viewModel.totalUnmetDemand
  };
}

export function viewModelForSimulationResourceNetworkRegionalCampaignSnapshot(
  snapshot: SimulationResourceNetworkRegionalCampaignSnapshot
): SimulationResourceNetworkRegionalCampaignSnapshotViewModel {
  return {
    eventCount: snapshot.ledgerSummary.eventCount,
    finalGovernanceScore: snapshot.viewModel.finalGovernanceScore,
    hasShortage: snapshot.viewModel.totalUnmetDemand > 0 || snapshot.ledgerSummary.shortageEventCount > 0,
    selectedInterventionCount: snapshot.selectedInterventionIds.length,
    status: snapshot.viewModel.status,
    totalUnmetDemand: snapshot.viewModel.totalUnmetDemand,
    turnCount: snapshot.turnCount
  };
}

function diffInventoryByRegion(
  before: Record<string, Record<string, number>>,
  after: Record<string, Record<string, number>>
): Record<string, Record<string, number>> {
  const regionIds = new Set([...Object.keys(before), ...Object.keys(after)]);
  return Object.fromEntries(
    [...regionIds].map((regionId) => [
      regionId,
      diffInventory(before[regionId] ?? {}, after[regionId] ?? {})
    ])
  );
}

function diffInventory(
  before: Record<string, number>,
  after: Record<string, number>
): Record<string, number> {
  const resourceIds = new Set([...Object.keys(before), ...Object.keys(after)]);
  return Object.fromEntries(
    [...resourceIds].map((resourceId) => [resourceId, (after[resourceId] ?? 0) - (before[resourceId] ?? 0)])
  );
}
