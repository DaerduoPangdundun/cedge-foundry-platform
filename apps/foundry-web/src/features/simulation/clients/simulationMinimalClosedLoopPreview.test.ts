import { describe, expect, it } from "vitest";
import { previewSimulationMinimalClosedLoop } from "./simulationMinimalClosedLoopPreview";

describe("simulationMinimalClosedLoopPreview", () => {
  it("previews the base minimal closed-loop plan without derived evidence reads", () => {
    const preview = previewSimulationMinimalClosedLoop({
      scenario: {
        name: "Base"
      },
      tick: {}
    });

    expect(preview.stepCount).toBe(7);
    expect(preview.mutatingStepCount).toBe(3);
    expect(preview.readOnlyStepCount).toBe(4);
    expect(preview.hasRequestIssues).toBe(false);
    expect(preview.includesDerivedEvidenceReads).toBe(false);
    expect(preview.requestIssues).toEqual([]);
    expect(preview.requiredSurfaces).toEqual(["runtime", "store"]);
    expect(preview.plan.map((step) => step.id)).toEqual([
      "load_capabilities",
      "create_scenario",
      "create_run",
      "advance_tick",
      "load_events",
      "load_metrics",
      "load_state"
    ]);
  });

  it("previews optional derived evidence reads from request shape", () => {
    const preview = previewSimulationMinimalClosedLoop({
      proposalEvidenceQuery: {
        eventType: "queue.changed"
      },
      rollupQuery: {
        aggregation: "sum",
        bucketSizeTicks: 1,
        metricKey: "queue.depth"
      },
      scenario: {
        name: "Derived"
      },
      spatialQuery: {
        regionId: "north"
      },
      tick: {}
    });

    expect(preview.stepCount).toBe(10);
    expect(preview.mutatingStepCount).toBe(3);
    expect(preview.readOnlyStepCount).toBe(7);
    expect(preview.includesDerivedEvidenceReads).toBe(true);
    expect(preview.requiredSurfaces).toEqual([
      "runtime",
      "store",
      "rollups",
      "spatial",
      "proposal_evidence"
    ]);
    expect(preview.plan.slice(-3).map((step) => step.id)).toEqual([
      "load_rollup",
      "load_spatial_region_membership",
      "load_proposal_evidence"
    ]);
  });

  it("previews worker and replay evidence reads as optional read-only steps", () => {
    const preview = previewSimulationMinimalClosedLoop({
      scenario: {
        name: "Worker"
      },
      tick: {},
      workerQuery: {
        jobs: { status: "queued" },
        outputReplay: { resultId: "result-one" },
        tickResults: {}
      }
    });

    expect(preview.stepCount).toBe(10);
    expect(preview.mutatingStepCount).toBe(3);
    expect(preview.readOnlyStepCount).toBe(7);
    expect(preview.includesDerivedEvidenceReads).toBe(true);
    expect(preview.requiredSurfaces).toEqual(["runtime", "store", "workers", "replay_evidence"]);
    expect(preview.plan.slice(-3).map((step) => step.id)).toEqual([
      "load_worker_jobs",
      "load_worker_tick_results",
      "load_worker_output_replay"
    ]);
  });

  it("previews request-shape issues without loading runtime capabilities", () => {
    const preview = previewSimulationMinimalClosedLoop({
      rollupQuery: {
        aggregation: "sum",
        bucketSizeTicks: 1,
        metricKey: " "
      },
      scenario: {
        name: " "
      },
      spatialQuery: {
        regionId: " "
      },
      tick: {}
    });

    expect(preview.hasRequestIssues).toBe(true);
    expect(preview.requestIssues).toEqual([
      "simulation scenario name is required",
      "simulation rollup metricKey is required",
      "simulation spatial regionId is required"
    ]);
    expect(preview.requiredSurfaces).toEqual(["runtime", "store", "rollups", "spatial"]);
  });
});
