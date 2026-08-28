import { describe, expect, it } from "vitest";
import {
  buildSimulationResourceNetworkRegionalCampaignObjectiveRecommendation,
  recommendSimulationResourceNetworkRegionalCampaignObjectiveBranch
} from "./simulationResourceNetworkRegionalCampaignObjectiveRecommendation";

describe("simulation resource network regional campaign objective recommendation", () => {
  it("recommends the next turn from the best objective branch", () => {
    const bundle = recommendSimulationResourceNetworkRegionalCampaignObjectiveBranch(
      recommendationScenario(),
      recommendationPolicy(),
      recommendationInterventions(),
      recommendationBranches(),
      recommendationObjectives()
    );

    expect(bundle.plan.summary.selectedBranchId).toBe("stabilize");
    expect(bundle.recommendation).toEqual({
      expectedGovernanceScore: 100,
      expectedObjectiveScore: 100,
      expectedStars: 3,
      expectedTotalUnmetDemand: 0,
      kind: "simulation_resource_network_regional_campaign_objective_recommendation",
      nextTurn: {
        budget: 2,
        id: "turn-one",
        selectedInterventionIds: ["seed-downtown"]
      },
      rationale: {
        achievedObjectiveIds: ["stabilize-city", "take-action"],
        failedObjectiveIds: [],
        primaryFailedObjectiveId: undefined
      },
      selectedBranchId: "stabilize",
      status: "achieved"
    });
  });

  it("returns an unavailable recommendation without a selected branch", () => {
    expect(buildSimulationResourceNetworkRegionalCampaignObjectiveRecommendation(undefined)).toEqual({
      expectedGovernanceScore: 0,
      expectedObjectiveScore: 0,
      expectedStars: 0,
      expectedTotalUnmetDemand: 0,
      kind: "simulation_resource_network_regional_campaign_objective_recommendation",
      rationale: {
        achievedObjectiveIds: [],
        failedObjectiveIds: []
      },
      status: "unavailable"
    });
  });
});

function recommendationBranches() {
  return [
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
  ];
}

function recommendationInterventions() {
  return [
    {
      id: "seed-downtown",
      cost: 2,
      regionInventoryDeltas: { downtown: { goods: 2 } }
    }
  ];
}

function recommendationObjectives() {
  return [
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
  ];
}

function recommendationPolicy() {
  return {
    maxRouteUtilizationRate: 1,
    maxUnmetDemandByRegion: { downtown: 0 },
    minFulfillmentRateByRegion: { downtown: 1 }
  };
}

function recommendationScenario() {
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
