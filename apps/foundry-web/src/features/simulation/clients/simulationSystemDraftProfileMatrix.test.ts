import { describe, expect, it } from "vitest";
import {
  buildSimulationSystemDraftProfileCapabilityMatrix,
  evaluateSimulationSystemDraftFixturePreviews
} from ".";
import type { SimulationSystemDraftFixtureEvaluationSet } from "./simulationSystemDraftFixtureEvaluation";
import type { SimulationSystemDraftFixturePreviewEvaluation } from "./simulationSystemDraftFixtureEvaluation";

describe("simulationSystemDraftProfileMatrix", () => {
  it("builds a capability matrix from fixture preview evaluations", () => {
    const matrix = buildSimulationSystemDraftProfileCapabilityMatrix(
      evaluateSimulationSystemDraftFixturePreviews()
    );

    expect(matrix.profiles.map((profile) => profile.profile)).toEqual([
      "city",
      "operations",
      "quality",
      "throughput"
    ]);
    expect(matrix.profiles).toMatchObject([
      {
        blockedCount: 0,
        fixtureCount: 1,
        fixtureKeys: ["city_block"],
        highestLevel: "derived_ready",
        profile: "city",
        requiredCapability: "derived_ready",
        requiredSurfaces: ["runtime", "store", "rollups", "spatial"]
      },
      {
        blockedCount: 0,
        fixtureCount: 1,
        fixtureKeys: ["inventory_ops"],
        highestLevel: "basic_ready",
        profile: "operations",
        requiredCapability: "basic_ready",
        requiredSurfaces: ["runtime", "store"]
      },
      {
        blockedCount: 0,
        fixtureCount: 1,
        fixtureKeys: ["pipeline_table_extraction"],
        highestLevel: "async_ready",
        profile: "quality",
        requiredCapability: "async_ready",
        requiredSurfaces: ["runtime", "store", "proposal_evidence", "workers"]
      },
      {
        blockedCount: 0,
        fixtureCount: 1,
        fixtureKeys: ["throughput_line"],
        highestLevel: "derived_ready",
        profile: "throughput",
        requiredCapability: "derived_ready",
        requiredSurfaces: ["runtime", "store", "rollups"]
      }
    ]);
    expect(matrix.totals).toEqual({
      asyncProfileCount: 1,
      basicProfileCount: 1,
      blockedProfileCount: 0,
      derivedProfileCount: 2,
      profileCount: 4
    });
  });

  it("keeps blocked profile counts separate from required capability", () => {
    const matrix = buildSimulationSystemDraftProfileCapabilityMatrix({
      items: [
        evaluation({
          key: "inventory_ops",
          profile: "operations",
          requiredSurfaces: ["runtime", "store"],
          status: "ready"
        }),
        evaluation({
          adapterIssues: ["bad source"],
          hasAsyncEvidenceReads: true,
          hasDerivedEvidenceReads: true,
          key: "pipeline_table_extraction",
          profile: "operations",
          requiredSurfaces: ["runtime", "store", "workers"],
          status: "blocked"
        })
      ],
      totals: {
        asyncFixtureCount: 1,
        derivedEvidenceFixtureCount: 1,
        fixtureCount: 2,
        maxStepCount: 10,
        mutatingStepCount: 6,
        readOnlyStepCount: 11,
        requestIssueCount: 0,
        requiredSurfaces: ["runtime", "store", "workers"],
        workerWriteFixtureCount: 0,
        workerWriteStepCount: 0
      }
    });

    expect(matrix.profiles).toEqual([{
      blockedCount: 1,
      fixtureCount: 2,
      fixtureKeys: ["inventory_ops", "pipeline_table_extraction"],
      highestLevel: "basic_ready",
      profile: "operations",
      requiredCapability: "async_ready",
      requiredSurfaces: ["runtime", "store", "workers"]
    }]);
    expect(matrix.totals).toEqual({
      asyncProfileCount: 0,
      basicProfileCount: 1,
      blockedProfileCount: 1,
      derivedProfileCount: 0,
      profileCount: 1
    });
  });
});

function evaluation(
  overrides: Partial<SimulationSystemDraftFixturePreviewEvaluation>
): SimulationSystemDraftFixturePreviewEvaluation {
  return {
    adapterIssueCount: overrides.adapterIssues?.length ?? 0,
    adapterIssues: [],
    description: "fixture",
    hasAsyncEvidenceReads: false,
    hasDerivedEvidenceReads: false,
    key: "inventory_ops",
    mutatingStepCount: 3,
    profile: "operations",
    readOnlyStepCount: 4,
    requestIssueCount: 0,
    requiredSurfaces: ["runtime", "store"],
    scenarioId: "scenario",
    sourceSystemId: "system",
    status: "ready",
    stepCount: 7,
    workerWriteStepCount: 0,
    ...overrides
  };
}
