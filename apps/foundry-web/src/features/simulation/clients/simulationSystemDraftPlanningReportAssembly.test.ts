import { describe, expect, it } from "vitest";
import { buildSimulationSystemDraftPlanningPanelData } from "./simulationSystemDraftPlanningPanelClient";
import {
  assembleSimulationSystemDraftPlanningReportWithClosedLoop,
  assembleSimulationSystemDraftPlanningReportWithClosedLoopJson
} from "./simulationSystemDraftPlanningReportAssembly";
import type {
  SimulationSystemDraftPlanningClosedLoopReceipt
} from "./simulationSystemDraftPlanningClosedLoopReceipt";
import { readySimulationCapabilities } from "./simulationSystemDraftTestCapabilities";

describe("simulationSystemDraftPlanningReportAssembly", () => {
  it("assembles a planning report with a current closed-loop receipt and no baseline", () => {
    const currentClosedLoop = receipt();

    const result = assembleSimulationSystemDraftPlanningReportWithClosedLoop({
      currentClosedLoop,
      data: panelData()
    });

    expect(result).toMatchObject({
      issueCount: 0,
      issues: [],
      status: "accepted"
    });
    expect(result.auditViewModel).toMatchObject({
      primaryAction: "capture_baseline",
      status: "no_baseline"
    });
    expect(result.report?.closedLoop).toEqual(currentClosedLoop);
    expect(result.report?.closedLoopAudit).toEqual(result.auditViewModel);
  });

  it("assembles a planning report from copied receipt JSON and carries audit drift", () => {
    const baseline = receipt();
    const current = {
      ...baseline,
      requiredSurfaces: [...baseline.requiredSurfaces, "workers"],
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

    const result = assembleSimulationSystemDraftPlanningReportWithClosedLoopJson({
      baselineClosedLoopJson: JSON.stringify(baseline),
      currentClosedLoopJson: JSON.stringify(current),
      data: panelData()
    });

    expect(result).toMatchObject({
      auditViewModel: {
        primaryAction: "review_receipt_changes",
        status: "accepted",
        totalChangeCount: 3
      },
      issueCount: 0,
      status: "accepted"
    });
    expect(result.report?.closedLoopAudit?.messages).toEqual([
      "1 simulation closed-loop surface changes",
      "2 simulation closed-loop counter changes",
      "surface added: workers",
      "runStepCount changed: 1 -> 2",
      "stepCount changed: 2 -> 3"
    ]);
  });

  it("rejects invalid copied receipts before assembling a report", () => {
    const result = assembleSimulationSystemDraftPlanningReportWithClosedLoopJson({
      currentClosedLoopJson: "{",
      data: panelData()
    });

    expect(result).toEqual({
      audit: {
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
