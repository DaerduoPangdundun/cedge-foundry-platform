import { describe, expect, it } from "vitest";
import {
  runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptRunner";
import {
  runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiff
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffRunner";
import {
  viewModelForSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiff
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffViewModel";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReport";

describe("simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffViewModel", () => {
  it("accepts unchanged receipt replay diffs", () => {
    const receipt = receiptFor([reviewReport()]);
    const diff = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiff(
      receipt,
      receipt
    ).diff;

    expect(viewModelForSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiff(
      diff!
    )).toEqual({
      counterChangeCount: 0,
      hasChanges: false,
      messageChangeCount: 0,
      messages: [],
      primaryAction: "accept_receipt_replay",
      severity: "none",
      stateChangeCount: 0,
      totalChangeCount: 0
    });
  });

  it("asks callers to review warning receipt replay changes", () => {
    const diff = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiff(
      receiptFor([reviewReport()]),
      receiptFor([
        reviewReport({
          changeCount: 2,
          diffSeverity: "warning",
          policyStatus: "warn",
          reasons: ["simulation closed-loop proof gate changed"]
        })
      ])
    ).diff;

    expect(viewModelForSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiff(
      diff!
    )).toMatchObject({
      counterChangeCount: 1,
      hasChanges: true,
      messageChangeCount: 3,
      primaryAction: "review_receipt_replay_changes",
      severity: "warning",
      stateChangeCount: 3,
      totalChangeCount: 7
    });
  });

  it("asks callers to inspect critical receipt replay changes", () => {
    const clean = receiptFor([reviewReport()]);
    const broken = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt(
      [reviewReport()],
      {
        generatedAt: "2026-06-26T00:00:23.000Z"
      }
    ).receipt;
    const diff = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiff(
      clean,
      {
        ...broken,
        allowMerge: false,
        sourceStatus: "rejected",
        worstSeverity: "critical"
      }
    ).diff;

    const viewModel = viewModelForSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiff(
      diff!
    );

    expect(viewModel.primaryAction).toBe("inspect_receipt_replay_issues");
    expect(viewModel.severity).toBe("critical");
    expect(viewModel.messages).toContain("allowMerge changed: true -> false");
  });
});

function receiptFor(reports: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReport[]) {
  return runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt(
    reports,
    {
      generatedAt: "2026-06-26T00:00:23.000Z"
    }
  ).receipt;
}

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
