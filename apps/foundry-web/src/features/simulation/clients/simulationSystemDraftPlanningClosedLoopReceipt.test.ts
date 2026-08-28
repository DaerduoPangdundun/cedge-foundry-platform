import { describe, expect, it } from "vitest";
import type { SimulationMinimalClosedLoopControllerRun } from "./simulationMinimalClosedLoopControllerExecutor";
import type {
  SimulationMinimalClosedLoopDecision,
  SimulationMinimalClosedLoopDecisionAction
} from "./simulationMinimalClosedLoopDecision";
import {
  buildSimulationSystemDraftPlanningClosedLoopReceipt,
  diffSimulationSystemDraftPlanningClosedLoopReceipts,
  parseSimulationSystemDraftPlanningClosedLoopReceipt
} from "./simulationSystemDraftPlanningClosedLoopReceipt";

describe("simulationSystemDraftPlanningClosedLoopReceipt", () => {
  it("summarizes a settled closed-loop controller run without binding to world state", () => {
    const receipt = buildSimulationSystemDraftPlanningClosedLoopReceipt(settledRun());

    expect(receipt).toMatchObject({
      finalDecisionAction: "inspect_result",
      finalReportStage: "result",
      finalReportStatus: "completed",
      kind: "simulation_system_draft_closed_loop_receipt",
      readinessStepCount: 1,
      resultSummary: {
        committedTickCount: 1,
        eventCount: 1,
        lastCommittedTick: 1,
        ledgerAuthority: "backend_ledger",
        scenarioId: "scenario-one"
      },
      runStepCount: 1,
      status: "completed",
      stepCount: 2,
      stopReason: "completed",
      version: 1
    });
    expect(receipt.requiredSurfaces).toEqual(["runtime", "store"]);
    expect(receipt.timeline).toEqual([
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
    ]);
  });

  it("accepts copied receipt JSON for replay-style ingestion", () => {
    const receipt = buildSimulationSystemDraftPlanningClosedLoopReceipt(settledRun());

    const result = parseSimulationSystemDraftPlanningClosedLoopReceipt(JSON.stringify(receipt, null, 2));

    expect(result).toMatchObject({
      issueCount: 0,
      issues: [],
      status: "accepted"
    });
    expect(result.receipt).toEqual(receipt);
  });

  it("rejects invalid copied receipt JSON before diffing", () => {
    expect(parseSimulationSystemDraftPlanningClosedLoopReceipt("{")).toEqual({
      issueCount: 1,
      issues: ["closedLoop receipt is not valid JSON"],
      status: "rejected"
    });
  });

  it("diffs receipts so closed-loop runs can be compared without rerunning them", () => {
    const before = buildSimulationSystemDraftPlanningClosedLoopReceipt(settledRun());
    const after = {
      ...before,
      finalReportStatus: "blocked" as const,
      requiredSurfaces: [...before.requiredSurfaces, "workers"],
      runStepCount: before.runStepCount + 1,
      status: "blocked" as const,
      stopReason: "blocked" as const,
      stepCount: before.stepCount + 1,
      timeline: [
        ...before.timeline,
        {
          commandKind: "blocked" as const,
          decisionAction: "resolve_readiness" as const,
          executionKind: "blocked" as const,
          index: 2,
          reportStage: "readiness" as const,
          reportStatus: "blocked" as const
        }
      ]
    };

    const diff = diffSimulationSystemDraftPlanningClosedLoopReceipts(before, after);

    expect(diff).toMatchObject({
      hasChanges: true,
      severity: "critical",
      statusChanged: true,
      stopReasonChanged: true,
      totalChangeCount: 5
    });
    expect(diff.surfaceChanges).toEqual([{ kind: "added", surface: "workers" }]);
    expect(diff.counterChanges).toEqual([
      { after: 2, before: 1, key: "runStepCount" },
      { after: 3, before: 2, key: "stepCount" }
    ]);
    expect(diff.summaries).toEqual([
      "closed-loop status changed: completed -> blocked",
      "closed-loop stopReason changed: completed -> blocked",
      "surface added: workers",
      "runStepCount changed: 1 -> 2",
      "stepCount changed: 2 -> 3"
    ]);
  });

  it("diffs backend ledger summary evidence without comparing the whole result payload", () => {
    const before = buildSimulationSystemDraftPlanningClosedLoopReceipt(settledRun());
    const after = {
      ...before,
      resultSummary: {
        ...before.resultSummary!,
        committedTickCount: 2,
        eventCount: 99,
        lastCommittedTick: 2
      }
    };

    const diff = diffSimulationSystemDraftPlanningClosedLoopReceipts(before, after);

    expect(diff).toMatchObject({
      hasChanges: true,
      severity: "info",
      totalChangeCount: 2
    });
    expect(diff.summaryChanges).toEqual([
      { after: 2, before: 1, key: "resultSummary.committedTickCount" },
      { after: 2, before: 1, key: "resultSummary.lastCommittedTick" }
    ]);
    expect(diff.summaries).toEqual([
      "resultSummary.committedTickCount changed: 1 -> 2",
      "resultSummary.lastCommittedTick changed: 1 -> 2"
    ]);
  });

  it("warns when result summary authority appears or changes across receipts", () => {
    const after = buildSimulationSystemDraftPlanningClosedLoopReceipt(settledRun());
    const before = {
      ...after,
      resultSummary: {
        ...after.resultSummary!,
        ledgerAuthority: undefined,
        tickAuthority: undefined
      }
    };

    const diff = diffSimulationSystemDraftPlanningClosedLoopReceipts(before, after);

    expect(diff).toMatchObject({
      hasChanges: true,
      severity: "warning",
      totalChangeCount: 2
    });
    expect(diff.summaryChanges).toEqual([
      { after: "backend_ledger", before: undefined, key: "resultSummary.ledgerAuthority" },
      { after: "backend_ledger", before: undefined, key: "resultSummary.tickAuthority" }
    ]);
    expect(diff.summaries).toEqual([
      "resultSummary.ledgerAuthority changed: missing -> backend_ledger",
      "resultSummary.tickAuthority changed: missing -> backend_ledger"
    ]);
  });

  it("diffs worker write summary evidence without comparing generic worker payloads", () => {
    const before = buildSimulationSystemDraftPlanningClosedLoopReceipt(settledRun());
    const after = {
      ...before,
      resultSummary: {
        ...before.resultSummary!,
        workerCallbackCommitCount: 1,
        workerJobCount: 99,
        workerWriteStepCount: 3
      }
    };

    const diff = diffSimulationSystemDraftPlanningClosedLoopReceipts(before, after);

    expect(diff).toMatchObject({
      hasChanges: true,
      severity: "info",
      totalChangeCount: 2
    });
    expect(diff.summaryChanges).toEqual([
      { after: 1, before: 0, key: "resultSummary.workerCallbackCommitCount" },
      { after: 3, before: 0, key: "resultSummary.workerWriteStepCount" }
    ]);
    expect(diff.summaries).toEqual([
      "resultSummary.workerCallbackCommitCount changed: 0 -> 1",
      "resultSummary.workerWriteStepCount changed: 0 -> 3"
    ]);
  });
});

