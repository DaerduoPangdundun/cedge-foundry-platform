import { describe, expect, it } from "vitest";
import {
  createSimulationMinimalClosedLoopControllerState
} from "./simulationMinimalClosedLoopController";
import {
  viewModelForSimulationMinimalClosedLoopRun,
  viewModelForSimulationMinimalClosedLoopState
} from "./simulationMinimalClosedLoopViewModel";
import type { SimulationMinimalClosedLoopControllerRun } from "./simulationMinimalClosedLoopControllerExecutor";

describe("simulationMinimalClosedLoopViewModel", () => {
  it("maps valid preview states to readiness actions", () => {
    const state = createSimulationMinimalClosedLoopControllerState({
      scenario: {
        name: "View model"
      }
    });

    expect(viewModelForSimulationMinimalClosedLoopState(state)).toEqual({
      disabledReason: undefined,
      primaryAction: "load_readiness",
      primaryActionEnabled: true,
      reportStage: "preview",
      reportStatus: "ready",
      status: "needs_readiness"
    });
  });

  it("maps invalid preview states to blocked actions", () => {
    const state = createSimulationMinimalClosedLoopControllerState({
      scenario: {
        name: " "
      }
    });

    expect(viewModelForSimulationMinimalClosedLoopState(state)).toMatchObject({
      disabledReason: "fix_request",
      primaryAction: "fix_request",
      primaryActionEnabled: false,
      status: "blocked"
    });
  });

  it("maps completed runs to run summary and timeline view data", () => {
    const run = completedRunFixture();

    expect(viewModelForSimulationMinimalClosedLoopRun(run)).toMatchObject({
      primaryAction: "inspect_result",
      primaryActionEnabled: true,
      runSummary: {
        readinessStepCount: 1,
        runStepCount: 1,
        stopReason: "completed"
      },
      status: "completed",
      timeline: [
        {
          commandKind: "load_readiness",
          executionKind: "readiness"
        },
        {
          commandKind: "run",
          executionKind: "run"
        }
      ]
    });
  });
});

function completedRunFixture(): SimulationMinimalClosedLoopControllerRun {
  const initial = createSimulationMinimalClosedLoopControllerState({
    scenario: {
      name: "View model"
    }
  });
  const ready = {
    ...initial,
    decision: {
      action: "run" as const,
      blockers: [],
      canProceed: true,
      warnings: []
    },
    report: {
      ...initial.report,
      stage: "readiness" as const,
      status: "ready" as const
    }
  };
  const completed = {
    ...ready,
    decision: {
      action: "inspect_result" as const,
      blockers: [],
      canProceed: true,
      warnings: []
    },
    report: {
      ...ready.report,
      stage: "result" as const,
      status: "completed" as const
    }
  };
  return {
    finalState: completed,
    steps: [
      {
        execution: {
          command: {
            decision: initial.decision,
            kind: "load_readiness",
            request: initial.request
          },
          kind: "readiness",
          workflow: {} as never
        },
        state: ready
      },
      {
        execution: {
          command: {
            decision: ready.decision,
            kind: "run",
            request: ready.request,
            scopedSimulationUrl: (path) => path
          },
          kind: "run",
          workflow: {} as never
        },
        state: completed
      }
    ],
    stopReason: "completed"
  };
}
