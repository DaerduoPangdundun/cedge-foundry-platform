import { describe, expect, it } from "vitest";
import { mapGeocodingOperation } from "./useMapGeocodingRuntime";

describe("Map geocoding runtime operation", () => {
  it("normalizes location text into a system forward-geocoding operation", () => {
    expect(mapGeocodingOperation(true, "  Marina   Bay  ", null)).toEqual({
      kind: "search",
      query: "Marina Bay"
    });
  });

  it("uses system reverse geocoding for exact coordinate input", () => {
    expect(mapGeocodingOperation(true, "1.29, 103.85", {
      coordinate: [103.85, 1.29],
      label: "1.290000, 103.850000"
    })).toEqual({
      kind: "reverse",
      coordinate: [103.85, 1.29]
    });
  });

  it("does not call geocoding while the location mode is inactive", () => {
    expect(mapGeocodingOperation(false, "Marina Bay", null)).toEqual({ kind: "idle" });
    expect(mapGeocodingOperation(true, " ", null)).toEqual({ kind: "idle" });
  });
});
