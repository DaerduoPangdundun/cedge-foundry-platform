import { describe, expect, it } from "vitest";
import {
  runSimulationResourceNetworkRegionalCampaignObjectiveAction
} from "./simulationResourceNetworkRegionalCampaignObjectiveActionRunner";

describe("simulation resource network regional campaign objective action runner", () => {
  it("runs objective branch selection through draft execution and audit", () => {
    const run = runSimulationResourceNetworkRegionalCampaignObjectiveAction(
      actionScenario(),
      actionPolicy(),
      actionInterventions(),
      actionBranches(),
      actionObjectives(),
      { tickCount: 1 }
    );

    expect(run).toMatchObject({
      audit: {
        actualGovernanceScore: 100,
        actualTotalUnmetDemand: 0,
        status: "matched"
      },
      draft: {
        status: "ready"
      },
      execution: {
        appliedInterventionIds: ["seed-downtown"],
        status: "applied"
      },
      kind: "simulation_resource_network_regional_campaign_objective_action_run",
      status: "matched"
    });
    expect(run.draft.recommendation.selectedBranchId).toBe("stabilize");
    expect(run.execution.scenario.regions.find((region) => region.id === "downtown")?.initialInventory).toEqual({
      goods: 2
    });
  });

  it("marks action runs as blocked when no branch is available", () => {
    const run = runSimulationResourceNetworkRegionalCampaignObjectiveAction(
      actionScenario(),
      actionPolicy(),
      actionInterventions(),
      [],
      actionObjectives(),
      { tickCount: 1 }
    );

    expect(run).toMatchObject({
      audit: {
        status: "skipped"
      },
      draft: {
        status: "blocked"
      },
      execution: {
        status: "blocked"
      },
      status: "blocked"
    });
  });
});

function actionBranches() {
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

function actionInterventions() {
  return [
    {
      id: "seed-downtown",
      cost: 2,
      regionInventoryDeltas: { downtown: { goods: 2 } }
    }
  ];
}

function actionObjectives() {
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

function actionPolicy() {
  return {
    maxRouteUtilizationRate: 1,
    maxUnmetDemandByRegion: { downtown: 0 },
    minFulfillmentRateByRegion: { downtown: 1 }
  };
}

function actionScenario() {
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
