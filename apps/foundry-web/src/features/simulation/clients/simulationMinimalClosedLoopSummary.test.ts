import { describe, expect, it } from "vitest";
import type { SimulationMinimalClosedLoopResult } from "./simulationMinimalClosedLoopClient";
import { summarizeSimulationMinimalClosedLoop } from "./simulationMinimalClosedLoopSummary";

describe("simulationMinimalClosedLoopSummary", () => {
  it("summarizes closed-loop ledger and derived evidence counts without domain assumptions", () => {
    const summary = summarizeSimulationMinimalClosedLoop(minimalResult({
      events: {
        items: [{ eventId: "event-one" }, { eventId: "event-two" }]
      },
      metrics: {
        items: [{ metricId: "metric-one" }]
      },
      plan: [
        { id: "load_capabilities", mutatesLedger: false, requiredSurface: "runtime" },
        { id: "create_scenario", mutatesLedger: true, requiredSurface: "store" },
        { id: "create_run", mutatesLedger: true, requiredSurface: "store" },
        { id: "advance_tick", mutatesLedger: true, requiredSurface: "store" },
        { id: "enqueue_worker_job", mutatesLedger: true, requiredSurface: "workers" },
        { id: "claim_worker_job", mutatesLedger: true, requiredSurface: "workers" },
        { id: "submit_worker_callback", mutatesLedger: true, requiredSurface: "workers" },
        { id: "load_events", mutatesLedger: false, requiredSurface: "store" }
      ],
      proposalEvidence: {
        evidence: {
          eventIds: ["event-one", "event-two"],
          metricIds: ["metric-one"],
          objectStateRefs: [{ objectId: "node-one", objectTypeId: "node", tickIndex: 1 }]
        }
      },
      readiness: {
        blockers: [],
        canRun: true,
        requestIssues: [],
        requiredSurfaces: ["runtime", "store", "proposal_evidence"],
        warnings: ["using memory runtime"]
      },
      rollup: {
        points: [{ value: 1 }, { value: 2 }]
      },
      series: {
        points: [{ value: 1 }, { value: 2 }, { value: 3 }]
      },
      scenario: {
        scenario: {
          scenarioId: "scenario-one"
        }
      },
      spatialRegionMembership: {
        members: [{ objectId: "node-one" }]
      },
      state: {
        items: [{ objectId: "node-one" }, { objectId: "node-two" }]
      },
      tick: {
        authority: "backend_ledger",
        run: {
          ledger: {
            authority: "backend_ledger",
            committedTicks: 1,
            lastCommittedTick: 1
          }
        },
        tick: {
          tickIndex: 1
        }
      },
      workerJob: {
        job: { jobId: "job-two" }
      },
      workerCallback: {
        kind: "committed"
      },
      workerJobResults: {
        results: [{ resultId: "result-two" }, { resultId: "result-three" }]
      },
      workerJobs: {
        jobs: [{ jobId: "job-one" }]
      },
      workerOutputReplay: {
        outcome: {
          attempts: [{ sourceId: "memory" }, { sourceId: "postgres" }],
          kind: "ready"
        }
      },
      workerResult: {
        result: { resultId: "result-one" }
      },
      workerTickResults: {
        results: [{ resultId: "result-four" }]
      }
    }));

    expect(summary).toEqual({
      committedTickCount: 1,
      eventCount: 2,
      lastCommittedTick: 1,
      ledgerAuthority: "backend_ledger",
      metricCount: 1,
      mutatingStepCount: 6,
      objectStateCount: 2,
      planStepCount: 8,
      proposalEvidenceRefCount: 4,
      readinessBlockerCount: 0,
      readinessWarningCount: 1,
      requestIssueCount: 0,
      rollupPointCount: 2,
      scenarioId: "scenario-one",
      seriesPointCount: 3,
      spatialMemberCount: 1,
      tickAuthority: "backend_ledger",
      tickIndex: 1,
      workerCallbackCommitCount: 1,
      workerJobCount: 2,
      workerReplayAttemptCount: 2,
      workerResultCount: 4,
      workerWriteStepCount: 3
    });
  });

  it("treats optional derived evidence as zero when it was not requested", () => {
    const summary = summarizeSimulationMinimalClosedLoop(minimalResult({
      events: { items: [] },
      metrics: { items: [] },
      plan: [],
      readiness: {
        blockers: [],
        canRun: true,
        requestIssues: [],
        requiredSurfaces: ["runtime", "store"],
        warnings: []
      },
      scenario: {
        scenario: {
          scenarioId: "scenario-base"
        }
      },
      state: { items: [] },
      tick: {
        tick: {
          tickIndex: 0
        }
      }
    }));

    expect(summary.rollupPointCount).toBe(0);
    expect(summary.seriesPointCount).toBeUndefined();
    expect(summary.spatialMemberCount).toBe(0);
    expect(summary.proposalEvidenceRefCount).toBe(0);
    expect(summary.workerJobCount).toBe(0);
    expect(summary.workerCallbackCommitCount).toBe(0);
    expect(summary.workerResultCount).toBe(0);
    expect(summary.workerReplayAttemptCount).toBe(0);
    expect(summary.workerWriteStepCount).toBe(0);
  });

  it("summarizes request issue counts from readiness", () => {
    const summary = summarizeSimulationMinimalClosedLoop(minimalResult({
      readiness: {
        blockers: ["simulation scenario name is required"],
        canRun: false,
        requestIssues: ["simulation scenario name is required"],
        requiredSurfaces: ["runtime", "store"],
        warnings: []
      }
    }));

    expect(summary.readinessBlockerCount).toBe(1);
    expect(summary.requestIssueCount).toBe(1);
  });
});

function minimalResult(overrides: Record<string, unknown>): SimulationMinimalClosedLoopResult {
  return {
    capabilities: {} as SimulationMinimalClosedLoopResult["capabilities"],
    events: { items: [] } as unknown as SimulationMinimalClosedLoopResult["events"],
    metrics: { items: [] } as unknown as SimulationMinimalClosedLoopResult["metrics"],
    plan: [],
    readiness: {
      blockers: [],
      canRun: true,
      requestIssues: [],
      requiredSurfaces: ["runtime", "store"],
      warnings: []
    },
    run: {} as SimulationMinimalClosedLoopResult["run"],
    scenario: {
      scenario: {
        scenarioId: "scenario-one"
      }
    } as SimulationMinimalClosedLoopResult["scenario"],
    state: { items: [] } as unknown as SimulationMinimalClosedLoopResult["state"],
    tick: {
      tick: {
        tickIndex: 0
      }
    } as SimulationMinimalClosedLoopResult["tick"],
    ...overrides
  } as SimulationMinimalClosedLoopResult;
}
