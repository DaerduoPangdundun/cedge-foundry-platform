import { describe, expect, it } from "vitest";
import {
  planSimulationSystemDraftProfiles,
  snapshotSimulationSystemDraftPlanning
} from ".";

describe("simulationSystemDraftPlanningSnapshot", () => {
  it("serializes the default planning packet into a stable snapshot", () => {
    const snapshot = snapshotSimulationSystemDraftPlanning(
      planSimulationSystemDraftProfiles()
    );

    expect(snapshot).toMatchObject({
      actionCount: 15,
      fixtureCount: 4,
      profileCount: 4,
      targetLevel: "async_ready",
      version: 1
    });
    expect(snapshot.profiles).toEqual([
      {
        actionCount: 3,
        fixtureCount: 1,
        highestLevel: "derived_ready",
        missingSurfaceCount: 3,
        profile: "city",
        requiredCapability: "derived_ready"
      },
      {
        actionCount: 5,
        fixtureCount: 1,
        highestLevel: "basic_ready",
        missingSurfaceCount: 5,
        profile: "operations",
        requiredCapability: "basic_ready"
      },
      {
        actionCount: 3,
        fixtureCount: 1,
        highestLevel: "async_ready",
        missingSurfaceCount: 3,
        profile: "quality",
        requiredCapability: "async_ready"
      },
      {
        actionCount: 4,
        fixtureCount: 1,
        highestLevel: "derived_ready",
        missingSurfaceCount: 4,
        profile: "throughput",
        requiredCapability: "derived_ready"
      }
    ]);
    expect(snapshot.kindGroups).toEqual([
      {
        actionCount: 8,
        kind: "derived_evidence",
        profiles: ["city", "operations", "quality", "throughput"]
      },
      {
        actionCount: 7,
        kind: "async_evidence",
        profiles: ["city", "operations", "quality", "throughput"]
      }
    ]);
    expect(snapshot.actions[0]).toEqual({
      kind: "derived_evidence",
      profile: "operations",
      surface: "rollups",
      target: "add rollup evidence reads"
    });
    expect(JSON.parse(JSON.stringify(snapshot))).toEqual(snapshot);
  });

  it("serializes intermediate target planning snapshots", () => {
    const snapshot = snapshotSimulationSystemDraftPlanning(
      planSimulationSystemDraftProfiles({
        targetLevel: "derived_ready"
      })
    );

    expect(snapshot).toMatchObject({
      actionCount: 8,
      targetLevel: "derived_ready"
    });
    expect(snapshot.kindGroups).toEqual([{
      actionCount: 8,
      kind: "derived_evidence",
      profiles: ["city", "operations", "quality", "throughput"]
    }]);
    expect(snapshot.actions.every((action) => action.kind === "derived_evidence")).toBe(true);
  });
});
