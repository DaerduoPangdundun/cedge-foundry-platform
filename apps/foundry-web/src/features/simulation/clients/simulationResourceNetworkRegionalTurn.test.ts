import { describe, expect, it } from "vitest";
import {
  runSimulationResourceNetworkRegionalGovernanceTurn,
  viewModelForSimulationResourceNetworkRegionalTurn
} from "./simulationResourceNetworkRegionalTurn";

describe("simulation resource network regional turn", () => {
  it("runs a policy-driven regional governance turn", () => {
    const turn = runSimulationResourceNetworkRegionalGovernanceTurn(
      turnScenario(),
      turnPolicy(),
      [
        {
          id: "seed-downtown",
          cost: 2,
          regionInventoryDeltas: { downtown: { goods: 2 } }
        }
      ],
      { budget: 2, tickCount: 1 }
    );

    expect(turn.selectedInterventionIds).toEqual(["seed-downtown"]);
    expect(turn.scoreDelta).toBe(50);
    expect(turn.finalPolicySummary).toMatchObject({
      governanceScore: 100,
      status: "passed",
      violationCount: 0
    });
    expect(turn.timelineSummary).toMatchObject({
      frameCount: 1,
      totalServed: 6,
      totalUnmetDemand: 0
    });
    expect(turn.keyframes).toEqual({
      firstRouteSaturationTick: 1,
      firstShortageTick: undefined,
      worstFulfillmentTick: 1
    });
  });

  it("keeps the stressed scenario when budget cannot fix the turn", () => {
    const turn = runSimulationResourceNetworkRegionalGovernanceTurn(
      turnScenario(),
      turnPolicy(),
      [
        {
          id: "seed-downtown",
          cost: 2,
          regionInventoryDeltas: { downtown: { goods: 2 } }
        }
      ],
      {
        budget: 1,
        shocks: [
          {
            id: "route-limit",
            endTick: 1,
            routeCapacityMultipliers: { "suburb-to-downtown": 0.5 },
            startTick: 1
          }
        ],
        tickCount: 1
      }
    );

    expect(turn.selectedInterventionIds).toEqual([]);
    expect(turn.scoreDelta).toBe(0);
    expect(turn.finalPolicySummary).toMatchObject({
      governanceScore: 50,
      status: "failed",
      violationCount: 2
    });
    expect(turn.timelineSummary).toMatchObject({
      totalServed: 2,
      totalUnmetDemand: 4
    });
    expect(turn.workingScenario.routes?.[0].capacitySchedule).toEqual([2]);
  });

  it("builds a governance turn view model", () => {
    const viewModel = viewModelForSimulationResourceNetworkRegionalTurn(
      runSimulationResourceNetworkRegionalGovernanceTurn(
        turnScenario(),
        turnPolicy(),
        [
          {
            id: "seed-downtown",
            cost: 2,
            regionInventoryDeltas: { downtown: { goods: 2 } }
          }
        ],
        { budget: 2, tickCount: 1 }
      )
    );

    expect(viewModel).toEqual({
      firstShortageTick: undefined,
      governanceScore: 100,
      scoreDelta: 50,
      selectedInterventionIds: ["seed-downtown"],
      status: "passed",
      totalServed: 6,
      totalUnmetDemand: 0,
      violationCount: 0
    });
  });
});

function turnPolicy() {
  return {
    maxRouteUtilizationRate: 1,
    maxUnmetDemandByRegion: { downtown: 0 },
    minFulfillmentRateByRegion: { downtown: 1 }
  };
}

function turnScenario() {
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
