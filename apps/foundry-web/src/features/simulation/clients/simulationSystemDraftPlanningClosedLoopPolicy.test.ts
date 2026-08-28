import { describe, expect, it } from "vitest";
import {
  evaluateSimulationSystemDraftPlanningClosedLoopPolicy
} from "./simulationSystemDraftPlanningClosedLoopPolicy";
import type {
  SimulationSystemDraftPlanningClosedLoopReceiptDiff
} from "./simulationSystemDraftPlanningClosedLoopReceipt";

describe("simulationSystemDraftPlanningClosedLoopPolicy", () => {
  it("passes unchanged closed-loop receipts", () => {
    expect(evaluateSimulationSystemDraftPlanningClosedLoopPolicy(diff({
      severity: "none"
    }))).toEqual({
      allowMerge: true,
      reasons: ["simulation closed-loop receipt unchanged"],
      status: "pass"
    });
  });

  it("warns for non-critical receipt drift", () => {
    expect(evaluateSimulationSystemDraftPlanningClosedLoopPolicy(diff({
      counterChanges: [
        { after: 3, before: 2, key: "stepCount" }
      ],
      severity: "info",
      summaryChanges: [
        { after: 2, before: 1, key: "resultSummary.committedTickCount" }
      ],
      surfaceChanges: [
        { kind: "added", surface: "workers" }
      ],
      totalChangeCount: 3
    }))).toEqual({
      allowMerge: true,
      reasons: [
        "1 simulation closed-loop surface changes",
        "1 simulation closed-loop counter changes",
        "1 simulation closed-loop summary changes"
      ],
      status: "warn"
    });
  });

  it("fails blocked or otherwise critical receipt drift", () => {
    expect(evaluateSimulationSystemDraftPlanningClosedLoopPolicy(diff({
      severity: "critical",
      statusChanged: true,
      stopReasonChanged: true,
      totalChangeCount: 2
    }))).toEqual({
      allowMerge: false,
      reasons: [
        "simulation closed-loop stop reason changed",
        "simulation closed-loop status changed"
      ],
      status: "fail"
    });
  });
});

function diff(
  overrides: Partial<SimulationSystemDraftPlanningClosedLoopReceiptDiff>
): SimulationSystemDraftPlanningClosedLoopReceiptDiff {
  return {
    counterChanges: [],
    hasChanges: overrides.severity !== "none",
    severity: "none",
    statusChanged: false,
    stopReasonChanged: false,
    surfaceChanges: [],
    summaryChanges: [],
    summaries: [],
    totalChangeCount: 0,
    ...overrides
  };
}
