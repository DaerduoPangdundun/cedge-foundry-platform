import { describe, expect, it } from "vitest";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReport";
import {
  runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoop,
  runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopJson
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopRunner";

describe("simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopRunner", () => {
  it("runs review reports through the audit envelope history view model", () => {
    const run = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoop([
      reviewReport({
        changeCount: 2,
        diffSeverity: "warning",
        policyStatus: "warn",
        reasons: ["simulation closed-loop proof gate changed"]
      })
    ], {
      generatedAt: "2026-06-26T00:00:17.000Z"
    });

    expect(run).toMatchObject({
      auditEnvelopeRun: {
        auditEnvelope: {
          primaryAction: "review_history_warnings",
          status: "accepted"
        },
        viewModel: {
          primaryAction: "review_history_warnings",
          worstSeverity: "warning"
        }
      },
      auditHistoryRun: {
        historyPolicyReport: {
          entryCount: 1,
          policyStatus: "warn",
          warnCount: 1,
          worstSeverity: "warning"
        },
        viewModel: {
          primaryAction: "review_audit_envelope_history_warnings",
          worstSeverity: "warning"
        }
      }
    });
  });

  it("runs review report JSON through a clean audit envelope history view model", () => {
    const run = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopJson([
      JSON.stringify(reviewReport())
    ], {
      generatedAt: "2026-06-26T00:00:17.000Z"
    });

    expect(run.auditHistoryRun.viewModel).toEqual({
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

  it("keeps invalid review report JSON visible through the audit history view model", () => {
    const run = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopJson([
      JSON.stringify(reviewReport()),
      "{"
    ], {
      generatedAt: "2026-06-26T00:00:17.000Z"
    });

    expect(run.auditEnvelopeRun.auditEnvelope).toMatchObject({
      allowMerge: false,
      primaryAction: "inspect_history_issues",
      status: "rejected"
    });
    expect(run.auditHistoryRun.viewModel).toMatchObject({
      allowMerge: false,
      entryCount: 1,
      messages: [
        "simulation proof review history policy audit envelope history blocks merge",
        "1 rejected simulation proof review history policies",
        "worst simulation proof review history severity is critical"
      ],
      primaryAction: "inspect_audit_envelope_history_issues",
      rejectedCount: 1,
      worstSeverity: "critical"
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
