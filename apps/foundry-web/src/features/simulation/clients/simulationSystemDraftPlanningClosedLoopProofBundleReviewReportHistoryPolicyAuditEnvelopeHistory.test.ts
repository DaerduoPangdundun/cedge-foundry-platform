import { describe, expect, it } from "vitest";
import {
  buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope";
import {
  summarizeSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistory,
  summarizeSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryJson
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistory";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport";

describe("simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistory", () => {
  it("summarizes audit envelopes into latest and worst status", () => {
    const pass = envelope(report());
    const warn = envelope(report({
      generatedAt: "2026-06-26T00:00:11.000Z",
      entryCount: 2,
      passCount: 1,
      policyStatus: "warn",
      reasons: ["1 warning simulation proof review policies"],
      warnCount: 1,
      worstSeverity: "warning"
    }));

    expect(summarizeSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistory([
      pass,
      warn
    ])).toEqual({
      history: {
        allowMerge: true,
        entryCount: 2,
        failCount: 0,
        latest: {
          generatedAt: "2026-06-26T00:00:11.000Z",
          viewModel: warn.viewModel
        },
        messages: [
          "simulation closed-loop proof review history clean",
          "1 warning simulation proof review policies"
        ],
        passCount: 1,
        primaryAction: "review_history_warnings",
        rejectedCount: 0,
        warnCount: 1,
        worstSeverity: "warning"
      },
      issueCount: 0,
      issues: [],
      status: "accepted"
    });
  });

  it("summarizes copied archived audit envelope JSON", () => {
    expect(summarizeSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryJson([
      JSON.stringify(envelope(report()))
    ])).toMatchObject({
      history: {
        entryCount: 1,
        passCount: 1,
        primaryAction: "accept_history_policy",
        worstSeverity: "none"
      },
      status: "accepted"
    });
  });

  it("rejects history when any archived audit envelope is invalid", () => {
    expect(summarizeSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryJson([
      JSON.stringify(envelope(report())),
      "{"
    ])).toEqual({
      issueCount: 1,
      issues: ["envelopes[1]: closed-loop proof bundle review history policy audit envelope is not valid JSON"],
      status: "rejected"
    });
  });
});

function envelope(reportValue: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport) {
  return buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope(reportValue);
}

function report(
  overrides: Partial<SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport> = {}
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport {
  return {
    allowMerge: true,
    entryCount: 1,
    failCount: 0,
    generatedAt: "2026-06-26T00:00:10.000Z",
    historyStatus: "accepted",
    issueCount: 0,
    issues: [],
    kind: "simulation_system_draft_closed_loop_proof_bundle_review_history_policy_report",
    passCount: 1,
    policyStatus: "pass",
    reasons: ["simulation closed-loop proof review history clean"],
    rejectedCount: 0,
    version: 1,
    warnCount: 0,
    worstSeverity: "none",
    ...overrides
  };
}
