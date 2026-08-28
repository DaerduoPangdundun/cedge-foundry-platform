import { describe, expect, it } from "vitest";
import {
  DEFAULT_MAP_ANNOTATION_STYLE,
  bufferMapAnnotation,
  invertMapAnnotationSelection,
  mapAnnotationAnchor,
  mapAnnotationGeometry,
  mapAnnotationLayers,
  mapAnnotationsFromDrawings,
  mergeMapAnnotationSelection,
  replaceMapAnnotationGeometry,
  translateMapAnnotation,
  updateMapAnnotation,
  updateMapAnnotationLayerStyle,
  updateMapAnnotationStyle,
  updateMapAnnotationVertex,
  validMapAnnotation,
  validMapAnnotationCoordinates
} from "./mapAnnotations";

describe("Map annotations", () => {
  it("converts imported point drawings to text annotations without changing coordinates", () => {
    const annotations = mapAnnotationsFromDrawings([{
      id: "geo-1",
      shape: "point",
      coordinates: [[103.8, 1.3]]
    }], "Imported GeoJSON");
    expect(annotations).toEqual([{
      id: "geo-1",
      shape: "text",
      coordinates: [[103.8, 1.3]],
      title: "Imported GeoJSON",
      notes: "",
      style: DEFAULT_MAP_ANNOTATION_STYLE
    }]);
    expect(mapAnnotationGeometry(annotations[0]!)).toEqual({
      type: "Point",
      coordinates: [103.8, 1.3]
    });
  });

  it("validates and updates annotation text independently from geometry", () => {
    const annotation = {
      id: "annotation-1",
      shape: "line" as const,
      coordinates: [[103.8, 1.3], [103.9, 1.4]] as [number, number][],
      title: "Route",
      notes: ""
    };
    expect(validMapAnnotation(annotation)).toBe(true);
    expect(updateMapAnnotation([annotation], annotation.id, {
      title: "Revised route",
      notes: "Review"
    })[0]).toMatchObject({ title: "Revised route", notes: "Review" });
  });

  it("rejects zero-length and zero-area annotation geometry", () => {
    expect(validMapAnnotationCoordinates("text", [[103.8, 1.3]])).toBe(true);
    expect(validMapAnnotationCoordinates("text", [[103.8, 1.3], [103.9, 1.4]]))
      .toBe(false);
    expect(validMapAnnotationCoordinates("line", [[103.8, 1.3], [103.8, 1.3]]))
      .toBe(false);
    expect(validMapAnnotationCoordinates("rectangle", [[103.8, 1.3], [103.8, 1.4]]))
      .toBe(false);
    expect(validMapAnnotationCoordinates("rectangle", [[103.8, 1.3], [103.9, 1.3]]))
      .toBe(false);
    expect(validMapAnnotationCoordinates("circle", [[103.8, 1.3], [103.8, 1.3]]))
      .toBe(false);
    expect(validMapAnnotationCoordinates("polygon", [
      [103.8, 1.3],
      [103.9, 1.3],
      [104, 1.3]
    ])).toBe(false);
    expect(validMapAnnotationCoordinates("polygon", [
      [103.8, 1.3],
      [103.9, 1.3],
      [103.9, 1.4]
    ])).toBe(true);
    expect(validMapAnnotation({
      id: "degenerate",
      shape: "rectangle",
      coordinates: [[103.8, 1.3], [103.8, 1.3]],
      title: "",
      notes: ""
    })).toBe(false);
    expect(validMapAnnotation({
      id: "empty-text",
      shape: "text",
      coordinates: [[103.8, 1.3]],
      title: "",
      notes: ""
    })).toBe(false);
  });

  it("edits vertices, translates all coordinates, and replaces geometry without losing text", () => {
    const annotation = {
      id: "annotation-1",
      shape: "line" as const,
      coordinates: [[10, 20], [11, 21]] as [number, number][],
      title: "Route",
      notes: "Keep both"
    };
    expect(updateMapAnnotationVertex(annotation, 1, [12, 22])).toMatchObject({
      ok: true,
      annotation: { coordinates: [[10, 20], [12, 22]], title: "Route", notes: "Keep both" }
    });
    expect(translateMapAnnotation(annotation, [10.5, 20.5], [11.5, 22.5])).toMatchObject({
      ok: true,
      annotation: { coordinates: [[11, 22], [12, 23]] }
    });
    expect(replaceMapAnnotationGeometry(annotation, "rectangle", [[1, 2], [3, 4]])).toMatchObject({
      ok: true,
      annotation: { shape: "rectangle", coordinates: [[1, 2], [3, 4]], title: "Route" }
    });
    expect(mapAnnotationAnchor(annotation)).toEqual([10.5, 20.5]);
  });

  it("fails closed for invalid edits and uses real distance buffering", () => {
    const polygon = {
      id: "annotation-2",
      shape: "polygon" as const,
      coordinates: [[0, 0], [0.01, 0], [0.01, 0.01], [0, 0.01]] as [number, number][],
      title: "",
      notes: ""
    };
    expect(updateMapAnnotationVertex(polygon, 8, [0, 0])).toEqual({
      ok: false,
      error: "invalid-coordinate"
    });
    expect(translateMapAnnotation(polygon, [0, 0], [200, 0])).toEqual({
      ok: false,
      error: "invalid-coordinate"
    });
    const result = bufferMapAnnotation(polygon, 1, "metric");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.annotation.shape).toBe("polygon");
      expect(result.annotation.coordinates.length).toBeGreaterThan(4);
      expect(mapAnnotationGeometry(result.annotation).type).toBe("Polygon");
    }
    expect(bufferMapAnnotation({ ...polygon, shape: "text", coordinates: [[0, 0]] }, 1, "metric"))
      .toEqual({ ok: false, error: "unsupported-shape" });
    expect(bufferMapAnnotation(polygon, 0, "metric"))
      .toEqual({ ok: false, error: "invalid-distance" });
  });

  it("applies bounded annotation styles without changing geometry", () => {
    const annotation = {
      id: "annotation-style",
      shape: "text" as const,
      coordinates: [[120, 30]] as [number, number][],
      title: "Port",
      notes: ""
    };
    const styled = updateMapAnnotationStyle([annotation], annotation.id, {
      color: "#2d72d2",
      textSize: 22,
      showLocationDot: false
    })[0]!;
    expect(styled.style).toMatchObject({
      color: "#2d72d2",
      textSize: 22,
      showLocationDot: false
    });
    expect(styled.coordinates).toEqual(annotation.coordinates);
    expect(updateMapAnnotationStyle([styled], styled.id, { textSize: 500 })[0])
      .toEqual(styled);
  });

  it("groups annotation layers by type and applies one shared layer style", () => {
    const annotations = ["one", "two"].map((id) => ({
      id,
      shape: "rectangle" as const,
      coordinates: [[103.8, 1.2], [103.9, 1.3]] as [number, number][],
      title: id,
      notes: ""
    }));

    const updated = updateMapAnnotationLayerStyle(annotations, "rectangle", {
      color: "#2d72d2",
      polygonPerimeterMeasurement: "total",
      polygonAreaMeasurement: true
    });

    expect(mapAnnotationLayers(updated)).toEqual([{
      shape: "rectangle",
      count: 2,
      style: expect.objectContaining({
        color: "#2d72d2",
        polygonPerimeterMeasurement: "total",
        polygonAreaMeasurement: true
      })
    }]);
    expect(updated.map(({ style }) => style)).toEqual([
      updated[0]?.style,
      updated[0]?.style
    ]);
  });

  it("merges, filters, and inverts annotation selection deterministically", () => {
    const annotations = ["one", "two", "three"].map((id) => ({
      id,
      shape: "text" as const,
      coordinates: [[120, 30]] as [number, number][],
      title: id,
      notes: ""
    }));
    expect(mergeMapAnnotationSelection(
      annotations,
      ["one"],
      ["two", "missing", "two"],
      true
    )).toEqual(["one", "two"]);
    expect(mergeMapAnnotationSelection(
      annotations,
      ["one"],
      ["three"],
      false
    )).toEqual(["three"]);
    expect(invertMapAnnotationSelection(annotations, ["one", "three"]))
      .toEqual(["two"]);
  });
});
