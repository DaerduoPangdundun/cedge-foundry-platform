import { describe, expect, it } from "vitest";
import {
  summarizeSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistory,
  summarizeSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryJson
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistory";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReport";

describe("simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistory", () => {
  it("summarizes archived review reports into latest and worst status", () => {
    const pass = report();
    const warn = report({
      changeCount: 3,
      diffSeverity: "warning",
      generatedAt: "2026-06-26T00:00:05.000Z",
      policyStatus: "warn",
      reasons: ["simulation closed-loop proof gate changed"]
    });

    expect(summarizeSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistory([pass, warn])).toEqual({
      history: {
        allowMerge: true,
        entryCount: 2,
        failCount: 0,
        latest: {
          generatedAt: "2026-06-26T00:00:05.000Z",
          viewModel: {
            allowMerge: true,
            changeCount: 3,
            issueCount: 0,
            messages: ["simulation closed-loop proof gate changed"],
            policyStatus: "warn",
            primaryAction: "review_bundle_changes",
            reviewStatus: "accepted",
            severity: "warning"
          }
        },
        messages: [
          "simulation closed-loop proof bundle unchanged",
          "simulation closed-loop proof gate changed"
        ],
        passCount: 1,
        primaryAction: "review_bundle_changes",
        rejectedCount: 0,
        warnCount: 1,
        worstSeverity: "warning"
      },
      issueCount: 0,
      issues: [],
      status: "accepted"
    });
  });

  it("summarizes copied archived review report JSON", () => {
    const pass = report();

    expect(summarizeSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryJson([
      JSON.stringify(pass)
    ])).toMatchObject({
      history: {
        entryCount: 1,
        passCount: 1,
        primaryAction: "accept_review",
        worstSeverity: "none"
      },
      status: "accepted"
    });
  });

  it("rejects history when any archived report is invalid", () => {
    expect(summarizeSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryJson([
      JSON.stringify(report()),
      "{"
    ])).toEqual({
      issueCount: 1,
      issues: ["reports[1]: closed-loop proof bundle review report is not valid JSON"],
      status: "rejected"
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
