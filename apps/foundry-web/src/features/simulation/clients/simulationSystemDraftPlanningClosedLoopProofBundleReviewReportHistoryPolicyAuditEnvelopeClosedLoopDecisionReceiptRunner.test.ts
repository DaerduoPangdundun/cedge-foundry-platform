import { describe, expect, it } from "vitest";
import {
  runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt,
  runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptJson
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptRunner";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReport";

describe("simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptRunner", () => {
  it("runs clean reports into an accepted audit decision receipt", () => {
    const run = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt([
      reviewReport()
    ], {
      generatedAt: "2026-06-26T00:00:21.000Z"
    });

    expect(run).toMatchObject({
      decisionRun: {
        decision: {
          action: "accept_audit_closed_loop",
          canProceed: true
        }
      },
      receipt: {
        action: "accept_audit_closed_loop",
        allowMerge: true,
        generatedAt: "2026-06-26T00:00:21.000Z",
        policyStatus: "pass",
        sourceStatus: "accepted",
        worstSeverity: "none"
      }
    });
  });

  it("runs warning reports into a review receipt", () => {
    const run = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt([
      reviewReport({
        changeCount: 2,
        diffSeverity: "warning",
        policyStatus: "warn",
        reasons: ["simulation closed-loop proof gate changed"]
      })
    ], {
      generatedAt: "2026-06-26T00:00:21.000Z"
    });

    expect(run.receipt).toMatchObject({
      action: "review_audit_closed_loop_warnings",
      allowMerge: true,
      canProceed: true,
      policyStatus: "warn",
      warnCount: 1,
      worstSeverity: "warning"
    });
  });

  it("runs invalid archived JSON into a source repair receipt", () => {
    const run = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptJson([
      JSON.stringify(reviewReport()),
      "{"
    ], {
      generatedAt: "2026-06-26T00:00:21.000Z"
    });

    expect(run.receipt).toMatchObject({
      action: "fix_audit_closed_loop_source",
      allowMerge: false,
      canProceed: false,
      rejectedCount: 1,
      sourceStatus: "rejected",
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
