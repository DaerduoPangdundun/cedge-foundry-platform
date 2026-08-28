import { describe, expect, it } from "vitest";

import { createDraftTownSnapshot } from "./draftTownScenario";
import { summarizeTownActionImpact } from "./townActionImpact";
import type { TownSimulationSnapshot } from "./townSimulationTypes";

describe("summarizeTownActionImpact", () => {
  it("summarizes resource and stress changes after an action", () => {
    const before = snapshotWith({
      resources: [40, 30],
      stress: [0.8, 0.4],
      tick: 3
    });
    const after = snapshotWith({
      resources: [52, 31],
      stress: [0.42, 0.35],
      tick: 4
    });

    const impact = summarizeTownActionImpact(before, after, "Conservative service lift");

    expect(impact.tickFrom).toBe(3);
    expect(impact.tickTo).toBe(4);
    expect(impact.resourceDelta).toBe(13);
    expect(impact.stressDelta).toBe(-0.43);
    expect(impact.strainedDistrictDelta).toBe(-1);
    expect(impact.verdict).toBe("improved");
  });

  it("marks tradeoffs as mixed when resources rise but stress also rises", () => {
    const before = snapshotWith({
      resources: [40],
      stress: [0.3],
      tick: 1
    });
    const after = snapshotWith({
      resources: [45],
      stress: [0.6],
      tick: 2
    });

    expect(summarizeTownActionImpact(before, after, "Aggressive surge").verdict).toBe("mixed");
  });

  it("summarizes resident-level impact even when district totals are flat", () => {
    const before = snapshotWith({
      residentNeed: [0.8, 0.42],
      residentStress: [0.72, 0.5],
      resources: [40],
      stress: [0.4],
      tick: 1
    });
    const after = snapshotWith({
      residentNeed: [0.62, 0.4],
      residentStress: [0.58, 0.46],
      resources: [40],
      stress: [0.4],
      tick: 2
    });

    const impact = summarizeTownActionImpact(before, after, "Resident support");

    expect(impact.residentStressDelta).toBe(-0.18);
    expect(impact.residentServiceNeedDelta).toBe(-0.2);
    expect(impact.residentImpactTraces?.[0]).toMatchObject({
      name: before.residentSamples[0]?.name,
      serviceNeedDelta: -0.18,
      stressDelta: -0.14
    });
    expect(impact.strainedResidentDelta).toBe(-1);
    expect(impact.verdict).toBe("improved");
  });

  it("keeps backend resident care effectiveness on action impact", () => {
    const before = snapshotWith({
      resources: [40],
      stress: [0.4],
      tick: 1
    });
    const after = snapshotWith({
      resources: [40],
      stress: [0.4],
      tick: 2
    });

    const impact = summarizeTownActionImpact(before, after, "Backend resident outcome", {
      backendResidentCareEffectiveness: {
        affectedTargets: 3,
        improvedTargets: 2,
        runsWithOutcome: 1,
        serviceNeedDelta: -0.31,
        state: "mixed",
        stressDelta: -0.27,
        worsenedTargets: 0
      }
    });

    expect(impact.residentCareEffectiveness).toMatchObject({
      affectedTargets: 3,
      improvedTargets: 2,
      serviceNeedDelta: -0.31,
      state: "mixed",
      stressDelta: -0.27
    });
  });

  it("records resident lifecycle events across the action", () => {
    const before = snapshotWith({
      resources: [40],
      stress: [0.4],
      tick: 1
    });
    const movingResident = before.residentSamples[0]!;
    const after = {
      ...snapshotWith({
        resources: [40],
        stress: [0.4],
        tick: 2
      }),
      residentSamples: before.residentSamples.map((resident) => (
        resident.id === movingResident.id
          ? { ...resident, currentDistrictId: "market-core", routinePhase: "work" as const }
          : resident
      ))
    };

    const impact = summarizeTownActionImpact(before, after, "Resident route update");

    expect(impact.residentLifecycleEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({
        residentId: movingResident.id,
        type: "moved"
      }),
      expect.objectContaining({
        residentId: movingResident.id,
        type: "phase_changed"
      })
    ]));
  });

  it("records dossier review lifecycle events for reviewed residents", () => {
    const before = snapshotWith({
      resources: [40],
      stress: [0.4],
      tick: 1
    });
    const reviewedResident = before.residentSamples[0]!;
    const after = snapshotWith({
      resources: [40],
      stress: [0.4],
      tick: 2
    });

    const impact = summarizeTownActionImpact(before, after, "Dossier review", {
      dossierReviewResidentIds: [reviewedResident.id]
    });

    expect(impact.residentLifecycleEvents?.[0]).toMatchObject({
      detail: "Dossier review reviewed resident dossier",
      residentId: reviewedResident.id,
      severity: "info",
      type: "dossier_reviewed"
    });
  });

  it("summarizes household-level impact across the action", () => {
    const before = snapshotWith({
      householdBudgetPressure: [0.62, 0.28],
      householdCareNeed: [0.8, 0.4],
      householdIncomeStability: [0.42, 0.72],
      householdResourceNeed: [0.7, 0.35],
      householdStress: [0.76, 0.42],
      resources: [40],
      stress: [0.4],
      tick: 1
    });
    const after = snapshotWith({
      householdBudgetPressure: [0.48, 0.26],
      householdCareNeed: [0.5, 0.36],
      householdIncomeStability: [0.5, 0.74],
      householdResourceNeed: [0.5, 0.33],
      householdStress: [0.52, 0.4],
      resources: [40],
      stress: [0.4],
      tick: 2
    });

    const impact = summarizeTownActionImpact(before, after, "Household relief");

    expect(impact.householdStressDelta).toBe(-0.26);
    expect(impact.householdBudgetPressureDelta).toBe(-0.16);
    expect(impact.householdCareNeedDelta).toBe(-0.34);
    expect(impact.householdIncomeStabilityDelta).toBe(0.1);
    expect(impact.householdResourceNeedDelta).toBe(-0.22);
    expect(impact.householdImpactTraces?.[0]).toMatchObject({
      name: before.residentHouseholds?.[0]?.name,
      budgetPressureDelta: -0.14,
      careNeedDelta: -0.3,
      incomeStabilityDelta: 0.08,
      resourceNeedDelta: -0.2,
      stressDelta: -0.24
    });
    expect(impact.strainedHouseholdDelta).toBe(-1);
    expect(impact.verdict).toBe("improved");
  });

  it("keeps household economy relief visible as a resource tradeoff", () => {
    const before = snapshotWith({
      householdBudgetPressure: [0.72],
      householdIncomeStability: [0.44],
      resources: [80],
      stress: [0.4],
      tick: 1
    });
    const after = snapshotWith({
      householdBudgetPressure: [0.62],
      householdIncomeStability: [0.5],
      resources: [73],
      stress: [0.4],
      tick: 2
    });

    const impact = summarizeTownActionImpact(before, after, "Household income support");

    expect(impact.resourceDelta).toBe(-7);
    expect(impact.householdBudgetPressureDelta).toBe(-0.1);
    expect(impact.householdIncomeStabilityDelta).toBe(0.06);
    expect(impact.verdict).toBe("mixed");
  });
});

