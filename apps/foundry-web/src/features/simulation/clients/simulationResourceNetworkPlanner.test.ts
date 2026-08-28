import { describe, expect, it } from "vitest";
import {
  applySimulationResourceNetworkInterventions,
  buildSimulationResourceNetworkBudgetCurve,
  planSimulationResourceNetworkBudget,
  summarizeSimulationResourceNetworkBudgetPlan
} from "./simulationResourceNetworkPlanner";
import type { SimulationResourceNetworkScenario } from "./simulationResourceNetworkKernel";

describe("simulation resource network planner", () => {
  it("applies multiple interventions in order", () => {
    const scenario = applySimulationResourceNetworkInterventions(plannerScenario(), [
      {
        id: "boost-solar",
        activityCapacityDeltas: { solar: 2 }
      },
      {
        id: "seed-goods",
        inventoryDeltas: { goods: 2 }
      }
    ]);

    expect(scenario.activities[0].capacity).toBe(6);
    expect(scenario.initialInventory.goods).toBe(2);
  });

  it("selects the best affordable intervention combination", () => {
    const plan = planSimulationResourceNetworkBudget(
      plannerScenario(),
      [
        {
          id: "boost-solar",
          activityCapacityDeltas: { solar: 2 },
          cost: 7
        },
        {
          id: "seed-goods",
          inventoryDeltas: { goods: 2 },
          cost: 3
        },
        {
          id: "extra-goods",
          inventoryDeltas: { goods: 4 },
          cost: 5
        }
      ],
      {
        budget: 8,
        tickCount: 2
      }
    );

    expect(plan.selected?.interventionIds).toEqual(["boost-solar"]);
    expect(plan.selected).toMatchObject({
      cost: 7,
      score: 26,
      totalBlockedReduction: 2,
      totalServedIncrease: 2,
      totalUnmetDemandReduction: 2
    });
    expect(plan.candidates.every((candidate) => candidate.cost <= 8)).toBe(true);
  });

  it("respects max intervention count", () => {
    const plan = planSimulationResourceNetworkBudget(
      plannerScenario(),
      [
        {
          id: "boost-solar",
          activityCapacityDeltas: { solar: 2 },
          cost: 7
        },
        {
          id: "seed-goods",
          inventoryDeltas: { goods: 2 },
          cost: 3
        }
      ],
      {
        budget: 10,
        maxInterventions: 1,
        tickCount: 2
      }
    );

    expect(plan.selected?.interventionIds).toEqual(["boost-solar"]);
    expect(plan.candidates.every((candidate) => candidate.interventionIds.length === 1)).toBe(true);
  });

  it("builds a budget curve across several spending levels", () => {
    const curve = buildSimulationResourceNetworkBudgetCurve(
      plannerScenario(),
      [
        {
          id: "boost-solar",
          activityCapacityDeltas: { solar: 2 },
          cost: 7
        },
        {
          id: "seed-goods",
          inventoryDeltas: { goods: 2 },
          cost: 3
        }
      ],
      [2, 3, 7],
      { tickCount: 2 }
    );

    expect(curve.map((point) => ({
      budget: point.budget,
      selected: point.selected?.interventionIds ?? [],
      score: point.score
    }))).toEqual([
      { budget: 2, selected: [], score: 0 },
      { budget: 3, selected: ["seed-goods"], score: 22 },
      { budget: 7, selected: ["boost-solar"], score: 26 }
    ]);
  });

  it("summarizes a selected budget plan", () => {
    const summary = summarizeSimulationResourceNetworkBudgetPlan(
      planSimulationResourceNetworkBudget(
        plannerScenario(),
        [
          {
            id: "boost-solar",
            activityCapacityDeltas: { solar: 2 },
            cost: 7
          },
          {
            id: "seed-goods",
            inventoryDeltas: { goods: 2 },
            cost: 3
          }
        ],
        { budget: 7, tickCount: 2 }
      )
    );

    expect(summary).toEqual({
      budget: 7,
      candidateCount: 2,
      remainingBudget: 0,
      score: 26,
      selectedCost: 7,
      selectedInterventionIds: ["boost-solar"],
      totalBlockedReduction: 2,
      totalServedIncrease: 2,
      totalUnmetDemandReduction: 2
    });
  });
});

function plannerScenario(): SimulationResourceNetworkScenario {
  return {
    activities: [
      {
        id: "solar",
        capacity: 4,
        capacitySchedule: [1, 4],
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
