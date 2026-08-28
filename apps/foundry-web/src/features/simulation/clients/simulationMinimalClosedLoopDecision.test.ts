import { describe, expect, it } from "vitest";
import {
  buildSimulationMinimalClosedLoopPreviewReport
} from "./simulationMinimalClosedLoopReport";
import {
  decideSimulationMinimalClosedLoopNextAction
} from "./simulationMinimalClosedLoopDecision";
import type { SimulationMinimalClosedLoopReport } from "./simulationMinimalClosedLoopReport";

describe("simulationMinimalClosedLoopDecision", () => {
  it("asks callers to fix invalid request drafts before readiness checks", () => {
    const report = buildSimulationMinimalClosedLoopPreviewReport({
      scenario: {
        name: " "
      },
      tick: {}
    });

    expect(decideSimulationMinimalClosedLoopNextAction(report)).toEqual({
      action: "fix_request",
      blockers: ["simulation scenario name is required"],
      canProceed: false,
      warnings: []
    });
  });

  it("asks callers to load readiness after a valid preview", () => {
    const report = buildSimulationMinimalClosedLoopPreviewReport({
      scenario: {
        name: "Ready preview"
      },
      tick: {}
    });

    expect(decideSimulationMinimalClosedLoopNextAction(report)).toEqual({
      action: "load_readiness",
      blockers: [],
      canProceed: true,
      warnings: []
    });
  });

  it("blocks execution until readiness blockers are resolved", () => {
    const decision = decideSimulationMinimalClosedLoopNextAction(reportFixture({
      readiness: {
        blockers: ["simulation workers is not_ready"],
        canRun: false,
        requestIssues: [],
        requiredSurfaces: ["runtime", "store", "workers"],
        warnings: ["worker queue unavailable"]
      },
      stage: "readiness",
      status: "blocked"
    }));

    expect(decision).toEqual({
      action: "resolve_readiness",
      blockers: ["simulation workers is not_ready"],
      canProceed: false,
      warnings: ["worker queue unavailable"]
    });
  });

  it("allows execution after readiness reports a runnable loop", () => {
    const decision = decideSimulationMinimalClosedLoopNextAction(reportFixture({
      readiness: {
        blockers: [],
        canRun: true,
        requestIssues: [],
        requiredSurfaces: ["runtime", "store"],
        warnings: []
      },
      stage: "readiness",
      status: "ready"
    }));

    expect(decision).toEqual({
      action: "run",
      blockers: [],
      canProceed: true,
      warnings: []
    });
  });

  it("switches completed reports to result inspection", () => {
    const decision = decideSimulationMinimalClosedLoopNextAction(reportFixture({
      stage: "result",
      status: "completed"
    }));

    expect(decision).toEqual({
      action: "inspect_result",
      blockers: [],
      canProceed: true,
      warnings: []
    });
  });
});

function reportFixture(
  overrides: Partial<SimulationMinimalClosedLoopReport> = {}
): SimulationMinimalClosedLoopReport {
  return {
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
    stage: "readiness",
    status: "ready",
    surfaces: [],
    ...overrides
  };
}
