import { describe, expect, it } from "vitest";
import {
  analyzeSimulationSystemDraftProfileGaps,
  buildSimulationSystemDraftProfileCapabilityMatrix,
  evaluateSimulationSystemDraftFixturePreviews
} from ".";
import type { SimulationSystemDraftProfileCapabilityMatrix } from "./simulationSystemDraftProfileMatrix";

describe("simulationSystemDraftProfileGapAnalysis", () => {
  it("finds profile gaps toward async-ready capability", () => {
    const matrix = buildSimulationSystemDraftProfileCapabilityMatrix(
      evaluateSimulationSystemDraftFixturePreviews()
    );

    const analysis = analyzeSimulationSystemDraftProfileGaps(matrix);

    expect(analysis.targetLevel).toBe("async_ready");
    expect(analysis.gaps.map((gap) => ({
      currentLevel: gap.currentLevel,
      missingCapabilities: gap.missingCapabilities,
      missingSurfaces: gap.missingSurfaces,
      profile: gap.profile
    }))).toEqual([
      {
        currentLevel: "derived_ready",
        missingCapabilities: ["async_ready"],
        missingSurfaces: ["proposal_evidence", "workers", "replay_evidence"],
        profile: "city"
      },
      {
        currentLevel: "basic_ready",
        missingCapabilities: ["derived_ready", "async_ready"],
        missingSurfaces: ["rollups", "spatial", "proposal_evidence", "workers", "replay_evidence"],
        profile: "operations"
      },
      {
        currentLevel: "async_ready",
        missingCapabilities: [],
        missingSurfaces: ["rollups", "spatial", "replay_evidence"],
        profile: "quality"
      },
      {
        currentLevel: "derived_ready",
        missingCapabilities: ["async_ready"],
        missingSurfaces: ["spatial", "proposal_evidence", "workers", "replay_evidence"],
        profile: "throughput"
      }
    ]);
    expect(analysis.totals).toEqual({
      blockedProfileCount: 0,
      gapProfileCount: 4,
      missingSurfaceCount: 5,
      profileCount: 4
    });
  });

  it("can target derived-ready as an intermediate upgrade", () => {
    const matrix = buildSimulationSystemDraftProfileCapabilityMatrix(
      evaluateSimulationSystemDraftFixturePreviews()
    );

    const analysis = analyzeSimulationSystemDraftProfileGaps(matrix, "derived_ready");

    expect(analysis.gaps.map((gap) => ({
      missingCapabilities: gap.missingCapabilities,
      missingSurfaces: gap.missingSurfaces,
      profile: gap.profile
    }))).toEqual([
      {
        missingCapabilities: [],
        missingSurfaces: ["proposal_evidence"],
        profile: "city"
      },
      {
        missingCapabilities: ["derived_ready"],
        missingSurfaces: ["rollups", "spatial", "proposal_evidence"],
        profile: "operations"
      },
      {
        missingCapabilities: [],
        missingSurfaces: ["rollups", "spatial"],
        profile: "quality"
      },
      {
        missingCapabilities: [],
        missingSurfaces: ["spatial", "proposal_evidence"],
        profile: "throughput"
      }
    ]);
    expect(analysis.totals).toMatchObject({
      gapProfileCount: 4,
      missingSurfaceCount: 3
    });
  });

  it("preserves blocked profile counts from the capability matrix", () => {
    const analysis = analyzeSimulationSystemDraftProfileGaps(blockedMatrix());

    expect(analysis.gaps).toEqual([{
      currentLevel: "basic_ready",
      fixtureKeys: ["inventory_ops", "pipeline_table_extraction"],
      missingCapabilities: ["derived_ready", "async_ready"],
      missingSurfaces: ["rollups", "spatial", "proposal_evidence", "replay_evidence"],
      profile: "operations",
      targetLevel: "async_ready"
    }]);
    expect(analysis.totals).toEqual({
      blockedProfileCount: 1,
      gapProfileCount: 1,
      missingSurfaceCount: 4,
      profileCount: 1
    });
  });
});

function blockedMatrix(): SimulationSystemDraftProfileCapabilityMatrix {
  return {
    profiles: [{
      blockedCount: 1,
      fixtureCount: 2,
      fixtureKeys: ["inventory_ops", "pipeline_table_extraction"],
      highestLevel: "basic_ready",
      profile: "operations",
      requiredCapability: "async_ready",
      requiredSurfaces: ["runtime", "store", "workers"]
    }],
    totals: {
      asyncProfileCount: 0,
      basicProfileCount: 1,
      blockedProfileCount: 1,
      derivedProfileCount: 0,
      profileCount: 1
    }
  };
}
