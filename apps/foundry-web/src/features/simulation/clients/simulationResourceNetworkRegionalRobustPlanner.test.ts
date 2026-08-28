import { describe, expect, it } from "vitest";
import {
  buildSimulationResourceNetworkRegionalRobustBudgetCurve,
  explainSimulationResourceNetworkRegionalRobustCandidate,
  planSimulationResourceNetworkRegionalRobustBudget,
  summarizeSimulationResourceNetworkRegionalRobustPlan
} from "./simulationResourceNetworkRegionalRobustPlanner";

describe("simulation resource network regional robust planner", () => {
  it("selects a regional intervention that is robust across shock sets", () => {
    const plan = planSimulationResourceNetworkRegionalRobustBudget(
      regionalScenario(),
      regionalShockSets(),
      regionalInterventions(),
      { budget: 4, tickCount: 1 }
    );

    expect(plan.selected?.interventionIds).toEqual(["seed-downtown"]);
    expect(plan.selected).toMatchObject({
      cost: 2,
      totalServed: 10,
      totalUnmetDemand: 8,
      worstRegionFulfillmentRate: 0.5
    });
    expect(plan.selected?.outcomes.map((outcome) => ({
      shockSetId: outcome.shockSetId,
      worstRecoveredRegionId: outcome.worstRecoveredRegionId
    }))).toEqual([
      { shockSetId: "route-limit", worstRecoveredRegionId: "downtown" },
      { shockSetId: "rush", worstRecoveredRegionId: "downtown" }
    ]);
  });

  it("summarizes regional robust plans", () => {
    const summary = summarizeSimulationResourceNetworkRegionalRobustPlan(
      planSimulationResourceNetworkRegionalRobustBudget(
        regionalScenario(),
        regionalShockSets(),
        regionalInterventions(),
        { budget: 6, tickCount: 1 }
      )
    );

    expect(summary).toEqual({
      budget: 6,
      selectedCost: 6,
      selectedInterventionIds: ["seed-downtown", "expand-route"],
      shockSetCount: 2,
      totalServed: 14,
      totalUnmetDemand: 4,
      weakestRegionIds: ["downtown"],
      worstRegionFulfillmentRate: 2 / 3
    });
  });

  it("builds regional robust budget curves", () => {
    const curve = buildSimulationResourceNetworkRegionalRobustBudgetCurve(
      regionalScenario(),
      regionalShockSets(),
      regionalInterventions(),
      [1, 2, 6],
      { tickCount: 1 }
    );

    expect(curve).toEqual([
      {
        budget: 1,
        selectedInterventionIds: [],
        totalUnmetDemand: 0,
        worstRegionFulfillmentRate: 0
      },
      {
        budget: 2,
        selectedInterventionIds: ["seed-downtown"],
        totalUnmetDemand: 8,
        worstRegionFulfillmentRate: 0.5
      },
      {
        budget: 6,
        selectedInterventionIds: ["seed-downtown", "expand-route"],
        totalUnmetDemand: 4,
        worstRegionFulfillmentRate: 2 / 3
      }
    ]);
  });

  it("explains robust candidate improvements per shock set", () => {
    const plan = planSimulationResourceNetworkRegionalRobustBudget(
      regionalScenario(),
      regionalShockSets(),
      regionalInterventions(),
      { budget: 6, tickCount: 1 }
    );

    expect(explainSimulationResourceNetworkRegionalRobustCandidate(plan.selected!)).toEqual([
      {
        servedDelta: 4,
        shockSetId: "route-limit",
        unmetDemandDelta: -4
      },
      {
        servedDelta: 4,
        shockSetId: "rush",
        unmetDemandDelta: -4
      }
    ]);
  });
});

function regionalInterventions() {
  return [
    {
      id: "seed-downtown",
      cost: 2,
      regionInventoryDeltas: { downtown: { goods: 2 } }
    },
    {
      id: "expand-route",
      cost: 4,
      routeCapacityDeltas: { "suburb-to-downtown": 2 }
    }
  ];
}

function regionalShockSets() {
  return [
    {
      id: "route-limit",
      shocks: [
        {
          id: "route-limit",
          endTick: 1,
          routeCapacityMultipliers: { "suburb-to-downtown": 0.5 },
          startTick: 1
        }
      ]
    },
    {
      id: "rush",
      shocks: [
        {
          id: "rush",
          endTick: 1,
          regionDemandAmountMultipliers: { downtown: { hospital: 2 } },
          startTick: 1
        }
      ]
    }
  ];
}

function regionalScenario() {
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
        initialInventory: { goods: 20 }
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
