import { describe, expect, it } from "vitest";
import { runSimulationResourceNetworkRegional } from "./simulationResourceNetworkRegion";
import {
  evaluateSimulationResourceNetworkRegionalPolicy,
  scoreSimulationResourceNetworkRegionalPolicyEvaluation,
  summarizeSimulationResourceNetworkRegionalPolicyEvaluation
} from "./simulationResourceNetworkRegionalPolicy";

describe("simulation resource network regional policy", () => {
  it("passes when regional policy targets are met", () => {
    const evaluation = evaluateSimulationResourceNetworkRegionalPolicy(
      runSimulationResourceNetworkRegional(policyScenario(), { tickCount: 1 }),
      {
        maxRouteUtilizationRate: 1,
        maxUnmetDemandByRegion: { downtown: 2 },
        minFulfillmentRateByRegion: { downtown: 0.6 }
      }
    );

    expect(evaluation.status).toBe("passed");
    expect(evaluation.violationCount).toBe(0);
  });

  it("fails and ranks critical policy violations", () => {
    const evaluation = evaluateSimulationResourceNetworkRegionalPolicy(
      runSimulationResourceNetworkRegional(policyScenario(), { tickCount: 1 }),
      {
        maxRouteUtilizationRate: 0.8,
        maxUnmetDemandByRegion: { downtown: 0 },
        minFulfillmentRateByRegion: { downtown: 0.9 }
      }
    );

    expect(evaluation.status).toBe("failed");
    expect(evaluation.violations.map((violation) => violation.id)).toEqual([
      "region_fulfillment:downtown",
      "region_unmet_demand:downtown",
      "route_utilization:suburb-to-downtown"
    ]);
    expect(evaluation.violations.map((violation) => violation.severity)).toEqual([
      "critical",
      "critical",
      "critical"
    ]);
    expect(summarizeSimulationResourceNetworkRegionalPolicyEvaluation(evaluation)).toEqual({
      criticalCount: 3,
      firstViolationId: "region_fulfillment:downtown",
      governanceScore: 25,
      status: "failed",
      violationCount: 3,
      warningCount: 0
    });
    expect(scoreSimulationResourceNetworkRegionalPolicyEvaluation(evaluation)).toBe(25);
  });

  it("marks mild policy misses as warnings", () => {
    const evaluation = evaluateSimulationResourceNetworkRegionalPolicy(
      runSimulationResourceNetworkRegional(policyScenario(), { tickCount: 1 }),
      {
        maxUnmetDemandByRegion: { downtown: 1.5 },
        minFulfillmentRateByRegion: { downtown: 0.7 }
      }
    );

    expect(evaluation.violations.map((violation) => violation.severity)).toEqual([
      "warning",
      "warning"
    ]);
    expect(scoreSimulationResourceNetworkRegionalPolicyEvaluation(evaluation)).toBe(80);
  });
});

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
