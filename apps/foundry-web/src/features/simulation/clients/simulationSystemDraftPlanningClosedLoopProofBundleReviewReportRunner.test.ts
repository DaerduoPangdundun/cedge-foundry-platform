import { describe, expect, it } from "vitest";
import {
  runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReport,
  runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportJson
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportRunner";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundle
} from "./simulationSystemDraftPlanningClosedLoopProofBundle";

describe("simulationSystemDraftPlanningClosedLoopProofBundleReviewReportRunner", () => {
  it("runs proof bundle review and builds a review report in one step", () => {
    const before = proofBundle();
    const after = proofBundle({
      summary: {
        ...before.summary,
        gateStatus: "allow",
        primaryAction: "accept_receipt",
        totalChangeCount: 0
      }
    });

    const run = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReport({ after, before }, {
      generatedAt: "2026-06-26T00:00:03.000Z"
    });

    expect(run).toMatchObject({
      review: {
        policy: {
          status: "warn"
        },
        status: "accepted"
      },
      reviewReport: {
        allowMerge: true,
        changeCount: 3,
        diffSeverity: "warning",
        generatedAt: "2026-06-26T00:00:03.000Z",
        policyStatus: "warn",
        reviewStatus: "accepted"
      }
    });
  });

  it("runs copied proof bundle JSON review and report build", () => {
    const bundle = rejectedProofBundle();

    const run = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportJson({
      afterJson: JSON.stringify(bundle),
      beforeJson: JSON.stringify(bundle)
    }, {
      generatedAt: "2026-06-26T00:00:03.000Z"
    });

    expect(run.reviewReport).toMatchObject({
      allowMerge: true,
      changeCount: 0,
      diffSeverity: "none",
      generatedAt: "2026-06-26T00:00:03.000Z",
      policyStatus: "pass",
      reviewStatus: "accepted"
    });
  });

  it("builds a rejected review report for invalid copied bundle JSON", () => {
    const run = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportJson({
      afterJson: JSON.stringify(rejectedProofBundle()),
      beforeJson: "{"
    }, {
      generatedAt: "2026-06-26T00:00:03.000Z"
    });

    expect(run).toEqual({
      review: {
        issueCount: 1,
        issues: ["before: closed-loop proof bundle is not valid JSON"],
        status: "rejected"
      },
      reviewReport: {
        allowMerge: false,
        changeCount: 0,
        diffSeverity: undefined,
        generatedAt: "2026-06-26T00:00:03.000Z",
        issueCount: 1,
        issues: ["before: closed-loop proof bundle is not valid JSON"],
        kind: "simulation_system_draft_closed_loop_proof_bundle_review_report",
        policyStatus: undefined,
        reasons: ["before: closed-loop proof bundle is not valid JSON"],
        reviewStatus: "rejected",
        version: 1
      }
    });
  });
});

function proofBundle(
  overrides: Partial<SimulationSystemDraftPlanningClosedLoopProofBundle> = {}
): SimulationSystemDraftPlanningClosedLoopProofBundle {
  return {
    generatedAt: "2026-06-26T00:00:01.000Z",
    issueCount: 0,
    issues: [],
    kind: "simulation_system_draft_closed_loop_proof_bundle",
    status: "accepted",
    summary: {
      allowMerge: true,
      auditStatus: "accepted",
      generatedAt: "2026-06-26T00:00:00.000Z",
      gateStatus: "review",
      hasGateReport: true,
      hasReport: true,
      issueCount: 0,
      messages: ["2 simulation closed-loop counter changes"],
      primaryAction: "review_receipt_changes",
      summaryChangeCount: 0,
      totalChangeCount: 2
    },
    version: 1,
    ...overrides
  };
}

function rejectedProofBundle(): SimulationSystemDraftPlanningClosedLoopProofBundle {
  return {
    generatedAt: "2026-06-26T00:00:01.000Z",
    issueCount: 1,
    issues: ["current: closedLoop receipt is not valid JSON"],
    kind: "simulation_system_draft_closed_loop_proof_bundle",
    status: "rejected",
    summary: {
      allowMerge: false,
      gateStatus: "block",
      hasGateReport: false,
      hasReport: false,
      issueCount: 1,
      messages: ["current: closedLoop receipt is not valid JSON"],
      primaryAction: "inspect_issues",
      summaryChangeCount: 0,
      totalChangeCount: 0
    },
    version: 1
  };
}
