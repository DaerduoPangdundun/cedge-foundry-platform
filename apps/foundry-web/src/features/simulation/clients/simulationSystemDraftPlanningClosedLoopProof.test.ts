import { describe, expect, it } from "vitest";
import { buildSimulationSystemDraftPlanningPanelData } from "./simulationSystemDraftPlanningPanelClient";
import {
  runSimulationSystemDraftPlanningClosedLoopProofJson
} from "./simulationSystemDraftPlanningClosedLoopProof";
import type {
  SimulationSystemDraftPlanningClosedLoopReceipt
} from "./simulationSystemDraftPlanningClosedLoopReceipt";
import { readySimulationCapabilities } from "./simulationSystemDraftTestCapabilities";

describe("simulationSystemDraftPlanningClosedLoopProof", () => {
  it("assembles a report and returns a gate report proof for closed-loop drift", () => {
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

    const proof = runSimulationSystemDraftPlanningClosedLoopProofJson({
      baselineClosedLoopJson: JSON.stringify(baseline),
      currentClosedLoopJson: JSON.stringify(current),
      data: panelData()
    }, {
      generatedAt: "2026-06-26T00:00:00.000Z"
    });

    expect(proof).toMatchObject({
      assembly: {
        status: "accepted"
      },
      gateReportRun: {
        gateReport: {
          auditStatus: "accepted",
          gate: {
            status: "review"
          },
          generatedAt: "2026-06-26T00:00:00.000Z",
          kind: "simulation_system_draft_closed_loop_gate_report",
          version: 1
        }
      },
      issueCount: 0,
      issues: [],
      status: "accepted"
    });
    expect(proof.report?.closedLoop).toEqual(current);
  });

  it("rejects before gate reporting when copied receipt JSON is invalid", () => {
    const proof = runSimulationSystemDraftPlanningClosedLoopProofJson({
      currentClosedLoopJson: "{",
      data: panelData()
    }, {
      generatedAt: "2026-06-26T00:00:00.000Z"
    });

    expect(proof).toEqual({
      assembly: {
        audit: {
          issueCount: 1,
          issues: ["current: closedLoop receipt is not valid JSON"],
          status: "rejected"
        },
        issueCount: 1,
        issues: ["current: closedLoop receipt is not valid JSON"],
        status: "rejected"
      },
      issueCount: 1,
      issues: ["current: closedLoop receipt is not valid JSON"],
      status: "rejected"
    });
  });
});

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
