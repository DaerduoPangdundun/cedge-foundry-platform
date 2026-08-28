import { describe, expect, it } from "vitest";
import { buildSimulationSystemDraftPlanningPanelData } from "./simulationSystemDraftPlanningPanelClient";
import {
  auditSimulationSystemDraftPlanningReportClosedLoopJson
} from "./simulationSystemDraftPlanningReportClosedLoopAudit";
import type {
  SimulationSystemDraftPlanningClosedLoopReceipt
} from "./simulationSystemDraftPlanningClosedLoopReceipt";
import {
  buildSimulationSystemDraftPlanningReport
} from "./simulationSystemDraftPlanningReport";
import { readySimulationCapabilities } from "./simulationSystemDraftTestCapabilities";

describe("simulationSystemDraftPlanningReportClosedLoopAudit", () => {
  it("audits a copied current planning report with no baseline report", () => {
    const currentReport = buildSimulationSystemDraftPlanningReport(panelData(), {
      closedLoop: receipt()
    });

    const result = auditSimulationSystemDraftPlanningReportClosedLoopJson({
      currentReportJson: JSON.stringify(currentReport)
    });

    expect(result).toMatchObject({
      auditViewModel: {
        primaryAction: "capture_baseline",
        status: "no_baseline"
      },
      issueCount: 0,
      issues: [],
      status: "accepted",
      summary: {
        allowMerge: true,
        messageCount: 1,
        primaryAction: "capture_baseline",
        severity: "none",
        summaryChangeCount: 0,
        totalChangeCount: 0
      }
    });
  });

  it("audits baseline and current planning report JSON by comparing embedded receipts", () => {
    const baselineReceipt = receipt();
    const currentReceipt = {
      ...baselineReceipt,
      requiredSurfaces: [...baselineReceipt.requiredSurfaces, "workers"],
      runStepCount: 2,
      stepCount: 3,
      timeline: [
        ...baselineReceipt.timeline,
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
    const baselineReport = buildSimulationSystemDraftPlanningReport(panelData(), {
      closedLoop: baselineReceipt
    });
    const currentReport = buildSimulationSystemDraftPlanningReport(panelData(), {
      closedLoop: currentReceipt
    });

    const result = auditSimulationSystemDraftPlanningReportClosedLoopJson({
      baselineReportJson: JSON.stringify(baselineReport),
      currentReportJson: JSON.stringify(currentReport)
    });

    expect(result).toMatchObject({
      auditViewModel: {
        primaryAction: "review_receipt_changes",
        surfaceChangeCount: 1,
        totalChangeCount: 3
      },
      issueCount: 0,
      status: "accepted",
      summary: {
        allowMerge: true,
        messageCount: 5,
        primaryAction: "review_receipt_changes",
        severity: "info",
        summaryChangeCount: 0,
        totalChangeCount: 3
      }
    });
  });

  it("summarizes ledger evidence drift from embedded closed-loop receipts", () => {
    const baseReceipt = receipt();
    const baselineReceipt = {
      ...baseReceipt,
      resultSummary: {
        ...baseReceipt.resultSummary!,
        committedTickCount: 1,
        lastCommittedTick: 1,
        ledgerAuthority: "backend_ledger" as const,
        tickAuthority: "backend_ledger" as const
      }
    };
    const currentReceipt = {
      ...baselineReceipt,
      resultSummary: {
        ...baselineReceipt.resultSummary,
        committedTickCount: 2,
        lastCommittedTick: 2
      }
    };
    const baselineReport = buildSimulationSystemDraftPlanningReport(panelData(), {
      closedLoop: baselineReceipt
    });
    const currentReport = buildSimulationSystemDraftPlanningReport(panelData(), {
      closedLoop: currentReceipt
    });

    const result = auditSimulationSystemDraftPlanningReportClosedLoopJson({
      baselineReportJson: JSON.stringify(baselineReport),
      currentReportJson: JSON.stringify(currentReport)
    });

    expect(result).toMatchObject({
      auditViewModel: {
        summaryChangeCount: 2,
        totalChangeCount: 2
      },
      issueCount: 0,
      status: "accepted",
      summary: {
        allowMerge: true,
        messageCount: 3,
        primaryAction: "review_receipt_changes",
        severity: "info",
        summaryChangeCount: 2,
        totalChangeCount: 2
      }
    });
    expect(result.auditViewModel?.messages).toContain("2 simulation closed-loop summary changes");
    expect(result.auditViewModel?.messages).toContain("resultSummary.committedTickCount changed: 1 -> 2");
  });

  it("rejects planning reports that do not carry a current closed-loop receipt", () => {
    const currentReport = buildSimulationSystemDraftPlanningReport(panelData());

    expect(auditSimulationSystemDraftPlanningReportClosedLoopJson({
      currentReportJson: JSON.stringify(currentReport)
    })).toEqual({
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
