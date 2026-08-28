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
  diffSimulationKernelReceipts
} from "./simulationKernelReceipt";
import {
  viewModelForSimulationKernelReceiptDiff
} from "./simulationKernelReceiptDiffViewModel";

interface ResourceFlowState {
  capacity: number;
  demand: number;
  inventory: number;
}

describe("simulationKernelReceiptDiffViewModel", () => {
  it("accepts unchanged kernel receipt replay diffs", () => {
    const receipt = buildSimulationKernelReceipt(resourceRun(2));

    expect(viewModelForSimulationKernelReceiptDiff(diffSimulationKernelReceipts(receipt, receipt))).toEqual({
      counterChangeCount: 0,
      eventKindChangeCount: 0,
      hasChanges: false,
      messages: [],
      metricKeyChangeCount: 0,
      primaryAction: "accept_kernel_replay",
      severity: "none",
      totalChangeCount: 0
    });
  });

  it("asks callers to review expanded kernel receipt replay changes", () => {
    const diff = diffSimulationKernelReceipts(
      buildSimulationKernelReceipt(resourceRun(2)),
      buildSimulationKernelReceipt(resourceRun(3))
    );

    expect(viewModelForSimulationKernelReceiptDiff(diff)).toEqual({
      counterChangeCount: 4,
      eventKindChangeCount: 0,
      hasChanges: true,
      messages: [
        "eventCount changed: 4 -> 6",
        "finalTickIndex changed: 2 -> 3",
        "metricCount changed: 4 -> 6",
        "tickCount changed: 2 -> 3"
      ],
      metricKeyChangeCount: 0,
      primaryAction: "review_kernel_replay_changes",
      severity: "warning",
      totalChangeCount: 4
    });
  });

  it("asks callers to inspect critical kernel replay changes", () => {
    const before = buildSimulationKernelReceipt(resourceRun(2));
    const after = {
      ...before,
      metricKeys: ["inventory_after_demand"],
      tickCount: 1
    };

    const viewModel = viewModelForSimulationKernelReceiptDiff(diffSimulationKernelReceipts(before, after));

    expect(viewModel.primaryAction).toBe("inspect_kernel_replay_issues");
    expect(viewModel.severity).toBe("critical");
    expect(viewModel.messages).toContain("metric key removed: inventory_after_produce");
  });
});

function resourceRun(tickCount: number) {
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
