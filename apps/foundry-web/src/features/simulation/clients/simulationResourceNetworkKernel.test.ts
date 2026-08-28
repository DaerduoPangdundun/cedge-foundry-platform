import { describe, expect, it } from "vitest";
import {
  analyzeSimulationResourceNetworkDemandFulfillment,
  analyzeSimulationResourceNetworkServiceQuality,
  applySimulationResourceNetworkIntervention,
  compareSimulationResourceNetworkScenarios,
  createSimulationResourceNetworkState,
  diagnoseSimulationResourceNetworkRun,
  rankSimulationResourceNetworkInterventions,
  recommendSimulationResourceNetworkInterventions,
  runSimulationResourceNetwork,
  scoreSimulationResourceNetworkRun,
  summarizeSimulationResourceNetworkRun,
  timelineSimulationResourceNetworkRun
} from "./simulationResourceNetworkKernel";
import type { SimulationResourceNetworkScenario } from "./simulationResourceNetworkKernel";

describe("simulation resource network kernel", () => {
  it("creates a normalized resource network state", () => {
    const state = createSimulationResourceNetworkState({
      activities: [
        {
          id: "factory",
          capacity: -2,
          inputs: { power: 1 },
          outputs: { goods: 2 }
        }
      ],
      demands: [
        {
          id: "households",
          amount: Number.NaN,
          resourceId: "goods"
        }
      ],
      initialInventory: { power: -1 }
    });

    expect(state.activities[0]).toMatchObject({
      capacity: 0,
      inputs: { power: 1 },
      outputs: { goods: 2 }
    });
    expect(state.demands[0].amount).toBe(0);
    expect(state.inventory.power).toBe(0);
  });

  it("runs coupled activities, inventory, and demand", () => {
    const run = runSimulationResourceNetwork(
      {
        activities: [
          {
            id: "solar",
            capacity: 4,
            outputs: { power: 1 }
          },
          {
            id: "factory",
            capacity: 3,
            inputs: { power: 2 },
            outputs: { goods: 5 }
          }
        ],
        demands: [
          {
            id: "market",
            amount: 6,
            resourceId: "goods"
          }
        ],
        initialInventory: { goods: 0, power: 0 }
      },
      { tickCount: 2 }
    );
    const summary = summarizeSimulationResourceNetworkRun(run);

    expect(run.finalState.data.inventory).toEqual({
      goods: 8,
      power: 0
    });
    expect(run.finalState.data.activityTotals.factory).toEqual({
      blocked: 2,
      runs: 4
    });
    expect(run.finalState.data.resourceTotals.goods).toMatchObject({
      produced: 20,
      served: 12,
      unmetDemand: 0
    });
    expect(summary).toMatchObject({
      blockedActivityIds: ["factory"],
      bottleneckResourceIds: [],
      totalBlockedActivityCapacity: 2,
      totalProduced: 28,
      totalServed: 12,
      totalUnmetDemand: 0
    });
  });

  it("uses schedules to create temporary bottlenecks", () => {
    const run = runSimulationResourceNetwork(
      {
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
      },
      { tickCount: 2 }
    );

    expect(run.finalState.data.activityTotals.factory).toEqual({
      blocked: 2,
      runs: 4
    });
    expect(run.events.some((event) => event.kind === "resource_network_activity_blocked")).toBe(true);
    expect(diagnoseSimulationResourceNetworkRun(run)).toMatchObject({
      blockedActivityIds: ["factory"],
      inputBottleneckResourceIds: ["power"],
      inputBottlenecks: [
        {
          activityId: "factory",
          available: 1,
          missing: 2,
          required: 3,
          resourceId: "power",
          tickIndex: 1
        }
      ],
      totalMissingInputs: { power: 2 }
    });
  });

  it("allocates scarce resource demand by priority", () => {
    const run = runSimulationResourceNetwork(
      {
        activities: [
          {
            id: "factory",
            capacity: 1,
            outputs: { goods: 4 }
          }
        ],
        demands: [
          {
            id: "market",
            amount: 4,
            priority: 1,
            resourceId: "goods"
          },
          {
            id: "hospital",
            amount: 3,
            priority: 10,
            resourceId: "goods"
          }
        ],
        initialInventory: { goods: 0 }
      },
      { tickCount: 1 }
    );

    expect(run.metrics.filter((metric) => metric.key.includes("resource_network_demand")).map((metric) => [
      metric.key,
      metric.value
    ])).toEqual([
      ["resource_network_demand.hospital.served", 3],
      ["resource_network_demand.hospital.unmet", 0],
      ["resource_network_demand.market.served", 1],
      ["resource_network_demand.market.unmet", 3]
    ]);
    expect(run.finalState.data.resourceTotals.goods).toMatchObject({
      served: 4,
      unmetDemand: 3
    });
    expect(analyzeSimulationResourceNetworkDemandFulfillment(run)).toEqual([
      {
        demandId: "market",
        fulfillmentRate: 0.25,
        served: 1,
        unmet: 3
      },
      {
        demandId: "hospital",
        fulfillmentRate: 1,
        served: 3,
        unmet: 0
      }
    ]);
    expect(analyzeSimulationResourceNetworkServiceQuality(run)).toEqual({
      averageFulfillmentRate: 0.625,
      demandCount: 2,
      fullyUnmetDemandCount: 0,
      lowestFulfillmentDemandIds: ["market"],
      lowestFulfillmentRate: 0.25
    });
    expect(scoreSimulationResourceNetworkRun(run)).toMatchObject({
      blockedActivityCount: 0,
      bottleneckResourceCount: 1,
      viabilityScore: 59.5
    });
  });

  it("applies network interventions to activities and inventory", () => {
    const changed = applySimulationResourceNetworkIntervention(networkBottleneckScenario(), {
      id: "boost-solar",
      activityCapacityDeltas: { solar: 2 },
      inventoryDeltas: { goods: 1 }
    });

    expect(changed.activities[0]).toMatchObject({
      capacity: 6,
      capacitySchedule: [3, 6]
    });
    expect(changed.initialInventory.goods).toBe(1);
  });

  it("compares and ranks network interventions", () => {
    const baseline = networkBottleneckScenario();
    const comparison = compareSimulationResourceNetworkScenarios(
      baseline,
      applySimulationResourceNetworkIntervention(baseline, {
        id: "boost-solar",
        activityCapacityDeltas: { solar: 2 }
      }),
      { tickCount: 2 }
    );
    const ranked = rankSimulationResourceNetworkInterventions(
      baseline,
      [
        {
          id: "seed-goods",
          inventoryDeltas: { goods: 2 }
        },
        {
          id: "boost-solar",
          activityCapacityDeltas: { solar: 2 }
        }
      ],
      { tickCount: 2 }
    );

    expect(comparison.summaryDelta).toEqual({
      totalBlockedActivityCapacityDelta: -2,
      totalProducedDelta: 8,
      totalServedDelta: 2,
      totalUnmetDemandDelta: -2
    });
    expect(ranked.map((score) => score.id)).toEqual(["boost-solar", "seed-goods"]);
    expect(ranked.map((score) => score.totalUnmetDemandReduction)).toEqual([2, 2]);
    expect(ranked.map((score) => score.totalBlockedReduction)).toEqual([2, 0]);
  });

  it("builds timeline frames for UI and debugging", () => {
    const timeline = timelineSimulationResourceNetworkRun(
      runSimulationResourceNetwork(networkBottleneckScenario(), { tickCount: 2 })
    );

    expect(timeline).toEqual([
      {
        activityBlocked: { factory: 2, solar: 0 },
        activityRuns: { factory: 1, solar: 1 },
        demandServed: { market: 2 },
        demandUnmet: { market: 2 },
        inventory: { goods: 0, power: 0 },
        tickIndex: 1
      },
      {
        activityBlocked: { factory: 0, solar: 0 },
        activityRuns: { factory: 3, solar: 4 },
        demandServed: { market: 4 },
        demandUnmet: { market: 0 },
        inventory: { goods: 2, power: 1 },
        tickIndex: 2
      }
    ]);
  });

  it("recommends interventions from bottleneck diagnosis", () => {
    const recommendations = recommendSimulationResourceNetworkInterventions(networkBottleneckScenario(), {
      maxRecommendations: 3,
      tickCount: 2
    });

    expect(recommendations.map((score) => score.id)).toEqual([
      "boost-solar-for-power",
      "stock-power",
      "cover-demand-goods"
    ]);
    expect(recommendations.map((score) => score.totalUnmetDemandReduction)).toEqual([2, 2, 2]);
    expect(recommendations.map((score) => score.totalBlockedReduction)).toEqual([2, 2, 0]);
  });
});

function networkBottleneckScenario(): SimulationResourceNetworkScenario {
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
