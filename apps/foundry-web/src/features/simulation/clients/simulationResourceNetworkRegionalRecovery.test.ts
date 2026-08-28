import { describe, expect, it } from "vitest";
import {
  buildSimulationResourceNetworkRegionalRecoveryBudgetCurve,
  planSimulationResourceNetworkRegionalRecovery
} from "./simulationResourceNetworkRegionalRecovery";

describe("simulation resource network regional recovery", () => {
  it("selects a budgeted regional recovery for a route shock", () => {
    const plan = planSimulationResourceNetworkRegionalRecovery(
      regionalScenario(),
      [
        {
          id: "route-limit",
          endTick: 1,
          routeCapacityMultipliers: { "suburb-to-downtown": 0.5 },
          startTick: 1
        }
      ],
      [
        {
          id: "seed-downtown",
          cost: 2,
          regionInventoryDeltas: { downtown: { goods: 2 } }
        },
        {
          id: "expand-route",
          cost: 5,
          routeCapacityDeltas: { "suburb-to-downtown": 2 }
        }
      ],
      { budget: 4, tickCount: 1 }
    );

    expect(plan.shockIds).toEqual(["route-limit"]);
    expect(plan.stressed.run.summary).toMatchObject({
      totalServed: 2,
      totalUnmetDemand: 4
    });
    expect(plan.recoverySummary).toEqual({
      selectedCost: 2,
      selectedId: "seed-downtown",
      totalServedIncrease: 2,
      totalUnmetDemandReduction: 2,
      worstRecoveredRegionId: "downtown"
    });
    expect(plan.recovered?.summary).toMatchObject({
      totalServed: 4,
      totalUnmetDemand: 2
    });
  });

  it("keeps stressed context when no regional recovery is affordable", () => {
    const plan = planSimulationResourceNetworkRegionalRecovery(
      regionalScenario(),
      [
        {
          id: "route-limit",
          endTick: 1,
          routeCapacityMultipliers: { "suburb-to-downtown": 0.5 },
          startTick: 1
        }
      ],
      [
        {
          id: "expand-route",
          cost: 5,
          routeCapacityDeltas: { "suburb-to-downtown": 2 }
        }
      ],
      { budget: 4, tickCount: 1 }
    );

    expect(plan.recovered).toBeUndefined();
    expect(plan.recoverySummary).toEqual({
      selectedCost: 0,
      selectedId: undefined,
      totalServedIncrease: 0,
      totalUnmetDemandReduction: 0,
      worstRecoveredRegionId: undefined
    });
    expect(plan.stressed.run.summary.totalUnmetDemand).toBe(4);
  });

  it("builds regional recovery budget curves", () => {
    const curve = buildSimulationResourceNetworkRegionalRecoveryBudgetCurve(
      regionalScenario(),
      [
        {
          id: "route-limit",
          endTick: 1,
          routeCapacityMultipliers: { "suburb-to-downtown": 0.5 },
          startTick: 1
        }
      ],
      [
        {
          id: "seed-downtown",
          cost: 2,
          regionInventoryDeltas: { downtown: { goods: 2 } }
        },
        {
          id: "expand-route",
          cost: 5,
          routeCapacityDeltas: { "suburb-to-downtown": 2 }
        }
      ],
      [1, 2, 5],
      { tickCount: 1 }
    );

    expect(curve).toEqual([
      {
        budget: 1,
        selectedId: undefined,
        totalServedIncrease: 0,
        totalUnmetDemandReduction: 0
      },
      {
        budget: 2,
        selectedId: "seed-downtown",
        totalServedIncrease: 2,
        totalUnmetDemandReduction: 2
      },
      {
        budget: 5,
        selectedId: "seed-downtown",
        totalServedIncrease: 2,
        totalUnmetDemandReduction: 2
      }
    ]);
  });
});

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
