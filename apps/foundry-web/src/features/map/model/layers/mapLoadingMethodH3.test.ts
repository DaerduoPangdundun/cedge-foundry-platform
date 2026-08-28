import { describe, expect, it } from "vitest";
import { mapLoadingMethodCapability } from "./mapLoadingMethod";

describe("H3 Map loading boundary", () => {
  const layer = {
    objectType: {
      id: "PondReading",
      spatial: {
        pointBindings: [],
        h3Bindings: [{ bindingId: "observation-grid", propertyId: "h3Cell" }]
      }
    }
  } as unknown as Parameters<typeof mapLoadingMethodCapability>[0];
  const display = {
    id: "h3-grid",
    type: "h3-hexagon",
    visible: true,
    h3BindingId: "observation-grid",
    width: 2,
    strokeStyle: "solid",
    fill: true
  } as const;

  it("loads H3 object records but fails closed for spatial object tiles", () => {
    expect(mapLoadingMethodCapability(layer, "auto", display)).toMatchObject({
      effective: "object",
      objectSupported: true,
      tileSupported: false
    });
    expect(mapLoadingMethodCapability(layer, "tile", display)).toMatchObject({
      effective: "unavailable",
      tileBlockers: expect.arrayContaining([
        "missing_object_tile_provider",
        "unsupported_geometry_kind"
      ])
    });
  });
});
