import { describe, expect, it } from "vitest";
import { mapBasemapStyle } from "./mapBasemapStyle";

describe("mapBasemapStyle", () => {
  it("fails closed when a saved basemap is not in the governed catalog", () => {
    expect(mapBasemapStyle("https://platform.example", null)).toEqual({
      version: 8, sources: {}, layers: []
    });
  });

  it("routes governed raster basemaps through the platform proxy", () => {
    const style = mapBasemapStyle("https://platform.example", {
      id: "satellite", label: "Satellite", kind: "raster", source: "satellite_tiles",
      tileSize: 256, minZoom: 1, maxZoom: 18, attribution: "Imagery provider"
    });
    expect(style.sources.basemap).toMatchObject({
      type: "raster",
      tiles: ["https://platform.example/api/v1/map/satellite_tiles/{z}/{x}/{y}"],
      tileSize: 256,
      minzoom: 1,
      maxzoom: 18,
      attribution: "Imagery provider"
    });
    expect(JSON.stringify(style)).not.toContain("token");
  });
});
