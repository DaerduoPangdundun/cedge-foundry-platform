import { describe, expect, it } from "vitest";
import {
  applySimulationResourceNetworkRegionalIntervention,
  compareSimulationResourceNetworkRegionalIntervention,
  planSimulationResourceNetworkRegionalBudget,
  rankSimulationResourceNetworkRegionalInterventions,
  summarizeSimulationResourceNetworkRegionalInterventionScores
} from "./simulationResourceNetworkRegionalIntervention";

describe("simulation resource network regional intervention", () => {
  it("applies regional inventory and route capacity deltas", () => {
    const scenario = applySimulationResourceNetworkRegionalIntervention(regionalScenario(), {
      id: "boost-downtown",
      regionInventoryDeltas: { downtown: { goods: 2 } },
      routeCapacityDeltas: { "suburb-to-downtown": 2 }
    });

    expect(scenario.regions[0].initialInventory.goods).toBe(2);
    expect(scenario.routes?.[0].capacity).toBe(6);
  });

  it("compares a regional route expansion", () => {
    const comparison = compareSimulationResourceNetworkRegionalIntervention(
      regionalScenario(),
      {
        id: "expand-route",
        routeCapacityDeltas: { "suburb-to-downtown": 2 }
      },
      { tickCount: 1 }
    );

    expect(comparison.totalServedDelta).toBe(2);
    expect(comparison.totalUnmetDemandDelta).toBe(-2);
    expect(comparison.candidate.summary.regions[0]).toMatchObject({
      id: "downtown",
      served: 6,
      unmetDemand: 0
    });
  });

  it("ranks regional interventions and summarizes the best option", () => {
    const scores = rankSimulationResourceNetworkRegionalInterventions(
      regionalScenario(),
      [
        {
          id: "seed-downtown",
          regionInventoryDeltas: { downtown: { goods: 1 } }
        },
        {
          id: "expand-route",
          routeCapacityDeltas: { "suburb-to-downtown": 2 }
        }
      ],
      { tickCount: 1 }
    );

    expect(scores.map((score) => score.id)).toEqual(["expand-route", "seed-downtown"]);
    expect(scores.map((score) => score.score)).toEqual([22, 11]);
    expect(summarizeSimulationResourceNetworkRegionalInterventionScores(scores)).toEqual({
      selectedId: "expand-route",
      totalServedIncrease: 2,
      totalUnmetDemandReduction: 2
    });
  });

  it("plans regional interventions under budget", () => {
    const plan = planSimulationResourceNetworkRegionalBudget(
      regionalScenario(),
      [
        {
          id: "seed-downtown",
          cost: 2,
          regionInventoryDeltas: { downtown: { goods: 1 } }
        },
        {
          id: "expand-route",
          cost: 5,
          routeCapacityDeltas: { "suburb-to-downtown": 2 }
        }
      ],
      4,
      { tickCount: 1 }
    );

    expect(plan.selected?.id).toBe("seed-downtown");
    expect(plan.selected).toMatchObject({
      cost: 2,
      score: 11,
      totalServedIncrease: 1,
      totalUnmetDemandReduction: 1
    });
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
