import { describe, expect, it } from "vitest";
import {
  runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportViewModel,
  runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportViewModelJson
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportViewModelRunner";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReport";

describe("simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportViewModelRunner", () => {
  it("runs archived review reports into a policy report view model", () => {
    const run = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportViewModel([
      reviewReport({
        changeCount: 2,
        diffSeverity: "warning",
        policyStatus: "warn",
        reasons: ["simulation closed-loop proof gate changed"]
      })
    ], {
      generatedAt: "2026-06-26T00:00:07.000Z"
    });

    expect(run).toMatchObject({
      historyPolicyReport: {
        generatedAt: "2026-06-26T00:00:07.000Z",
        historyStatus: "accepted",
        policyStatus: "warn",
        warnCount: 1,
        worstSeverity: "warning"
      },
      historyPolicyRun: {
        status: "accepted"
      },
      viewModel: {
        allowMerge: true,
        entryCount: 1,
        historyStatus: "accepted",
        messages: [
          "1 warning simulation proof review policies",
          "worst simulation proof review severity is warning"
        ],
        policyStatus: "warn",
        primaryAction: "review_history_warnings",
        worstSeverity: "warning"
      }
    });
  });

  it("runs archived review report JSON into a clean policy report view model", () => {
    const run = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportViewModelJson([
      JSON.stringify(reviewReport())
    ], {
      generatedAt: "2026-06-26T00:00:07.000Z"
    });

    expect(run.viewModel).toEqual({
      allowMerge: true,
      entryCount: 1,
      failCount: 0,
      historyStatus: "accepted",
      issueCount: 0,
      messages: ["simulation closed-loop proof review history clean"],
      passCount: 1,
      policyStatus: "pass",
      primaryAction: "accept_history_policy",
      rejectedCount: 0,
      warnCount: 0,
      worstSeverity: "none"
    });
  });

  it("keeps invalid archived JSON visible in the policy report view model", () => {
    const run = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportViewModelJson([
      JSON.stringify(reviewReport()),
      "{"
    ], {
      generatedAt: "2026-06-26T00:00:07.000Z"
    });

    expect(run.viewModel).toEqual({
      allowMerge: false,
      entryCount: 0,
      failCount: 0,
      historyStatus: "rejected",
      issueCount: 1,
      messages: ["reports[1]: closed-loop proof bundle review report is not valid JSON"],
      passCount: 0,
      policyStatus: undefined,
      primaryAction: "inspect_history_issues",
      rejectedCount: 0,
      warnCount: 0,
      worstSeverity: "critical"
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
