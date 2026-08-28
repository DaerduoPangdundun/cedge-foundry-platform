import { describe, expect, it } from "vitest";
import {
  applySimulationResourceNetworkRegionalShocks,
  compareSimulationResourceNetworkRegionalStress,
  rankSimulationResourceNetworkRegionalShockSets,
  runSimulationResourceNetworkRegionalStress
} from "./simulationResourceNetworkRegionalStress";

describe("simulation resource network regional stress", () => {
  it("applies regional demand and route shocks into schedules", () => {
    const stressed = applySimulationResourceNetworkRegionalShocks(
      regionalScenario(),
      [
        {
          id: "rush",
          endTick: 2,
          regionDemandAmountMultipliers: { downtown: { hospital: 2 } },
          routeCapacityMultipliers: { "suburb-to-downtown": 0.5 },
          startTick: 1
        }
      ],
      { tickCount: 3 }
    );

    expect(stressed.regions[0].demands?.[0].amountSchedule).toEqual([12, 12, 6]);
    expect(stressed.routes?.[0].capacitySchedule).toEqual([2, 2, 4]);
  });

  it("runs regional stress through the regional network runner", () => {
    const stress = runSimulationResourceNetworkRegionalStress(
      regionalScenario(),
      [
        {
          id: "route-limit",
          endTick: 1,
          routeCapacityMultipliers: { "suburb-to-downtown": 0.5 },
          startTick: 1
        }
      ],
      { tickCount: 1 }
    );

    expect(stress.shockIds).toEqual(["route-limit"]);
    expect(stress.run.summary).toMatchObject({
      totalServed: 2,
      totalUnmetDemand: 4
    });
  });

  it("compares baseline and stressed regional outcomes", () => {
    const comparison = compareSimulationResourceNetworkRegionalStress(
      regionalScenario(),
      [
        {
          id: "rush-and-limit",
          endTick: 1,
          regionDemandAmountMultipliers: { downtown: { hospital: 2 } },
          routeCapacityMultipliers: { "suburb-to-downtown": 0.5 },
          startTick: 1
        }
      ],
      { tickCount: 1 }
    );

    expect(comparison.totalServedDelta).toBe(-2);
    expect(comparison.totalUnmetDemandDelta).toBe(8);
    expect(comparison.worstRegionId).toBe("downtown");
  });

  it("ranks regional shock sets by damage", () => {
    const ranked = rankSimulationResourceNetworkRegionalShockSets(
      regionalScenario(),
      [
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
          id: "rush-and-limit",
          shocks: [
            {
              id: "rush-and-limit",
              endTick: 1,
              regionDemandAmountMultipliers: { downtown: { hospital: 2 } },
              routeCapacityMultipliers: { "suburb-to-downtown": 0.5 },
              startTick: 1
            }
          ]
        }
      ],
      { tickCount: 1 }
    );

    expect(ranked.map((score) => score.id)).toEqual(["rush-and-limit", "route-limit"]);
    expect(ranked.map((score) => score.damageScore)).toEqual([10, 4]);
    expect(ranked[0].worstRegionId).toBe("downtown");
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
