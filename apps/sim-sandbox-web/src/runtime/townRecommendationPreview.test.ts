import { describe, expect, it } from "vitest";

import { createDraftTownSnapshot } from "./draftTownScenario";
import { buildTownResidentReliefRecommendation } from "./townResidentRecommendation";
import { previewTownRecommendation } from "./townRecommendationPreview";
import type { TownRecommendation, TownSimulationSnapshot } from "./townSimulationTypes";

describe("previewTownRecommendation", () => {
  it("scores a high-relief recommendation as strong", () => {
    const preview = previewTownRecommendation(snapshotWithStress([0.8, 0.7]), recommendation({
      confidence: 0.82,
      expectedUnmetDemandReduction: 2,
      estimatedCost: 4,
      strategy: "aggressive"
    }));

    expect(preview.verdict).toBe("strong");
    expect(preview.projectedRelief).toBe(2);
    expect(preview.cost).toBe(4);
  });

  it("keeps costly low-relief recommendations below strong", () => {
    const preview = previewTownRecommendation(snapshotWithStress([0.8, 0.7]), recommendation({
      confidence: 0.44,
      expectedUnmetDemandReduction: 0.1,
      estimatedCost: 120,
      strategy: "buffer"
    }));

    expect(preview.verdict).toBe("weak");
  });

  it("uses backend priority score when recommendation evidence provides one", () => {
    const preview = previewTownRecommendation(snapshotWithStress([0.8, 0.7]), {
      ...recommendation({
        confidence: 0.44,
        expectedUnmetDemandReduction: 0.1,
        estimatedCost: 120,
        strategy: "buffer"
      }),
      evidenceSource: "proposal_evidence",
      priorityScore: 0.81
    });

    expect(preview.score).toBe(0.81);
    expect(preview.source).toBe("backend_evidence");
    expect(preview.verdict).toBe("strong");
  });

  it("scores resident relief against resident pressure instead of district pressure", () => {
    const snapshot = createDraftTownSnapshot(0);
    const recommendation = buildTownResidentReliefRecommendation(snapshot)!;
    const preview = previewTownRecommendation(snapshot, recommendation);

    expect(preview.label).toBe("conservative preview");
    expect(preview.projectedRelief).toBeCloseTo(recommendation.expectedUnmetDemandReduction ?? 0, 3);
    expect(preview.score).toBeGreaterThan(0.42);
    expect(preview.verdict).not.toBe("weak");
  });
});

function snapshotWithStress(stress: readonly number[]): TownSimulationSnapshot {
  const fallback = createDraftTownSnapshot(0);
  return {
    ...fallback,
    districts: fallback.districts.map((district, index) => ({
      ...district,
      stress: stress[index] ?? district.stress
    }))
  };
}

function recommendation(input: {
  readonly confidence: number;
  readonly estimatedCost: number;
  readonly expectedUnmetDemandReduction: number;
  readonly strategy: TownRecommendation["strategy"];
}): TownRecommendation {
  return {
    actionTypeId: "town.policy.adjust_services",
    confidence: input.confidence,
    estimatedCost: input.estimatedCost,
    expectedUnmetDemandAfter: 0,
    expectedUnmetDemandReduction: input.expectedUnmetDemandReduction,
    id: `rec-${input.strategy}`,
    parameters: {},
    rationale: "Preview this action.",
    strategy: input.strategy,
    targetObjectIds: ["utility"],
    title: "Preview action"
  };
}
