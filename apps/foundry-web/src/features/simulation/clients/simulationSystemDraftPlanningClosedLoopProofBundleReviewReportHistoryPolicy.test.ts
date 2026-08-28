import { describe, expect, it } from "vitest";
import {
  evaluateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicy
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicy";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistory
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistory";

describe("simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicy", () => {
  it("passes clean review history", () => {
    expect(evaluateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicy(history())).toEqual({
      allowMerge: true,
      reasons: ["simulation closed-loop proof review history clean"],
      status: "pass"
    });
  });

  it("warns on warning review history", () => {
    expect(evaluateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicy(history({
      warnCount: 2,
      worstSeverity: "warning"
    }))).toEqual({
      allowMerge: true,
      reasons: [
        "2 warning simulation proof review policies",
        "worst simulation proof review severity is warning"
      ],
      status: "warn"
    });
  });

  it("fails on rejected or critical review history", () => {
    expect(evaluateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicy(history({
      failCount: 1,
      rejectedCount: 1,
      warnCount: 2,
      worstSeverity: "critical"
    }))).toEqual({
      allowMerge: false,
      reasons: [
        "1 rejected simulation proof reviews",
        "1 failed simulation proof review policies",
        "2 warning simulation proof review policies",
        "worst simulation proof review severity is critical"
      ],
      status: "fail"
    });
  });
});

function history(
  overrides: Partial<SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistory> = {}
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistory {
  return {
    allowMerge: true,
    entryCount: 1,
    failCount: 0,
    messages: ["simulation closed-loop proof bundle unchanged"],
    passCount: 1,
    primaryAction: "accept_review",
    rejectedCount: 0,
    warnCount: 0,
    worstSeverity: "none",
    ...overrides
  };
}
