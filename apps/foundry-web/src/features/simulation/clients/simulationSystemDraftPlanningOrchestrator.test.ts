import { describe, expect, it } from "vitest";
import { planSimulationSystemDraftProfiles } from ".";

describe("simulationSystemDraftPlanningOrchestrator", () => {
  it("builds the full planning packet for all fixture profiles", () => {
    const result = planSimulationSystemDraftProfiles();

    expect(result.evaluation.totals.fixtureCount).toBe(4);
    expect(result.maturity.totals).toEqual({
      asyncReadyCount: 1,
      basicReadyCount: 1,
      blockedCount: 0,
      derivedReadyCount: 2,
      fixtureCount: 4
    });
    expect(result.matrix.profiles.map((profile) => [profile.profile, profile.highestLevel])).toEqual([
      ["city", "derived_ready"],
      ["operations", "basic_ready"],
      ["quality", "async_ready"],
      ["throughput", "derived_ready"]
    ]);
    expect(result.gaps.totals).toMatchObject({
      gapProfileCount: 4,
      missingSurfaceCount: 5
    });
    expect(result.plan.totals).toEqual({
      actionCount: 15,
      asyncActionCount: 7,
      derivedActionCount: 8,
      profileWithActionCount: 4
    });
    expect(result.viewModel).toMatchObject({
      actionCount: 15,
      empty: false,
      profileCount: 4,
      targetLevel: "async_ready"
    });
  });

  it("can plan a profile subset", () => {
    const result = planSimulationSystemDraftProfiles({
      fixtureKeys: ["inventory_ops", "throughput_line"]
    });

    expect(result.evaluation.items.map((item) => item.key)).toEqual(["inventory_ops", "throughput_line"]);
    expect(result.matrix.profiles.map((profile) => profile.profile)).toEqual(["operations", "throughput"]);
    expect(result.viewModel.byProfile.map((group) => [group.profile, group.actionCount])).toEqual([
      ["operations", 5],
      ["throughput", 4]
    ]);
    expect(result.plan.totals).toMatchObject({
      actionCount: 9,
      profileWithActionCount: 2
    });
  });

  it("can target the derived-ready intermediate plan", () => {
    const result = planSimulationSystemDraftProfiles({
      targetLevel: "derived_ready"
    });

    expect(result.gaps.targetLevel).toBe("derived_ready");
    expect(result.plan.totals).toEqual({
      actionCount: 8,
      asyncActionCount: 0,
      derivedActionCount: 8,
      profileWithActionCount: 4
    });
    expect(result.viewModel.byKind).toHaveLength(1);
    expect(result.viewModel.byKind[0]?.kind).toBe("derived_evidence");
  });
});
