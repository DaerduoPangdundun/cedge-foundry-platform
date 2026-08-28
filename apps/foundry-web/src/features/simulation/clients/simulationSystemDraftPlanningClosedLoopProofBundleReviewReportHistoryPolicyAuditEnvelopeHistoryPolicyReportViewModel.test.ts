import { describe, expect, it } from "vitest";
import {
  viewModelForSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReportViewModel";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReport";

describe("simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReportViewModel", () => {
  it("maps passing audit envelope history policy reports to accept actions", () => {
    expect(viewModelForSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReport(
      report()
    )).toEqual({
      allowMerge: true,
      entryCount: 2,
      failCount: 0,
      historyStatus: "accepted",
      issueCount: 0,
      messages: ["simulation closed-loop proof bundle review history policy audit envelope history policy is accepted"],
      passCount: 2,
      policyStatus: "pass",
      primaryAction: "accept_audit_envelope_history",
      rejectedCount: 0,
      warnCount: 0,
      worstSeverity: "none"
    });
  });

  it("maps warning audit envelope history policy reports to review actions", () => {
    expect(viewModelForSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReport(report({
      policyStatus: "warn",
      reasons: ["1 warning simulation proof review history policies"],
      warnCount: 1,
      worstSeverity: "warning"
    }))).toMatchObject({
      messages: ["1 warning simulation proof review history policies"],
      primaryAction: "review_audit_envelope_history_warnings",
      worstSeverity: "warning"
    });
  });

  it("maps rejected audit envelope history policy reports to issue inspection", () => {
    expect(viewModelForSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReport(report({
      allowMerge: false,
      historyStatus: "rejected",
      issueCount: 1,
      issues: ["envelopes[1]: closed-loop proof bundle review history policy audit envelope is not valid JSON"],
      passCount: 0,
      policyStatus: undefined,
      reasons: ["envelopes[1]: closed-loop proof bundle review history policy audit envelope is not valid JSON"],
      worstSeverity: undefined
    }))).toEqual({
      allowMerge: false,
      entryCount: 2,
      failCount: 0,
      historyStatus: "rejected",
      issueCount: 1,
      messages: ["envelopes[1]: closed-loop proof bundle review history policy audit envelope is not valid JSON"],
      passCount: 0,
      policyStatus: undefined,
      primaryAction: "inspect_audit_envelope_history_issues",
      rejectedCount: 0,
      warnCount: 0,
      worstSeverity: "critical"
    });
  });
});

function report(
  overrides: Partial<SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReport> = {}
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReport {
  return {
    allowMerge: true,
    entryCount: 2,
    failCount: 0,
    generatedAt: "2026-06-26T00:00:15.000Z",
    historyStatus: "accepted",
    issueCount: 0,
    issues: [],
    kind: "simulation_system_draft_closed_loop_proof_bundle_review_history_policy_audit_envelope_history_policy_report",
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
