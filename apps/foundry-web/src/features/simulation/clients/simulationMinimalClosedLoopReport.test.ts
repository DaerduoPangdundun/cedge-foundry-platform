import { describe, expect, it } from "vitest";
import type { SimulationCapabilitiesResponse } from "#shared/simulation";
import type { SimulationMinimalClosedLoopResult } from "./simulationMinimalClosedLoopClient";
import {
  buildSimulationMinimalClosedLoopPreviewReport,
  buildSimulationMinimalClosedLoopReadinessReport,
  buildSimulationMinimalClosedLoopResultReport
} from "./simulationMinimalClosedLoopReport";

describe("simulationMinimalClosedLoopReport", () => {
  it("builds a blocked preview report before any network request is needed", () => {
    const report = buildSimulationMinimalClosedLoopPreviewReport({
      rollupQuery: {
        aggregation: "sum",
        bucketSizeTicks: 1,
        metricKey: " "
      },
      scenario: {
        name: " "
      },
      tick: {}
    });

    expect(report.stage).toBe("preview");
    expect(report.status).toBe("blocked");
    expect(report.canMutate).toBe(false);
    expect(report.readiness).toBeUndefined();
    expect(report.preview.requestIssues).toEqual([
      "simulation scenario name is required",
      "simulation rollup metricKey is required"
    ]);
    expect(requiredSurfaceNames(report.surfaces)).toEqual(["runtime", "store", "rollups"]);
  });

  it("builds a readiness report from loaded capabilities and plan evidence", () => {
    const report = buildSimulationMinimalClosedLoopReadinessReport({
      capabilities: {} as SimulationCapabilitiesResponse,
      plan: [
        { id: "load_capabilities", mutatesLedger: false, requiredSurface: "runtime" },
        { id: "create_scenario", mutatesLedger: true, requiredSurface: "store" },
        { id: "load_worker_jobs", mutatesLedger: false, requiredSurface: "workers" }
      ],
      readiness: {
        blockers: ["simulation workers is not_ready"],
        canRun: false,
        requestIssues: [],
        requiredSurfaces: ["runtime", "store", "workers"],
        warnings: ["worker surface warming up"]
      }
    });

    expect(report.stage).toBe("readiness");
    expect(report.status).toBe("blocked");
    expect(report.canMutate).toBe(false);
    expect(report.hasAsyncEvidenceReads).toBe(true);
    expect(report.hasDerivedEvidenceReads).toBe(true);
    expect(report.preview.stepCount).toBe(3);
    expect(report.readiness?.warnings).toEqual(["worker surface warming up"]);
  });

  it("builds a completed result report with summary counts", () => {
    const report = buildSimulationMinimalClosedLoopResultReport(minimalResult());

    expect(report.stage).toBe("result");
    expect(report.status).toBe("completed");
    expect(report.canMutate).toBe(true);
    expect(report.hasAsyncEvidenceReads).toBe(true);
    expect(report.summary?.eventCount).toBe(1);
    expect(report.summary?.workerCallbackCommitCount).toBe(1);
    expect(report.summary?.workerJobCount).toBe(1);
    expect(report.summary?.workerReplayAttemptCount).toBe(1);
    expect(report.summary?.workerWriteStepCount).toBe(3);
    expect(requiredSurfaceNames(report.surfaces)).toEqual([
      "runtime",
      "store",
      "workers",
      "replay_evidence"
    ]);
  });
});

function requiredSurfaceNames(
  surfaces: Array<{ required: boolean; surface: string }>
): string[] {
  return surfaces.filter((surface) => surface.required).map((surface) => surface.surface);
}

function minimalResult(): SimulationMinimalClosedLoopResult {
  return {
    capabilities: {} as SimulationMinimalClosedLoopResult["capabilities"],
    events: {
      items: [{ eventId: "event-one" }]
    } as unknown as SimulationMinimalClosedLoopResult["events"],
    metrics: {
      items: []
    } as unknown as SimulationMinimalClosedLoopResult["metrics"],
    plan: [
      { id: "load_capabilities", mutatesLedger: false, requiredSurface: "runtime" },
      { id: "create_scenario", mutatesLedger: true, requiredSurface: "store" },
      { id: "create_run", mutatesLedger: true, requiredSurface: "store" },
      { id: "advance_tick", mutatesLedger: true, requiredSurface: "store" },
      { id: "enqueue_worker_job", mutatesLedger: true, requiredSurface: "workers" },
      { id: "claim_worker_job", mutatesLedger: true, requiredSurface: "workers" },
      { id: "submit_worker_callback", mutatesLedger: true, requiredSurface: "workers" },
      { id: "load_worker_jobs", mutatesLedger: false, requiredSurface: "workers" },
      { id: "load_worker_output_replay", mutatesLedger: false, requiredSurface: "replay_evidence" }
    ],
    readiness: {
      blockers: [],
      canRun: true,
      requestIssues: [],
      requiredSurfaces: ["runtime", "store", "workers", "replay_evidence"],
      warnings: []
    },
    run: {} as SimulationMinimalClosedLoopResult["run"],
    scenario: {
      scenario: {
        scenarioId: "scenario-one"
      }
    } as SimulationMinimalClosedLoopResult["scenario"],
    state: {
      items: []
    } as unknown as SimulationMinimalClosedLoopResult["state"],
    tick: {
      tick: {
        tickIndex: 1
      }
    } as SimulationMinimalClosedLoopResult["tick"],
    workerCallback: {
      kind: "committed"
    } as unknown as SimulationMinimalClosedLoopResult["workerCallback"],
    workerJobs: {
      jobs: [{ jobId: "job-one" }]
    } as unknown as SimulationMinimalClosedLoopResult["workerJobs"],
    workerOutputReplay: {
      outcome: {
        attempts: [{ sourceId: "memory" }],
        kind: "ready"
      }
    } as unknown as SimulationMinimalClosedLoopResult["workerOutputReplay"]
  };
}
