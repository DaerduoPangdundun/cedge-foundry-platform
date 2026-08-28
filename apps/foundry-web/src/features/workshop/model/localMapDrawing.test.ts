import { describe, expect, it } from "vitest";
import {
  workshopMapDrawnShape,
  workshopMapDrawnShapesFromOutput,
  workshopMapShapeAfterVertexMove,
  workshopMapShapeBuffered,
  workshopMapShapeEditVertices,
  workshopMapShapeEditVerticesGeoJson,
  workshopMapShapeOutput,
  workshopMapShapeWithAntimeridianSplit,
  workshopMapShapeTranslated,
  workshopMapShapesAfterCompletion,
  workshopMapShapesAfterOperation,
  workshopMapShapesGeoJson,
  workshopMapShapesRenderGeoJson
} from "./localMapDrawing";

describe("Workshop local Map drawing", () => {
  it("creates closed polygon, rectangle, and circle geometries", () => {
    const polygon = workshopMapDrawnShape({
      id: "polygon-1",
      kind: "polygon",
      coordinates: [[103.8, 1.2], [103.9, 1.2], [103.9, 1.3]],
      color: "#137cbd",
      opacity: 0.25
    });
    const rectangle = workshopMapDrawnShape({
      id: "rectangle-1",
      kind: "rectangle",
      coordinates: [[103.8, 1.2], [103.9, 1.3]],
      color: "#0f9960",
      opacity: 0.4
    });
    const circle = workshopMapDrawnShape({
      id: "circle-1",
      kind: "circle",
      coordinates: [[103.8, 1.2], [103.81, 1.2]],
      color: "#d9822b",
      opacity: 0.3
    });

    expect(polygon?.geometry).toMatchObject({
      type: "Polygon",
      coordinates: [[
        [103.8, 1.2],
        [103.9, 1.2],
        [103.9, 1.3],
        [103.8, 1.2]
      ]]
    });
    expect(rectangle?.geometry.type).toBe("Polygon");
    expect(circle?.geometry.type).toBe("Polygon");
    if (circle?.geometry.type === "Polygon") {
      expect(circle.geometry.coordinates[0]).toHaveLength(49);
    }
  });

  it("serializes and restores governed GeoJSON and WKT outputs", () => {
    const point = workshopMapDrawnShape({
      id: "point-1",
      kind: "point",
      coordinates: [[103.85, 1.28]],
      color: "#137cbd",
      opacity: 0.5
    });
    const line = workshopMapDrawnShape({
      id: "line-1",
      kind: "line",
      coordinates: [[103.8, 1.2], [103.9, 1.3]],
      color: "#0f9960",
      opacity: 0.6
    });
    const shapes = [point, line].filter((shape) => shape !== undefined);

    const geoJson = workshopMapShapeOutput(shapes, "geojson");
    expect(workshopMapShapesGeoJson(shapes).features).toHaveLength(2);
    expect(workshopMapDrawnShapesFromOutput(
      geoJson,
      "geojson",
      "#000000",
      1
    )).toEqual(shapes);

    const wkt = workshopMapShapeOutput(shapes, "wkt");
    expect(wkt).toContain("POINT (103.85 1.28)");
    expect(wkt).toContain("LINESTRING (103.8 1.2, 103.9 1.3)");
    expect(workshopMapDrawnShapesFromOutput(
      wkt,
      "wkt",
      "#137cbd",
      0.25
    )).toHaveLength(2);
  });

  it("replaces the previous shape in single-draw mode", () => {
    const first = workshopMapDrawnShape({
      id: "shape-1",
      kind: "point",
      coordinates: [[103.8, 1.2]],
      color: "#137cbd",
      opacity: 0.25
    });
    const second = workshopMapDrawnShape({
      id: "shape-2",
      kind: "point",
      coordinates: [[103.9, 1.3]],
      color: "#137cbd",
      opacity: 0.25
    });
    expect(first).toBeDefined();
    expect(second).toBeDefined();
    expect(workshopMapShapesAfterCompletion([first!], second!, true)).toEqual([second]);
    expect(workshopMapShapesAfterCompletion([first!], second!, false)).toEqual([first, second]);
  });

  it("clears Shapes only after an operation configured to consume them", () => {
    const shape = workshopMapDrawnShape({
      id: "shape-1",
      kind: "point",
      coordinates: [[103.8, 1.2]],
      color: "#137cbd",
      opacity: 0.25
    });
    expect(shape).toBeDefined();
    expect(workshopMapShapesAfterOperation([shape!], true)).toEqual([]);
    expect(workshopMapShapesAfterOperation([shape!], false)).toEqual([shape]);
  });

  it("splits a line at the antimeridian without drawing across the world", () => {
    const line = workshopMapDrawnShape({
      id: "line-dateline",
      kind: "line",
      coordinates: [[170, 10], [-170, 20]],
      color: "#137cbd",
      opacity: 0.25
    });
    const split = workshopMapShapeWithAntimeridianSplit(line!, true);

    expect(split.geometry).toEqual({
      type: "GeometryCollection",
      geometries: [{
        type: "LineString",
        coordinates: [[170, 10], [180, 15]]
      }, {
        type: "LineString",
        coordinates: [[-180, 15], [-170, 20]]
      }]
    });
  });

  it("clips a polygon crossing the antimeridian into closed world-band parts", () => {
    const rectangle = workshopMapDrawnShape({
      id: "rectangle-dateline",
      kind: "rectangle",
      coordinates: [[170, -10], [-170, 10]],
      color: "#137cbd",
      opacity: 0.25
    });
    const split = workshopMapShapeWithAntimeridianSplit(rectangle!, true);

    expect(split.geometry.type).toBe("GeometryCollection");
    if (split.geometry.type !== "GeometryCollection") return;
    expect(split.geometry.geometries).toHaveLength(2);
    expect(workshopMapShapesRenderGeoJson([split]).features).toHaveLength(2);
    expect(workshopMapDrawnShapesFromOutput(
      workshopMapShapeOutput([split], "geojson_feature"),
      "geojson_feature",
      "#000000",
      1
    )).toEqual([split]);
    for (const geometry of split.geometry.geometries) {
      expect(geometry.type).toBe("Polygon");
      if (geometry.type !== "Polygon") continue;
      expect(geometry.coordinates[0]?.[0]).toEqual(geometry.coordinates[0]?.at(-1));
      expect(geometry.coordinates[0]?.every(([longitude]) => (
        longitude >= -180 && longitude <= 180
      ))).toBe(true);
    }
  });

  it("moves editable line and polygon vertices while preserving polygon closure", () => {
    const line = workshopMapDrawnShape({
      id: "line-1",
      kind: "line",
      coordinates: [[103.8, 1.2], [103.9, 1.3]],
      color: "#137cbd",
      opacity: 0.25
    })!;
    const polygon = workshopMapDrawnShape({
      id: "polygon-1",
      kind: "polygon",
      coordinates: [[103.8, 1.2], [103.9, 1.2], [103.9, 1.3]],
      color: "#137cbd",
      opacity: 0.25
    })!;

    expect(workshopMapShapeEditVertices(line).map((vertex) => vertex.key))
      .toEqual(["line:0", "line:1"]);
    expect(workshopMapShapeAfterVertexMove(line, "line:1", [104, 1.4]).geometry)
      .toEqual({ type: "LineString", coordinates: [[103.8, 1.2], [104, 1.4]] });
    const updatedPolygon = workshopMapShapeAfterVertexMove(
      polygon,
      "polygon:0:0",
      [103.7, 1.1]
    );
    expect(updatedPolygon.geometry.type).toBe("Polygon");
    if (updatedPolygon.geometry.type === "Polygon") {
      expect(updatedPolygon.geometry.coordinates[0]?.[0]).toEqual([103.7, 1.1]);
      expect(updatedPolygon.geometry.coordinates[0]?.at(-1)).toEqual([103.7, 1.1]);
    }
    expect(workshopMapShapeEditVerticesGeoJson(updatedPolygon).features).toHaveLength(3);
  });

  it("buffers and translates Shapes through the shared Map operation semantics", () => {
    const point = workshopMapDrawnShape({
      id: "point-modify",
      kind: "point",
      coordinates: [[103.8, 1.2]],
      color: "#137cbd",
      opacity: 0.25
    })!;
    const buffered = workshopMapShapeBuffered(point, 1, "metric");
    expect(buffered?.id).toBe(point.id);
    expect(buffered?.kind).toBe("polygon");
    expect(buffered?.geometry.type).toBe("Polygon");

    const translated = workshopMapShapeTranslated(point, [103.8, 1.2], [104, 1.5]);
    expect(translated?.geometry).toEqual({ type: "Point", coordinates: [104, 1.5] });
    expect(workshopMapShapeTranslated(point, [103.8, 1.2], [104, 91])).toBeUndefined();
  });

  it("supports the official Feature and GeometryCollection output representations", () => {
    const shape = workshopMapDrawnShape({
      id: "shape-1",
      kind: "polygon",
      coordinates: [[103.8, 1.2], [103.9, 1.2], [103.9, 1.3]],
      color: "#137cbd",
      opacity: 0.25
    });
    expect(shape).toBeDefined();
    const featureOutput = workshopMapShapeOutput([shape!], "geojson_feature");
    expect(JSON.parse(featureOutput)).toMatchObject({ type: "Feature" });
    expect(workshopMapDrawnShapesFromOutput(
      featureOutput,
      "geojson_feature",
      "#000000",
      1
    )).toHaveLength(1);
    const multiFeatureOutput = workshopMapShapeOutput([shape!, shape!], "geojson_feature");
    expect(JSON.parse(multiFeatureOutput)).toMatchObject({
      type: "Feature",
      geometry: { type: "GeometryCollection" }
    });
    const collectionOutput = workshopMapShapeOutput([shape!], "geojson_geometry_collection");
    expect(JSON.parse(collectionOutput)).toMatchObject({ type: "GeometryCollection" });
    expect(workshopMapDrawnShapesFromOutput(
      collectionOutput,
      "geojson_geometry_collection",
      "#000000",
      1
    )).toHaveLength(1);
  });
});
