import { describe, expect, it } from "vitest";
import {
  runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope,
  runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeJson
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeRunner";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReport";

describe("simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeRunner", () => {
  it("runs archived review reports into an audit envelope with retained proof trail", () => {
    const run = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelope([
      reviewReport({
        changeCount: 2,
        diffSeverity: "warning",
        policyStatus: "warn",
        reasons: ["simulation closed-loop proof gate changed"]
      })
    ], {
      generatedAt: "2026-06-26T00:00:09.000Z"
    });

    expect(run).toMatchObject({
      auditEnvelope: {
        allowMerge: true,
        generatedAt: "2026-06-26T00:00:09.000Z",
        primaryAction: "review_history_warnings",
        status: "accepted"
      },
      historyPolicyReport: {
        historyStatus: "accepted",
        policyStatus: "warn",
        warnCount: 1,
        worstSeverity: "warning"
      },
      historyPolicyRun: {
        status: "accepted"
      },
      viewModel: {
        primaryAction: "review_history_warnings",
        worstSeverity: "warning"
      }
    });
  });

  it("runs archived review report JSON into a clean audit envelope", () => {
    const run = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeJson([
      JSON.stringify(reviewReport())
    ], {
      generatedAt: "2026-06-26T00:00:09.000Z"
    });

    expect(run.auditEnvelope).toEqual({
      allowMerge: true,
      generatedAt: "2026-06-26T00:00:09.000Z",
      historyPolicyReport: run.historyPolicyReport,
      kind: "simulation_system_draft_closed_loop_proof_bundle_review_history_policy_audit_envelope",
      primaryAction: "accept_history_policy",
      status: "accepted",
      version: 1,
      viewModel: run.viewModel
    });
  });

  it("keeps invalid archived JSON visible in the audit envelope", () => {
    const run = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeJson([
      JSON.stringify(reviewReport()),
      "{"
    ], {
      generatedAt: "2026-06-26T00:00:09.000Z"
    });

    expect(run.auditEnvelope).toMatchObject({
      allowMerge: false,
      primaryAction: "inspect_history_issues",
      status: "rejected",
      viewModel: {
        issueCount: 1,
        messages: ["reports[1]: closed-loop proof bundle review report is not valid JSON"],
        primaryAction: "inspect_history_issues"
      }
    });
  });
});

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
