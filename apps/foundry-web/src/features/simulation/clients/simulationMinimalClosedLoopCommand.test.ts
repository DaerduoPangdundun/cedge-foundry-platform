import { describe, expect, it } from "vitest";
import type { ScopedSimulationUrl } from "./simulationClientUrl";
import {
  commandSimulationMinimalClosedLoopControllerState
} from "./simulationMinimalClosedLoopCommand";
import {
  applySimulationMinimalClosedLoopReadinessWorkflow,
  applySimulationMinimalClosedLoopRunWorkflow,
  createSimulationMinimalClosedLoopControllerState
} from "./simulationMinimalClosedLoopController";
import type {
  SimulationMinimalClosedLoopReadinessWorkflowResult,
  SimulationMinimalClosedLoopWorkflowResult
} from "./simulationMinimalClosedLoopWorkflow";

describe("simulationMinimalClosedLoopCommand", () => {
  it("commands readiness loading from a valid preview state", () => {
    const state = createSimulationMinimalClosedLoopControllerState({
      scenario: {
        name: "Command"
      }
    });

    expect(commandSimulationMinimalClosedLoopControllerState(state)).toMatchObject({
      kind: "load_readiness",
      request: state.request
    });
  });

  it("blocks invalid preview states", () => {
    const state = createSimulationMinimalClosedLoopControllerState({
      scenario: {
        name: " "
      }
    });

    expect(commandSimulationMinimalClosedLoopControllerState(state)).toMatchObject({
      decision: {
        action: "fix_request"
      },
      kind: "blocked",
      request: state.request
    });
  });

  it("commands runs only when a scoped simulation URL is available", () => {
    const state = readinessReadyState();
    const scopedSimulationUrl: ScopedSimulationUrl = (path) => `${path}?projectId=project-one`;

    expect(commandSimulationMinimalClosedLoopControllerState(state)).toMatchObject({
      decision: {
        action: "run"
      },
      kind: "blocked"
    });
    expect(commandSimulationMinimalClosedLoopControllerState(state, scopedSimulationUrl)).toMatchObject({
      kind: "run",
      request: state.request,
      scopedSimulationUrl
    });
  });

  it("commands result inspection when a completed workflow is attached", () => {
    const state = applySimulationMinimalClosedLoopRunWorkflow(
      readinessReadyState(),
      workflowResultFixture()
    );

    const command = commandSimulationMinimalClosedLoopControllerState(state);

    expect(command.kind).toBe("inspect_result");
    if (command.kind === "inspect_result") {
      expect(command.workflow).toBe(state.workflow);
    }
  });
});

function readinessReadyState() {
  const state = createSimulationMinimalClosedLoopControllerState({
    scenario: {
      name: "Command"
    }
  });
  return applySimulationMinimalClosedLoopReadinessWorkflow(state, {
    decision: {
      action: "run",
      blockers: [],
      canProceed: true,
      warnings: []
    },
    readinessResult: {} as SimulationMinimalClosedLoopReadinessWorkflowResult["readinessResult"],
    report: {
      ...state.report,
      stage: "readiness",
      status: "ready"
    }
  });
}

function workflowResultFixture(): SimulationMinimalClosedLoopWorkflowResult {
  return {
    decision: {
      action: "inspect_result",
      blockers: [],
      canProceed: true,
      warnings: []
    },
    report: {
      canMutate: true,
      hasAsyncEvidenceReads: false,
      hasDerivedEvidenceReads: false,
      preview: {
        hasRequestIssues: false,
        includesDerivedEvidenceReads: false,
        mutatingStepCount: 3,
        plan: [],
        readOnlyStepCount: 4,
        requestIssues: [],
        requiredSurfaces: ["runtime", "store"],
        stepCount: 7
      },
      stage: "result",
      status: "completed",
      surfaces: []
    },
    result: {} as SimulationMinimalClosedLoopWorkflowResult["result"],
    summary: {} as SimulationMinimalClosedLoopWorkflowResult["summary"]
  };
}
