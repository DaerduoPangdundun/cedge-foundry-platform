import { describe, expect, it } from "vitest";
import {
  runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport,
  runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportJson
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportRunner";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReport";

describe("simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportRunner", () => {
  it("runs archived review reports into a history policy report", () => {
    const report = reviewReport({
      changeCount: 3,
      diffSeverity: "warning",
      policyStatus: "warn",
      reasons: ["simulation closed-loop proof gate changed"]
    });

    const run = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport([report], {
      generatedAt: "2026-06-26T00:00:06.000Z"
    });

    expect(run).toMatchObject({
      historyPolicyReport: {
        allowMerge: true,
        entryCount: 1,
        generatedAt: "2026-06-26T00:00:06.000Z",
        historyStatus: "accepted",
        policyStatus: "warn",
        warnCount: 1,
        worstSeverity: "warning"
      },
      historyPolicyRun: {
        policy: {
          status: "warn"
        },
        status: "accepted"
      }
    });
  });

  it("runs archived review report JSON into a clean policy report", () => {
    const report = reviewReport();

    const run = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportJson([
      JSON.stringify(report)
    ], {
      generatedAt: "2026-06-26T00:00:06.000Z"
    });

    expect(run.historyPolicyReport).toMatchObject({
      allowMerge: true,
      entryCount: 1,
      historyStatus: "accepted",
      passCount: 1,
      policyStatus: "pass",
      worstSeverity: "none"
    });
  });

  it("builds a rejected policy report for invalid archived review report JSON", () => {
    const run = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportJson([
      JSON.stringify(reviewReport()),
      "{"
    ], {
      generatedAt: "2026-06-26T00:00:06.000Z"
    });

    expect(run).toEqual({
      historyPolicyReport: {
        allowMerge: false,
        entryCount: 0,
        failCount: 0,
        generatedAt: "2026-06-26T00:00:06.000Z",
        historyStatus: "rejected",
        issueCount: 1,
        issues: ["reports[1]: closed-loop proof bundle review report is not valid JSON"],
        kind: "simulation_system_draft_closed_loop_proof_bundle_review_history_policy_report",
        passCount: 0,
        policyStatus: undefined,
        reasons: ["reports[1]: closed-loop proof bundle review report is not valid JSON"],
        rejectedCount: 0,
        version: 1,
        warnCount: 0,
        worstSeverity: undefined
      },
      historyPolicyRun: {
        historyResult: {
          issueCount: 1,
          issues: ["reports[1]: closed-loop proof bundle review report is not valid JSON"],
          status: "rejected"
        },
        issueCount: 1,
        issues: ["reports[1]: closed-loop proof bundle review report is not valid JSON"],
        status: "rejected"
      }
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
