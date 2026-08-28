import { describe, expect, it } from "vitest";

import { createDraftTownSnapshot } from "./draftTownScenario";
import { advanceTownResidentSchedule } from "./townResidentSchedule";

describe("advanceTownResidentSchedule", () => {
  it("moves workers between home, commute, and work districts by simulated hour", () => {
    const worker = createDraftTownSnapshot(0).residentSamples.find((resident) => resident.kind === "worker" && resident.workDistrictId)!;

    expect(advanceTownResidentSchedule(worker, 6.5)).toMatchObject({
      currentDistrictId: worker.homeDistrictId,
      routinePhase: "home"
    });
    expect(advanceTownResidentSchedule(worker, 7.25)).toMatchObject({
      routinePhase: "commute"
    });
    expect(advanceTownResidentSchedule(worker, 9)).toMatchObject({
      currentDistrictId: worker.workDistrictId,
      routinePhase: "work"
    });
  });

  it("keeps elder residents on a service schedule instead of a worker shift", () => {
    const elder = createDraftTownSnapshot(0).residentSamples.find((resident) => resident.kind === "elder")!;

    expect(advanceTownResidentSchedule(elder, 10)).toMatchObject({
      currentDistrictId: elder.workDistrictId,
      routinePhase: "service"
    });
    expect(advanceTownResidentSchedule(elder, 18)).toMatchObject({
      currentDistrictId: elder.homeDistrictId,
      routinePhase: "home"
    });
  });
});
