import { describe, expect, it } from "vitest";
import {
  runSimulationResourceNetworkRegionalCampaignObjectiveActionCycle,
  summarizeSimulationResourceNetworkRegionalCampaignObjectiveActionCycle
} from "./simulationResourceNetworkRegionalCampaignObjectiveActionCycle";

describe("simulation resource network regional campaign objective action cycle", () => {
  it("runs repeated objective actions until max rounds", () => {
    const cycle = runSimulationResourceNetworkRegionalCampaignObjectiveActionCycle(
      cycleScenario(),
      cyclePolicy(),
      cycleInterventions(),
      cycleBranches(),
      cycleObjectives(),
      {
        maxRounds: 2,
        tickCount: 1
      }
    );

    expect(cycle).toMatchObject({
      kind: "simulation_resource_network_regional_campaign_objective_action_cycle",
      status: "completed",
      stopReason: "max_rounds",
      summary: {
        appliedInterventionIds: ["seed-downtown", "seed-downtown"],
        finalGovernanceScore: 100,
        finalTotalUnmetDemand: 0,
        matchedRoundCount: 2,
        roundCount: 2
      }
    });
    expect(cycle.finalScenario.regions.find((region) => region.id === "downtown")?.initialInventory).toEqual({
      goods: 4
    });
  });

  it("stops cycles when a round is blocked", () => {
    const cycle = runSimulationResourceNetworkRegionalCampaignObjectiveActionCycle(
      cycleScenario(),
      cyclePolicy(),
      cycleInterventions(),
      [],
      cycleObjectives(),
      {
        maxRounds: 2,
        tickCount: 1
      }
    );

    expect(cycle).toMatchObject({
      status: "stopped",
      stopReason: "blocked",
      summary: {
        appliedInterventionIds: [],
        finalGovernanceScore: 0,
        finalTotalUnmetDemand: 0,
        matchedRoundCount: 0,
        roundCount: 1
      }
    });
  });

  it("can stop cycles once objectives are achieved", () => {
    const cycle = runSimulationResourceNetworkRegionalCampaignObjectiveActionCycle(
      cycleScenario(),
      cyclePolicy(),
      cycleInterventions(),
      cycleBranches(),
      cycleObjectives(),
      {
        maxRounds: 3,
        stopWhenObjectiveAchieved: true,
        tickCount: 1
      }
    );

    expect(cycle).toMatchObject({
      status: "stopped",
      stopReason: "objective_achieved",
      summary: {
        appliedInterventionIds: ["seed-downtown"],
        finalGovernanceScore: 100,
        finalTotalUnmetDemand: 0,
        matchedRoundCount: 1,
        roundCount: 1
      }
    });
    expect(cycle.finalScenario.regions.find((region) => region.id === "downtown")?.initialInventory).toEqual({
      goods: 2
    });
  });

  it("summarizes existing action rounds", () => {
    const cycle = runSimulationResourceNetworkRegionalCampaignObjectiveActionCycle(
      cycleScenario(),
      cyclePolicy(),
      cycleInterventions(),
      cycleBranches(),
      cycleObjectives(),
      {
        maxRounds: 1,
        tickCount: 1
      }
    );

    expect(summarizeSimulationResourceNetworkRegionalCampaignObjectiveActionCycle(cycle.rounds)).toMatchObject({
      appliedInterventionIds: ["seed-downtown"],
      matchedRoundCount: 1,
      roundCount: 1
    });
  });
});

function cycleBranches() {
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

function cycleInterventions() {
  return [
    {
      id: "seed-downtown",
      cost: 2,
      regionInventoryDeltas: { downtown: { goods: 2 } }
    }
  ];
}

function cycleObjectives() {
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

function cyclePolicy() {
  return {
    maxRouteUtilizationRate: 1,
    maxUnmetDemandByRegion: { downtown: 0 },
    minFulfillmentRateByRegion: { downtown: 1 }
  };
}

function cycleScenario() {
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
