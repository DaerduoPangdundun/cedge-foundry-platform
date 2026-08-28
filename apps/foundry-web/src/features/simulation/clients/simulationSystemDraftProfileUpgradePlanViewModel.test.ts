import { describe, expect, it } from "vitest";
import {
  analyzeSimulationSystemDraftProfileGaps,
  buildSimulationSystemDraftProfileCapabilityMatrix,
  buildSimulationSystemDraftProfileUpgradePlan,
  evaluateSimulationSystemDraftFixturePreviews,
  viewModelForSimulationSystemDraftProfileUpgradePlan
} from ".";

describe("simulationSystemDraftProfileUpgradePlanViewModel", () => {
  it("groups upgrade plan actions by profile and kind", () => {
    const viewModel = viewModelForSimulationSystemDraftProfileUpgradePlan(
      buildSimulationSystemDraftProfileUpgradePlan(
        analyzeSimulationSystemDraftProfileGaps(
          buildSimulationSystemDraftProfileCapabilityMatrix(
            evaluateSimulationSystemDraftFixturePreviews()
          )
        )
      )
    );

    expect(viewModel).toMatchObject({
      actionCount: 15,
      empty: false,
      profileCount: 4,
      targetLevel: "async_ready"
    });
    expect(viewModel.byProfile.map((group) => ({
      actionCount: group.actionCount,
      asyncActionCount: group.asyncActionCount,
      derivedActionCount: group.derivedActionCount,
      fixtureKeys: group.fixtureKeys,
      profile: group.profile
    }))).toEqual([
      {
        actionCount: 3,
        asyncActionCount: 2,
        derivedActionCount: 1,
        fixtureKeys: ["city_block"],
        profile: "city"
      },
      {
        actionCount: 5,
        asyncActionCount: 2,
        derivedActionCount: 3,
        fixtureKeys: ["inventory_ops"],
        profile: "operations"
      },
      {
        actionCount: 3,
        asyncActionCount: 1,
        derivedActionCount: 2,
        fixtureKeys: ["pipeline_table_extraction"],
        profile: "quality"
      },
      {
        actionCount: 4,
        asyncActionCount: 2,
        derivedActionCount: 2,
        fixtureKeys: ["throughput_line"],
        profile: "throughput"
      }
    ]);
    expect(viewModel.byKind.map((group) => ({
      actionCount: group.actionCount,
      kind: group.kind,
      profiles: group.profiles
    }))).toEqual([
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
  });

  it("represents empty upgrade plans cleanly", () => {
    const viewModel = viewModelForSimulationSystemDraftProfileUpgradePlan({
      actions: [],
      profileCount: 1,
      targetLevel: "async_ready",
      totals: {
        actionCount: 0,
        asyncActionCount: 0,
        derivedActionCount: 0,
        profileWithActionCount: 0
      }
    });

    expect(viewModel).toEqual({
      actionCount: 0,
      byKind: [],
      byProfile: [],
      empty: true,
      profileCount: 1,
      targetLevel: "async_ready"
    });
  });
});
