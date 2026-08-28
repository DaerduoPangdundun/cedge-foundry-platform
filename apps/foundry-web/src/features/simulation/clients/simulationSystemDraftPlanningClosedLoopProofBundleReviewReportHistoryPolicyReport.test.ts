import { describe, expect, it } from "vitest";
import {
  buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport,
  parseSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport,
  validateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyRun
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyRunner";

describe("simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport", () => {
  it("builds a serializable accepted history policy report", () => {
    const report = buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport(acceptedRun(), "2026-06-26T00:00:05.000Z");

    expect(report).toEqual({
      allowMerge: true,
      entryCount: 2,
      failCount: 0,
      generatedAt: "2026-06-26T00:00:05.000Z",
      historyStatus: "accepted",
      issueCount: 0,
      issues: [],
      kind: "simulation_system_draft_closed_loop_proof_bundle_review_history_policy_report",
      passCount: 1,
      policyStatus: "warn",
      reasons: ["1 warning simulation proof review policies"],
      rejectedCount: 0,
      version: 1,
      warnCount: 1,
      worstSeverity: "warning"
    });
    expect(parseSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport(JSON.stringify(report))).toEqual({
      issueCount: 0,
      issues: [],
      report,
      status: "accepted"
    });
  });

  it("builds a rejected history policy report from invalid history", () => {
    expect(buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport({
      historyResult: {
        issueCount: 1,
        issues: ["reports[1]: closed-loop proof bundle review report is not valid JSON"],
        status: "rejected"
      },
      issueCount: 1,
      issues: ["reports[1]: closed-loop proof bundle review report is not valid JSON"],
      status: "rejected"
    }, "2026-06-26T00:00:05.000Z")).toEqual({
      allowMerge: false,
      entryCount: 0,
      failCount: 0,
      generatedAt: "2026-06-26T00:00:05.000Z",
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
    });
  });

  it("rejects inconsistent issue counts", () => {
    const report = buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport(acceptedRun(), "2026-06-26T00:00:05.000Z");

    expect(validateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport({
      ...report,
      issueCount: 1
    })).toEqual({
      issueCount: 1,
      issues: ["issueCount must match issues length"],
      status: "rejected"
    });
  });

  it("rejects accepted reports without policy or severity", () => {
    const report = buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport(acceptedRun(), "2026-06-26T00:00:05.000Z");

    expect(validateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport({
      ...report,
      policyStatus: undefined,
      worstSeverity: undefined
    })).toEqual({
      issueCount: 2,
      issues: [
        "accepted history policy reports require policyStatus",
        "accepted history policy reports require worstSeverity"
      ],
      status: "rejected"
    });
  });
});

function acceptedRun(): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyRun {
  return {
    historyResult: {
      history: {
        allowMerge: true,
        entryCount: 2,
        failCount: 0,
        messages: ["simulation closed-loop proof gate changed"],
        passCount: 1,
        primaryAction: "review_bundle_changes",
        rejectedCount: 0,
        warnCount: 1,
        worstSeverity: "warning"
      },
      issueCount: 0,
      issues: [],
      status: "accepted"
    },
    issueCount: 0,
    issues: [],
    policy: {
      allowMerge: true,
      reasons: ["1 warning simulation proof review policies"],
      status: "warn"
    },
    status: "accepted"
  };
}
