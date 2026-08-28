import { describe, expect, it } from "vitest";

import { createDraftTownSnapshot } from "./draftTownScenario";
import { projectTownResourcesFromFacilityLoad } from "./townResourceDemand";

describe("projectTownResourcesFromFacilityLoad", () => {
  it("drains resources from active facility loads", () => {
    const snapshot = createDraftTownSnapshot(0);
    const resources = snapshot.resources.map((resource) => ({
      ...resource,
      current: resource.capacity,
      trendPerHour: 0
    }));
    const facilities = snapshot.facilities.map((facility) => ({
      ...facility,
      load: 0.95
    }));

    const after = projectTownResourcesFromFacilityLoad(resources, facilities);

    expect(after.find((resource) => resource.kind === "power")?.current).toBeLessThan(resources.find((resource) => resource.kind === "power")!.current);
    expect(after.find((resource) => resource.kind === "water")?.current).toBeLessThan(resources.find((resource) => resource.kind === "water")!.current);
    expect(after.find((resource) => resource.kind === "labor")?.current).toBeLessThan(resources.find((resource) => resource.kind === "labor")!.current);
  });

  it("applies resource trend before facility drain", () => {
    const snapshot = createDraftTownSnapshot(0);
    const power = snapshot.resources.find((resource) => resource.kind === "power")!;
    const after = projectTownResourcesFromFacilityLoad([{ ...power, current: 50, trendPerHour: 8 }], []);

    expect(after[0]?.current).toBe(52);
  });
});
