import { describe, expect, it } from "vitest";

import { createDraftTownSnapshot } from "./draftTownScenario";
import { summarizeTownResidentRenderLayer, townResidentRenderLayerSignal } from "./townResidentRenderLayer";

describe("summarizeTownResidentRenderLayer", () => {
  it("summarizes resident point counts and visible kinds", () => {
    const snapshot = createDraftTownSnapshot(0);
    const summary = summarizeTownResidentRenderLayer(snapshot, []);

    expect(summary.label).toBe(`${snapshot.residentSamples.length} resident points`);
    expect(summary.totalResidents).toBe(snapshot.residentSamples.length);
    expect(summary.activeResidents).toBe(snapshot.residentSamples.filter((resident) => resident.routinePhase === "service" || resident.routinePhase === "commute").length);
    expect(summary.stressWatchResidents).toBe(snapshot.residentSamples.filter((resident) => resident.stress > 0.66).length);
    expect(summary.serviceNeedWatchResidents).toBe(snapshot.residentSamples.filter((resident) => resident.serviceNeed > 0.72).length);
    expect(summary.watchLabel).toBe(`${summary.stressWatchResidents} stress watch / ${summary.serviceNeedWatchResidents} need watch`);
    expect(summary.phaseCounts).toEqual({
      commute: snapshot.residentSamples.filter((resident) => resident.routinePhase === "commute").length,
      home: snapshot.residentSamples.filter((resident) => resident.routinePhase === "home").length,
      service: snapshot.residentSamples.filter((resident) => resident.routinePhase === "service").length,
      work: snapshot.residentSamples.filter((resident) => resident.routinePhase === "work").length
    });
    expect(summary.kinds.map((kind) => kind.id)).toEqual(["worker", "elder", "child", "merchant", "planner"]);
    expect(summary.kinds.every((kind) => kind.count > 0)).toBe(true);
  });

  it("counts residents highlighted by direct id, cohort, or current district", () => {
    const snapshot = createDraftTownSnapshot(0);
    const direct = snapshot.residentSamples[0]!;
    const cohort = snapshot.residentSamples.find((resident) => resident.cohortId !== direct.cohortId)!;
    const district = snapshot.residentSamples.find((resident) => resident.currentDistrictId !== direct.currentDistrictId && resident.cohortId !== cohort.cohortId)!;
    const highlighted = new Set([
      direct.id,
      cohort.cohortId,
      district.currentDistrictId
    ]);

    const expected = snapshot.residentSamples.filter((resident) => (
      highlighted.has(resident.id) || highlighted.has(resident.cohortId) || highlighted.has(resident.currentDistrictId)
    )).length;

    expect(summarizeTownResidentRenderLayer(snapshot, [...highlighted]).highlightedResidents).toBe(expected);
  });

  it("turns resident layer pressure into a decision signal", () => {
    expect(townResidentRenderLayerSignal({
      highlightedResidents: 2,
      serviceNeedWatchResidents: 0,
      stressWatchResidents: 0,
      totalResidents: 8
    })).toEqual({
      label: "Resident layer",
      tone: "good",
      value: "8 points / 2 highlighted / 0 stress watch / 0 need watch"
    });
    expect(townResidentRenderLayerSignal({
      highlightedResidents: 1,
      serviceNeedWatchResidents: 1,
      stressWatchResidents: 2,
      totalResidents: 8
    })).toMatchObject({
      label: "Resident layer",
      tone: "warn"
    });
  });
});
