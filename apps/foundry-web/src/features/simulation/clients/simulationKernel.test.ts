import { describe, expect, it } from "vitest";
import {
  createSimulationKernelState,
  runSimulationKernel,
  runSimulationKernelTick,
  simulationKernelEvent,
  simulationKernelMetric,
  type SimulationKernelRule
} from "./simulationKernel";

interface ResourceFlowState {
  capacity: number;
  demand: number;
  inventory: number;
}

describe("simulationKernel", () => {
  it("runs one tick through ordered rules", () => {
    const state = createSimulationKernelState<ResourceFlowState>({
      capacity: 3,
      demand: 5,
      inventory: 10
    });

    const tick = runSimulationKernelTick(state, [produceRule(), demandRule()]);

    expect(tick.state).toEqual({
      data: {
        capacity: 3,
        demand: 5,
        inventory: 8
      },
      tickIndex: 1
    });
    expect(tick.events).toEqual([
      { kind: "produce", message: "produced 3 units", tickIndex: 1 },
      { kind: "demand", message: "served 5 demand units", tickIndex: 1 }
    ]);
    expect(tick.metrics).toEqual([
      { key: "inventory_after_produce", tickIndex: 1, value: 13 },
      { key: "inventory_after_demand", tickIndex: 1, value: 8 }
    ]);
  });

  it("runs multiple ticks while preserving accumulated events and metrics", () => {
    const run = runSimulationKernel(
      createSimulationKernelState<ResourceFlowState>({
        capacity: 3,
        demand: 5,
        inventory: 10
      }),
      [produceRule(), demandRule()],
      2
    );

    expect(run.finalState).toEqual({
      data: {
        capacity: 3,
        demand: 5,
        inventory: 6
      },
      tickIndex: 2
    });
    expect(run.tickCount).toBe(2);
    expect(run.ticks).toHaveLength(2);
    expect(run.events).toHaveLength(4);
    expect(run.metrics.map((metric) => metric.value)).toEqual([13, 8, 11, 6]);
  });

  it("allows rules to emit shortage events from the current state", () => {
    const tick = runSimulationKernelTick(
      createSimulationKernelState<ResourceFlowState>({
        capacity: 1,
        demand: 5,
        inventory: 0
      }),
      [produceRule(), demandRule()]
    );

    expect(tick.state.data.inventory).toBe(0);
    expect(tick.events).toContainEqual({
      kind: "shortage",
      message: "4 demand units unmet",
      tickIndex: 1
    });
    expect(tick.metrics).toContainEqual({
      key: "unmet_demand",
      tickIndex: 1,
      value: 4
    });
  });
});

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
      const unmet = state.data.demand - served;
      const inventory = state.data.inventory - served;
      return {
        events: [
          simulationKernelEvent("demand", `served ${served} demand units`, state.tickIndex),
          ...(unmet > 0 ? [simulationKernelEvent("shortage", `${unmet} demand units unmet`, state.tickIndex)] : [])
        ],
        metrics: [
          simulationKernelMetric("inventory_after_demand", inventory, state.tickIndex),
          ...(unmet > 0 ? [simulationKernelMetric("unmet_demand", unmet, state.tickIndex)] : [])
        ],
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
