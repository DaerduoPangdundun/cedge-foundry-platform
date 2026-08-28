import { describe, expect, it } from "vitest";
import { workshopMapDrawnShape } from "./localMapDrawing";
import { workshopMapGeometryIntersectsDrawnShape } from "./localMapSpatialSelection";

function shape(kind: "point" | "line" | "polygon" | "rectangle") {
  const coordinates: [number, number][] = kind === "point"
    ? [[103.85, 1.28]]
    : kind === "line"
      ? [[103.8, 1.2], [103.9, 1.3]]
      : kind === "rectangle"
        ? [[103.8, 1.2], [103.9, 1.3]]
        : [[103.8, 1.2], [103.9, 1.2], [103.9, 1.3]];
  return workshopMapDrawnShape({
    id: `${kind}-1`,
    kind,
    coordinates,
    color: "#137cbd",
    opacity: 0.25
  })!;
}

describe("Workshop local Map spatial selection", () => {
  it("selects points inside a drawn polygon and rejects points outside", () => {
    const drawn = shape("rectangle");
    expect(workshopMapGeometryIntersectsDrawnShape({
      type: "Point",
      coordinates: [103.85, 1.25]
    }, drawn)).toBe(true);
    expect(workshopMapGeometryIntersectsDrawnShape({
      type: "Point",
      coordinates: [103.95, 1.25]
    }, drawn)).toBe(false);
  });

  it("selects a geoshape when its boundary crosses the drawn shape", () => {
    const drawn = shape("rectangle");
    expect(workshopMapGeometryIntersectsDrawnShape({
      type: "Polygon",
      coordinates: [[
        [103.75, 1.25],
        [103.85, 1.25],
        [103.85, 1.35],
        [103.75, 1.35],
        [103.75, 1.25]
      ]]
    }, drawn)).toBe(true);
  });

  it("handles line and multi-geometry intersections", () => {
    expect(workshopMapGeometryIntersectsDrawnShape({
      type: "MultiPoint",
      coordinates: [[103.85, 1.25], [104.2, 1.8]]
    }, shape("rectangle"))).toBe(true);
    expect(workshopMapGeometryIntersectsDrawnShape({
      type: "LineString",
      coordinates: [[103.75, 1.15], [103.95, 1.35]]
    }, shape("line"))).toBe(true);
    expect(workshopMapGeometryIntersectsDrawnShape({
      type: "LineString",
      coordinates: [[104, 1.5], [104.1, 1.6]]
    }, shape("line"))).toBe(false);
  });
});
