import { describe, expect, it } from "vitest";
import {
  explainSimulationResourceNetworkRegionalCampaignObjectiveBranchGaps,
  planSimulationResourceNetworkRegionalCampaignObjectiveBranches,
  summarizeSimulationResourceNetworkRegionalCampaignObjectiveBranchResults
} from "./simulationResourceNetworkRegionalCampaignObjectiveBranch";

describe("simulation resource network regional campaign objective branch", () => {
  it("selects the campaign branch that best satisfies objectives", () => {
    const plan = objectiveBranchPlanFixture();

    expect(plan.branches.map((branch) => branch.branchResult.branch.id)).toEqual([
      "stabilize",
      "route-shock",
      "do-nothing"
    ]);
    expect(plan.selected?.objectiveViewModel).toMatchObject({
      objectiveScore: 100,
      stars: 3,
      status: "achieved"
    });
    expect(plan.summary).toEqual({
      branchCount: 3,
      selectedBranchId: "stabilize",
      selectedObjectiveScore: 100,
      selectedStars: 3,
      selectedStatus: "achieved"
    });
  });

  it("summarizes objective branch results", () => {
    const plan = objectiveBranchPlanFixture();

    expect(summarizeSimulationResourceNetworkRegionalCampaignObjectiveBranchResults(plan.branches)).toEqual({
      branchCount: 3,
      selectedBranchId: "stabilize",
      selectedObjectiveScore: 100,
      selectedStars: 3,
      selectedStatus: "achieved"
    });
  });

  it("explains objective gaps from the selected branch", () => {
    const plan = objectiveBranchPlanFixture();

    expect(explainSimulationResourceNetworkRegionalCampaignObjectiveBranchGaps(plan.branches)).toEqual([
      {
        branchId: "route-shock",
        objectiveScoreGap: 50,
        starsGap: 2,
        totalUnmetDemandGap: 2
      },
      {
        branchId: "do-nothing",
        objectiveScoreGap: 100,
        starsGap: 3,
        totalUnmetDemandGap: 2
      }
    ]);
  });
});

function objectiveBranchPlanFixture() {
  return planSimulationResourceNetworkRegionalCampaignObjectiveBranches(
    objectiveBranchScenario(),
    objectiveBranchPolicy(),
    objectiveBranchInterventions(),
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
    ],
    [
      {
        id: "stabilize-city",
        maxShortageEvents: 0,
        maxTotalUnmetDemand: 0,
        minGovernanceScore: 100
      },
      {
        id: "take-action",
        minSelectedInterventionCount: 1
      }
    ]
  );
}

function objectiveBranchInterventions() {
  return [
    {
      id: "seed-downtown",
      cost: 2,
      regionInventoryDeltas: { downtown: { goods: 2 } }
    }
  ];
}

function objectiveBranchPolicy() {
  return {
    maxRouteUtilizationRate: 1,
    maxUnmetDemandByRegion: { downtown: 0 },
    minFulfillmentRateByRegion: { downtown: 1 }
  };
}

function objectiveBranchScenario() {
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
