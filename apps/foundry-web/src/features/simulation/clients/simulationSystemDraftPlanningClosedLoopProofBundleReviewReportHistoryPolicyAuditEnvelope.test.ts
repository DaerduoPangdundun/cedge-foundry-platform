import { describe, expect, it } from "vitest";
import {
  buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope,
  parseSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope,
  validateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport";

describe("simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope", () => {
  it("builds a serializable audit envelope from a history policy report", () => {
    const historyPolicyReport = report();
    const envelope = buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope(
      historyPolicyReport
    );

    expect(envelope).toEqual({
      allowMerge: true,
      generatedAt: "2026-06-26T00:00:08.000Z",
      historyPolicyReport,
      kind: "simulation_system_draft_closed_loop_proof_bundle_review_history_policy_audit_envelope",
      primaryAction: "accept_history_policy",
      status: "accepted",
      version: 1,
      viewModel: {
        allowMerge: true,
        entryCount: 1,
        failCount: 0,
        historyStatus: "accepted",
        issueCount: 0,
        messages: ["simulation closed-loop proof review history clean"],
        passCount: 1,
        policyStatus: "pass",
        primaryAction: "accept_history_policy",
        rejectedCount: 0,
        warnCount: 0,
        worstSeverity: "none"
      }
    });
    expect(parseSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope(
      JSON.stringify(envelope)
    )).toEqual({
      envelope,
      issueCount: 0,
      issues: [],
      status: "accepted"
    });
  });

  it("keeps rejected audit envelopes inspectable", () => {
    const envelope = buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope(report({
      allowMerge: false,
      historyStatus: "rejected",
      issueCount: 1,
      issues: ["reports[1]: closed-loop proof bundle review report is not valid JSON"],
      passCount: 0,
      policyStatus: undefined,
      reasons: ["reports[1]: closed-loop proof bundle review report is not valid JSON"],
      worstSeverity: undefined
    }));

    expect(envelope).toMatchObject({
      allowMerge: false,
      primaryAction: "inspect_history_issues",
      status: "rejected",
      viewModel: {
        messages: ["reports[1]: closed-loop proof bundle review report is not valid JSON"],
        primaryAction: "inspect_history_issues",
        worstSeverity: "critical"
      }
    });
  });

  it("rejects envelopes whose index fields drift from the report", () => {
    const envelope = buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope(
      report()
    );

    expect(validateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope({
      ...envelope,
      allowMerge: false,
      primaryAction: "inspect_history_issues",
      status: "rejected"
    })).toEqual({
      issueCount: 3,
      issues: [
        "allowMerge must match historyPolicyReport",
        "status must match historyPolicyReport historyStatus",
        "primaryAction must match derived viewModel primaryAction"
      ],
      status: "rejected"
    });
  });

  it("rejects invalid nested history policy reports", () => {
    const envelope = buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope(
      report()
    );

    expect(validateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope({
      ...envelope,
      historyPolicyReport: {
        ...envelope.historyPolicyReport,
        issueCount: 1
      }
    })).toEqual({
      issueCount: 1,
      issues: ["historyPolicyReport: issueCount must match issues length"],
      status: "rejected"
    });
  });
});

function report(
  overrides: Partial<SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport> = {}
): SimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyReport {
  return {
    allowMerge: true,
    entryCount: 1,
    failCount: 0,
    generatedAt: "2026-06-26T00:00:08.000Z",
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
