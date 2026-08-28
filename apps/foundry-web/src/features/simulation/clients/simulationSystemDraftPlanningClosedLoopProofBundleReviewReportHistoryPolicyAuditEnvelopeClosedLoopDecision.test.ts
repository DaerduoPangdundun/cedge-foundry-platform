import { describe, expect, it } from "vitest";
import {
  decideSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopNextAction
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecision";
import {
  runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoop,
  runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopJson
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopRunner";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReviewReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReport";

describe("simulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopDecision", () => {
  it("accepts clean audit closed-loop runs", () => {
    const decision = decideSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopNextAction(
      run([reviewReport()])
    );

    expect(decision).toEqual({
      action: "accept_audit_closed_loop",
      allowMerge: true,
      blockers: [],
      canProceed: true,
      messages: ["simulation closed-loop proof review history policy audit envelope history clean"],
      warnings: []
    });
  });

  it("asks callers to review warnings without blocking merge", () => {
    const decision = decideSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopNextAction(
      run([
        reviewReport({
          changeCount: 2,
          diffSeverity: "warning",
          policyStatus: "warn",
          reasons: ["simulation closed-loop proof gate changed"]
        })
      ])
    );

    expect(decision).toEqual({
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

  it("asks callers to fix rejected source runs before continuing", () => {
    const decision = decideSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopNextAction(
      runJson([JSON.stringify(reviewReport()), "{"])
    );

    expect(decision).toEqual({
      action: "fix_audit_closed_loop_source",
      allowMerge: false,
      blockers: [
        "simulation proof review history policy audit envelope history blocks merge",
        "1 rejected simulation proof review history policies",
        "worst simulation proof review history severity is critical"
      ],
      canProceed: false,
      messages: [
        "simulation proof review history policy audit envelope history blocks merge",
        "1 rejected simulation proof review history policies",
        "worst simulation proof review history severity is critical"
      ],
      warnings: []
    });
  });
});

function run(reports: SimulationSystemDraftPlanningClosedLoopProofBundleReviewReport[]) {
  return runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoop(reports, {
    generatedAt: "2026-06-26T00:00:18.000Z"
  });
}

function runJson(reportJsons: string[]) {
  return runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportHistoryPolicyAuditEnvelopeClosedLoopJson(
    reportJsons,
    {
      generatedAt: "2026-06-26T00:00:18.000Z"
    }
  );
}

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
