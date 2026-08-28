import { describe, expect, it } from "vitest";
import {
  buildSimulationResourceNetworkRegionalCampaignObjectiveDraft,
  draftSimulationResourceNetworkRegionalCampaignObjectiveAction
} from "./simulationResourceNetworkRegionalCampaignObjectiveDraft";
import {
  executeSimulationResourceNetworkRegionalCampaignObjectiveDraft
} from "./simulationResourceNetworkRegionalCampaignObjectiveDraftExecutor";

describe("simulation resource network regional campaign objective draft executor", () => {
  it("applies ready objective drafts to the regional scenario", () => {
    const scenario = executorScenario();
    const draft = draftSimulationResourceNetworkRegionalCampaignObjectiveAction(
      scenario,
      executorPolicy(),
      executorInterventions(),
      executorBranches(),
      executorObjectives()
    );
    const execution = executeSimulationResourceNetworkRegionalCampaignObjectiveDraft(scenario, draft);

    expect(execution).toMatchObject({
      appliedInterventionIds: ["seed-downtown"],
      kind: "simulation_resource_network_regional_campaign_objective_draft_execution",
      receipt: {
        expectedGovernanceScore: 100,
        expectedObjectiveScore: 100,
        expectedStars: 3,
        expectedTotalUnmetDemand: 0,
        selectedBranchId: "stabilize",
        turnId: "turn-one"
      },
      status: "applied"
    });
    expect(execution.scenario.regions.find((region) => region.id === "downtown")?.initialInventory).toEqual({
      goods: 2
    });
    expect(execution.beforeScenario.regions.find((region) => region.id === "downtown")?.initialInventory).toEqual({
      goods: 0
    });
  });

  it("keeps the scenario unchanged for blocked drafts", () => {
    const scenario = executorScenario();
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
      executorInterventions()
    );
    const execution = executeSimulationResourceNetworkRegionalCampaignObjectiveDraft(scenario, draft);

    expect(execution).toMatchObject({
      appliedInterventionIds: [],
      receipt: {
        expectedGovernanceScore: 0,
        expectedObjectiveScore: 0,
        expectedStars: 0,
        expectedTotalUnmetDemand: 0
      },
      status: "blocked"
    });
    expect(execution.scenario).toBe(scenario);
  });
});

function executorBranches() {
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

function executorInterventions() {
  return [
    {
      id: "seed-downtown",
      cost: 2,
      regionInventoryDeltas: { downtown: { goods: 2 } }
    }
  ];
}

function executorObjectives() {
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

function executorPolicy() {
  return {
    maxRouteUtilizationRate: 1,
    maxUnmetDemandByRegion: { downtown: 0 },
    minFulfillmentRateByRegion: { downtown: 1 }
  };
}

function executorScenario() {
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