function snapshotWith(input: {
  readonly householdBudgetPressure?: readonly number[];
  readonly householdCareNeed?: readonly number[];
  readonly householdIncomeStability?: readonly number[];
  readonly householdResourceNeed?: readonly number[];
  readonly householdStress?: readonly number[];
  readonly residentNeed?: readonly number[];
  readonly residentStress?: readonly number[];
  readonly resources: readonly number[];
  readonly stress: readonly number[];
  readonly tick: number;
}): TownSimulationSnapshot {
  const fallback = createDraftTownSnapshot(0);
  return {
    ...fallback,
    tick: input.tick,
    resources: fallback.resources.map((resource, index) => ({
      ...resource,
      current: input.resources[index] ?? resource.current
    })),
    districts: fallback.districts.map((district, index) => ({
      ...district,
      stress: input.stress[index] ?? district.stress
    })),
    residentSamples: fallback.residentSamples.map((resident, index) => ({
      ...resident,
      serviceNeed: input.residentNeed?.[index] ?? resident.serviceNeed,
      stress: input.residentStress?.[index] ?? resident.stress
    })),
    residentHouseholds: fallback.residentHouseholds?.map((household, index) => ({
      ...household,
      budgetPressure: input.householdBudgetPressure?.[index] ?? household.budgetPressure,
      careNeed: input.householdCareNeed?.[index] ?? household.careNeed,
      incomeStability: input.householdIncomeStability?.[index] ?? household.incomeStability,
      resourceNeed: input.householdResourceNeed?.[index] ?? household.resourceNeed,
      stress: input.householdStress?.[index] ?? household.stress
    }))
  };
}
