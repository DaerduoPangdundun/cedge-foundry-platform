import { describe, expect, it } from "vitest";
import {
  applySimulationResourceNetworkShocks,
  compareSimulationResourceNetworkStress,
  rankSimulationResourceNetworkShockSets,
  recommendSimulationResourceNetworkStressRecovery,
  runSimulationResourceNetworkStress
} from "./simulationResourceNetworkShock";
import type { SimulationResourceNetworkScenario } from "./simulationResourceNetworkKernel";

describe("simulation resource network shock", () => {
  it("applies activity and demand shocks into schedules", () => {
    const scenario = applySimulationResourceNetworkShocks(
      shockScenario(),
      [
        {
          id: "outage",
          activityCapacityMultipliers: { solar: 0.25 },
          demandAmountMultipliers: { market: 2 },
          endTick: 2,
          startTick: 1
        }
      ],
      { tickCount: 3 }
    );

    expect(scenario.activities[0].capacitySchedule).toEqual([1, 1, 4]);
    expect(scenario.demands?.[0].amountSchedule).toEqual([8, 8, 4]);
  });

  it("runs stressed network scenarios and summarizes the damage", () => {
    const stress = runSimulationResourceNetworkStress(
      shockScenario(),
      [
        {
          id: "outage",
          activityCapacityMultipliers: { solar: 0.25 },
          endTick: 2,
          startTick: 1
        }
      ],
      { tickCount: 2 }
    );

    expect(stress.shockIds).toEqual(["outage"]);
    expect(stress.summary).toMatchObject({
      blockedActivityIds: ["factory"],
      totalBlockedActivityCapacity: 4,
      totalProduced: 6,
      totalServed: 4,
      totalUnmetDemand: 4
    });
    expect(stress.scorecard).toMatchObject({
      blockedActivityCount: 1,
      bottleneckResourceCount: 1,
      viabilityScore: 42
    });
  });

  it("compares baseline and shocked outcomes", () => {
    const comparison = compareSimulationResourceNetworkStress(
      shockScenario(),
      [
        {
          id: "demand-spike",
          demandAmountMultipliers: { market: 2 },
          endTick: 2,
          startTick: 1
        }
      ],
      { tickCount: 2 }
    );

    expect(comparison.totalBlockedActivityCapacityDelta).toBe(0);
    expect(comparison.totalServedDelta).toBe(4);
    expect(comparison.totalUnmetDemandDelta).toBe(4);
  });

  it("ranks shock sets by simulated damage", () => {
    const ranked = rankSimulationResourceNetworkShockSets(
      shockScenario(),
      [
        {
          id: "demand-only",
          shocks: [
            {
              id: "demand-spike",
              demandAmountMultipliers: { market: 2 },
              endTick: 2,
              startTick: 1
            }
          ]
        },
        {
          id: "outage-and-demand",
          shocks: [
            {
              id: "outage",
              activityCapacityMultipliers: { solar: 0.25 },
              endTick: 2,
              startTick: 1
            },
            {
              id: "demand-spike",
              demandAmountMultipliers: { market: 2 },
              endTick: 2,
              startTick: 1
            }
          ]
        }
      ],
      { tickCount: 2 }
    );

    expect(ranked.map((score) => score.id)).toEqual(["outage-and-demand", "demand-only"]);
    expect(ranked.map((score) => score.damageScore)).toEqual([20, 4]);
    expect(ranked[0].shockIds).toEqual(["outage", "demand-spike"]);
  });

  it("recommends recovery interventions for stressed scenarios", () => {
    const recovery = recommendSimulationResourceNetworkStressRecovery(
      shockScenario(),
      [
        {
          id: "outage",
          activityCapacityMultipliers: { solar: 0.25 },
          endTick: 2,
          startTick: 1
        }
      ],
      { maxRecommendations: 2, tickCount: 2 }
    );

    expect(recovery.shockIds).toEqual(["outage"]);
    expect(recovery.stressed.summary.totalUnmetDemand).toBe(4);
    expect(recovery.recommendations.map((score) => score.id)).toEqual([
      "boost-solar-for-power",
      "stock-power"
    ]);
    expect(recovery.recommendations.map((score) => score.totalUnmetDemandReduction)).toEqual([4, 4]);
  });
});

function shockScenario(): SimulationResourceNetworkScenario {
  return {
    activities: [
      {
        id: "solar",
        capacity: 4,
        outputs: { power: 1 }
      },
      {
        id: "factory",
        capacity: 3,
        inputs: { power: 1 },
        outputs: { goods: 2 }
      }
    ],
    demands: [
      {
        id: "market",
        amount: 4,
        resourceId: "goods"
      }
    ],
    initialInventory: { goods: 0, power: 0 }
  };
}
