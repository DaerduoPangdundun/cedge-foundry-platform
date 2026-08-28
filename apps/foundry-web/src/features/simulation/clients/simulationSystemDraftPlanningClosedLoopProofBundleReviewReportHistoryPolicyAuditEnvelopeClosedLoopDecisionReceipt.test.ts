import { describe, expect, it } from "vitest";
import {
  buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt,
  diffSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipts,
  parseSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt,
  validateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt";
import {
  runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecision,
  runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionJson
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionRunner";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReport";

describe("simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt", () => {
  it("builds a stable receipt from clean audit closed-loop decision runs", () => {
    const receipt = buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt(
      run([reviewReport()])
    );

    expect(receipt).toEqual({
      action: "accept_audit_closed_loop",
      allowMerge: true,
      canProceed: true,
      entryCount: 1,
      failCount: 0,
      generatedAt: "2026-06-26T00:00:20.000Z",
      historyStatus: "accepted",
      issueCount: 0,
      kind: "simulation_system_draft_closed_loop_proof_bundle_review_history_policy_audit_envelope_closed_loop_decision_receipt",
      messages: ["simulation closed-loop proof review history policy audit envelope history clean"],
      policyStatus: "pass",
      rejectedCount: 0,
      sourceStatus: "accepted",
      version: 1,
      warnCount: 0,
      worstSeverity: "none"
    });
  });

  it("accepts copied receipt JSON for replay-style ingestion", () => {
    const receipt = buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt(
      run([reviewReport()])
    );

    const result = parseSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt(
      JSON.stringify(receipt, null, 2)
    );

    expect(result).toMatchObject({
      issueCount: 0,
      issues: [],
      status: "accepted"
    });
    expect(result.receipt).toEqual(receipt);
  });

  it("rejects invalid copied receipt JSON before callers archive it", () => {
    expect(parseSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt(
      "{"
    )).toEqual({
      issueCount: 1,
      issues: ["audit envelope closed-loop decision receipt is not valid JSON"],
      status: "rejected"
    });
  });

  it("keeps source repair state visible in archived receipts", () => {
    const receipt = buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt(
      runJson([JSON.stringify(reviewReport()), "{"])
    );

    expect(receipt).toMatchObject({
      action: "fix_audit_closed_loop_source",
      allowMerge: false,
      canProceed: false,
      historyStatus: "accepted",
      rejectedCount: 1,
      sourceStatus: "rejected",
      worstSeverity: "critical"
    });
  });

  it("rejects malformed receipt objects", () => {
    const receipt = buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt(
      run([reviewReport()])
    );

    const result = validateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt({
      ...receipt,
      allowMerge: "yes",
      entryCount: -1,
      sourceStatus: "ready"
    });

    expect(result).toEqual({
      issueCount: 3,
      issues: [
        "allowMerge must be a boolean",
        "sourceStatus is invalid",
        "entryCount must be a non-negative integer"
      ],
      status: "rejected"
    });
  });

  it("diffs identical receipts without changes", () => {
    const receipt = buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt(
      run([reviewReport()])
    );

    expect(diffSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipts(
      receipt,
      receipt
    )).toEqual({
      counterChanges: [],
      hasChanges: false,
      messageChanges: [],
      severity: "none",
      stateChanges: [],
      summaries: [],
      totalChangeCount: 0
    });
  });

  it("diffs warning receipts for replay comparison", () => {
    const before = buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt(
      run([reviewReport()])
    );
    const after = buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt(
      run([
        reviewReport({
          changeCount: 2,
          diffSeverity: "warning",
          policyStatus: "warn",
          reasons: ["simulation closed-loop proof gate changed"]
        })
      ])
    );

    const diff = diffSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipts(
      before,
      after
    );

    expect(diff).toMatchObject({
      hasChanges: true,
      severity: "warning",
      totalChangeCount: 7
    });
    expect(diff.stateChanges).toEqual([
      { after: "review_audit_closed_loop_warnings", before: "accept_audit_closed_loop", key: "action" },
      { after: "warn", before: "pass", key: "policyStatus" },
      { after: "warning", before: "none", key: "worstSeverity" }
    ]);
    expect(diff.counterChanges).toEqual([
      { after: 1, before: 0, key: "warnCount" }
    ]);
    expect(diff.messageChanges).toEqual([
      { kind: "added", message: "1 warning simulation proof review history policies" },
      { kind: "removed", message: "simulation closed-loop proof review history policy audit envelope history clean" },
      { kind: "added", message: "worst simulation proof review history severity is warning" }
    ]);
  });

  it("raises critical severity when source repair receipts appear", () => {
    const before = buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt(
      run([reviewReport()])
    );
    const after = buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipt(
      runJson([JSON.stringify(reviewReport()), "{"])
    );

    const diff = diffSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionReceipts(
      before,
      after
    );

    expect(diff).toMatchObject({
      hasChanges: true,
      severity: "critical"
    });
    expect(diff.summaries).toContain("sourceStatus changed: accepted -> rejected");
    expect(diff.summaries).toContain("allowMerge changed: true -> false");
    expect(diff.summaries).toContain("rejectedCount changed: 0 -> 1");
  });
});

function run(reports: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReport[]) {
  return runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecision(
    reports,
    {
      generatedAt: "2026-06-26T00:00:20.000Z"
    }
  );
}

function runJson(reportJsons: string[]) {
  return runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionJson(
    reportJsons,
    {
      generatedAt: "2026-06-26T00:00:20.000Z"
    }
  );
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
