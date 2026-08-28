import { describe, expect, it } from "vitest";
import {
  buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope";
import {
  runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReportViewModel,
  runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReportViewModelJson
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReportViewModelRunner";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport";

describe("simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReportViewModelRunner", () => {
  it("runs audit envelopes into a history policy report view model", () => {
    const auditEnvelope = envelope(report({
      entryCount: 2,
      passCount: 1,
      policyStatus: "warn",
      reasons: ["1 warning simulation proof review policies"],
      warnCount: 1,
      worstSeverity: "warning"
    }));

    const run = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReportViewModel([
      auditEnvelope
    ], {
      generatedAt: "2026-06-26T00:00:16.000Z"
    });

    expect(run).toMatchObject({
      historyPolicyReport: {
        generatedAt: "2026-06-26T00:00:16.000Z",
        historyStatus: "accepted",
        policyStatus: "warn",
        warnCount: 1,
        worstSeverity: "warning"
      },
      historyPolicyRun: {
        status: "accepted"
      },
      viewModel: {
        allowMerge: true,
        entryCount: 1,
        historyStatus: "accepted",
        messages: [
          "1 warning simulation proof review history policies",
          "worst simulation proof review history severity is warning"
        ],
        policyStatus: "warn",
        primaryAction: "review_audit_envelope_history_warnings",
        worstSeverity: "warning"
      }
    });
  });

  it("runs archived audit envelope JSON into a clean report view model", () => {
    const run = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReportViewModelJson([
      JSON.stringify(envelope(report()))
    ], {
      generatedAt: "2026-06-26T00:00:16.000Z"
    });

    expect(run.viewModel).toEqual({
      allowMerge: true,
      entryCount: 1,
      failCount: 0,
      historyStatus: "accepted",
      issueCount: 0,
      messages: ["simulation closed-loop proof review history policy audit envelope history clean"],
      passCount: 1,
      policyStatus: "pass",
      primaryAction: "accept_audit_envelope_history",
      rejectedCount: 0,
      warnCount: 0,
      worstSeverity: "none"
    });
  });

  it("keeps invalid archived audit envelope JSON visible in the report view model", () => {
    const run = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReportViewModelJson([
      JSON.stringify(envelope(report())),
      "{"
    ], {
      generatedAt: "2026-06-26T00:00:16.000Z"
    });

    expect(run.viewModel).toEqual({
      allowMerge: false,
      entryCount: 0,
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
    generatedAt: "2026-06-26T00:00:12.000Z",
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
