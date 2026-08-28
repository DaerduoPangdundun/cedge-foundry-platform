import { describe, expect, it } from "vitest";
import {
  buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope";
import {
  runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicy,
  runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyJson
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyRunner";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport";

describe("simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyRunner", () => {
  it("runs clean archived audit envelope JSON history through policy", () => {
    const auditEnvelope = envelope(report());

    expect(runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyJson([
      JSON.stringify(auditEnvelope)
    ])).toMatchObject({
      historyResult: {
        history: {
          entryCount: 1,
          passCount: 1,
          worstSeverity: "none"
        },
        status: "accepted"
      },
      issueCount: 0,
      issues: [],
      policy: {
        allowMerge: true,
        reasons: ["simulation closed-loop proof review history policy audit envelope history clean"],
        status: "pass"
      },
      status: "accepted"
    });
  });

  it("runs warning archived audit envelope history through policy", () => {
    const auditEnvelope = envelope(report({
      entryCount: 2,
      passCount: 1,
      policyStatus: "warn",
      reasons: ["1 warning simulation proof review policies"],
      warnCount: 1,
      worstSeverity: "warning"
    }));

    expect(runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicy([
      auditEnvelope
    ])).toMatchObject({
      historyResult: {
        history: {
          warnCount: 1,
          worstSeverity: "warning"
        },
        status: "accepted"
      },
      policy: {
        allowMerge: true,
        status: "warn"
      },
      status: "accepted"
    });
  });

  it("rejects policy runs when archived audit envelope JSON is invalid", () => {
    expect(runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeHistoryPolicyJson([
      JSON.stringify(envelope(report())),
      "{"
    ])).toEqual({
      historyResult: {
        issueCount: 1,
        issues: ["envelopes[1]: closed-loop proof bundle review history policy audit envelope is not valid JSON"],
        status: "rejected"
      },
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
