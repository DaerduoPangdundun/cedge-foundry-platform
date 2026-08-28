import { describe, expect, it } from "vitest";

import { createDraftTownSnapshot } from "./draftTownScenario";
import { summarizeTownResidentOntologyReadiness, townResidentOntologyReadinessSignal } from "./townResidentOntologyReadiness";

describe("summarizeTownResidentOntologyReadiness", () => {
  it("reports draft residents as ontology-ready individual objects", () => {
    const snapshot = createDraftTownSnapshot(0);

    const summary = summarizeTownResidentOntologyReadiness(snapshot);

    expect(summary).toMatchObject({
      districtLinkedCount: snapshot.residentSamples.length,
      householdLinkedCount: snapshot.residentSamples.length,
      missingCount: 0,
      ontologyLinkedCount: snapshot.residentSamples.length,
      state: "ready",
      totalResidents: snapshot.residentSamples.length,
      traitReadyCount: snapshot.residentSamples.length
    });
    expect(summary.uniqueOntologyTypeCount).toBeGreaterThan(1);
  });

  it("surfaces residents that are not ready for per-person ontology tracking", () => {
    const snapshot = createDraftTownSnapshot(0);
    const firstResident = snapshot.residentSamples[0]!;
    const summary = summarizeTownResidentOntologyReadiness({
      ...snapshot,
      residentSamples: snapshot.residentSamples.map((resident) => (
        resident.id === firstResident.id
          ? {
            ...resident,
            householdId: undefined,
            ontologyTypeId: undefined,
            traits: undefined,
            workDistrictId: "missing-district"
          }
          : resident
      ))
    });

    expect(summary.state).toBe("watch");
    expect(summary.missingCount).toBe(1);
    expect(summary.missingSamples[0]).toMatchObject({
      id: firstResident.id,
      missing: ["ontologyTypeId", "household", "location links", "traits"]
    });
  });

  it("emits a decision signal for the resident ontology layer", () => {
    const summary = summarizeTownResidentOntologyReadiness(createDraftTownSnapshot(0));

    const signal = townResidentOntologyReadinessSignal(summary);

    expect(signal).toMatchObject({
      label: "Resident ontology",
      tone: "good"
    });
    expect(signal.value).toContain(`${summary.ontologyLinkedCount}/${summary.totalResidents} typed`);
  });

  it("prefers backend readiness counts while retaining local missing samples", () => {
    const snapshot = createDraftTownSnapshot(0);
    const firstResident = snapshot.residentSamples[0]!;
    const summary = summarizeTownResidentOntologyReadiness({
      ...snapshot,
      residentSamples: snapshot.residentSamples.map((resident) => (
        resident.id === firstResident.id
          ? {
            ...resident,
            householdId: undefined,
            ontologyTypeId: undefined,
            traits: undefined
          }
          : resident
      ))
    }, {
      districtLinkedCount: 9,
      householdLinkedCount: 8,
      missingCount: 4,
      ontologyLinkedCount: 7,
      state: "blocking",
      totalResidents: 10,
      traitReadyCount: 6,
      uniqueOntologyTypeCount: 3
    });

    expect(summary).toMatchObject({
      districtLinkedCount: 9,
      householdLinkedCount: 8,
      missingCount: 4,
      ontologyLinkedCount: 7,
      state: "blocking",
      totalResidents: 10,
      traitReadyCount: 6,
      uniqueOntologyTypeCount: 3
    });
    expect(summary.missingSamples[0]?.id).toBe(firstResident.id);
  });
});
