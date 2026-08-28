import { describe, expect, it } from "vitest";
import {
  runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecision,
  runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionJson
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionRunner";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReport";

describe("simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionRunner", () => {
  it("runs clean reports into an accepted audit closed-loop decision", () => {
    const run = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecision([
      reviewReport()
    ], {
      generatedAt: "2026-06-26T00:00:19.000Z"
    });

    expect(run).toMatchObject({
      closedLoopRun: {
        auditEnvelopeRun: {
          auditEnvelope: {
            status: "accepted"
          }
        },
        auditHistoryRun: {
          viewModel: {
            primaryAction: "accept_audit_envelope_history"
          }
        }
      },
      decision: {
        action: "accept_audit_closed_loop",
        allowMerge: true,
        canProceed: true
      }
    });
  });

  it("runs warning reports into a review decision", () => {
    const run = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecision([
      reviewReport({
        changeCount: 2,
        diffSeverity: "warning",
        policyStatus: "warn",
        reasons: ["simulation closed-loop proof gate changed"]
      })
    ], {
      generatedAt: "2026-06-26T00:00:19.000Z"
    });

    expect(run.decision).toEqual({
      action: "review_audit_closed_loop_warnings",
      allowMerge: true,
      blockers: [],
      canProceed: true,
      messages: [
        "1 warning simulation proof review history policies",
        "worst simulation proof review history severity is warning"
      ],
      warnings: [
        "1 warning simulation proof review history policies",
        "worst simulation proof review history severity is warning"
      ]
    });
  });

  it("runs invalid archived JSON into a source-fix decision", () => {
    const run = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecisionJson([
      JSON.stringify(reviewReport()),
      "{"
    ], {
      generatedAt: "2026-06-26T00:00:19.000Z"
    });

    expect(run.closedLoopRun.auditEnvelopeRun.auditEnvelope).toMatchObject({
      primaryAction: "inspect_history_issues",
      status: "rejected"
    });
    expect(run.decision).toMatchObject({
      action: "fix_audit_closed_loop_source",
      allowMerge: false,
      canProceed: false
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
