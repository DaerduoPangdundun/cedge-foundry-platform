import { describe, expect, it } from "vitest";
import {
  runSimulationResourceNetworkRegionalCampaign,
  summarizeSimulationResourceNetworkRegionalCampaign,
  viewModelForSimulationResourceNetworkRegionalCampaign
} from "./simulationResourceNetworkRegionalCampaign";

describe("simulation resource network regional campaign", () => {
  it("runs multiple governance turns and carries inventory forward", () => {
    const campaign = runSimulationResourceNetworkRegionalCampaign(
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
            budget: 2,
            id: "stabilize"
          },
          {
            budget: 0,
            id: "route-pressure",
            shocks: [
              {
                id: "route-limit",
                endTick: 1,
                routeCapacityMultipliers: { "suburb-to-downtown": 0.5 },
                startTick: 1
              }
            ]
          }
        ]
      }
    );

    expect(campaign.turns.map((turn) => ({
      id: turn.id,
      selected: turn.viewModel.selectedInterventionIds,
      served: turn.viewModel.totalServed,
      unmet: turn.viewModel.totalUnmetDemand
    }))).toEqual([
      { id: "stabilize", selected: ["seed-downtown"], served: 6, unmet: 0 },
      { id: "route-pressure", selected: [], served: 2, unmet: 4 }
    ]);
    expect(campaign.turns[0].endingScenario.regions.map((region) => [region.id, region.initialInventory])).toEqual([
      ["downtown", { goods: 0 }],
      ["suburb", { goods: 6 }]
    ]);
    expect(campaign.finalScenario.regions.map((region) => [region.id, region.initialInventory])).toEqual([
      ["downtown", { goods: 0 }],
      ["suburb", { goods: 4 }]
    ]);
    expect(campaign.summary).toEqual({
      finalGovernanceScore: 50,
      selectedInterventionIds: ["seed-downtown"],
      totalScoreDelta: 50,
      totalServed: 8,
      totalUnmetDemand: 4,
      turnCount: 2
    });
  });

  it("summarizes existing campaign turns", () => {
    const campaign = runSimulationResourceNetworkRegionalCampaign(
      campaignScenario(),
      campaignPolicy(),
      [],
      {
        tickCount: 1,
        turns: [
          {
            budget: 0,
            id: "baseline"
          }
        ]
      }
    );

    expect(summarizeSimulationResourceNetworkRegionalCampaign(campaign.turns)).toEqual({
      finalGovernanceScore: 50,
      selectedInterventionIds: [],
      totalScoreDelta: 0,
      totalServed: 4,
      totalUnmetDemand: 2,
      turnCount: 1
    });
  });

  it("builds a campaign view model", () => {
    const viewModel = viewModelForSimulationResourceNetworkRegionalCampaign(
      runSimulationResourceNetworkRegionalCampaign(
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
              budget: 2,
              id: "stabilize"
            }
          ]
        }
      )
    );

    expect(viewModel).toEqual({
      finalGovernanceScore: 100,
      selectedInterventionIds: ["seed-downtown"],
      status: "passed",
      totalServed: 6,
      totalUnmetDemand: 0,
      turns: [
        {
          governanceScore: 100,
          id: "stabilize",
          selectedInterventionIds: ["seed-downtown"],
          status: "passed",
          totalServed: 6,
          totalUnmetDemand: 0
        }
      ]
    });
  });
});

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
