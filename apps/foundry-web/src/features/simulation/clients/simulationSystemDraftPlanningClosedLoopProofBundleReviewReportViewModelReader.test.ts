import { describe, expect, it } from "vitest";
import {
  readSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportViewModel,
  readSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportViewModelJson
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportViewModelReader";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReport";

describe("simulationSystemDraftPlanningClosedLoopProofBundleReviewReportViewModelReader", () => {
  it("reads archived review report JSON into a view model", () => {
    const report = reviewReport();

    expect(readSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportViewModelJson(JSON.stringify(report))).toEqual({
      issueCount: 0,
      issues: [],
      report,
      status: "accepted",
      viewModel: {
        allowMerge: true,
        changeCount: 0,
        issueCount: 0,
        messages: ["simulation closed-loop proof bundle unchanged"],
        policyStatus: "pass",
        primaryAction: "accept_review",
        reviewStatus: "accepted",
        severity: "none"
      }
    });
  });

  it("rejects invalid archived review report JSON before view-model mapping", () => {
    expect(readSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportViewModelJson("{")).toEqual({
      issueCount: 1,
      issues: ["closed-loop proof bundle review report is not valid JSON"],
      status: "rejected"
    });
  });

  it("rejects inconsistent report objects before view-model mapping", () => {
    expect(readSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportViewModel({
      ...reviewReport(),
      issueCount: 1
    })).toEqual({
      issueCount: 1,
      issues: ["issueCount must match issues length"],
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
