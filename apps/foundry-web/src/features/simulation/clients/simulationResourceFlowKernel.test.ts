import { describe, expect, it } from "vitest";
import { buildSimulationKernelReceipt } from "./simulationKernelReceipt";
import {
  applySimulationResourceFlowIntervention,
  compareSimulationResourceFlowPortfolios,
  createSimulationResourceFlowState,
  rankSimulationResourceFlowPortfolioCandidates,
  rankSimulationResourceFlowPortfolioInterventions,
  runSimulationResourceFlow,
  runSimulationResourceFlowPortfolio
} from "./simulationResourceFlowKernel";

describe("simulation resource flow kernel", () => {
  it("creates a normalized resource flow state", () => {
    expect(
      createSimulationResourceFlowState({
        capacity: -1,
        capacitySchedule: [2, -3],
        demand: Number.NaN,
        demandSchedule: [5, -8],
        initialInventory: -4
      })
    ).toMatchObject({
      capacity: 0,
      capacitySchedule: [2, 0],
      demand: 0,
      demandSchedule: [5, 0],
      inventory: 0,
      totalProduced: 0,
      totalServed: 0,
      totalUnmetDemand: 0
    });
  });

  it("runs scheduled capacity and demand through inventory totals", () => {
    const run = runSimulationResourceFlow(
      {
        capacity: 3,
        capacitySchedule: [3, 4],
        demand: 5,
        demandSchedule: [5, 8],
        initialInventory: 10
      },
      { tickCount: 2 }
    );

    expect(run.finalState).toMatchObject({
      data: {
        capacity: 4,
        demand: 8,
        inventory: 4,
        totalProduced: 7,
        totalServed: 13,
        totalUnmetDemand: 0
      },
      tickIndex: 2
    });
    expect(run.metrics.filter((metric) => metric.key === "resource_flow_total_served").map((metric) => metric.value))
      .toEqual([5, 13]);
  });

  it("records shortages and feeds the kernel receipt", () => {
    const run = runSimulationResourceFlow(
      {
        capacity: 1,
        demand: 5,
        initialInventory: 0
      },
      { tickCount: 2 }
    );
    const receipt = buildSimulationKernelReceipt(run);

    expect(run.finalState.data).toMatchObject({
      inventory: 0,
      totalProduced: 2,
      totalServed: 2,
      totalUnmetDemand: 8
    });
    expect(run.events.filter((event) => event.kind === "resource_flow_shortage")).toHaveLength(2);
    expect(receipt).toMatchObject({
      eventCount: 8,
      eventKinds: [
        "resource_flow_demand",
        "resource_flow_plan",
        "resource_flow_production",
        "resource_flow_shortage"
      ],
      finalTickIndex: 2,
      metricCount: 20,
      tickCount: 2
    });
    expect(receipt.metricKeys).toContain("resource_flow_total_unmet_demand");
  });

  it("runs a portfolio and ranks resource bottlenecks", () => {
    const portfolio = runSimulationResourceFlowPortfolio(
      {
        resources: [
          {
            id: "power",
            label: "Power",
            capacity: 3,
            demand: 5,
            initialInventory: 0
          },
          {
            id: "water",
            capacity: 5,
            demand: 3,
            initialInventory: 2
          }
        ]
      },
      { tickCount: 2 }
    );

    expect(portfolio.summary).toEqual({
      bottleneckResourceIds: ["power"],
      resourceCount: 2,
      totalInventory: 6,
      totalProduced: 16,
      totalServed: 12,
      totalUnmetDemand: 4
    });
    expect(portfolio.resources.map((resource) => [resource.id, resource.shortageRate])).toEqual([
      ["power", 0.4],
      ["water", 0]
    ]);
  });

  it("compares portfolio what-if changes", () => {
    const comparison = compareSimulationResourceFlowPortfolios(
      {
        resources: [
          {
            id: "power",
            capacity: 3,
            demand: 5,
            initialInventory: 0
          }
        ]
      },
      {
        resources: [
          {
            id: "power",
            capacity: 5,
            demand: 5,
            initialInventory: 0
          }
        ]
      },
      { tickCount: 2 }
    );

    expect(comparison.summaryDelta).toEqual({
      totalInventoryDelta: 0,
      totalProducedDelta: 4,
      totalServedDelta: 4,
      totalUnmetDemandDelta: -4
    });
    expect(comparison.improvedResourceIds).toEqual(["power"]);
    expect(comparison.worsenedResourceIds).toEqual([]);
    expect(comparison.resourceDeltas[0]).toMatchObject({
      id: "power",
      totalUnmetDemandDelta: -4
    });
  });

  it("ranks portfolio candidates by shortage reduction", () => {
    const baseline = {
      resources: [
        {
          id: "power",
          capacity: 3,
          demand: 5,
          initialInventory: 0
        }
      ]
    };

    const ranked = rankSimulationResourceFlowPortfolioCandidates(
      baseline,
      [
        {
          id: "stock-buffer",
          scenario: {
            resources: [
              {
                id: "power",
                capacity: 3,
                demand: 5,
                initialInventory: 2
              }
            ]
          }
        },
        {
          id: "add-capacity",
          scenario: {
            resources: [
              {
                id: "power",
                capacity: 5,
                demand: 5,
                initialInventory: 0
              }
            ]
          }
        }
      ],
      { tickCount: 2 }
    );

    expect(ranked.map((candidate) => candidate.id)).toEqual(["add-capacity", "stock-buffer"]);
    expect(ranked.map((candidate) => candidate.totalUnmetDemandReduction)).toEqual([4, 2]);
  });

  it("applies simple interventions and ranks them", () => {
    const baseline = {
      resources: [
        {
          id: "power",
          capacity: 3,
          demand: 5,
          initialInventory: 0
        }
      ]
    };
    const changed = applySimulationResourceFlowIntervention(baseline, {
      id: "add-capacity",
      capacityDelta: 2,
      resourceId: "power"
    });

    expect(changed.resources[0]).toMatchObject({
      capacity: 5,
      demand: 5,
      initialInventory: 0
    });
    expect(
      rankSimulationResourceFlowPortfolioInterventions(
        baseline,
        [
          {
            id: "stock-buffer",
            inventoryDelta: 2,
            resourceId: "power"
          },
          {
            id: "add-capacity",
            capacityDelta: 2,
            resourceId: "power"
          }
        ],
        { tickCount: 2 }
      ).map((candidate) => candidate.id)
    ).toEqual(["add-capacity", "stock-buffer"]);
  });
});
