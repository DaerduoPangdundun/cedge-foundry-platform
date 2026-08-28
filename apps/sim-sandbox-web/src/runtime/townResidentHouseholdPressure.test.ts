import { describe, expect, it } from "vitest";

import { createDraftTownSnapshot } from "./draftTownScenario";
import { summarizeTownResidentHouseholdPressure, townResidentHouseholdPressureSignal } from "./townResidentHouseholdPressure";

describe("summarizeTownResidentHouseholdPressure", () => {
  it("surfaces strained households as decision pressure", () => {
    const snapshot = createDraftTownSnapshot(0);
    const household = snapshot.residentHouseholds![0]!;
    const summary = summarizeTownResidentHouseholdPressure({
      ...snapshot,
      residentHouseholds: [{
        ...household,
        budgetPressure: 0.3,
        careNeed: 0.86,
        resourceNeed: 0.78,
        stress: 0.82
      }]
    });

    expect(summary.queueState).toBe("critical");
    expect(summary.criticalCount).toBe(1);
    expect(summary.topItems[0]).toMatchObject({
      id: household.id,
      memberCount: household.residentIds.length,
      reason: "household stress",
      status: "critical"
    });
    expect(townResidentHouseholdPressureSignal(summary)).toMatchObject({
      label: "Households",
      tone: "warn"
    });
  });

  it("treats household budget pressure as decision pressure", () => {
    const snapshot = createDraftTownSnapshot(0);
    const household = snapshot.residentHouseholds![0]!;
    const summary = summarizeTownResidentHouseholdPressure({
      ...snapshot,
      residentHouseholds: [{
        ...household,
        budgetPressure: 0.92,
        careNeed: 0.2,
        resourceNeed: 0.2,
        stress: 0.2
      }],
      residentSamples: snapshot.residentSamples.map((resident) => ({
        ...resident,
        serviceNeed: 0.2,
        stress: 0.2
      }))
    });

    expect(summary.queueState).toBe("critical");
    expect(summary.topItems[0]).toMatchObject({
      id: household.id,
      reason: "budget pressure",
      status: "critical"
    });
  });

  it("stays clear when household and member pressure are calm", () => {
    const snapshot = createDraftTownSnapshot(0);
    const summary = summarizeTownResidentHouseholdPressure({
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
    });

    expect(summary.queueState).toBe("clear");
    expect(summary.topItems).toEqual([]);
    expect(townResidentHouseholdPressureSignal(summary)).toEqual({
      label: "Households",
      tone: "good",
      value: `clear:${summary.householdCount} tracked`
    });
  });

  it("prefers backend pressure counts while retaining local household items", () => {
    const snapshot = createDraftTownSnapshot(0);
    const household = snapshot.residentHouseholds![0]!;
    const summary = summarizeTownResidentHouseholdPressure({
      ...snapshot,
      residentHouseholds: [{
        ...household,
        careNeed: 0.86,
        resourceNeed: 0.78,
        stress: 0.82
      }]
    }, {
      criticalCount: 0,
      householdCount: 7,
      queueState: "watch",
      watchCount: 2
    });

    expect(summary).toMatchObject({
      criticalCount: 0,
      householdCount: 7,
      queueState: "watch",
      watchCount: 2
    });
    expect(summary.topItems[0]?.id).toBe(household.id);
  });
});
