import { describe, expect, it } from "vitest";
import {
  analyzeSimulationSystemDraftProfileGaps,
  buildSimulationSystemDraftProfileCapabilityMatrix,
  buildSimulationSystemDraftProfileUpgradePlan,
  evaluateSimulationSystemDraftFixturePreviews
} from ".";

describe("simulationSystemDraftProfileUpgradePlan", () => {
  it("turns async-ready profile gaps into ordered upgrade actions", () => {
    const plan = buildSimulationSystemDraftProfileUpgradePlan(
      analyzeSimulationSystemDraftProfileGaps(
        buildSimulationSystemDraftProfileCapabilityMatrix(
          evaluateSimulationSystemDraftFixturePreviews()
        )
      )
    );

    expect(plan.targetLevel).toBe("async_ready");
    expect(plan.actions.map((action) => [action.profile, action.surface, action.kind])).toEqual([
      ["operations", "rollups", "derived_evidence"],
      ["quality", "rollups", "derived_evidence"],
      ["operations", "spatial", "derived_evidence"],
      ["quality", "spatial", "derived_evidence"],
      ["throughput", "spatial", "derived_evidence"],
      ["city", "proposal_evidence", "derived_evidence"],
      ["operations", "proposal_evidence", "derived_evidence"],
      ["throughput", "proposal_evidence", "derived_evidence"],
      ["city", "workers", "async_evidence"],
      ["operations", "workers", "async_evidence"],
      ["throughput", "workers", "async_evidence"],
      ["city", "replay_evidence", "async_evidence"],
      ["operations", "replay_evidence", "async_evidence"],
      ["quality", "replay_evidence", "async_evidence"],
      ["throughput", "replay_evidence", "async_evidence"]
    ]);
    expect(plan.actions[0]).toMatchObject({
      fixtureKeys: ["inventory_ops"],
      profile: "operations",
      target: "add rollup evidence reads"
    });
    expect(plan.totals).toEqual({
      actionCount: 15,
      asyncActionCount: 7,
      derivedActionCount: 8,
      profileWithActionCount: 4
    });
  });

  it("can plan only the derived-ready intermediate upgrade", () => {
    const plan = buildSimulationSystemDraftProfileUpgradePlan(
      analyzeSimulationSystemDraftProfileGaps(
        buildSimulationSystemDraftProfileCapabilityMatrix(
          evaluateSimulationSystemDraftFixturePreviews()
        ),
        "derived_ready"
      )
    );

    expect(plan.actions.every((action) => action.kind === "derived_evidence")).toBe(true);
    expect(plan.actions.map((action) => [action.profile, action.surface])).toEqual([
      ["operations", "rollups"],
      ["quality", "rollups"],
      ["operations", "spatial"],
      ["quality", "spatial"],
      ["throughput", "spatial"],
      ["city", "proposal_evidence"],
      ["operations", "proposal_evidence"],
      ["throughput", "proposal_evidence"]
    ]);
    expect(plan.totals).toEqual({
      actionCount: 8,
      asyncActionCount: 0,
      derivedActionCount: 8,
      profileWithActionCount: 4
    });
  });
});
