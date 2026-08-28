import { describe, expect, it } from "vitest";
import {
  diffSimulationSystemDraftPlanningSnapshots,
  planSimulationSystemDraftProfiles,
  snapshotSimulationSystemDraftPlanning,
  viewModelForSimulationSystemDraftPlanningSnapshotDiff
} from ".";
import type { SimulationSystemDraftPlanningSnapshotDiff } from "./simulationSystemDraftPlanningSnapshotDiff";

describe("simulationSystemDraftPlanningSnapshotDiffViewModel", () => {
  it("summarizes unchanged diffs", () => {
    const snapshot = snapshotSimulationSystemDraftPlanning(planSimulationSystemDraftProfiles());
    const viewModel = viewModelForSimulationSystemDraftPlanningSnapshotDiff(
      diffSimulationSystemDraftPlanningSnapshots(snapshot, snapshot)
    );

    expect(viewModel).toEqual({
      actionChangeCount: 0,
      hasChanges: false,
      kindGroupChangeCount: 0,
      profileChangeCount: 0,
      severity: "none",
      summaries: [],
      targetChanged: false,
      totalChangeCount: 0
    });
  });

  it("summarizes target changes and added async evidence as critical", () => {
    const derived = snapshotSimulationSystemDraftPlanning(
      planSimulationSystemDraftProfiles({ targetLevel: "derived_ready" })
    );
    const async = snapshotSimulationSystemDraftPlanning(planSimulationSystemDraftProfiles());
    const viewModel = viewModelForSimulationSystemDraftPlanningSnapshotDiff(
      diffSimulationSystemDraftPlanningSnapshots(derived, async)
    );

    expect(viewModel).toMatchObject({
      actionChangeCount: 7,
      hasChanges: true,
      kindGroupChangeCount: 1,
      profileChangeCount: 4,
      severity: "critical",
      targetChanged: true,
      totalChangeCount: 13
    });
    expect(viewModel.summaries.slice(0, 3)).toEqual([
      "target level changed",
      "profile changed: city",
      "profile changed: operations"
    ]);
    expect(viewModel.summaries).toContain("action added: city:workers:async_evidence");
  });

  it("classifies added-only diffs as info", () => {
    const viewModel = viewModelForSimulationSystemDraftPlanningSnapshotDiff(diffWith({
      actionChanges: [{
        after: { key: "new" },
        kind: "added",
        key: "new-action"
      }]
    }));

    expect(viewModel).toMatchObject({
      severity: "info",
      totalChangeCount: 1
    });
    expect(viewModel.summaries).toEqual(["action added: new-action"]);
  });

  it("classifies changed diffs as warning and removed diffs as critical", () => {
    expect(viewModelForSimulationSystemDraftPlanningSnapshotDiff(diffWith({
      profileChanges: [{
        after: { actionCount: 2 },
        before: { actionCount: 1 },
        kind: "changed",
        key: "operations"
      }]
    }))).toMatchObject({
      severity: "warning"
    });

    expect(viewModelForSimulationSystemDraftPlanningSnapshotDiff(diffWith({
      actionChanges: [{
        before: { key: "old" },
        kind: "removed",
        key: "old-action"
      }]
    }))).toMatchObject({
      severity: "critical"
    });
  });
});

function diffWith(
  overrides: Partial<SimulationSystemDraftPlanningSnapshotDiff>
): SimulationSystemDraftPlanningSnapshotDiff {
  const diff: SimulationSystemDraftPlanningSnapshotDiff = {
    actionChanges: [],
    kindGroupChanges: [],
    profileChanges: [],
    summary: {
      actionChangeCount: 0,
      kindGroupChangeCount: 0,
      profileChangeCount: 0,
      totalChangeCount: 0
    },
    targetChanged: false,
    ...overrides
  };
  return {
    ...diff,
    summary: {
      actionChangeCount: diff.actionChanges.length,
      kindGroupChangeCount: diff.kindGroupChanges.length,
      profileChangeCount: diff.profileChanges.length,
      totalChangeCount: diff.actionChanges.length + diff.kindGroupChanges.length + diff.profileChanges.length
        + (diff.targetChanged ? 1 : 0)
    }
  };
}
