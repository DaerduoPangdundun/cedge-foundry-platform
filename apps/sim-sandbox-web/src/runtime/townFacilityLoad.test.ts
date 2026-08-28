import { describe, expect, it } from "vitest";

import { createDraftTownSnapshot } from "./draftTownScenario";
import { projectTownFacilityLoads } from "./townFacilityLoad";

describe("projectTownFacilityLoads", () => {
  it("raises clinic load from service-phase residents", () => {
    const snapshot = createDraftTownSnapshot(0);
    const clinic = snapshot.facilities.find((facility) => facility.kind === "clinic")!;
    const elder = snapshot.residentSamples.find((resident) => resident.kind === "elder")!;
    const residents = Array.from({ length: 3 }, (_, index) => ({
      ...elder,
      id: `service-elder-${index}`,
      routinePhase: "service" as const
    }));

    const after = projectTownFacilityLoads(snapshot.facilities, residents);

    expect(after.find((facility) => facility.id === clinic.id)?.load).toBeGreaterThan(clinic.load);
  });

  it("raises market and power load from work-phase residents", () => {
    const snapshot = createDraftTownSnapshot(0);
    const market = snapshot.facilities.find((facility) => facility.kind === "market")!;
    const power = snapshot.facilities.find((facility) => facility.kind === "power")!;
    const worker = snapshot.residentSamples.find((resident) => resident.kind === "worker")!;
    const residents = Array.from({ length: 4 }, (_, index) => ({
      ...worker,
      id: `work-worker-${index}`,
      routinePhase: "work" as const
    }));

    const after = projectTownFacilityLoads(snapshot.facilities, residents);

    expect(after.find((facility) => facility.id === market.id)?.load).toBeGreaterThan(market.load);
    expect(after.find((facility) => facility.id === power.id)?.load).toBeGreaterThan(power.load);
  });
});
