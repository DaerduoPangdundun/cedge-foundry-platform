import { describe, expect, it } from "vitest";
import type { MapAnnotation } from "../annotations/mapAnnotations";
import type { MapSelection } from "../shared/mapTypes";
import { mapShapeDrawingFromSelection } from "./mapShapeFromSelection";

function selection(longitude: number, latitude: number): MapSelection {
  return {
    objectTypeId: "vessel",
    objectId: `${longitude}-${latitude}`,
    displayName: "Vessel",
    bindingId: "position",
    point: {
      id: `${longitude}-${latitude}-position`,
      objectId: `${longitude}-${latitude}`,
      objectTypeId: "vessel",
      displayName: "Vessel",
      bindingId: "position",
      longitude,
      latitude
    }
  };
}

function annotation(
  shape: MapAnnotation["shape"],
  coordinates: MapAnnotation["coordinates"]
): MapAnnotation {
  return {
    id: `annotation-${shape}`,
    shape,
    coordinates,
    title: "",
    notes: ""
  };
}

describe("shape from map selection", () => {
  it("creates a point or line for one or two unique selected positions", () => {
    expect(mapShapeDrawingFromSelection(
      "drawing-1",
      [selection(10, 20), selection(10, 20)],
      []
    )).toEqual({
      id: "drawing-1",
      shape: "point",
      coordinates: [[10, 20]]
    });
    expect(mapShapeDrawingFromSelection(
      "drawing-2",
      [selection(11, 21), selection(10, 20)],
      []
    )).toEqual({
      id: "drawing-2",
      shape: "line",
      coordinates: [[10, 20], [11, 21]]
    });
  });

  it("creates a convex hull around mixed object and annotation geometry", () => {
    expect(mapShapeDrawingFromSelection(
      "drawing-3",
      [selection(0, 0), selection(1, 1)],
      [annotation("polygon", [[-1, -1], [2, -1], [2, 2], [-1, 2]])]
    )).toEqual({
      id: "drawing-3",
      shape: "polygon",
      coordinates: [[-1, -1], [2, -1], [2, 2], [-1, 2]]
    });
  });

  it("expands rectangle and circle annotations before computing the cover", () => {
    const result = mapShapeDrawingFromSelection("drawing-4", [], [
      annotation("rectangle", [[0, 0], [2, 1]]),
      annotation("circle", [[4, 0], [5, 0]])
    ]);
    expect(result?.shape).toBe("polygon");
    expect(result?.coordinates.some(([longitude]) => longitude > 4.9)).toBe(true);
    expect(result?.coordinates.some(([longitude, latitude]) => (
      longitude === 0 && latitude === 1
    ))).toBe(true);
  });

  it("degrades collinear selections to a line and rejects invalid input", () => {
    expect(mapShapeDrawingFromSelection(
      "drawing-5",
      [selection(0, 0), selection(1, 1), selection(2, 2)],
      []
    )).toEqual({
      id: "drawing-5",
      shape: "line",
      coordinates: [[0, 0], [2, 2]]
    });
    expect(mapShapeDrawingFromSelection("", [selection(0, 0)], [])).toBeNull();
    expect(mapShapeDrawingFromSelection("drawing-6", [], [])).toBeNull();
  });

  it("excludes server-rendered objects from shape creation", () => {
    const tileSelection = {
      ...selection(10, 20),
      renderSource: "tile" as const
    };
    const choroplethSelection = {
      ...selection(12, 22),
      renderSource: "choropleth" as const
    };
    expect(mapShapeDrawingFromSelection("drawing-7", [tileSelection], [])).toBeNull();
    expect(mapShapeDrawingFromSelection(
      "drawing-8",
      [choroplethSelection],
      []
    )).toBeNull();
    expect(mapShapeDrawingFromSelection(
      "drawing-9",
      [tileSelection, choroplethSelection, selection(11, 21)],
      []
    )).toEqual({
      id: "drawing-9",
      shape: "point",
      coordinates: [[11, 21]]
    });
  });
});
