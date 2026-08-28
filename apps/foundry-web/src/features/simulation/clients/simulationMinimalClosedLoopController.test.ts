import { describe, expect, it } from "vitest";
import {
  applySimulationMinimalClosedLoopReadinessWorkflow,
  applySimulationMinimalClosedLoopRunWorkflow,
  createSimulationMinimalClosedLoopControllerState
} from "./simulationMinimalClosedLoopController";
import type {
  SimulationMinimalClosedLoopReadinessWorkflowResult,
  SimulationMinimalClosedLoopWorkflowResult
} from "./simulationMinimalClosedLoopWorkflow";

describe("simulationMinimalClosedLoopController", () => {
  it("creates a ready-to-preflight controller state from a valid draft", () => {
    const state = createSimulationMinimalClosedLoopControllerState({
      evidence: {
        events: {
          eventType: "object.changed"
        }
      },
      events: [{
        eventType: "object.changed"
      }],
      scenario: {
        name: "Controller draft"
      }
    });

    expect(state.request.tick.events?.[0]?.eventType).toBe("object.changed");
    expect(state.report.stage).toBe("preview");
    expect(state.report.preview.requiredSurfaces).toEqual(["runtime", "store"]);
    expect(state.decision).toEqual({
      action: "load_readiness",
      blockers: [],
      canProceed: true,
      warnings: []
    });
  });

  it("keeps invalid drafts in a fix-request controller state", () => {
    const state = createSimulationMinimalClosedLoopControllerState({
      evidence: {
        spatial: {
          regionId: " "
        }
      },
      scenario: {
        name: " "
      }
    });

    expect(state.decision).toEqual({
      action: "fix_request",
      blockers: [
        "simulation scenario name is required",
        "simulation spatial regionId is required"
      ],
      canProceed: false,
      warnings: []
    });
    expect(state.report.status).toBe("blocked");
    expect(state.report.surfaces.filter((surface) => surface.required).map((surface) => surface.surface)).toEqual([
      "runtime",
      "store",
      "spatial"
    ]);
  });

  it("applies readiness workflow output without replacing the original request", () => {
    const state = createSimulationMinimalClosedLoopControllerState({
      scenario: {
        name: "Controller draft"
      }
    });
    const next = applySimulationMinimalClosedLoopReadinessWorkflow(state, {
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

    expect(next.request).toBe(state.request);
    expect(next.workflow).toBeUndefined();
    expect(next.report.stage).toBe("readiness");
    expect(next.decision.action).toBe("run");
  });

  it("applies run workflow output and keeps the completed workflow result", () => {
    const state = createSimulationMinimalClosedLoopControllerState({
      scenario: {
        name: "Controller draft"
      }
    });
    const workflow = {
      decision: {
        action: "inspect_result",
        blockers: [],
        canProceed: true,
        warnings: []
      },
      report: {
        ...state.report,
        stage: "result",
        status: "completed"
      },
      result: {} as SimulationMinimalClosedLoopWorkflowResult["result"],
      summary: {} as SimulationMinimalClosedLoopWorkflowResult["summary"]
    } as SimulationMinimalClosedLoopWorkflowResult;

    const next = applySimulationMinimalClosedLoopRunWorkflow(state, workflow);

    expect(next.request).toBe(state.request);
    expect(next.workflow).toBe(workflow);
    expect(next.report.status).toBe("completed");
    expect(next.decision.action).toBe("inspect_result");
  });
});
