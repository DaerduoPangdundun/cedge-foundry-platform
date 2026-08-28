import { describe, expect, it } from "vitest";

import { createDraftTownSnapshot } from "./draftTownScenario";
import { buildTownResidentBehaviorIntents } from "./townResidentBehaviorIntent";
import { buildTownHouseholdIncomeSupportRecommendation, buildTownResidentReliefRecommendation, buildTownResidentRecommendations } from "./townResidentRecommendation";
import { buildTownResidentLedger } from "./townResidentLedger";
import { buildTownResidentStateViews } from "./townResidentStateView";

describe("buildTownResidentReliefRecommendation", () => {
  it("builds a resident relief branch from stressed resident samples", () => {
    const recommendation = buildTownResidentReliefRecommendation(createDraftTownSnapshot(0));

    expect(recommendation).toMatchObject({
      actionTypeId: "town.policy.resident_relief",
      confidence: 0.74,
      id: "rec-resident-relief",
      strategy: "conservative",
      title: "Resident relief"
    });
    expect(recommendation?.targetObjectIds).toEqual(expect.arrayContaining([
      expect.stringMatching(/^resident-/),
      expect.stringMatching(/^cohort-/)
    ]));
    expect(recommendation?.parameters).toMatchObject({
      focus: "stressed_residents",
      householdIds: expect.arrayContaining([expect.stringMatching(/^household-/)]),
      reliefMultiplier: 1.2
    });
    expect(recommendation?.rationale).toContain("household watch");
    expect(recommendation?.expectedUnmetDemandReduction).toBeGreaterThan(0);
  });

  it("builds a resident relief branch when household pressure leads individual pressure", () => {
    const snapshot = createDraftTownSnapshot(0);
    const household = snapshot.residentHouseholds![0]!;
    const recommendation = buildTownResidentReliefRecommendation({
      ...snapshot,
      residentHouseholds: [{
        ...household,
        careNeed: 0.78,
        resourceNeed: 0.8,
        stress: 0.82
      }],
      residentSamples: snapshot.residentSamples.map((resident) => ({
        ...resident,
        serviceNeed: 0.2,
        stress: 0.2
      }))
    });

    expect(recommendation).toMatchObject({
      actionTypeId: "town.policy.resident_relief",
      parameters: {
        householdIds: [household.id]
      }
    });
    expect(recommendation?.targetObjectIds).toContain(household.id);
  });

  it("does not build a branch when resident pressure is calm", () => {
    const snapshot = createDraftTownSnapshot(0);
    const calm = {
      ...snapshot,
      residentHouseholds: snapshot.residentHouseholds?.map((household) => ({
        ...household,
        budgetPressure: 0.2,
        careNeed: 0.2,
        resourceNeed: 0.2,
        stress: 0.2
      })),
      residentSamples: snapshot.residentSamples.map((resident) => ({
        ...resident,
        serviceNeed: 0.2,
        stress: 0.2
      }))
    };

    expect(buildTownResidentReliefRecommendation(calm)).toBeUndefined();
    expect(buildTownResidentRecommendations(calm).some((recommendation) => recommendation.actionTypeId === "town.policy.resident_relief")).toBe(false);
  });

  it("uses behavior intent priorities when building resident relief", () => {
    const snapshot = createDraftTownSnapshot(0);
    const priorityResident = snapshot.residentSamples[1]!;
    const calm = {
      ...snapshot,
      residentHouseholds: snapshot.residentHouseholds?.map((household) => ({
        ...household,
        budgetPressure: 0.2,
        careNeed: 0.2,
        resourceNeed: 0.2,
        stress: 0.2
      })),
      residentSamples: snapshot.residentSamples.map((resident) => (
        resident.id === priorityResident.id
          ? { ...resident, serviceNeed: 0.82, stress: 0.78 }
          : { ...resident, serviceNeed: 0.2, stress: 0.2 }
      ))
    };
    const behaviorIntents = buildTownResidentBehaviorIntents(
      buildTownResidentStateViews(buildTownResidentLedger(calm, []), calm.residentHouseholds)
    ).intents;

    const recommendation = buildTownResidentReliefRecommendation(calm, { behaviorIntents });

    expect(recommendation?.parameters).toMatchObject({
      residentIds: expect.arrayContaining([priorityResident.id])
    });
    expect((recommendation?.parameters.residentIds as readonly string[] | undefined)?.[0]).toBe(priorityResident.id);
    expect(recommendation?.rationale).toContain("behavior-priority residents");
  });

  it("builds a household income support branch from household economy pressure", () => {
    const snapshot = createDraftTownSnapshot(0);
    const household = snapshot.residentHouseholds![0]!;
    const recommendation = buildTownHouseholdIncomeSupportRecommendation({
      ...snapshot,
      residentHouseholds: [{
        ...household,
        budgetPressure: 0.84,
        incomeStability: 0.46
      }]
    });

    expect(recommendation).toMatchObject({
      actionTypeId: "town.policy.household_income_support",
      id: "rec-household-income-support",
      parameters: {
        householdIds: [household.id],
        supportMultiplier: 1.15
      },
      title: "Household income support"
    });
    expect(recommendation?.rationale).toContain("budget watch");
    expect(buildTownResidentRecommendations({
      ...snapshot,
      residentHouseholds: [{
        ...household,
        budgetPressure: 0.84,
        incomeStability: 0.46
      }]
    }).map((item) => item.actionTypeId)).toContain("town.policy.household_income_support");
  });

  it("includes facility bottleneck recommendations in the draft recommendation set", () => {
    const snapshot = createDraftTownSnapshot(0);
    const clinic = snapshot.facilities.find((facility) => facility.kind === "clinic")!;
    const recommendations = buildTownResidentRecommendations({
      ...snapshot,
      facilities: snapshot.facilities.map((facility) => (
        facility.id === clinic.id ? { ...facility, load: 0.9 } : facility
      )),
      resources: snapshot.resources.map((resource) => (
        resource.kind === "water" ? { ...resource, current: 0 } : { ...resource, current: resource.capacity }
      ))
    });

    expect(recommendations.map((recommendation) => recommendation.actionTypeId)).toContain("town.policy.adjust_inventory");
  });
});
