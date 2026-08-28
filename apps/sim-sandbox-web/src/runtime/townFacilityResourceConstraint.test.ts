import { describe, expect, it } from "vitest";

import { createDraftTownSnapshot } from "./draftTownScenario";
import { constrainTownFacilityLoadsByResources } from "./townFacilityResourceConstraint";

describe("constrainTownFacilityLoadsByResources", () => {
  it("reduces clinic load when required resources are below warning levels", () => {
    const snapshot = createDraftTownSnapshot(0);
    const clinic = snapshot.facilities.find((facility) => facility.kind === "clinic")!;
    const constrained = constrainTownFacilityLoadsByResources([{ ...clinic, load: 0.9 }], snapshot.resources.map((resource) => (
      resource.kind === "water" || resource.kind === "budget"
        ? { ...resource, current: 0 }
        : { ...resource, current: resource.capacity }
    )));

    expect(constrained[0]?.load).toBeLessThan(0.9);
  });

  it("keeps facility load unchanged when resource ratios are healthy", () => {
    const snapshot = createDraftTownSnapshot(0);
    const market = snapshot.facilities.find((facility) => facility.kind === "market")!;
    const constrained = constrainTownFacilityLoadsByResources([{ ...market, load: 0.72 }], snapshot.resources.map((resource) => ({
      ...resource,
      current: resource.capacity
    })));

    expect(constrained[0]?.load).toBe(0.72);
  });
});
