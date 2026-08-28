import { describe, expect, it } from "vitest";
import {
  buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReport,
  parseSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReport,
  validateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReport";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyRun
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyRunner";

describe("simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReport", () => {
  it("builds a serializable accepted audit envelope history policy report", () => {
    const report = buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReport(
      acceptedRun(),
      "2026-06-26T00:00:13.000Z"
    );

    expect(report).toEqual({
      allowMerge: true,
      entryCount: 2,
      failCount: 0,
      generatedAt: "2026-06-26T00:00:13.000Z",
      historyStatus: "accepted",
      issueCount: 0,
      issues: [],
      kind: "simulation_system_draft_closed_loop_proof_bundle_review_history_policy_audit_envelope_history_policy_report",
      passCount: 1,
      policyStatus: "warn",
      reasons: ["1 warning simulation proof review history policies"],
      rejectedCount: 0,
      version: 1,
      warnCount: 1,
      worstSeverity: "warning"
    });
    expect(parseSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReport(
      JSON.stringify(report)
    )).toEqual({
      issueCount: 0,
      issues: [],
      report,
      status: "accepted"
    });
  });

  it("builds a rejected audit envelope history policy report from invalid history", () => {
    expect(buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReport({
      historyResult: {
        issueCount: 1,
        issues: ["envelopes[1]: closed-loop proof bundle review history policy audit envelope is not valid JSON"],
        status: "rejected"
      },
      issueCount: 1,
      issues: ["envelopes[1]: closed-loop proof bundle review history policy audit envelope is not valid JSON"],
      status: "rejected"
    }, "2026-06-26T00:00:13.000Z")).toEqual({
      allowMerge: false,
      entryCount: 0,
      failCount: 0,
      generatedAt: "2026-06-26T00:00:13.000Z",
      historyStatus: "rejected",
      issueCount: 1,
      issues: ["envelopes[1]: closed-loop proof bundle review history policy audit envelope is not valid JSON"],
      kind: "simulation_system_draft_closed_loop_proof_bundle_review_history_policy_audit_envelope_history_policy_report",
      passCount: 0,
      policyStatus: undefined,
      reasons: ["envelopes[1]: closed-loop proof bundle review history policy audit envelope is not valid JSON"],
      rejectedCount: 0,
      version: 1,
      warnCount: 0,
      worstSeverity: undefined
    });
  });

  it("rejects inconsistent accepted reports", () => {
    const report = buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReport(
      acceptedRun(),
      "2026-06-26T00:00:13.000Z"
    );

    expect(validateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReport({
      ...report,
      policyStatus: undefined,
      worstSeverity: undefined
    })).toEqual({
      issueCount: 2,
      issues: [
        "accepted audit envelope history policy reports require policyStatus",
        "accepted audit envelope history policy reports require worstSeverity"
      ],
      status: "rejected"
    });
  });
});

function acceptedRun(): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyRun {
  return {
    historyResult: {
      history: {
        allowMerge: true,
        entryCount: 2,
        failCount: 0,
        messages: ["1 warning simulation proof review policies"],
        passCount: 1,
        primaryAction: "review_history_warnings",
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
      reasons: ["1 warning simulation proof review history policies"],
      status: "warn"
    },
    status: "accepted"
  };
}
