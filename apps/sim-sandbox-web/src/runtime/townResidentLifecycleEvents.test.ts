import { describe, expect, it } from "vitest";

import { createDraftTownSnapshot } from "./draftTownScenario";
import { projectTownLocalTick } from "./townLocalProjection";
import { summarizeTownResidentLifecycleEvents, townResidentLifecycleSignal } from "./townResidentLifecycleEvents";

describe("summarizeTownResidentLifecycleEvents", () => {
  it("creates baseline lifecycle events for the initial resident registry", () => {
    const snapshot = createDraftTownSnapshot(0);

    const summary = summarizeTownResidentLifecycleEvents(snapshot);

    expect(summary).toMatchObject({
      enteredCount: snapshot.residentSamples.length,
      exitedCount: 0,
      identityDriftCount: 0,
      state: "baseline"
    });
    expect(summary.events[0]).toMatchObject({
      type: "baseline",
      severity: "info"
    });
  });

  it("turns local schedule changes into lifecycle events without breaking identity", () => {
    const before = createDraftTownSnapshot(0);
    const after = projectTownLocalTick(before);

    const summary = summarizeTownResidentLifecycleEvents(after, before);

    expect(summary.enteredCount).toBe(0);
    expect(summary.exitedCount).toBe(0);
    expect(summary.identityDriftCount).toBe(0);
    expect(summary.state).toBe(summary.eventCount > 0 ? "active" : "quiet");
    expect(summary.events.every((event) => event.type !== "identity_drift")).toBe(true);
  });

  it("surfaces entered, exited, and identity drift events", () => {
    const before = createDraftTownSnapshot(0);
    const driftResident = before.residentSamples[0]!;
    const enteredResident = {
      ...before.residentSamples[1]!,
      id: "resident-new-arrival",
      name: "New arrival",
      ontologyTypeId: "ontology:worker"
    };
    const after = {
      ...before,
      tick: before.tick + 1,
      residentSamples: [
        ...before.residentSamples.slice(0, -1).map((resident) => (
          resident.id === driftResident.id
            ? { ...resident, ontologyTypeId: "ontology:rewritten" }
            : resident
        )),
        enteredResident
      ]
    };

    const summary = summarizeTownResidentLifecycleEvents(after, before);

    expect(summary).toMatchObject({
      enteredCount: 1,
      exitedCount: 1,
      identityDriftCount: 1,
      state: "risk"
    });
    expect(summary.events.map((event) => event.type)).toEqual(expect.arrayContaining(["entered", "exited", "identity_drift"]));
  });

  it("emits a decision signal for lifecycle activity", () => {
    const before = createDraftTownSnapshot(0);
    const after = projectTownLocalTick(before);
    const summary = summarizeTownResidentLifecycleEvents(after, before);

    const signal = townResidentLifecycleSignal(summary);

    expect(signal.label).toBe("Resident lifecycle");
    expect(signal.value).toContain(`${summary.eventCount} events`);
  });

  it("prefers backend lifecycle counts while retaining local events", () => {
    const before = createDraftTownSnapshot(0);
    const after = projectTownLocalTick(before);

    const summary = summarizeTownResidentLifecycleEvents(after, before, {
      enteredCount: 1,
      eventCount: 4,
      exitedCount: 1,
      identityDriftCount: 0,
      movedCount: 2,
      phaseChangedCount: 1,
      state: "risk"
    });

    expect(summary).toMatchObject({
      enteredCount: 1,
      eventCount: 4,
      exitedCount: 1,
      movedCount: 2,
      phaseChangedCount: 1,
      state: "risk"
    });
    expect(Array.isArray(summary.events)).toBe(true);
  });
});
