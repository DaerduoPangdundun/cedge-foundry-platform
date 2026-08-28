import { describe, expect, it } from "vitest";
import { runSimulationResourceNetworkRegionalCampaign } from "./simulationResourceNetworkRegionalCampaign";
import {
  buildSimulationResourceNetworkRegionalCampaignSnapshot,
  diffSimulationResourceNetworkRegionalCampaignSnapshots,
  viewModelForSimulationResourceNetworkRegionalCampaignSnapshot
} from "./simulationResourceNetworkRegionalCampaignSnapshot";

describe("simulation resource network regional campaign snapshot", () => {
  it("builds a saveable campaign snapshot bundle", () => {
    const bundle = buildSimulationResourceNetworkRegionalCampaignSnapshot(campaignFixture(2));

    expect(bundle.snapshot).toMatchObject({
      finalInventoryByRegion: {
        downtown: { goods: 0 },
        suburb: { goods: 6 }
      },
      kind: "simulation_resource_network_regional_campaign_snapshot",
      ledgerSummary: {
        eventCount: 3,
        interventionCount: 1,
        shortageEventCount: 0,
        turnCount: 1
      },
      selectedInterventionIds: ["seed-downtown"],
      turnCount: 1,
      version: 1
    });
    expect(bundle.snapshot.viewModel).toMatchObject({
      finalGovernanceScore: 100,
      status: "passed",
      totalServed: 6,
      totalUnmetDemand: 0
    });
    expect(bundle.ledger.events).toHaveLength(3);
  });

  it("diffs campaign snapshots", () => {
    const before = buildSimulationResourceNetworkRegionalCampaignSnapshot(campaignFixture(0)).snapshot;
    const after = buildSimulationResourceNetworkRegionalCampaignSnapshot(campaignFixture(2)).snapshot;

    expect(diffSimulationResourceNetworkRegionalCampaignSnapshots(before, after)).toEqual({
      finalGovernanceScoreDelta: 50,
      finalInventoryDeltasByRegion: {
        downtown: { goods: 0 },
        suburb: { goods: 0 }
      },
      selectedInterventionDelta: 1,
      totalUnmetDemandDelta: -2
    });
  });

  it("builds a snapshot view model", () => {
    const { snapshot } = buildSimulationResourceNetworkRegionalCampaignSnapshot(campaignFixture(2));

    expect(viewModelForSimulationResourceNetworkRegionalCampaignSnapshot(snapshot)).toEqual({
      eventCount: 3,
      finalGovernanceScore: 100,
      hasShortage: false,
      selectedInterventionCount: 1,
      status: "passed",
      totalUnmetDemand: 0,
      turnCount: 1
    });
  });
});

function campaignFixture(budget: number) {
  return runSimulationResourceNetworkRegionalCampaign(
    campaignScenario(),
    campaignPolicy(),
    [
      {
        id: "seed-downtown",
        cost: 2,
        regionInventoryDeltas: { downtown: { goods: 2 } }
      }
    ],
    {
      tickCount: 1,
      turns: [
        {
          budget,
          id: "turn-one"
        }
      ]
    }
  );
}

function campaignPolicy() {
  return {
    maxRouteUtilizationRate: 1,
    maxUnmetDemandByRegion: { downtown: 0 },
    minFulfillmentRateByRegion: { downtown: 1 }
  };
}

function campaignScenario() {
  return {
    regions: [
      {
        activities: [],
        demands: [
          {
            amount: 6,
            id: "hospital",
            priority: 10,
            resourceId: "goods"
          }
        ],
        id: "downtown",
        initialInventory: { goods: 0 }
      },
      {
        activities: [],
        id: "suburb",
        initialInventory: { goods: 10 }
      }
    ],
    routes: [
      {
        capacity: 4,
        fromRegionId: "suburb",
        id: "suburb-to-downtown",
        resourceId: "goods",
        toRegionId: "downtown"
      }
    ]
  };
}
