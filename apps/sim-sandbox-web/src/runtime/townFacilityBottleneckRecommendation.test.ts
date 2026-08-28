import { describe, expect, it } from "vitest";

import { createDraftTownSnapshot } from "./draftTownScenario";
import { buildTownFacilityBottleneckRecommendation } from "./townFacilityBottleneckRecommendation";

describe("buildTownFacilityBottleneckRecommendation", () => {
  it("builds an inventory buffer recommendation from a constrained facility bottleneck", () => {
    const snapshot = createDraftTownSnapshot(0);
    const clinic = snapshot.facilities.find((facility) => facility.kind === "clinic")!;
    const recommendation = buildTownFacilityBottleneckRecommendation({
      ...snapshot,
      facilities: snapshot.facilities.map((facility) => (
        facility.id === clinic.id ? { ...facility, load: 0.88 } : facility
      )),
      resources: snapshot.resources.map((resource) => (
        resource.kind === "water"
          ? { ...resource, current: 0 }
          : { ...resource, current: resource.capacity }
      ))
    });

    expect(recommendation).toMatchObject({
      actionTypeId: "town.policy.adjust_inventory",
      id: "rec-bottleneck-water",
      strategy: expect.stringMatching(/^(aggressive|buffer)$/),
      title: "Buffer 供水"
    });
    expect(recommendation?.parameters).toMatchObject({
      focus: "facility_bottleneck",
      resourceId: "water"
    });
    expect(recommendation?.targetObjectIds).toContain(clinic.id);
  });

  it("does not build a recommendation when resources and facilities are healthy", () => {
    const snapshot = createDraftTownSnapshot(0);

    expect(buildTownFacilityBottleneckRecommendation({
      ...snapshot,
      facilities: snapshot.facilities.map((facility) => ({ ...facility, load: 0.4 })),
      resources: snapshot.resources.map((resource) => ({ ...resource, current: resource.capacity }))
    })).toBeUndefined();
  });
});
