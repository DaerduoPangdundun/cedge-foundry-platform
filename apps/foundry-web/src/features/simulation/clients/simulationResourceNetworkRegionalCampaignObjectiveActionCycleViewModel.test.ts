import { describe, expect, it } from "vitest";
import {
  runSimulationResourceNetworkRegionalCampaignObjectiveActionCycle
} from "./simulationResourceNetworkRegionalCampaignObjectiveActionCycle";
import {
  viewModelForSimulationResourceNetworkRegionalCampaignObjectiveActionCycle
} from "./simulationResourceNetworkRegionalCampaignObjectiveActionCycleViewModel";

describe("simulation resource network regional campaign objective action cycle view model", () => {
  it("projects cycle rounds into a compact view model", () => {
    const cycle = runSimulationResourceNetworkRegionalCampaignObjectiveActionCycle(
      viewModelScenario(),
      viewModelPolicy(),
      viewModelInterventions(),
      viewModelBranches(),
      viewModelObjectives(),
      {
        maxRounds: 2,
        tickCount: 1
      }
    );

    expect(viewModelForSimulationResourceNetworkRegionalCampaignObjectiveActionCycle(cycle)).toEqual({
      appliedInterventionIds: ["seed-downtown", "seed-downtown"],
      finalGovernanceScore: 100,
      finalTotalUnmetDemand: 0,
      kind: "simulation_resource_network_regional_campaign_objective_action_cycle_view_model",
      matchedRoundCount: 2,
      rounds: [
        {
          actualGovernanceScore: 100,
          actualTotalUnmetDemand: 0,
          appliedInterventionIds: ["seed-downtown"],
          expectedGovernanceScore: 100,
          expectedObjectiveScore: 100,
          expectedStars: 3,
          governanceScoreDelta: 0,
          objectiveStatus: "achieved",
          roundIndex: 0,
          selectedBranchId: "stabilize",
          status: "matched",
          totalUnmetDemandDelta: 0,
          turnId: "turn-one"
        },
        {
          actualGovernanceScore: 100,
          actualTotalUnmetDemand: 0,
          appliedInterventionIds: ["seed-downtown"],
          expectedGovernanceScore: 100,
          expectedObjectiveScore: 100,
          expectedStars: 3,
          governanceScoreDelta: 0,
          objectiveStatus: "achieved",
          roundIndex: 1,
          selectedBranchId: "stabilize",
          status: "matched",
          totalUnmetDemandDelta: 0,
          turnId: "turn-one"
        }
      ],
      status: "completed",
      stopReason: "max_rounds"
    });
  });

  it("projects blocked cycles", () => {
    const cycle = runSimulationResourceNetworkRegionalCampaignObjectiveActionCycle(
      viewModelScenario(),
      viewModelPolicy(),
      viewModelInterventions(),
      [],
      viewModelObjectives(),
      {
        maxRounds: 2,
        tickCount: 1
      }
    );
    const viewModel = viewModelForSimulationResourceNetworkRegionalCampaignObjectiveActionCycle(cycle);

    expect(viewModel).toMatchObject({
      appliedInterventionIds: [],
      matchedRoundCount: 0,
      rounds: [
        {
          objectiveStatus: "unavailable",
          status: "blocked"
        }
      ],
      status: "stopped",
      stopReason: "blocked"
    });
  });
});

function viewModelBranches() {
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

function viewModelInterventions() {
  return [
    {
      id: "seed-downtown",
      cost: 2,
      regionInventoryDeltas: { downtown: { goods: 2 } }
    }
  ];
}

function viewModelObjectives() {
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

function viewModelPolicy() {
  return {
    maxRouteUtilizationRate: 1,
    maxUnmetDemandByRegion: { downtown: 0 },
    minFulfillmentRateByRegion: { downtown: 1 }
  };
}

function viewModelScenario() {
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
