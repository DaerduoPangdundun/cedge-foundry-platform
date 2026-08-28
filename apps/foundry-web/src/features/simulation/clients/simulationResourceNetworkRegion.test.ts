import { describe, expect, it } from "vitest";
import {
  analyzeSimulationResourceNetworkRouteUtilization,
  buildSimulationResourceNetworkRegionalScenario,
  regionalResourceId,
  rankSimulationResourceNetworkRegionalBottlenecks,
  runSimulationResourceNetworkRegional
} from "./simulationResourceNetworkRegion";

describe("simulation resource network region", () => {
  it("builds a namespaced network scenario from regions and routes", () => {
    const scenario = buildSimulationResourceNetworkRegionalScenario(regionalScenario());

    expect(scenario.initialInventory).toEqual({
      "downtown:goods": 0,
      "suburb:goods": 10
    });
    expect(scenario.activities.map((activity) => activity.id)).toEqual([
      "downtown:clinic",
      "suburb:warehouse",
      "route:suburb-to-downtown"
    ]);
    expect(scenario.activities[2]).toMatchObject({
      capacity: 4,
      inputs: { "suburb:goods": 1 },
      outputs: { "downtown:goods": 1 }
    });
    expect(scenario.demands?.[0]).toMatchObject({
      id: "downtown:hospital",
      resourceId: "downtown:goods"
    });
  });

  it("runs regional transfers through the shared network kernel", () => {
    const run = runSimulationResourceNetworkRegional(regionalScenario(), { tickCount: 1 });

    expect(run.summary).toMatchObject({
      regionCount: 2,
      routeCount: 1,
      totalServed: 4,
      totalUnmetDemand: 2
    });
    expect(run.summary.regions).toEqual([
      {
        averageFulfillmentRate: 2 / 3,
        finalInventory: { goods: 0 },
        id: "downtown",
        served: 4,
        unmetDemand: 2
      },
      {
        averageFulfillmentRate: 1,
        finalInventory: { goods: 6 },
        id: "suburb",
        served: 0,
        unmetDemand: 0
      }
    ]);
  });

  it("creates stable regional resource ids", () => {
    expect(regionalResourceId("north", "power")).toBe("north:power");
  });

  it("ranks regional bottlenecks", () => {
    const run = runSimulationResourceNetworkRegional(regionalScenario(), { tickCount: 1 });

    expect(rankSimulationResourceNetworkRegionalBottlenecks(run.summary)).toEqual([
      {
        averageFulfillmentRate: 2 / 3,
        id: "downtown",
        severityScore: 5.333333,
        unmetDemand: 2
      }
    ]);
  });

  it("analyzes regional route utilization", () => {
    const run = runSimulationResourceNetworkRegional(regionalScenario(), { tickCount: 1 });

    expect(analyzeSimulationResourceNetworkRouteUtilization(regionalScenario(), run.networkRun)).toEqual([
      {
        capacity: 4,
        id: "suburb-to-downtown",
        runAmount: 4,
        utilizationRate: 1
      }
    ]);
  });
});

function regionalScenario() {
  return {
    regions: [
      {
        activities: [
          {
            capacity: 0,
            id: "clinic",
            outputs: { goods: 0 }
          }
        ],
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
        activities: [
          {
            capacity: 0,
            id: "warehouse",
            outputs: { goods: 0 }
          }
        ],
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
