import { describe, expect, it } from "vitest";
import {
  bufferMapDrawing,
  mapDrawingAnchor,
  replaceMapDrawingGeometry,
  translateMapDrawing,
  updateMapDrawingVertex
} from "./mapDrawingOperations";

describe("map drawing operations", () => {
  it("edits a vertex and preserves drawing identity", () => {
    expect(updateMapDrawingVertex({
      id: "drawing-1",
      shape: "line",
      coordinates: [[0, 0], [1, 1]]
    }, 1, [2, 3])).toEqual({
      ok: true,
      drawing: {
        id: "drawing-1",
        shape: "line",
        coordinates: [[0, 0], [2, 3]]
      }
    });
  });

  it("translates all coordinates from the drawing anchor", () => {
    const drawing = {
      id: "drawing-2",
      shape: "rectangle" as const,
      coordinates: [[0, 0], [2, 4]] as [number, number][]
    };
    expect(mapDrawingAnchor(drawing)).toEqual([1, 2]);
    expect(translateMapDrawing(drawing, [1, 2], [4, 6])).toEqual({
      ok: true,
      drawing: {
        ...drawing,
        coordinates: [[3, 4], [5, 8]]
      }
    });
  });

  it("buffers point and line shapes into polygons", () => {
    for (const drawing of [{
      id: "point",
      shape: "point" as const,
      coordinates: [[103.8, 1.3]] as [number, number][]
    }, {
      id: "line",
      shape: "line" as const,
      coordinates: [[103.8, 1.3], [103.9, 1.4]] as [number, number][]
    }]) {
      const result = bufferMapDrawing(drawing, 1, "metric");
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.drawing.id).toBe(drawing.id);
        expect(result.drawing.shape).toBe("polygon");
        expect(result.drawing.coordinates.length).toBeGreaterThan(3);
      }
    }
  });

  it("fails closed for invalid replacements, distances, and translations", () => {
    const drawing = {
      id: "drawing-3",
      shape: "point" as const,
      coordinates: [[0, 0]] as [number, number][]
    };
    expect(replaceMapDrawingGeometry(drawing, "polygon", [[0, 0]])).toEqual({
      ok: false,
      error: "invalid-coordinate"
    });
    expect(bufferMapDrawing(drawing, 0, "metric")).toEqual({
      ok: false,
      error: "invalid-distance"
    });
    expect(translateMapDrawing(drawing, [0, 0], [181, 0])).toEqual({
      ok: false,
      error: "invalid-coordinate"
    });
  });
});
