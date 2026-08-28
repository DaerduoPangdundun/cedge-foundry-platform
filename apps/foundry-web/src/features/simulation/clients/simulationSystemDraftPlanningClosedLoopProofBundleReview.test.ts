import { describe, expect, it } from "vitest";
import {
  reviewSimulationSystemDraftPlanningClosedLoopProofBundleJson,
  reviewSimulationSystemDraftPlanningClosedLoopProofBundles
} from "./simulationSystemDraftPlanningClosedLoopProofBundleReview";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundle
} from "./simulationSystemDraftPlanningClosedLoopProofBundle";

describe("simulationSystemDraftPlanningClosedLoopProofBundleReview", () => {
  it("reviews proof bundle drift and attaches policy", () => {
    const before = proofBundle();
    const after = proofBundle({
      summary: {
        ...before.summary,
        gateStatus: "allow",
        primaryAction: "accept_receipt",
        totalChangeCount: 0
      }
    });

    expect(reviewSimulationSystemDraftPlanningClosedLoopProofBundles({ after, before })).toMatchObject({
      diff: {
        severity: "warning",
        summary: {
          gateChanged: true,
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
    });
  });

  it("reviews copied proof bundle JSON", () => {
    const bundle = rejectedProofBundle();

    expect(reviewSimulationSystemDraftPlanningClosedLoopProofBundleJson({
      afterJson: JSON.stringify(bundle),
      beforeJson: JSON.stringify(bundle)
    })).toMatchObject({
      diff: {
        hasChanges: false,
        severity: "none"
      },
      policy: {
        allowMerge: true,
        status: "pass"
      },
      status: "accepted"
    });
  });

  it("rejects invalid copied proof bundle JSON before reviewing", () => {
    expect(reviewSimulationSystemDraftPlanningClosedLoopProofBundleJson({
      afterJson: JSON.stringify(rejectedProofBundle()),
      beforeJson: "{"
    })).toEqual({
      issueCount: 1,
      issues: ["before: closed-loop proof bundle is not valid JSON"],
      status: "rejected"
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
