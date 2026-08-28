import { describe, expect, it } from "vitest";
import {
  viewModelForSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportViewModel";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport";

describe("simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReportViewModel", () => {
  it("maps passing history policy reports to accept actions", () => {
    expect(viewModelForSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport(report())).toEqual({
      allowMerge: true,
      entryCount: 2,
      failCount: 0,
      historyStatus: "accepted",
      issueCount: 0,
      messages: ["simulation closed-loop proof bundle review history policy is accepted"],
      passCount: 2,
      policyStatus: "pass",
      primaryAction: "accept_history_policy",
      rejectedCount: 0,
      warnCount: 0,
      worstSeverity: "none"
    });
  });

  it("maps warning history policy reports to review actions", () => {
    expect(viewModelForSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport(report({
      policyStatus: "warn",
      reasons: ["1 warning simulation proof review policies"],
      warnCount: 1,
      worstSeverity: "warning"
    }))).toMatchObject({
      messages: ["1 warning simulation proof review policies"],
      primaryAction: "review_history_warnings",
      worstSeverity: "warning"
    });
  });

  it("maps rejected history policy reports to issue inspection", () => {
    expect(viewModelForSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport(report({
      allowMerge: false,
      historyStatus: "rejected",
      issueCount: 1,
      issues: ["reports[1]: closed-loop proof bundle review report is not valid JSON"],
      passCount: 0,
      policyStatus: undefined,
      reasons: ["reports[1]: closed-loop proof bundle review report is not valid JSON"],
      worstSeverity: undefined
    }))).toEqual({
      allowMerge: false,
      entryCount: 2,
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

function report(
  overrides: Partial<SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport> = {}
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport {
  return {
    allowMerge: true,
    entryCount: 2,
    failCount: 0,
    generatedAt: "2026-06-26T00:00:06.000Z",
    historyStatus: "accepted",
    issueCount: 0,
    issues: [],
    kind: "simulation_system_draft_closed_loop_proof_bundle_review_history_policy_report",
    passCount: 2,
    policyStatus: "pass",
    reasons: [],
    rejectedCount: 0,
    version: 1,
    warnCount: 0,
    worstSeverity: "none",
    ...overrides
  };
}