function settledRun(): SimulationMinimalClosedLoopControllerRun {
  return {
    finalState: {
      decision: decision("inspect_result"),
      report: {
        canMutate: true,
        hasAsyncEvidenceReads: false,
        hasDerivedEvidenceReads: false,
        preview: {
          hasRequestIssues: false,
          includesDerivedEvidenceReads: false,
          mutatingStepCount: 3,
          plan: [],
          readOnlyStepCount: 1,
          requestIssues: [],
          requiredSurfaces: ["runtime", "store"],
          stepCount: 4
        },
        readiness: {
          blockers: [],
          canRun: true,
          requestIssues: [],
          requiredSurfaces: ["runtime", "store"],
          warnings: []
        },
        stage: "result",
        status: "completed",
        summary: {
          committedTickCount: 1,
          eventCount: 1,
          lastCommittedTick: 1,
          ledgerAuthority: "backend_ledger",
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
          tickAuthority: "backend_ledger",
          workerCallbackCommitCount: 0,
          workerJobCount: 0,
          workerReplayAttemptCount: 0,
          workerResultCount: 0,
          workerWriteStepCount: 0
        },
        surfaces: [
          { required: true, surface: "runtime" },
          { required: true, surface: "store" }
        ]
      },
      request: {
        scenario: { name: "Scenario" },
        tick: {}
      },
      workflow: {
        decision: decision("inspect_result"),
        report: {} as never,
        result: {} as never,
        summary: {
          committedTickCount: 1,
          eventCount: 1,
          lastCommittedTick: 1,
          ledgerAuthority: "backend_ledger",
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
          tickAuthority: "backend_ledger",
          workerCallbackCommitCount: 0,
          workerJobCount: 0,
          workerReplayAttemptCount: 0,
          workerResultCount: 0,
          workerWriteStepCount: 0
        }
      }
    },
    steps: [
      {
        execution: {
          command: { decision: decision("load_readiness"), kind: "load_readiness", request: {} as never },
          kind: "readiness",
          workflow: {} as never
        },
        state: {
          decision: decision("load_readiness"),
          report: {
            canMutate: true,
            hasAsyncEvidenceReads: false,
            hasDerivedEvidenceReads: false,
            preview: {
              hasRequestIssues: false,
              includesDerivedEvidenceReads: false,
              mutatingStepCount: 3,
              plan: [],
              readOnlyStepCount: 1,
              requestIssues: [],
              requiredSurfaces: ["runtime", "store"],
              stepCount: 4
            },
            stage: "preview",
            status: "ready",
            surfaces: []
          },
          request: {
            scenario: { name: "Scenario" },
            tick: {}
          }
        }
      },
      {
        execution: {
          command: {
            decision: decision("run"),
            kind: "run",
            request: {} as never,
            scopedSimulationUrl: {} as never
          },
          kind: "run",
          workflow: {} as never
        },
        state: {
          decision: decision("run"),
          report: {
            canMutate: true,
            hasAsyncEvidenceReads: false,
            hasDerivedEvidenceReads: false,
            preview: {
              hasRequestIssues: false,
              includesDerivedEvidenceReads: false,
              mutatingStepCount: 3,
              plan: [],
              readOnlyStepCount: 1,
              requestIssues: [],
              requiredSurfaces: ["runtime", "store"],
              stepCount: 4
            },
            stage: "readiness",
            status: "ready",
            surfaces: []
          },
          request: {
            scenario: { name: "Scenario" },
            tick: {}
          }
        }
      }
    ],
    stopReason: "completed"
  };
}

function decision(action: SimulationMinimalClosedLoopDecisionAction): SimulationMinimalClosedLoopDecision {
  return {
    action,
    blockers: [],
    canProceed: true,
    warnings: []
  };
}
