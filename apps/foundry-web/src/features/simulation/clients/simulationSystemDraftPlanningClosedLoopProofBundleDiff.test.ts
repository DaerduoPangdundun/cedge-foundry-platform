import { describe, expect, it } from "vitest";
import {
  diffSimulationSystemDraftPlanningClosedLoopProofBundles
} from "./simulationSystemDraftPlanningClosedLoopProofBundleDiff";
import type {
  SimulationSystemDraftPlanningClosedLoopProofBundle
} from "./simulationSystemDraftPlanningClosedLoopProofBundle";

describe("simulationSystemDraftPlanningClosedLoopProofBundleDiff", () => {
  it("returns an empty diff for unchanged proof bundle summaries", () => {
    const bundle = proofBundle();

    expect(diffSimulationSystemDraftPlanningClosedLoopProofBundles(bundle, bundle)).toEqual({
      changes: [],
      hasChanges: false,
      severity: "none",
      summaries: [],
      summary: {
        criticalChangeCount: 0,
        gateChanged: false,
        mergeDecisionChanged: false,
        statusChanged: false,
        totalChangeCount: 0
      }
    });
  });

  it("detects review-to-allow gate summary changes", () => {
    const before = proofBundle();
    const after = proofBundle({
      summary: {
        ...before.summary,
        gateStatus: "allow",
        primaryAction: "accept_receipt",
        totalChangeCount: 0
      }
    });

    expect(diffSimulationSystemDraftPlanningClosedLoopProofBundles(before, after)).toMatchObject({
      hasChanges: true,
      severity: "warning",
      summaries: [
        "summary.gateStatus changed: review -> allow",
        "summary.primaryAction changed: review_receipt_changes -> accept_receipt",
        "summary.totalChangeCount changed: 2 -> 0"
      ],
      summary: {
        criticalChangeCount: 1,
        gateChanged: true,
        mergeDecisionChanged: false,
        statusChanged: false,
        totalChangeCount: 3
      }
    });
  });

  it("marks rejected or blocked bundle changes as critical", () => {
    const before = proofBundle();
    const after = proofBundle({
      issueCount: 1,
      issues: ["current: closedLoop receipt is not valid JSON"],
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
      }
    });

    expect(diffSimulationSystemDraftPlanningClosedLoopProofBundles(before, after)).toMatchObject({
      hasChanges: true,
      severity: "critical",
      summary: {
        criticalChangeCount: 3,
        gateChanged: true,
        mergeDecisionChanged: true,
        statusChanged: true
      }
    });
  });

  it("detects proof summary ledger evidence drift", () => {
    const before = proofBundle({
      summary: {
        ...proofBundle().summary,
        committedTickCount: 1,
        lastCommittedTick: 1,
        ledgerAuthority: "backend_ledger",
        tickAuthority: "backend_ledger",
        workerCallbackCommitCount: 0,
        workerWriteStepCount: 0
      }
    });
    const after = proofBundle({
      summary: {
        ...before.summary,
        committedTickCount: 2,
        lastCommittedTick: 2,
        messages: ["2 simulation closed-loop summary changes"],
        summaryChangeCount: 2,
        workerCallbackCommitCount: 1,
        workerWriteStepCount: 3
      }
    });

    expect(diffSimulationSystemDraftPlanningClosedLoopProofBundles(before, after)).toMatchObject({
      hasChanges: true,
      severity: "info",
      summaries: [
        "summary.committedTickCount changed: 1 -> 2",
        "summary.lastCommittedTick changed: 1 -> 2",
        "summary.workerCallbackCommitCount changed: 0 -> 1",
        "summary.workerWriteStepCount changed: 0 -> 3",
        "summary.summaryChangeCount changed: 0 -> 2"
      ],
      summary: {
        criticalChangeCount: 0,
        gateChanged: false,
        mergeDecisionChanged: false,
        statusChanged: false,
        totalChangeCount: 5
      }
    });
  });

  it("warns when proof summary ledger authority changes", () => {
    const before = proofBundle({
      summary: {
        ...proofBundle().summary,
        ledgerAuthority: "backend_ledger"
      }
    });
    const after = proofBundle({
      summary: {
        ...before.summary,
        ledgerAuthority: undefined
      }
    });

    expect(diffSimulationSystemDraftPlanningClosedLoopProofBundles(before, after)).toMatchObject({
      hasChanges: true,
      severity: "warning",
      summaries: [
        "summary.ledgerAuthority changed: backend_ledger -> undefined"
      ]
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
