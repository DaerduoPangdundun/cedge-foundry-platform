import { describe, expect, it } from "vitest";
import {
  evaluateSimulationSystemDraftPlanningClosedLoopProofBundlePolicy
} from "./simulationSystemDraftPlanningClosedLoopProofBundlePolicy";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleDiff
} from "./simulationSystemDraftPlanningClosedLoopProofBundleDiff";

describe("simulationSystemDraftPlanningClosedLoopProofBundlePolicy", () => {
  it("passes unchanged proof bundle diffs", () => {
    expect(evaluateSimulationSystemDraftPlanningClosedLoopProofBundlePolicy(diff())).toEqual({
      allowMerge: true,
      reasons: ["simulation closed-loop proof bundle unchanged"],
      status: "pass"
    });
  });

  it("warns on non-critical proof bundle drift", () => {
    expect(evaluateSimulationSystemDraftPlanningClosedLoopProofBundlePolicy(diff({
      hasChanges: true,
      severity: "warning",
      summary: {
        criticalChangeCount: 1,
        gateChanged: true,
        mergeDecisionChanged: false,
        statusChanged: false,
        totalChangeCount: 3
      }
    }))).toEqual({
      allowMerge: true,
      reasons: [
        "simulation closed-loop proof gate changed",
        "3 simulation closed-loop proof bundle changes"
      ],
      status: "warn"
    });
  });

  it("fails critical proof bundle drift", () => {
    expect(evaluateSimulationSystemDraftPlanningClosedLoopProofBundlePolicy(diff({
      hasChanges: true,
      severity: "critical",
      summary: {
        criticalChangeCount: 3,
        gateChanged: true,
        mergeDecisionChanged: true,
        statusChanged: true,
        totalChangeCount: 5
      }
    }))).toEqual({
      allowMerge: false,
      reasons: [
        "simulation closed-loop proof status changed",
        "simulation closed-loop proof gate changed",
        "simulation closed-loop proof merge decision changed",
        "5 simulation closed-loop proof bundle changes"
      ],
      status: "fail"
    });
  });
});

function diff(
  overrides: Partial<SimulationSystemDraftPlanningClosedLoopProofBundleDiff> = {}
): SimulationSystemDraftPlanningClosedLoopProofBundleDiff {
  return {
    changes: [],
    hasChanges: false,
    severity: "none",
    summaries: [],
    summary: {
      criticalChangeCount: 0,
      gateChanged: false,
      mergeDecisionChanged: false,
      statusChanged: false,
      totalChangeCount: 0
    },
    ...overrides
  };
}
