import { describe, expect, it } from "vitest";
import { parseMapGeoJson } from "./mapGeoJson";

describe("Map GeoJSON", () => {
  it("converts supported feature collections without inventing coordinates", () => {
    const result = parseMapGeoJson(JSON.stringify({
      type: "FeatureCollection",
      features: [
        { type: "Feature", properties: {}, geometry: { type: "Point", coordinates: [103.8, 1.3] } },
        {
          type: "Feature",
          properties: {},
          geometry: {
            type: "Polygon",
            coordinates: [[[103, 1], [104, 1], [104, 2], [103, 1]]]
          }
        }
      ]
    }), "test");
    expect(result).toEqual({
      ok: true,
      drawings: [
        { id: "test-1", shape: "point", coordinates: [[103.8, 1.3]] },
        { id: "test-2", shape: "polygon", coordinates: [[103, 1], [104, 1], [104, 2]] }
      ]
    });
  });

  it("fails the entire import for malformed or unsupported geometry", () => {
    expect(parseMapGeoJson("{")).toEqual({ ok: false, error: "invalid-json" });
    expect(parseMapGeoJson(JSON.stringify({
      type: "FeatureCollection",
      features: [
        { type: "Feature", geometry: { type: "Point", coordinates: [103.8, 91] } }
      ]
    }))).toEqual({ ok: false, error: "invalid-geometry" });
    expect(parseMapGeoJson(JSON.stringify({
      type: "Feature",
      geometry: { type: "MultiPolygon", coordinates: [] }
    }))).toEqual({ ok: false, error: "invalid-geometry" });
  });
});
