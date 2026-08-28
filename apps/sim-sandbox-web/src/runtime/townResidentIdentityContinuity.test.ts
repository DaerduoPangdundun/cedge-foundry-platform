import { describe, expect, it } from "vitest";

import { createDraftTownSnapshot } from "./draftTownScenario";
import { summarizeTownResidentIdentityContinuity, townResidentIdentityContinuitySignal } from "./townResidentIdentityContinuity";
import { projectTownLocalTick } from "./townLocalProjection";

describe("summarizeTownResidentIdentityContinuity", () => {
  it("treats the first resident snapshot as a baseline registry", () => {
    const snapshot = createDraftTownSnapshot(0);

    const summary = summarizeTownResidentIdentityContinuity(snapshot);

    expect(summary).toMatchObject({
      enteredCount: snapshot.residentSamples.length,
      retainedCount: 0,
      state: "baseline",
      totalResidents: snapshot.residentSamples.length
    });
    expect(summary.samples[0]?.reason).toBe("baseline identity");
  });

  it("keeps resident identities stable across a local tick", () => {
    const before = createDraftTownSnapshot(0);
    const after = projectTownLocalTick(before);

    const summary = summarizeTownResidentIdentityContinuity(after, before);

    expect(summary).toMatchObject({
      enteredCount: 0,
      exitedCount: 0,
      ontologyChangedCount: 0,
      retainedCount: before.residentSamples.length,
      state: "stable",
      totalResidents: before.residentSamples.length,
      traitSeedChangedCount: 0
    });
    expect(summary.phaseChangedCount).toBeGreaterThanOrEqual(0);
  });

  it("marks ontology and trait seed drift as broken identity continuity", () => {
    const before = createDraftTownSnapshot(0);
    const resident = before.residentSamples[0]!;
    const after = {
      ...before,
      tick: before.tick + 1,
      residentSamples: before.residentSamples.map((candidate) => (
        candidate.id === resident.id
          ? {
            ...candidate,
            ontologyTypeId: "ontology:rewritten",
            traits: candidate.traits ? { ...candidate.traits, behaviorSeed: candidate.traits.behaviorSeed + 1 } : candidate.traits
          }
          : candidate
      ))
    };

    const summary = summarizeTownResidentIdentityContinuity(after, before);

    expect(summary).toMatchObject({
      ontologyChangedCount: 1,
      state: "broken",
      traitSeedChangedCount: 1
    });
    expect(summary.samples[0]).toMatchObject({
      id: resident.id,
      reason: "ontology, trait seed"
    });
  });

  it("emits a decision signal for resident identity continuity", () => {
    const before = createDraftTownSnapshot(0);
    const after = projectTownLocalTick(before);
    const summary = summarizeTownResidentIdentityContinuity(after, before);

    const signal = townResidentIdentityContinuitySignal(summary);

    expect(signal).toMatchObject({
      label: "Resident identity",
      tone: "good"
    });
    expect(signal.value).toContain(`${before.residentSamples.length}/${before.residentSamples.length} retained`);
  });

  it("prefers backend continuity counts while retaining local samples", () => {
    const before = createDraftTownSnapshot(0);
    const after = projectTownLocalTick(before);

    const summary = summarizeTownResidentIdentityContinuity(after, before, {
      enteredCount: 1,
      exitedCount: 1,
      householdChangedCount: 0,
      locationChangedCount: 2,
      ontologyChangedCount: 0,
      phaseChangedCount: 2,
      retainedCount: 8,
      state: "watch",
      totalResidents: 9,
      traitSeedChangedCount: 0
    });

    expect(summary).toMatchObject({
      enteredCount: 1,
      exitedCount: 1,
      locationChangedCount: 2,
      phaseChangedCount: 2,
      retainedCount: 8,
      state: "watch",
      totalResidents: 9
    });
    expect(summary.samples.length).toBeGreaterThanOrEqual(0);
  });
});
