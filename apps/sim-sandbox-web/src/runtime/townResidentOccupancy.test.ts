import { describe, expect, it } from "vitest";

import { createDraftTownSnapshot } from "./draftTownScenario";
import { summarizeTownResidentOccupancy } from "./townResidentOccupancy";

describe("summarizeTownResidentOccupancy", () => {
  it("turns resident location and routine distribution into district pressure", () => {
    const snapshot = createDraftTownSnapshot(0);
    const worker = snapshot.residentSamples.find((resident) => resident.kind === "worker" && resident.workDistrictId)!;
    const visitors = Array.from({ length: 4 }, (_, index) => ({
      ...worker,
      id: `visitor-${index}`,
      currentDistrictId: "market-core",
      homeDistrictId: "north-homes",
      routinePhase: "work" as const,
      workDistrictId: "market-core"
    }));

    const occupancy = summarizeTownResidentOccupancy(visitors);

    expect(occupancy.get("market-core")).toMatchObject({
      currentResidents: 4,
      homeResidents: 0,
      serviceResidents: 0,
      workResidents: 4
    });
    expect(occupancy.get("market-core")?.pressureDelta).toBeGreaterThan(0);
    expect(occupancy.get("north-homes")).toMatchObject({
      currentResidents: 0,
      homeResidents: 4
    });
  });
});
