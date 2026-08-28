import { describe, expect, it } from "vitest";
import { buildSimulationSystemDraftPlanningPanelData } from "./simulationSystemDraftPlanningPanelClient";
import {
  runSimulationSystemDraftPlanningClosedLoopProofJson
} from "./simulationSystemDraftPlanningClosedLoopProof";
import {
  summarizeSimulationSystemDraftPlanningClosedLoopProof
} from "./simulationSystemDraftPlanningClosedLoopProofSummary";
import type {
  SimulationSystemDraftPlanningClosedLoopReceipt
} from "./simulationSystemDraftPlanningClosedLoopReceipt";
import { readySimulationCapabilities } from "./simulationSystemDraftTestCapabilities";

describe("simulationSystemDraftPlanningClosedLoopProofSummary", () => {
  it("summarizes review gate proof runs for callers that only need status and messages", () => {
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

    expect(summarizeSimulationSystemDraftPlanningClosedLoopProof(proof)).toEqual({
      allowMerge: true,
      auditStatus: "accepted",
      generatedAt: "2026-06-26T00:00:00.000Z",
      gateStatus: "review",
      hasGateReport: true,
      hasReport: true,
      issueCount: 0,
      messages: [
        "2 simulation closed-loop counter changes",
        "runStepCount changed: 1 -> 2",
        "stepCount changed: 2 -> 3"
      ],
      primaryAction: "review_receipt_changes",
      summaryChangeCount: 0,
      totalChangeCount: 2,
      workerCallbackCommitCount: 0,
      workerWriteStepCount: 0
    });
  });

  it("summarizes ledger evidence drift separately from total proof drift", () => {
    const baseline = receiptWithLedgerSummary(1);
    const current = receiptWithLedgerSummary(2);

    const proof = runSimulationSystemDraftPlanningClosedLoopProofJson({
      baselineClosedLoopJson: JSON.stringify(baseline),
      currentClosedLoopJson: JSON.stringify(current),
      data: panelData()
    }, {
      generatedAt: "2026-06-26T00:00:00.000Z"
    });

    expect(summarizeSimulationSystemDraftPlanningClosedLoopProof(proof)).toMatchObject({
      allowMerge: true,
      committedTickCount: 2,
      gateStatus: "review",
      lastCommittedTick: 2,
      ledgerAuthority: "backend_ledger",
      primaryAction: "review_receipt_changes",
      summaryChangeCount: 2,
      tickAuthority: "backend_ledger",
      totalChangeCount: 2
    });
  });

  it("summarizes assembly failures as blocked proof runs", () => {
    const proof = runSimulationSystemDraftPlanningClosedLoopProofJson({
      currentClosedLoopJson: "{",
      data: panelData()
    }, {
      generatedAt: "2026-06-26T00:00:00.000Z"
    });

    expect(summarizeSimulationSystemDraftPlanningClosedLoopProof(proof)).toEqual({
      allowMerge: false,
      gateStatus: "block",
      hasGateReport: false,
      hasReport: false,
      issueCount: 1,
      messages: ["current: closedLoop receipt is not valid JSON"],
      primaryAction: "inspect_issues",
      summaryChangeCount: 0,
      totalChangeCount: 0
    });
  });

  it("keeps worker write evidence in the proof summary", () => {
    const baseline = receipt();
    const current = {
      ...baseline,
      resultSummary: {
        ...baseline.resultSummary!,
        ledgerAuthority: "backend_ledger" as const,
        tickAuthority: "backend_ledger" as const,
        committedTickCount: 3,
        lastCommittedTick: 3,
        workerCallbackCommitCount: 1,
        workerWriteStepCount: 3
      }
    };

    const proof = runSimulationSystemDraftPlanningClosedLoopProofJson({
      baselineClosedLoopJson: JSON.stringify(baseline),
      currentClosedLoopJson: JSON.stringify(current),
      data: panelData()
    }, {
      generatedAt: "2026-06-26T00:00:00.000Z"
    });

    expect(summarizeSimulationSystemDraftPlanningClosedLoopProof(proof)).toMatchObject({
      committedTickCount: 3,
      lastCommittedTick: 3,
      ledgerAuthority: "backend_ledger",
      tickAuthority: "backend_ledger",
      workerCallbackCommitCount: 1,
      workerWriteStepCount: 3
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

function receiptWithLedgerSummary(committedTick: number): SimulationSystemDraftPlanningClosedLoopReceipt {
  const value = receipt();
  return {
    ...value,
    resultSummary: {
      ...value.resultSummary!,
      committedTickCount: committedTick,
      lastCommittedTick: committedTick,
      ledgerAuthority: "backend_ledger",
      tickAuthority: "backend_ledger"
    }
  };
}
