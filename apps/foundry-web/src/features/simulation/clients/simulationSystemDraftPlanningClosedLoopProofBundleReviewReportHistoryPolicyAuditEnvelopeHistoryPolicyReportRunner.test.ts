import { describe, expect, it } from "vitest";
import {
  buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope";
import {
  runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReport,
  runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReportJson
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReportRunner";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport";

describe("simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReportRunner", () => {
  it("runs audit envelopes into a history policy report", () => {
    const auditEnvelope = envelope(report({
      entryCount: 2,
      passCount: 1,
      policyStatus: "warn",
      reasons: ["1 warning simulation proof review policies"],
      warnCount: 1,
      worstSeverity: "warning"
    }));

    const run = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReport([
      auditEnvelope
    ], {
      generatedAt: "2026-06-26T00:00:14.000Z"
    });

    expect(run).toMatchObject({
      historyPolicyReport: {
        allowMerge: true,
        entryCount: 1,
        generatedAt: "2026-06-26T00:00:14.000Z",
        historyStatus: "accepted",
        policyStatus: "warn",
        warnCount: 1,
        worstSeverity: "warning"
      },
      historyPolicyRun: {
        policy: {
          status: "warn"
        },
        status: "accepted"
      }
    });
  });

  it("runs archived audit envelope JSON into a clean policy report", () => {
    const auditEnvelope = envelope(report());

    const run = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReportJson([
      JSON.stringify(auditEnvelope)
    ], {
      generatedAt: "2026-06-26T00:00:14.000Z"
    });

    expect(run.historyPolicyReport).toMatchObject({
      allowMerge: true,
      entryCount: 1,
      historyStatus: "accepted",
      passCount: 1,
      policyStatus: "pass",
      worstSeverity: "none"
    });
  });

  it("builds a rejected policy report for invalid archived audit envelope JSON", () => {
    const run = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyReportJson([
      JSON.stringify(envelope(report())),
      "{"
    ], {
      generatedAt: "2026-06-26T00:00:14.000Z"
    });

    expect(run).toEqual({
      historyPolicyReport: {
        allowMerge: false,
        entryCount: 0,
        failCount: 0,
        generatedAt: "2026-06-26T00:00:14.000Z",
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
      },
      historyPolicyRun: {
        historyResult: {
          issueCount: 1,
          issues: ["envelopes[1]: closed-loop proof bundle review history policy audit envelope is not valid JSON"],
          status: "rejected"
        },
        issueCount: 1,
        issues: ["envelopes[1]: closed-loop proof bundle review history policy audit envelope is not valid JSON"],
        status: "rejected"
      }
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
