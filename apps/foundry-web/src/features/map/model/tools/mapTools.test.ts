import { describe, expect, it } from "vitest";
import {
  mapDistanceLabel,
  mapDrawingGeometry,
  mapPathDistanceKm,
  mapRectangleRing,
  validDrawingCoordinates
} from "./mapTools";

describe("Map tools", () => {
  it("measures a geographic path with stable units", () => {
    const distance = mapPathDistanceKm([[103.8, 1.3], [103.9, 1.3]]);
    expect(distance).toBeGreaterThan(11);
    expect(distance).toBeLessThan(12);
    expect(mapDistanceLabel(distance)).toBe("11.1 km");
    expect(mapDistanceLabel(0.125)).toBe("125 m");
    expect(mapDistanceLabel(1, "imperial")).toBe("0.62 mi");
    expect(mapDistanceLabel(1.852, "nautical")).toBe("1.00 nmi");
  });

  it("accepts only drawable coordinate rings", () => {
    expect(validDrawingCoordinates([[103.8, 1.3], [103.9, 1.3], [103.9, 1.4]])).toBe(true);
    expect(validDrawingCoordinates([[103.8, 1.3], [103.9, 1.3]])).toBe(false);
    expect(validDrawingCoordinates([[103.8, 1.3]], "point")).toBe(true);
    expect(validDrawingCoordinates([[103.8, 1.3], [103.9, 1.3]], "line")).toBe(true);
    expect(validDrawingCoordinates([[103.8, 1.3], [300, 1.3], [103.9, 1.4]])).toBe(false);
  });

  it("creates geometry for each persisted drawing shape", () => {
    expect(mapDrawingGeometry({
      id: "point",
      shape: "point",
      coordinates: [[103.8, 1.3]]
    })).toEqual({ type: "Point", coordinates: [103.8, 1.3] });
    expect(mapDrawingGeometry({
      id: "line",
      shape: "line",
      coordinates: [[103.8, 1.3], [103.9, 1.4]]
    }).type).toBe("LineString");
    expect(mapRectangleRing([[103.8, 1.3], [103.9, 1.4]])).toEqual([
      [103.8, 1.3],
      [103.9, 1.3],
      [103.9, 1.4],
      [103.8, 1.4],
      [103.8, 1.3]
    ]);
    const circle = mapDrawingGeometry({
      id: "circle",
      shape: "circle",
      coordinates: [[103.8, 1.3], [103.9, 1.3]]
    });
    expect(circle.type).toBe("Polygon");
    expect(circle.type === "Polygon" ? circle.coordinates[0]?.length : 0).toBe(65);
  });
});
