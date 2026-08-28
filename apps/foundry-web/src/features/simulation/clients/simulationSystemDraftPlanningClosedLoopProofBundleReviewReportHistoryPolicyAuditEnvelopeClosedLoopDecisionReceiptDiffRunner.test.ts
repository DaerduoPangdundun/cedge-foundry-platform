import { describe, expect, it } from "vitest";
import {
  runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptRunner";
import {
  runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiff,
  runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffJson
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffRunner";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReport";

describe("simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffRunner", () => {
  it("runs object receipts into a diff", () => {
    const before = receiptFor([reviewReport()]);
    const after = receiptFor([
      reviewReport({
        changeCount: 2,
        diffSeverity: "warning",
        policyStatus: "warn",
        reasons: ["simulation closed-loop proof gate changed"]
      })
    ]);

    const run = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiff(
      before,
      after
    );

    expect(run).toMatchObject({
      afterReceipt: after,
      beforeReceipt: before,
      issueCount: 0,
      issues: [],
      status: "accepted"
    });
    expect(run.diff).toMatchObject({
      hasChanges: true,
      severity: "warning",
      totalChangeCount: 7
    });
  });

  it("runs archived receipt JSON into a diff", () => {
    const before = receiptFor([reviewReport()]);
    const after = receiptFor([
      reviewReport({
        changeCount: 2,
        diffSeverity: "warning",
        policyStatus: "warn",
        reasons: ["simulation closed-loop proof gate changed"]
      })
    ]);

    const run = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffJson(
      JSON.stringify(before),
      JSON.stringify(after)
    );

    expect(run.status).toBe("accepted");
    expect(run.diff?.summaries).toContain("policyStatus changed: pass -> warn");
    expect(run.diff?.summaries).toContain("warnCount changed: 0 -> 1");
  });

  it("rejects invalid archived receipt JSON before diffing", () => {
    const after = receiptFor([reviewReport()]);

    const run = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceiptDiffJson(
      "{",
      JSON.stringify(after)
    );

    expect(run).toEqual({
      issueCount: 1,
      issues: ["before: audit envelope closed-loop decision receipt is not valid JSON"],
      status: "rejected"
    });
  });
});

function receiptFor(reports: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReport[]) {
  return runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt(
    reports,
    {
      generatedAt: "2026-06-26T00:00:22.000Z"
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
