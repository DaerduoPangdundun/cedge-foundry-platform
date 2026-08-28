import { describe, expect, it } from "vitest";

import { createDraftTownSnapshot } from "./draftTownScenario";
import { summarizeTownFacilityBottlenecks, townFacilityBottleneckSignal } from "./townFacilityBottleneck";

describe("summarizeTownFacilityBottlenecks", () => {
  it("summarizes constrained facility load loss from demanded and effective loads", () => {
    const snapshot = createDraftTownSnapshot(0);
    const clinic = snapshot.facilities.find((facility) => facility.kind === "clinic")!;
    const summary = summarizeTownFacilityBottlenecks({
      demandedFacilities: [{ ...clinic, load: 0.92 }],
      facilities: [{ ...clinic, load: 0.48 }],
      resources: snapshot.resources.map((resource) => (
        resource.kind === "water" || resource.kind === "budget"
          ? { ...resource, current: 0 }
          : { ...resource, current: resource.capacity }
      ))
    });

    expect(summary).toMatchObject({
      bottleneckCount: 1,
      shortageResources: ["water", "budget"],
      state: "critical",
      totalLoadLoss: 0.44
    });
    expect(summary.items[0]).toMatchObject({
      facilityKind: "clinic",
      loadLoss: 0.44,
      resourceKinds: ["water", "budget"]
    });
    expect(townFacilityBottleneckSignal(summary)).toMatchObject({
      label: "Facility bottleneck",
      tone: "warn"
    });
  });

  it("stays clear when resources and facility loads are healthy", () => {
    const snapshot = createDraftTownSnapshot(0);
    const summary = summarizeTownFacilityBottlenecks({
      facilities: snapshot.facilities.map((facility) => ({ ...facility, load: 0.45 })),
      resources: snapshot.resources.map((resource) => ({ ...resource, current: resource.capacity }))
    });

    expect(summary).toMatchObject({
      bottleneckCount: 0,
      label: "No facility bottleneck",
      state: "clear"
    });
    expect(townFacilityBottleneckSignal(summary)).toEqual({
      label: "Facility bottleneck",
      tone: "good",
      value: "clear:no constrained facilities"
    });
  });

  it("uses backend bottleneck summary as the authority when present", () => {
    const snapshot = createDraftTownSnapshot(0);
    const summary = summarizeTownFacilityBottlenecks({
      facilities: snapshot.facilities.map((facility) => ({ ...facility, load: 0.45 })),
      facilityBottleneck: {
        bottleneckCount: 1,
        shortageResources: ["food"],
        state: "watch",
        topFacilityId: "grain-depot",
        topFacilityKind: "warehouse",
        topFacilityLabel: "Grain Depot (warehouse)",
        topLoadLoss: 0.12,
        topResourceKinds: ["food"],
        topScore: 0.34,
        totalLoadLoss: 0.12
      },
      resources: snapshot.resources.map((resource) => ({ ...resource, current: resource.capacity }))
    });

    expect(summary).toMatchObject({
      bottleneckCount: 1,
      label: "1 constrained by food",
      shortageResources: ["food"],
      state: "watch",
      totalLoadLoss: 0.12
    });
    expect(summary.items[0]).toMatchObject({
      facilityId: "grain-depot",
      resourceKinds: ["food"],
      score: 0.34
    });
  });
});
