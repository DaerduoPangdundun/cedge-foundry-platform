import { describe, expect, it } from "vitest";
import {
  workshopMapDrawnShape,
  type WorkshopMapDrawnShape
} from "./localMapDrawing";
import {
  workshopMapMeasurementGeoJson,
  workshopMapShapeMeasurements
} from "./localMapMeasurements";

function shape(
  kind: "line" | "rectangle" | "circle",
  coordinates: Array<[number, number]>
): WorkshopMapDrawnShape {
  const result = workshopMapDrawnShape({
    id: `${kind}-one`,
    kind,
    coordinates,
    color: "#137cbd",
    opacity: 0.25
  });
  if (!result) throw new Error("Expected a valid Workshop Map Shape");
  return result;
}

describe("Workshop local Map Shape measurements", () => {
  it("renders line segment measurements in the effective Map units", () => {
    const measurements = workshopMapShapeMeasurements([
      shape("line", [[103.8, 1.2], [103.9, 1.2], [104, 1.2]])
    ], {
      enabled: true,
      line: "segments"
    }, "nautical");

    expect(measurements).toHaveLength(2);
    expect(measurements[0]).toMatchObject({
      id: "line-one:segment:0",
      shapeId: "line-one",
      coordinate: [103.85, 1.2]
    });
    expect(measurements.every(({ label }) => label.endsWith("nmi"))).toBe(true);
  });

  it("renders polygon perimeter and area independently", () => {
    const measurements = workshopMapShapeMeasurements([
      shape("rectangle", [[103.8, 1.2], [103.81, 1.21]])
    ], {
      enabled: true,
      polygonPerimeter: "segments",
      polygonArea: true
    }, "metric");

    expect(measurements.filter(({ id }) => id.includes(":segment:"))).toHaveLength(4);
    expect(measurements.at(-1)).toMatchObject({
      id: "rectangle-one:area",
      shapeId: "rectangle-one",
      coordinate: [103.805, 1.205]
    });
    expect(measurements.at(-1)?.label).toMatch(/km²$/u);
    expect(workshopMapMeasurementGeoJson(measurements).features).toHaveLength(5);
  });

  it("uses one total perimeter for circles even when segment labels are requested", () => {
    const measurements = workshopMapShapeMeasurements([
      shape("circle", [[103.8, 1.2], [103.81, 1.2]])
    ], {
      enabled: true,
      polygonPerimeter: "segments",
      polygonArea: false
    }, "imperial");

    expect(measurements).toHaveLength(1);
    expect(measurements[0]?.id).toBe("circle-one:total");
    expect(measurements[0]?.label).toMatch(/mi$/u);
  });

  it("keeps measurements absent until they are explicitly enabled", () => {
    expect(workshopMapShapeMeasurements([
      shape("line", [[103.8, 1.2], [103.9, 1.2]])
    ], undefined, "metric")).toEqual([]);
  });
});
