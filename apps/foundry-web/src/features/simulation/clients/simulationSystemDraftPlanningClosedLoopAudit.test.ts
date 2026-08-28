import { describe, expect, it } from "vitest";
import {
  auditSimulationSystemDraftPlanningClosedLoopReceiptJson,
  auditSimulationSystemDraftPlanningClosedLoopReceipts
} from "./simulationSystemDraftPlanningClosedLoopAudit";
import type {
  SimulationSystemDraftPlanningClosedLoopReceipt
} from "./simulationSystemDraftPlanningClosedLoopReceipt";

describe("simulationSystemDraftPlanningClosedLoopAudit", () => {
  it("passes a current receipt when no baseline is supplied", () => {
    const current = receipt();

    expect(auditSimulationSystemDraftPlanningClosedLoopReceipts({ current })).toMatchObject({
      current,
      issueCount: 0,
      issues: [],
      policy: {
        allowMerge: true,
        reasons: ["simulation closed-loop baseline not supplied"],
        status: "pass"
      },
      status: "no_baseline"
    });
  });

  it("audits copied baseline and current receipt JSON through diff and policy", () => {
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

    const audit = auditSimulationSystemDraftPlanningClosedLoopReceiptJson({
      baselineJson: JSON.stringify(baseline),
      currentJson: JSON.stringify(current)
    });

    expect(audit).toMatchObject({
      issueCount: 0,
      issues: [],
      policy: {
        allowMerge: true,
        reasons: [
          "1 simulation closed-loop surface changes",
          "2 simulation closed-loop counter changes"
        ],
        status: "warn"
      },
      status: "accepted"
    });
    expect(audit.diff).toMatchObject({
      severity: "info",
      totalChangeCount: 3
    });
  });

  it("rejects invalid baseline or current receipts before policy evaluation", () => {
    expect(auditSimulationSystemDraftPlanningClosedLoopReceiptJson({
      baselineJson: "{",
      currentJson: JSON.stringify({
        ...receipt(),
        timeline: []
      })
    })).toEqual({
      issueCount: 2,
      issues: [
        "baseline: closedLoop receipt is not valid JSON",
        "current: closedLoop.timeline length must match stepCount"
      ],
      status: "rejected"
    });
  });
});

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
