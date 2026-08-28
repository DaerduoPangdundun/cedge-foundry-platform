import { describe, expect, it } from "vitest";
import { buildSimulationSystemDraftPlanningPanelData } from "./simulationSystemDraftPlanningPanelClient";
import {
  runSimulationSystemDraftPlanningClosedLoopProofJson
} from "./simulationSystemDraftPlanningClosedLoopProof";
import {
  buildSimulationSystemDraftPlanningClosedLoopProofBundle,
  parseSimulationSystemDraftPlanningClosedLoopProofBundle,
  validateSimulationSystemDraftPlanningClosedLoopProofBundle
} from "./simulationSystemDraftPlanningClosedLoopProofBundle";
import type {
  SimulationSystemDraftPlanningClosedLoopReceipt
} from "./simulationSystemDraftPlanningClosedLoopReceipt";
import { readySimulationCapabilities } from "./simulationSystemDraftTestCapabilities";

describe("simulationSystemDraftPlanningClosedLoopProofBundle", () => {
  it("builds a serializable proof bundle from an accepted proof run", () => {
    const bundle = buildSimulationSystemDraftPlanningClosedLoopProofBundle(acceptedProof(), "2026-06-26T00:00:01.000Z");

    expect(bundle).toMatchObject({
      generatedAt: "2026-06-26T00:00:01.000Z",
      issueCount: 0,
      issues: [],
      kind: "simulation_system_draft_closed_loop_proof_bundle",
      status: "accepted",
      summary: {
        gateStatus: "review",
        hasGateReport: true,
        hasReport: true
      },
      version: 1
    });
    expect(parseSimulationSystemDraftPlanningClosedLoopProofBundle(JSON.stringify(bundle))).toEqual({
      bundle,
      issueCount: 0,
      issues: [],
      status: "accepted"
    });
  });

  it("builds a rejected bundle for proof runs stopped before gate reporting", () => {
    const proof = runSimulationSystemDraftPlanningClosedLoopProofJson({
      currentClosedLoopJson: "{",
      data: panelData()
    }, {
      generatedAt: "2026-06-26T00:00:00.000Z"
    });

    expect(buildSimulationSystemDraftPlanningClosedLoopProofBundle(proof, "2026-06-26T00:00:01.000Z")).toEqual({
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
    });
  });

  it("rejects proof bundles whose summary presence flags are inconsistent", () => {
    const bundle = buildSimulationSystemDraftPlanningClosedLoopProofBundle(acceptedProof(), "2026-06-26T00:00:01.000Z");

    expect(validateSimulationSystemDraftPlanningClosedLoopProofBundle({
      ...bundle,
      summary: {
        ...bundle.summary,
        hasGateReport: false,
        hasReport: false
      }
    })).toEqual({
      issueCount: 2,
      issues: [
        "summary.hasReport must match report presence",
        "summary.hasGateReport must match gateReport presence"
      ],
      status: "rejected"
    });
  });

  it("rejects accepted proof bundles without archived artifacts", () => {
    const bundle = buildSimulationSystemDraftPlanningClosedLoopProofBundle(acceptedProof(), "2026-06-26T00:00:01.000Z");

    expect(validateSimulationSystemDraftPlanningClosedLoopProofBundle({
      ...bundle,
      gateReport: undefined,
      report: undefined,
      summary: {
        ...bundle.summary,
        hasGateReport: false,
        hasReport: false
      }
    })).toEqual({
      issueCount: 2,
      issues: [
        "accepted proof bundles require a report",
        "accepted proof bundles require a gateReport"
      ],
      status: "rejected"
    });
  });

  it("rejects proof bundles whose summary drift is not covered by total drift", () => {
    const bundle = buildSimulationSystemDraftPlanningClosedLoopProofBundle(acceptedProof(), "2026-06-26T00:00:01.000Z");

    expect(validateSimulationSystemDraftPlanningClosedLoopProofBundle({
      ...bundle,
      summary: {
        ...bundle.summary,
        summaryChangeCount: 3,
        totalChangeCount: 2
      }
    })).toEqual({
      issueCount: 1,
      issues: ["summary.totalChangeCount must cover summary changes"],
      status: "rejected"
    });
  });
});

function acceptedProof() {
  const baseline = receipt();
  const current = {
    ...baseline,
    runStepCount: 2,
    stepCount: 3,
    timeline: [
      ...baseline.timeline,
      {
        commandKind: "run" as const,
        decisionAction: "run" as const,
        executionKind: "run" as const,
        index: 2,
        reportStage: "result" as const,
        reportStatus: "completed" as const
      }
    ]
  };

  return runSimulationSystemDraftPlanningClosedLoopProofJson({
    baselineClosedLoopJson: JSON.stringify(baseline),
    currentClosedLoopJson: JSON.stringify(current),
    data: panelData()
  }, {
    generatedAt: "2026-06-26T00:00:00.000Z"
  });
}

function panelData() {
  return buildSimulationSystemDraftPlanningPanelData(readySimulationCapabilities(), {
    fixtureKeys: ["pipeline_table_extraction"],
    targetLevel: "basic_ready"
  });
}

function receipt(): SimulationSystemDraftPlanningClosedLoopReceipt {
  return {
    blockedStepCount: 0,
    finalDecisionAction: "inspect_result",
    finalReportStage: "result",
    finalReportStatus: "completed",
    kind: "simulation_system_draft_closed_loop_receipt",
    readinessStepCount: 1,
    requiredSurfaces: ["runtime", "store"],
    resultSummary: {
      eventCount: 1,
      metricCount: 0,
      mutatingStepCount: 3,
      objectStateCount: 0,
      planStepCount: 4,
      proposalEvidenceRefCount: 0,
      readinessBlockerCount: 0,
      readinessWarningCount: 0,
      requestIssueCount: 0,
      rollupPointCount: 0,
      scenarioId: "scenario-one",
      spatialMemberCount: 0,
      tickIndex: 1,
      workerCallbackCommitCount: 0,
      workerJobCount: 0,
      workerReplayAttemptCount: 0,
      workerResultCount: 0,
      workerWriteStepCount: 0
    },
    runStepCount: 1,
    status: "completed",
    stepCount: 2,
    stopReason: "completed",
    timeline: [
      {
        commandKind: "load_readiness",
        decisionAction: "load_readiness",
        executionKind: "readiness",
        index: 0,
        reportStage: "preview",
        reportStatus: "ready"
      },
      {
        commandKind: "run",
        decisionAction: "run",
        executionKind: "run",
        index: 1,
        reportStage: "readiness",
        reportStatus: "ready"
      }
    ],
    version: 1
  };
}
