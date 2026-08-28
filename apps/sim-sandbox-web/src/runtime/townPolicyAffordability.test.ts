import { describe, expect, it } from "vitest";

import { createDraftTownSnapshot } from "./draftTownScenario";
import { summarizeTownPolicyAffordability, townPolicyAffordabilitySignal } from "./townPolicyAffordability";
import type { TownRecommendation } from "./townSimulationTypes";

describe("summarizeTownPolicyAffordability", () => {
  it("uses backend affordability summary when the API snapshot provides it", () => {
    const summary = summarizeTownPolicyAffordability({
      ...snapshotWith({
        budgetCurrent: 6,
        recommendations: [
          recommendation("income", 12)
        ]
      }),
      policyAffordability: {
        affordableCount: 1,
        budgetCurrent: 200,
        budgetWarningLevel: 24,
        recommendationCount: 1,
        state: "clear",
        topCost: 12,
        totalCost: 12,
        unaffordableCount: 0
      }
    });

    expect(summary).toMatchObject({
      budgetCurrent: 200,
      state: "clear",
      unaffordableCount: 0
    });
  });

  it("marks recommendations clear when budget can cover policy costs", () => {
    const summary = summarizeTownPolicyAffordability(snapshotWith({
      budgetCurrent: 220,
      recommendations: [
        recommendation("income", 12),
        recommendation("inventory", 8)
      ]
    }));

    expect(summary).toMatchObject({
      affordableCount: 2,
      recommendationCount: 2,
      state: "clear",
      topCost: 12,
      totalCost: 20,
      unaffordableCount: 0
    });
    expect(townPolicyAffordabilitySignal(summary)).toEqual({
      label: "Policy budget",
      tone: "good",
      value: "clear:2/2 affordable / cost 20 / budget 220"
    });
  });

  it("warns when policy options consume a large share of budget", () => {
    const summary = summarizeTownPolicyAffordability(snapshotWith({
      budgetCurrent: 40,
      recommendations: [
        recommendation("income", 12),
        recommendation("inventory", 8)
      ]
    }));

    expect(summary.state).toBe("watch");
    expect(townPolicyAffordabilitySignal(summary).tone).toBe("neutral");
  });

  it("marks policy budget critical when a recommendation is unaffordable", () => {
    const summary = summarizeTownPolicyAffordability(snapshotWith({
      budgetCurrent: 6,
      recommendations: [
        recommendation("income", 12),
        recommendation("inventory", 4)
      ]
    }));

    expect(summary.state).toBe("critical");
    expect(summary.unaffordableCount).toBe(1);
    expect(townPolicyAffordabilitySignal(summary).tone).toBe("warn");
  });
});

function snapshotWith(input: {
  readonly budgetCurrent: number;
  readonly recommendations: readonly TownRecommendation[];
}) {
  const snapshot = createDraftTownSnapshot(0);
  return {
    ...snapshot,
    recommendations: input.recommendations,
    resources: snapshot.resources.map((resource) => (
      resource.kind === "budget"
        ? { ...resource, current: input.budgetCurrent, capacity: 240, warningAt: 0.1 }
        : resource
    ))
  };
}

function recommendation(id: string, estimatedCost: number): TownRecommendation {
  return {
    actionTypeId: "town.policy.household_income_support",
    confidence: 0.7,
    estimatedCost,
    expectedUnmetDemandReduction: 1,
    id,
    parameters: {},
    rationale: "Test affordability.",
    strategy: "conservative",
    targetObjectIds: [],
    title: id
  };
}
