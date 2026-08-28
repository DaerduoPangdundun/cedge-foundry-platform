import { describe, expect, it } from "vitest";
import {
  buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReport,
  parseSimulationSystemDraftPlanningClosedLoopProofBundleReviewReport,
  validateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReport
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReport";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundleReview
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReview";

describe("simulationSystemDraftPlanningClosedLoopProofBundleReviewReport", () => {
  it("builds a serializable accepted review report", () => {
    const report = buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReport(acceptedReview(), "2026-06-26T00:00:02.000Z");

    expect(report).toEqual({
      allowMerge: true,
      changeCount: 3,
      diffSeverity: "warning",
      generatedAt: "2026-06-26T00:00:02.000Z",
      issueCount: 0,
      issues: [],
      kind: "simulation_system_draft_closed_loop_proof_bundle_review_report",
      policyStatus: "warn",
      reasons: [
        "simulation closed-loop proof gate changed",
        "3 simulation closed-loop proof bundle changes"
      ],
      reviewStatus: "accepted",
      version: 1
    });
    expect(parseSimulationSystemDraftPlanningClosedLoopProofBundleReviewReport(JSON.stringify(report))).toEqual({
      issueCount: 0,
      issues: [],
      report,
      status: "accepted"
    });
  });

  it("builds a rejected review report from invalid review input", () => {
    expect(buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReport({
      issueCount: 1,
      issues: ["before: closed-loop proof bundle is not valid JSON"],
      status: "rejected"
    }, "2026-06-26T00:00:02.000Z")).toEqual({
      allowMerge: false,
      changeCount: 0,
      diffSeverity: undefined,
      generatedAt: "2026-06-26T00:00:02.000Z",
      issueCount: 1,
      issues: ["before: closed-loop proof bundle is not valid JSON"],
      kind: "simulation_system_draft_closed_loop_proof_bundle_review_report",
      policyStatus: undefined,
      reasons: ["before: closed-loop proof bundle is not valid JSON"],
      reviewStatus: "rejected",
      version: 1
    });
  });

  it("rejects inconsistent review report issue counts", () => {
    const report = buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReport(acceptedReview(), "2026-06-26T00:00:02.000Z");

    expect(validateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReport({
      ...report,
      issueCount: 1
    })).toEqual({
      issueCount: 1,
      issues: ["issueCount must match issues length"],
      status: "rejected"
    });
  });

  it("rejects accepted reports without policy or diff status", () => {
    const report = buildSimulationSystemDraftPlanningClosedLoopProofBundleReviewReport(acceptedReview(), "2026-06-26T00:00:02.000Z");

    expect(validateSimulationSystemDraftPlanningClosedLoopProofBundleReviewReport({
      ...report,
      diffSeverity: undefined,
      policyStatus: undefined
    })).toEqual({
      issueCount: 2,
      issues: [
        "accepted review reports require policyStatus",
        "accepted review reports require diffSeverity"
      ],
      status: "rejected"
    });
  });
});

function acceptedReview(): SimulationSystemDraftPlanningClosedLoopProofBundleReview {
  return {
    diff: {
      changes: [],
      hasChanges: true,
      severity: "warning",
      summaries: [],
      summary: {
        criticalChangeCount: 1,
        gateChanged: true,
        mergeDecisionChanged: false,
        statusChanged: false,
        totalChangeCount: 3
      }
    },
    issueCount: 0,
    issues: [],
    policy: {
      allowMerge: true,
      reasons: [
        "simulation closed-loop proof gate changed",
        "3 simulation closed-loop proof bundle changes"
      ],
      status: "warn"
    },
    status: "accepted"
  };
}
