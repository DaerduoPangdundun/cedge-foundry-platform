import { describe, expect, it } from "vitest";
import {
  explainSimulationResourceNetworkRegionalCampaignBranchGaps,
  planSimulationResourceNetworkRegionalCampaignBranches,
  summarizeSimulationResourceNetworkRegionalCampaignBranchResults
} from "./simulationResourceNetworkRegionalCampaignBranch";

describe("simulation resource network regional campaign branch", () => {
  it("runs and ranks campaign branches", () => {
    const plan = planSimulationResourceNetworkRegionalCampaignBranches(
      branchScenario(),
      branchPolicy(),
      branchInterventions(),
      [
        {
          id: "do-nothing",
          options: {
            tickCount: 1,
            turns: [{ budget: 0, id: "turn-one" }]
          }
        },
        {
          id: "stabilize",
          options: {
            tickCount: 1,
            turns: [{ budget: 2, id: "turn-one" }]
          }
        },
        {
          id: "route-shock",
          options: {
            tickCount: 1,
            turns: [
              {
                budget: 2,
                id: "turn-one",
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
        }
      ]
    );

    expect(plan.branches.map((branch) => branch.branch.id)).toEqual([
      "stabilize",
      "do-nothing",
      "route-shock"
    ]);
    expect(plan.selected?.viewModel).toMatchObject({
      finalGovernanceScore: 100,
      status: "passed",
      totalUnmetDemand: 0
    });
    expect(plan.summary).toEqual({
      branchCount: 3,
      selectedBranchId: "stabilize",
      selectedGovernanceScore: 100,
      selectedTotalUnmetDemand: 0
    });
  });

  it("summarizes existing branch results", () => {
    const plan = planSimulationResourceNetworkRegionalCampaignBranches(
      branchScenario(),
      branchPolicy(),
      branchInterventions(),
      [
        {
          id: "do-nothing",
          options: {
            tickCount: 1,
            turns: [{ budget: 0, id: "turn-one" }]
          }
        }
      ]
    );

    expect(summarizeSimulationResourceNetworkRegionalCampaignBranchResults(plan.branches)).toEqual({
      branchCount: 1,
      selectedBranchId: "do-nothing",
      selectedGovernanceScore: 50,
      selectedTotalUnmetDemand: 2
    });
  });

  it("explains gaps from the selected branch", () => {
    const plan = planSimulationResourceNetworkRegionalCampaignBranches(
      branchScenario(),
      branchPolicy(),
      branchInterventions(),
      [
        {
          id: "do-nothing",
          options: {
            tickCount: 1,
            turns: [{ budget: 0, id: "turn-one" }]
          }
        },
        {
          id: "stabilize",
          options: {
            tickCount: 1,
            turns: [{ budget: 2, id: "turn-one" }]
          }
        }
      ]
    );

    expect(explainSimulationResourceNetworkRegionalCampaignBranchGaps(plan.branches)).toEqual([
      {
        branchId: "do-nothing",
        governanceScoreGap: 50,
        totalUnmetDemandGap: 2
      }
    ]);
  });
});

function branchInterventions() {
  return [
    {
      id: "seed-downtown",
      cost: 2,
      regionInventoryDeltas: { downtown: { goods: 2 } }
    }
  ];
}

function branchPolicy() {
  return {
    maxRouteUtilizationRate: 1,
    maxUnmetDemandByRegion: { downtown: 0 },
    minFulfillmentRateByRegion: { downtown: 1 }
  };
}

function branchScenario() {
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
