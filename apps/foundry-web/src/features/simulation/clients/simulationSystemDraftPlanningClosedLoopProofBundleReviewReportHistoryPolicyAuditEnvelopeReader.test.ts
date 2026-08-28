import { describe, expect, it } from "vitest";
import {
  buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope";
import {
  readSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope,
  readSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeJson
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeReader";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport";

describe("simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeReader", () => {
  it("reads archived audit envelope JSON", () => {
    const auditEnvelope = buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope(
      report()
    );

    expect(readSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeJson(
      JSON.stringify(auditEnvelope)
    )).toEqual({
      auditEnvelope,
      envelope: auditEnvelope,
      issueCount: 0,
      issues: [],
      status: "accepted"
    });
  });

  it("rejects invalid archived audit envelope JSON", () => {
    expect(readSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeJson("{")).toEqual({
      issueCount: 1,
      issues: ["closed-loop proof bundle review history policy audit envelope is not valid JSON"],
      status: "rejected"
    });
  });

  it("rejects inconsistent audit envelope objects before returning an envelope", () => {
    const auditEnvelope = buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope(
      report()
    );

    expect(readSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope({
      ...auditEnvelope,
      primaryAction: "inspect_history_issues"
    })).toEqual({
      issueCount: 1,
      issues: ["primaryAction must match derived viewModel primaryAction"],
      status: "rejected"
    });
  });
});

function report(): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport {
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
    worstSeverity: "none"
  };
}
