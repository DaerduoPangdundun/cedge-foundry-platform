import { describe, expect, it } from "vitest";
import { parseMapResourceTimeState } from "./mapResourceTime";

describe("saved Map time-series state", () => {
  it("restores unique, bounded and validated series references", () => {
    const pin = {
      layerId: "ponds",
      objectTypeId: "PondSensor",
      objectId: "sensor-7",
      propertyId: "temperature",
      color: "#2d72d2",
      visible: true
    };
    const parsed = parseMapResourceTimeState({
      timelineOpen: true,
      latest: false,
      series: [pin, pin, { ...pin, propertyId: "salinity", color: "not-a-color" }]
    });
    expect(parsed.time?.series).toEqual([pin]);
  });

  it("fails closed for incomplete time state", () => {
    expect(parseMapResourceTimeState({ timelineOpen: true, series: [] })).toEqual({});
  });
});
