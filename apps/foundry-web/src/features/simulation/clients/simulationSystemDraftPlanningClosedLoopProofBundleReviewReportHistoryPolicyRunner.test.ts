import { describe, expect, it } from "vitest";
import {
  runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicy,
  runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyJson
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyRunner";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReport";

describe("simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyRunner", () => {
  it("runs clean archived report JSON history through policy", () => {
    const report = reviewReport();

    expect(runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyJson([
      JSON.stringify(report)
    ])).toMatchObject({
      historyResult: {
        history: {
          entryCount: 1,
          passCount: 1,
          worstSeverity: "none"
        },
        status: "accepted"
      },
      issueCount: 0,
      issues: [],
      policy: {
        allowMerge: true,
        reasons: ["simulation closed-loop proof review history clean"],
        status: "pass"
      },
      status: "accepted"
    });
  });

  it("runs warning archived report history through policy", () => {
    const report = reviewReport({
      changeCount: 3,
      diffSeverity: "warning",
      policyStatus: "warn",
      reasons: ["simulation closed-loop proof gate changed"]
    });

    expect(runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicy([report])).toMatchObject({
      historyResult: {
        history: {
          warnCount: 1,
          worstSeverity: "warning"
        },
        status: "accepted"
      },
      policy: {
        allowMerge: true,
        status: "warn"
      },
      status: "accepted"
    });
  });

  it("rejects policy runs when archived report JSON is invalid", () => {
    expect(runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyJson([
      JSON.stringify(reviewReport()),
      "{"
    ])).toEqual({
      historyResult: {
        issueCount: 1,
        issues: ["reports[1]: closed-loop proof bundle review report is not valid JSON"],
        status: "rejected"
      },
      issueCount: 1,
      issues: ["reports[1]: closed-loop proof bundle review report is not valid JSON"],
      status: "rejected"
    });
  });
});

function reviewReport(
  overrides: Partial<SimulationSystemDraftPlanningClosedLoopProofBundleReviewReport> = {}
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReport {
  return {
    allowMerge: true,
    changeCount: 0,
    diffSeverity: "none",
    generatedAt: "2026-06-26T00:00:04.000Z",
    issueCount: 0,
    issues: [],
    kind: "simulation_system_draft_closed_loop_proof_bundle_review_report",
    policyStatus: "pass",
    reasons: ["simulation closed-loop proof bundle unchanged"],
    reviewStatus: "accepted",
    version: 1,
    ...overrides
  };
}
