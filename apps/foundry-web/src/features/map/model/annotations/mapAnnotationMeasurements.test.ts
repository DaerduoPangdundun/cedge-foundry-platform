import { describe, expect, it } from "vitest";
import {
  DEFAULT_MAP_ANNOTATION_STYLE,
  type MapAnnotation
} from "./mapAnnotations";
import {
  mapAnnotationMeasurements,
  mapAreaLabel
} from "./mapAnnotationMeasurements";

describe("Map annotation measurements", () => {
  it("renders a line total at the path midpoint in configured units", () => {
    const annotation: MapAnnotation = {
      id: "shipping-lane",
      shape: "line",
      coordinates: [[103.8, 1.2], [103.9, 1.2], [104, 1.2]],
      title: "Shipping lane",
      notes: "",
      style: {
        ...DEFAULT_MAP_ANNOTATION_STYLE,
        lineMeasurement: "total"
      }
    };

    const measurements = mapAnnotationMeasurements(annotation, "nautical");

    expect(measurements).toHaveLength(1);
    expect(measurements[0]).toMatchObject({
      id: "shipping-lane:total",
      annotationId: "shipping-lane",
      coordinate: [103.9, 1.2]
    });
    expect(measurements[0]?.label).toMatch(/nmi$/u);
  });

  it("renders polygon segment, perimeter, and area measurements independently", () => {
    const annotation: MapAnnotation = {
      id: "regulated-area",
      shape: "rectangle",
      coordinates: [[103.8, 1.2], [103.81, 1.21]],
      title: "Regulated area",
      notes: "",
      style: {
        ...DEFAULT_MAP_ANNOTATION_STYLE,
        polygonPerimeterMeasurement: "segments",
        polygonAreaMeasurement: true
      }
    };

    const measurements = mapAnnotationMeasurements(annotation, "metric");

    expect(measurements).toHaveLength(5);
    expect(measurements.filter(({ id }) => id.includes(":segment:"))).toHaveLength(4);
    expect(measurements.at(-1)).toMatchObject({
      id: "regulated-area:area",
      annotationId: "regulated-area",
      coordinate: [103.805, 1.205]
    });
    expect(measurements.at(-1)?.label).toMatch(/km²$/u);
  });

  it("formats compact areas without inventing domain-specific units", () => {
    expect(mapAreaLabel(0.0001, "metric")).toBe("100 m²");
    expect(mapAreaLabel(1, "imperial")).toMatch(/mi²$/u);
    expect(mapAreaLabel(1, "nautical")).toMatch(/nmi²$/u);
  });
});
