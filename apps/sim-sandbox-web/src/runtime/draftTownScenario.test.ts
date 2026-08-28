import { describe, expect, it } from "vitest";

import { createDraftTownSnapshot } from "./draftTownScenario";

describe("createDraftTownSnapshot", () => {
  it("keeps the draft town snapshot inside stable resource bounds", () => {
    const snapshot = createDraftTownSnapshot(42);

    expect(snapshot.source.authority).toBe("client_projection");
    expect(snapshot.districts.length).toBeGreaterThan(3);
    expect(snapshot.flows.length).toBeGreaterThan(2);

    for (const resource of snapshot.resources) {
      expect(resource.current).toBeGreaterThanOrEqual(0);
      expect(resource.current).toBeLessThanOrEqual(resource.capacity);
    }
  });

  it("advances tick and flow progress from elapsed time", () => {
    const first = createDraftTownSnapshot(1);
    const next = createDraftTownSnapshot(11);

    expect(next.tick).toBeGreaterThan(first.tick);
    expect(next.flows[0]?.progress).not.toBe(first.flows[0]?.progress);
  });

  it("creates resident cohorts as an ontology-ready population layer", () => {
    const snapshot = createDraftTownSnapshot(7);

    expect(snapshot.residentCohorts.length).toBeGreaterThan(3);
    expect(snapshot.residentCohorts.every((cohort) => cohort.objectTypeId === "town_resident_cohort")).toBe(true);
    expect(snapshot.residentCohorts.every((cohort) => snapshot.districts.some((district) => district.id === cohort.districtId))).toBe(true);
    expect(snapshot.residentCohorts.reduce((sum, cohort) => sum + cohort.size, 0)).toBeGreaterThan(0);
    expect(snapshot.residentCohorts.every((cohort) => cohort.health >= 0 && cohort.health <= 1 && cohort.stress >= 0 && cohort.stress <= 1)).toBe(true);
  });

  it("creates stable resident samples for individual tracking", () => {
    const snapshot = createDraftTownSnapshot(7);
    const first = snapshot.residentSamples[0]!;

    expect(snapshot.residentSamples.length).toBeGreaterThan(snapshot.residentCohorts.length);
    expect(first).toMatchObject({
      cohortId: "cohort-worker-north-homes",
      id: "resident-worker-north-homes-1",
      objectTypeId: "town_resident_sample",
      ontologyTypeId: "ontology:worker",
      traits: expect.objectContaining({
        behaviorSeed: expect.any(Number),
        resourcePriority: expect.any(String),
        tags: expect.arrayContaining(["worker"])
      })
    });
    expect(first.traits).toEqual(createDraftTownSnapshot(7).residentSamples[0]?.traits);
    expect(snapshot.residentSamples.every((resident) => snapshot.residentCohorts.some((cohort) => cohort.id === resident.cohortId))).toBe(true);
    expect(snapshot.residentSamples.every((resident) => resident.health >= 0 && resident.health <= 1 && resident.stress >= 0 && resident.stress <= 1)).toBe(true);
  });

  it("creates household anchors for resident-level tracking", () => {
    const snapshot = createDraftTownSnapshot(7);
    const households = snapshot.residentHouseholds ?? [];
    const first = households[0]!;

    expect(households.length).toBeGreaterThan(0);
    expect(first).toMatchObject({
      objectTypeId: "town_resident_household",
      homeDistrictId: expect.any(String),
      residentIds: expect.arrayContaining([expect.any(String)])
    });
    expect(snapshot.residentSamples.every((resident) => (
      resident.householdId && households.some((household) => household.id === resident.householdId && household.residentIds.includes(resident.id))
    ))).toBe(true);
    expect(households.every((household) => household.careNeed >= 0 && household.careNeed <= 1 && household.stress >= 0 && household.stress <= 1)).toBe(true);
  });

  it("adds resident relief as a draft recommendation when residents need attention", () => {
    const snapshot = createDraftTownSnapshot(0);

    expect(snapshot.recommendations).toEqual(expect.arrayContaining([
      expect.objectContaining({
        actionTypeId: "town.policy.resident_relief",
        id: "rec-resident-relief",
        title: "Resident relief"
      })
    ]));
    expect(snapshot.recommendations.every((recommendation) => recommendation.targetObjectIds.length > 0)).toBe(true);
  });
});
