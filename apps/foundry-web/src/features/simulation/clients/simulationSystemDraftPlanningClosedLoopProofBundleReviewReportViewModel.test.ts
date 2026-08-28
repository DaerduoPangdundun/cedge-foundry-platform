import { describe, expect, it } from "vitest";
import {
  viewModelForSimulationSystemDraftPlanningClosedLoopProofBundleReviewReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportViewModel";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReport";

describe("simulationSystemDraftPlanningClosedLoopProofBundleReviewReportViewModel", () => {
  it("maps passing review reports to accept actions", () => {
    expect(viewModelForSimulationSystemDraftPlanningClosedLoopProofBundleReviewReport(report())).toEqual({
      allowMerge: true,
      changeCount: 0,
      issueCount: 0,
      messages: ["simulation closed-loop proof bundle unchanged"],
      policyStatus: "pass",
      primaryAction: "accept_review",
      reviewStatus: "accepted",
      severity: "none"
    });
  });

  it("maps warning review reports to review actions", () => {
    expect(viewModelForSimulationSystemDraftPlanningClosedLoopProofBundleReviewReport(report({
      changeCount: 3,
      diffSeverity: "warning",
      policyStatus: "warn",
      reasons: [
        "simulation closed-loop proof gate changed",
        "3 simulation closed-loop proof bundle changes"
      ]
    }))).toMatchObject({
      messages: [
        "simulation closed-loop proof gate changed",
        "3 simulation closed-loop proof bundle changes"
      ],
      primaryAction: "review_bundle_changes",
      severity: "warning"
    });
  });

  it("maps rejected review reports to issue inspection", () => {
    expect(viewModelForSimulationSystemDraftPlanningClosedLoopProofBundleReviewReport(report({
      allowMerge: false,
      diffSeverity: undefined,
      issueCount: 1,
      issues: ["before: closed-loop proof bundle is not valid JSON"],
      policyStatus: undefined,
      reasons: ["before: closed-loop proof bundle is not valid JSON"],
      reviewStatus: "rejected"
    }))).toEqual({
      allowMerge: false,
      changeCount: 0,
      issueCount: 1,
      messages: ["before: closed-loop proof bundle is not valid JSON"],
      policyStatus: undefined,
      primaryAction: "inspect_issues",
      reviewStatus: "rejected",
      severity: "critical"
    });
  });
});

function report(
  overrides: Partial<SimulationSystemDraftPlanningClosedLoopProofBundleReviewReport> = {}
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReport {
  return {
    allowMerge: true,
    changeCount: 0,
    diffSeverity: "none",
    generatedAt: "2026-06-26T00:00:03.000Z",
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
