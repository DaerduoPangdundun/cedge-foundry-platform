import { describe, expect, it } from "vitest";
import {
  diffSimulationSystemDraftPlanningSnapshots,
  evaluateSimulationSystemDraftPlanningRegressionPolicy,
  planSimulationSystemDraftProfiles,
  snapshotSimulationSystemDraftPlanning,
  viewModelForSimulationSystemDraftPlanningSnapshotDiff
} from ".";
import type { SimulationSystemDraftPlanningSnapshotDiffViewModel } from "./simulationSystemDraftPlanningSnapshotDiffViewModel";

describe("simulationSystemDraftPlanningRegressionPolicy", () => {
  it("passes unchanged planning snapshots", () => {
    expect(evaluateSimulationSystemDraftPlanningRegressionPolicy(viewModel({
      severity: "none"
    }))).toEqual({
      allowMerge: true,
      reasons: ["simulation planning snapshot unchanged"],
      status: "pass"
    });
  });

  it("warns for non-critical planning changes", () => {
    expect(evaluateSimulationSystemDraftPlanningRegressionPolicy(viewModel({
      actionChangeCount: 2,
      severity: "warning",
      totalChangeCount: 2
    }))).toEqual({
      allowMerge: true,
      reasons: ["2 simulation action changes"],
      status: "warn"
    });
  });

  it("fails critical planning changes", () => {
    expect(evaluateSimulationSystemDraftPlanningRegressionPolicy(viewModel({
      actionChangeCount: 1,
      profileChangeCount: 1,
      severity: "critical",
      targetChanged: true,
      totalChangeCount: 3
    }))).toEqual({
      allowMerge: false,
      reasons: [
        "simulation planning target changed",
        "1 simulation profile changes",
        "1 simulation action changes"
      ],
      status: "fail"
    });
  });

  it("fails the derived to async snapshot target change", () => {
    const derived = snapshotSimulationSystemDraftPlanning(
      planSimulationSystemDraftProfiles({ targetLevel: "derived_ready" })
    );
    const async = snapshotSimulationSystemDraftPlanning(planSimulationSystemDraftProfiles());
    const diffViewModel = viewModelForSimulationSystemDraftPlanningSnapshotDiff(
      diffSimulationSystemDraftPlanningSnapshots(derived, async)
    );

    expect(evaluateSimulationSystemDraftPlanningRegressionPolicy(diffViewModel)).toMatchObject({
      allowMerge: false,
      status: "fail"
    });
  });
});

function viewModel(
  overrides: Partial<SimulationSystemDraftPlanningSnapshotDiffViewModel>
): SimulationSystemDraftPlanningSnapshotDiffViewModel {
  return {
    actionChangeCount: 0,
    hasChanges: overrides.severity !== "none",
    kindGroupChangeCount: 0,
    profileChangeCount: 0,
    severity: "none",
    summaries: [],
    targetChanged: false,
    totalChangeCount: 0,
    ...overrides
  };
}
