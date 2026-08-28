import { latLngToCell } from "h3-js";
import { describe, expect, it } from "vitest";
import { mapObjectH3Hexagons } from "./mapH3Hexagons";

const cellId = latLngToCell(1.3, 103.8, 8);
const objectType = {
  id: "PondReading",
  properties: [{ id: "h3Cell", label: "H3 cell", type: "string" }],
  spatial: {
    pointBindings: [],
    h3Bindings: [{ bindingId: "observation-grid", propertyId: "h3Cell" }]
  }
} as unknown as Parameters<typeof mapObjectH3Hexagons>[1];

describe("map H3 projection", () => {
  it("projects only published valid H3 cells into closed polygons", () => {
    const hexagons = mapObjectH3Hexagons([{
      objectTypeId: "PondReading",
      objectId: "reading-1",
      displayName: "Pond observation",
      properties: { h3Cell: cellId, undeclaredCell: cellId }
    }], objectType);
    expect(hexagons).toHaveLength(1);
    expect(hexagons[0]).toMatchObject({
      id: "PondReading:reading-1:observation-grid",
      bindingId: "observation-grid",
      cellId,
      center: [expect.any(Number), expect.any(Number)],
      geometry: { type: "Polygon" }
    });
    const ring = hexagons[0]!.geometry.coordinates[0]!;
    expect(ring[0]).toEqual(ring.at(-1));
  });

  it("fails closed for invalid cells and unknown bindings", () => {
    const records = [{
      objectTypeId: "PondReading",
      objectId: "reading-invalid",
      properties: { h3Cell: "not-an-h3-cell" }
    }];
    expect(mapObjectH3Hexagons(records, objectType)).toEqual([]);
    expect(mapObjectH3Hexagons(records, objectType, "missing-binding")).toEqual([]);
  });
});
