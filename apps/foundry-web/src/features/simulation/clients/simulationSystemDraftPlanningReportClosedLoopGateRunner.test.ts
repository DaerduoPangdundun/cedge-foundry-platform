import { describe, expect, it } from "vitest";
import { buildSimulationSystemDraftPlanningPanelData } from "./simulationSystemDraftPlanningPanelClient";
import type {
  SimulationSystemDraftPlanningClosedLoopReceipt
} from "./simulationSystemDraftPlanningClosedLoopReceipt";
import {
  buildSimulationSystemDraftPlanningReport
} from "./simulationSystemDraftPlanningReport";
import {
  runSimulationSystemDraftPlanningReportClosedLoopGateJson
} from "./simulationSystemDraftPlanningReportClosedLoopGateRunner";
import { readySimulationCapabilities } from "./simulationSystemDraftTestCapabilities";

describe("simulationSystemDraftPlanningReportClosedLoopGateRunner", () => {
  it("runs report JSON audit and gate in one pure step", () => {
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

    const run = runSimulationSystemDraftPlanningReportClosedLoopGateJson({
      baselineReportJson: JSON.stringify(reportWithReceipt(baseline)),
      currentReportJson: JSON.stringify(reportWithReceipt(current))
    });

    expect(run.auditResult.summary).toMatchObject({
      totalChangeCount: 2
    });
    expect(run.gate).toMatchObject({
      allowMerge: true,
      status: "review",
      suggestedAction: "review_receipt_changes"
    });
  });

  it("blocks invalid report audit input in the same result", () => {
    const run = runSimulationSystemDraftPlanningReportClosedLoopGateJson({
      currentReportJson: JSON.stringify(buildSimulationSystemDraftPlanningReport(panelData()))
    });

    expect(run).toEqual({
      auditResult: {
        issueCount: 1,
        issues: ["currentReport.closedLoop is required"],
        status: "rejected",
        summary: {
          allowMerge: false,
          messageCount: 1,
          primaryAction: "inspect_issues",
          severity: "critical",
          summaryChangeCount: 0,
          totalChangeCount: 0
        }
      },
      gate: {
        allowMerge: false,
        reasons: ["currentReport.closedLoop is required"],
        status: "block",
        suggestedAction: "inspect_issues"
      }
    });
  });
});

function reportWithReceipt(receiptValue: SimulationSystemDraftPlanningClosedLoopReceipt) {
  return buildSimulationSystemDraftPlanningReport(panelData(), {
    closedLoop: receiptValue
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
