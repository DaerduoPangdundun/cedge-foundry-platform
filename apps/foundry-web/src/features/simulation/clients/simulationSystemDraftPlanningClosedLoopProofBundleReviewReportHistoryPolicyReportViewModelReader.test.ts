import { describe, expect, it } from "vitest";
import {
  readSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportViewModel,
  readSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportViewModelJson
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportViewModelReader";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport";

describe("simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportViewModelReader", () => {
  it("reads archived history policy report JSON into a view model", () => {
    const policyReport = report();

    expect(
      readSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportViewModelJson(
        JSON.stringify(policyReport)
      )
    ).toEqual({
      issueCount: 0,
      issues: [],
      report: policyReport,
      status: "accepted",
      viewModel: {
        allowMerge: true,
        entryCount: 1,
        failCount: 0,
        historyStatus: "accepted",
        issueCount: 0,
        messages: ["simulation closed-loop proof bundle review history policy is accepted"],
        passCount: 1,
        policyStatus: "pass",
        primaryAction: "accept_history_policy",
        rejectedCount: 0,
        warnCount: 0,
        worstSeverity: "none"
      }
    });
  });

  it("rejects invalid archived history policy report JSON before view-model mapping", () => {
    expect(readSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportViewModelJson("{")).toEqual({
      issueCount: 1,
      issues: ["closed-loop proof bundle review history policy report is not valid JSON"],
      status: "rejected"
    });
  });

  it("rejects inconsistent history policy report objects before view-model mapping", () => {
    expect(readSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportViewModel({
      ...report(),
      issueCount: 1
    })).toEqual({
      issueCount: 1,
      issues: ["issueCount must match issues length"],
      status: "rejected"
    });
  });
});

function report(): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport {
  return {
    allowMerge: true,
    entryCount: 1,
    failCount: 0,
    generatedAt: "2026-06-26T00:00:06.000Z",
    historyStatus: "accepted",
    issueCount: 0,
    issues: [],
    kind: "simulation_system_draft_closed_loop_proof_bundle_review_history_policy_report",
    passCount: 1,
    policyStatus: "pass",
    reasons: [],
    rejectedCount: 0,
    version: 1,
    warnCount: 0,
    worstSeverity: "none"
  };
}
