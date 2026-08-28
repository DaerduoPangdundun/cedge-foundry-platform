import { describe, expect, it } from "vitest";
import {
  buildSimulationResourceNetworkRobustBudgetCurve,
  planSimulationResourceNetworkRobustBudget,
  summarizeSimulationResourceNetworkRobustPlan
} from "./simulationResourceNetworkRobustPlanner";
import type { SimulationResourceNetworkScenario } from "./simulationResourceNetworkKernel";

describe("simulation resource network robust planner", () => {
  it("selects the best intervention for the worst shock case", () => {
    const plan = planSimulationResourceNetworkRobustBudget(
      robustScenario(),
      robustShockSets(),
      [
        {
          id: "stock-power",
          inventoryDeltas: { power: 6 },
          cost: 5
        },
        {
          id: "stock-goods",
          inventoryDeltas: { goods: 4 },
          cost: 4
        }
      ],
      {
        budget: 5,
        tickCount: 2
      }
    );

    expect(plan.selected?.interventionIds).toEqual(["stock-goods"]);
    expect(plan.selected).toMatchObject({
      averageViabilityScore: 98,
      cost: 4,
      totalUnmetDemand: 0,
      worstViabilityScore: 96
    });
    expect(plan.selected?.outcomes.map((outcome) => ({
      score: outcome.recoveredScorecard.viabilityScore,
      shockSetId: outcome.shockSetId
    }))).toEqual([
      { score: 96, shockSetId: "outage" },
      { score: 100, shockSetId: "demand-spike" }
    ]);
  });

  it("summarizes robust plans for UI surfaces", () => {
    const summary = summarizeSimulationResourceNetworkRobustPlan(
      planSimulationResourceNetworkRobustBudget(
        robustScenario(),
        robustShockSets(),
        [
          {
            id: "stock-power",
            inventoryDeltas: { power: 6 },
            cost: 5
          },
          {
            id: "stock-goods",
            inventoryDeltas: { goods: 4 },
            cost: 4
          }
        ],
        {
          budget: 9,
          tickCount: 2
        }
      )
    );

    expect(summary).toEqual({
      averageViabilityScore: 100,
      budget: 9,
      selectedCost: 9,
      selectedInterventionIds: ["stock-power", "stock-goods"],
      shockSetCount: 2,
      weakestShockSetIds: ["outage", "demand-spike"],
      totalUnmetDemand: 0,
      worstViabilityScore: 100
    });
  });

  it("builds a robust budget curve", () => {
    const curve = buildSimulationResourceNetworkRobustBudgetCurve(
      robustScenario(),
      robustShockSets(),
      [
        {
          id: "stock-power",
          inventoryDeltas: { power: 6 },
          cost: 5
        },
        {
          id: "stock-goods",
          inventoryDeltas: { goods: 4 },
          cost: 4
        }
      ],
      [3, 4, 9],
      { tickCount: 2 }
    );

    expect(curve).toEqual([
      {
        averageViabilityScore: 0,
        budget: 3,
        selectedInterventionIds: [],
        totalUnmetDemand: 0,
        worstViabilityScore: 0
      },
      {
        averageViabilityScore: 98,
        budget: 4,
        selectedInterventionIds: ["stock-goods"],
        totalUnmetDemand: 0,
        worstViabilityScore: 96
      },
      {
        averageViabilityScore: 100,
        budget: 9,
        selectedInterventionIds: ["stock-power", "stock-goods"],
        totalUnmetDemand: 0,
        worstViabilityScore: 100
      }
    ]);
  });
});

function robustShockSets() {
  return [
    {
      id: "outage",
      shocks: [
        {
          id: "solar-outage",
          activityCapacityMultipliers: { solar: 0.25 },
          endTick: 2,
          startTick: 1
        }
      ]
    },
    {
      id: "demand-spike",
      shocks: [
        {
          id: "market-spike",
          demandAmountMultipliers: { market: 2 },
          endTick: 2,
          startTick: 1
        }
      ]
    }
  ];
}

function robustScenario(): SimulationResourceNetworkScenario {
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
