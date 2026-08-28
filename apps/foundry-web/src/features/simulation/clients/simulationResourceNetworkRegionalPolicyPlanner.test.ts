import { describe, expect, it } from "vitest";
import {
  buildSimulationResourceNetworkRegionalPolicyBudgetCurve,
  explainSimulationResourceNetworkRegionalPolicyPlan,
  planSimulationResourceNetworkRegionalPolicyBudget,
  summarizeSimulationResourceNetworkRegionalPolicyPlan
} from "./simulationResourceNetworkRegionalPolicyPlanner";

describe("simulation resource network regional policy planner", () => {
  it("selects the best intervention for policy compliance", () => {
    const plan = planSimulationResourceNetworkRegionalPolicyBudget(
      policyScenario(),
      policyTargets(),
      policyInterventions(),
      { budget: 2, tickCount: 1 }
    );

    expect(plan.selected?.interventionIds).toEqual(["seed-downtown"]);
    expect(plan.selected).toMatchObject({
      cost: 2,
      governanceScore: 100,
      violationCount: 0
    });
  });

  it("summarizes policy plans with score deltas", () => {
    const summary = summarizeSimulationResourceNetworkRegionalPolicyPlan(
      planSimulationResourceNetworkRegionalPolicyBudget(
        policyScenario(),
        policyTargets(),
        policyInterventions(),
        { budget: 2, tickCount: 1 }
      )
    );

    expect(summary).toMatchObject({
      baselineScore: 50,
      budget: 2,
      scoreDelta: 50,
      selectedCost: 2,
      selectedInterventionIds: ["seed-downtown"]
    });
    expect(summary.selectedPolicySummary).toMatchObject({
      governanceScore: 100,
      status: "passed",
      violationCount: 0
    });
  });

  it("builds policy budget curves", () => {
    const curve = buildSimulationResourceNetworkRegionalPolicyBudgetCurve(
      policyScenario(),
      policyTargets(),
      policyInterventions(),
      [1, 2],
      { tickCount: 1 }
    );

    expect(curve).toEqual([
      {
        budget: 1,
        governanceScore: 50,
        selectedInterventionIds: [],
        violationCount: 2
      },
      {
        budget: 2,
        governanceScore: 100,
        selectedInterventionIds: ["seed-downtown"],
        violationCount: 0
      }
    ]);
  });

  it("explains which policy violations were resolved", () => {
    const explanation = explainSimulationResourceNetworkRegionalPolicyPlan(
      planSimulationResourceNetworkRegionalPolicyBudget(
        policyScenario(),
        policyTargets(),
        policyInterventions(),
        { budget: 2, tickCount: 1 }
      )
    );

    expect(explanation).toEqual({
      remainingViolationIds: [],
      resolvedViolationIds: [
        "region_fulfillment:downtown",
        "region_unmet_demand:downtown"
      ],
      selectedInterventionIds: ["seed-downtown"]
    });
  });
});

function policyTargets() {
  return {
    maxRouteUtilizationRate: 1,
    maxUnmetDemandByRegion: { downtown: 0 },
    minFulfillmentRateByRegion: { downtown: 1 }
  };
}

function policyInterventions() {
  return [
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
  ];
}

function policyScenario() {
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
