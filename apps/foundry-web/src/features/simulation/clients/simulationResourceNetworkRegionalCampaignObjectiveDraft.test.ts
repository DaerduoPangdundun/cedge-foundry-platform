import { describe, expect, it } from "vitest";
import {
  buildSimulationResourceNetworkRegionalCampaignObjectiveDraft,
  draftSimulationResourceNetworkRegionalCampaignObjectiveAction
} from "./simulationResourceNetworkRegionalCampaignObjectiveDraft";

describe("simulation resource network regional campaign objective draft", () => {
  it("builds an executable draft from the objective recommendation", () => {
    const draft = draftSimulationResourceNetworkRegionalCampaignObjectiveAction(
      draftScenario(),
      draftPolicy(),
      draftInterventions(),
      draftBranches(),
      draftObjectives()
    );

    expect(draft).toMatchObject({
      expected: {
        governanceScore: 100,
        objectiveScore: 100,
        stars: 3,
        totalUnmetDemand: 0
      },
      kind: "simulation_resource_network_regional_campaign_objective_draft",
      status: "ready"
    });
    expect(draft.recommendation.selectedBranchId).toBe("stabilize");
    expect(draft.recommendation.nextTurn).toEqual({
      budget: 2,
      id: "turn-one",
      selectedInterventionIds: ["seed-downtown"]
    });
    expect(draft.selectedInterventions).toEqual([
      {
        id: "seed-downtown",
        cost: 2,
        regionInventoryDeltas: { downtown: { goods: 2 } }
      }
    ]);
  });

  it("blocks drafts when no recommendation is available", () => {
    const draft = buildSimulationResourceNetworkRegionalCampaignObjectiveDraft(
      {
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
      },
      draftInterventions()
    );

    expect(draft).toMatchObject({
      expected: {
        governanceScore: 0,
        objectiveScore: 0,
        stars: 0,
        totalUnmetDemand: 0
      },
      selectedInterventions: [],
      status: "blocked"
    });
  });
});

function draftBranches() {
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
    }
  ];
}

function draftInterventions() {
  return [
    {
      id: "seed-downtown",
      cost: 2,
      regionInventoryDeltas: { downtown: { goods: 2 } }
    }
  ];
}

function draftObjectives() {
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

function draftPolicy() {
  return {
    maxRouteUtilizationRate: 1,
    maxUnmetDemandByRegion: { downtown: 0 },
    minFulfillmentRateByRegion: { downtown: 1 }
  };
}

function draftScenario() {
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
