import { describe, expect, it } from "vitest";
import {
  createSimulationKernelState,
  runSimulationKernel,
  simulationKernelEvent,
  simulationKernelMetric,
  type SimulationKernelRule
} from "./simulationKernel";
import {
  buildSimulationKernelReceipt,
  diffSimulationKernelReceipts,
  parseSimulationKernelReceipt,
  validateSimulationKernelReceipt
} from "./simulationKernelReceipt";

interface ResourceFlowState {
  capacity: number;
  demand: number;
  inventory: number;
}

describe("simulationKernelReceipt", () => {
  it("builds a stable receipt from a kernel run", () => {
    const receipt = buildSimulationKernelReceipt(resourceRun());

    expect(receipt).toEqual({
      eventCount: 4,
      eventKinds: ["demand", "produce"],
      finalTickIndex: 2,
      kind: "simulation_kernel_receipt",
      metricCount: 4,
      metricKeys: ["inventory_after_demand", "inventory_after_produce"],
      tickCount: 2,
      version: 1
    });
  });

  it("accepts copied receipt JSON for replay ingestion", () => {
    const receipt = buildSimulationKernelReceipt(resourceRun());

    const result = parseSimulationKernelReceipt(JSON.stringify(receipt, null, 2));

    expect(result).toEqual({
      issueCount: 0,
      issues: [],
      receipt,
      status: "accepted"
    });
  });

  it("rejects invalid receipt JSON", () => {
    expect(parseSimulationKernelReceipt("{")).toEqual({
      issueCount: 1,
      issues: ["simulation kernel receipt is not valid JSON"],
      status: "rejected"
    });
  });

  it("rejects malformed receipt objects", () => {
    const receipt = buildSimulationKernelReceipt(resourceRun());

    const result = validateSimulationKernelReceipt({
      ...receipt,
      eventCount: -1,
      eventKinds: ["produce", ""],
      version: 2
    });

    expect(result).toEqual({
      issueCount: 3,
      issues: [
        "simulation kernel receipt version must be 1",
        "eventCount must be a non-negative integer",
        "eventKinds must be a string array"
      ],
      status: "rejected"
    });
  });

  it("diffs identical receipts without changes", () => {
    const receipt = buildSimulationKernelReceipt(resourceRun());

    expect(diffSimulationKernelReceipts(receipt, receipt)).toEqual({
      counterChanges: [],
      eventKindChanges: [],
      hasChanges: false,
      metricKeyChanges: [],
      severity: "none",
      summaries: [],
      totalChangeCount: 0
    });
  });

  it("diffs expanded kernel runs as warning changes", () => {
    const before = buildSimulationKernelReceipt(resourceRun(2));
    const after = buildSimulationKernelReceipt(resourceRun(3));

    const diff = diffSimulationKernelReceipts(before, after);

    expect(diff).toEqual({
      counterChanges: [
        { after: 6, before: 4, key: "eventCount" },
        { after: 3, before: 2, key: "finalTickIndex" },
        { after: 6, before: 4, key: "metricCount" },
        { after: 3, before: 2, key: "tickCount" }
      ],
      eventKindChanges: [],
      hasChanges: true,
      metricKeyChanges: [],
      severity: "warning",
      summaries: [
        "eventCount changed: 4 -> 6",
        "finalTickIndex changed: 2 -> 3",
        "metricCount changed: 4 -> 6",
        "tickCount changed: 2 -> 3"
      ],
      totalChangeCount: 4
    });
  });

  it("raises critical severity when receipt coverage shrinks", () => {
    const before = buildSimulationKernelReceipt(resourceRun());
    const after = {
      ...before,
      metricKeys: ["inventory_after_demand"],
      tickCount: 1
    };

    const diff = diffSimulationKernelReceipts(before, after);

    expect(diff).toMatchObject({
      hasChanges: true,
      severity: "critical"
    });
    expect(diff.summaries).toEqual([
      "tickCount changed: 2 -> 1",
      "metric key removed: inventory_after_produce"
    ]);
  });
});

function resourceRun(tickCount = 2) {
  return runSimulationKernel(
    createSimulationKernelState<ResourceFlowState>({
      capacity: 3,
      demand: 5,
      inventory: 10
    }),
    [produceRule(), demandRule()],
    tickCount
  );
}

function produceRule(): SimulationKernelRule<ResourceFlowState> {
  return {
    apply: (state) => {
      const inventory = state.data.inventory + state.data.capacity;
      return {
        events: [simulationKernelEvent("produce", `produced ${state.data.capacity} units`, state.tickIndex)],
        metrics: [simulationKernelMetric("inventory_after_produce", inventory, state.tickIndex)],
        state: {
          ...state,
          data: {
            ...state.data,
            inventory
          }
        }
      };
    },
    kind: "produce"
  };
}

function demandRule(): SimulationKernelRule<ResourceFlowState> {
  return {
    apply: (state) => {
      const served = Math.min(state.data.inventory, state.data.demand);
      const inventory = state.data.inventory - served;
      return {
        events: [simulationKernelEvent("demand", `served ${served} demand units`, state.tickIndex)],
        metrics: [simulationKernelMetric("inventory_after_demand", inventory, state.tickIndex)],
        state: {
          ...state,
          data: {
            ...state.data,
            inventory
          }
        }
      };
    },
    kind: "demand"
  };
}
