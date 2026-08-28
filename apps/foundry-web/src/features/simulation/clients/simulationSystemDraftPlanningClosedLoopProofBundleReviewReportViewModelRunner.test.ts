import { describe, expect, it } from "vitest";
import {
  runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportViewModel,
  runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportViewModelJson
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReviewReportViewModelRunner";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundle
} from "./simulationSystemDraftPlanningClosedLoopProofBundle";

describe("simulationSystemDraftPlanningClosedLoopProofBundleReviewReportViewModelRunner", () => {
  it("runs review, report, and view-model mapping in one step", () => {
    const before = proofBundle();
    const after = proofBundle({
      summary: {
        ...before.summary,
        gateStatus: "allow",
        primaryAction: "accept_receipt",
        totalChangeCount: 0
      }
    });

    const run = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportViewModel({ after, before }, {
      generatedAt: "2026-06-26T00:00:04.000Z"
    });

    expect(run).toMatchObject({
      reviewReport: {
        policyStatus: "warn",
        reviewStatus: "accepted"
      },
      viewModel: {
        allowMerge: true,
        primaryAction: "review_bundle_changes",
        severity: "warning"
      }
    });
  });

  it("runs copied proof bundle JSON into an accepted view model", () => {
    const bundle = rejectedProofBundle();

    const run = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportViewModelJson({
      afterJson: JSON.stringify(bundle),
      beforeJson: JSON.stringify(bundle)
    }, {
      generatedAt: "2026-06-26T00:00:04.000Z"
    });

    expect(run.viewModel).toMatchObject({
      allowMerge: true,
      primaryAction: "accept_review",
      reviewStatus: "accepted",
      severity: "none"
    });
  });

  it("runs invalid copied proof bundle JSON into an inspect-issues view model", () => {
    const run = runSimulationSystemDraftPlanningClosedLoopProofBundleReviewReportViewModelJson({
      afterJson: JSON.stringify(rejectedProofBundle()),
      beforeJson: "{"
    }, {
      generatedAt: "2026-06-26T00:00:04.000Z"
    });

    expect(run.viewModel).toEqual({
      allowMerge: false,
      changeCount: 0,
      issueCount: 1,
      messages: ["before: closed-loop proof bundle is not valid JSON"],
      policyStatus: undefined,
      primaryAction: "inspect_issues",
      reviewStatus: "rejected",
      severity: "critical"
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
