import { describe, expect, it } from "vitest";
import {
  buildSimulationResourceNetworkRecoveryBudgetCurve,
  planSimulationResourceNetworkBudgetedRecovery
} from "./simulationResourceNetworkRecoveryPlanner";
import type { SimulationResourceNetworkScenario } from "./simulationResourceNetworkKernel";

describe("simulation resource network recovery planner", () => {
  it("selects a budgeted recovery plan for a stressed network", () => {
    const plan = planSimulationResourceNetworkBudgetedRecovery(
      recoveryScenario(),
      [
        {
          id: "outage",
          activityCapacityMultipliers: { solar: 0.25 },
          endTick: 2,
          startTick: 1
        }
      ],
      [
        {
          id: "boost-solar",
          activityCapacityDeltas: { solar: 3 },
          cost: 7
        },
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
    );

    expect(plan.shockIds).toEqual(["outage"]);
    expect(plan.stressed.summary).toMatchObject({
      totalBlockedActivityCapacity: 4,
      totalServed: 4,
      totalUnmetDemand: 4
    });
    expect(plan.recoverySummary).toMatchObject({
      budget: 9,
      remainingBudget: 4,
      selectedCost: 5,
      selectedInterventionIds: ["stock-power"],
      totalBlockedReduction: 4,
      totalServedIncrease: 4,
      totalUnmetDemandReduction: 4
    });
    expect(plan.recovered?.summary).toMatchObject({
      totalBlockedActivityCapacity: 0,
      totalServed: 8,
      totalUnmetDemand: 0
    });
    expect(plan.scoreDelta).toBe(58);
  });

  it("builds budget curves for recovery options", () => {
    const curve = buildSimulationResourceNetworkRecoveryBudgetCurve(
      recoveryScenario(),
      [
        {
          id: "outage",
          activityCapacityMultipliers: { solar: 0.25 },
          endTick: 2,
          startTick: 1
        }
      ],
      [
        {
          id: "stock-goods",
          inventoryDeltas: { goods: 4 },
          cost: 4
        },
        {
          id: "stock-power",
          inventoryDeltas: { power: 6 },
          cost: 5
        }
      ],
      [3, 4, 9],
      { tickCount: 2 }
    );

    expect(curve.shockIds).toEqual(["outage"]);
    expect(curve.budgetCurve.map((point) => ({
      budget: point.budget,
      selected: point.selected?.interventionIds ?? [],
      score: point.score
    }))).toEqual([
      { budget: 3, selected: [], score: 0 },
      { budget: 4, selected: ["stock-goods"], score: 44 },
      { budget: 9, selected: ["stock-power"], score: 52 }
    ]);
  });

  it("keeps stressed context when no recovery is affordable", () => {
    const plan = planSimulationResourceNetworkBudgetedRecovery(
      recoveryScenario(),
      [
        {
          id: "outage",
          activityCapacityMultipliers: { solar: 0.25 },
          endTick: 2,
          startTick: 1
        }
      ],
      [
        {
          id: "stock-power",
          inventoryDeltas: { power: 6 },
          cost: 5
        }
      ],
      {
        budget: 3,
        tickCount: 2
      }
    );

    expect(plan.recovered).toBeUndefined();
    expect(plan.scoreDelta).toBeUndefined();
    expect(plan.recoverySummary).toMatchObject({
      budget: 3,
      selectedCost: 0,
      selectedInterventionIds: []
    });
    expect(plan.stressed.summary.totalUnmetDemand).toBe(4);
  });
});

function recoveryScenario(): SimulationResourceNetworkScenario {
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
