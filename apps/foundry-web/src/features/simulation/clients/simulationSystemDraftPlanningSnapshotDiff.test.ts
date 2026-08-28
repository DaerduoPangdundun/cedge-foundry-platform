import { describe, expect, it } from "vitest";
import {
  diffSimulationSystemDraftPlanningSnapshots,
  planSimulationSystemDraftProfiles,
  snapshotSimulationSystemDraftPlanning
} from ".";
import type { SimulationSystemDraftPlanningSnapshot } from "./simulationSystemDraftPlanningSnapshot";

describe("simulationSystemDraftPlanningSnapshotDiff", () => {
  it("diffs default async and intermediate derived snapshots", () => {
    const asyncSnapshot = snapshotSimulationSystemDraftPlanning(
      planSimulationSystemDraftProfiles()
    );
    const derivedSnapshot = snapshotSimulationSystemDraftPlanning(
      planSimulationSystemDraftProfiles({
        targetLevel: "derived_ready"
      })
    );

    const diff = diffSimulationSystemDraftPlanningSnapshots(derivedSnapshot, asyncSnapshot);

    expect(diff.targetChanged).toBe(true);
    expect(diff.kindGroupChanges).toEqual([{
      after: {
        actionCount: 7,
        kind: "async_evidence",
        profiles: ["city", "operations", "quality", "throughput"]
      },
      kind: "added",
      key: "async_evidence"
    }]);
    expect(diff.actionChanges).toHaveLength(7);
    expect(diff.actionChanges.map((change) => change.key)).toEqual([
      "city:replay_evidence:async_evidence",
      "city:workers:async_evidence",
      "operations:replay_evidence:async_evidence",
      "operations:workers:async_evidence",
      "quality:replay_evidence:async_evidence",
      "throughput:replay_evidence:async_evidence",
      "throughput:workers:async_evidence"
    ]);
    expect(diff.summary).toEqual({
      actionChangeCount: 7,
      kindGroupChangeCount: 1,
      profileChangeCount: 4,
      totalChangeCount: 13
    });
  });

  it("reports profile changes and action removal", () => {
    const before = baseSnapshot();
    const after: SimulationSystemDraftPlanningSnapshot = {
      ...before,
      actionCount: 0,
      actions: [],
      profiles: [{
        ...before.profiles[0],
        actionCount: 0,
        missingSurfaceCount: 0
      }]
    };

    const diff = diffSimulationSystemDraftPlanningSnapshots(before, after);

    expect(diff.profileChanges).toEqual([{
      after: {
        actionCount: 0,
        fixtureCount: 1,
        highestLevel: "basic_ready",
        missingSurfaceCount: 0,
        profile: "operations",
        requiredCapability: "basic_ready"
      },
      before: before.profiles[0],
      kind: "changed",
      key: "operations"
    }]);
    expect(diff.actionChanges).toEqual([{
      before: before.actions[0],
      kind: "removed",
      key: "operations:rollups:derived_evidence"
    }]);
    expect(diff.summary.totalChangeCount).toBe(2);
  });
});

function baseSnapshot(): SimulationSystemDraftPlanningSnapshot {
  return {
    actionCount: 1,
    actions: [{
      kind: "derived_evidence",
      profile: "operations",
      surface: "rollups",
      target: "add rollup evidence reads"
    }],
    fixtureCount: 1,
    kindGroups: [{
      actionCount: 1,
      kind: "derived_evidence",
      profiles: ["operations"]
    }],
    profileCount: 1,
    profiles: [{
      actionCount: 1,
      fixtureCount: 1,
      highestLevel: "basic_ready",
      missingSurfaceCount: 1,
      profile: "operations",
      requiredCapability: "basic_ready"
    }],
    targetLevel: "derived_ready",
    version: 1
  };
}
