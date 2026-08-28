import { describe, expect, it } from "vitest";
import type { ObjectType } from "../../../../shared/types";
import {
  mapGeorectifiedImageBindings,
  mapGeorectifiedImageBounds,
  mapGeorectifiedImageUrl,
  mapObjectGeorectifiedImages
} from "./mapGeorectifiedImages";

const objectType = {
  id: "imagery",
  properties: [
    { id: "image_url", type: "string" },
    {
      id: "image_bounds",
      type: "geoshape",
      typeClasses: [{ kind: "geo", name: "bounds.image_url" }]
    }
  ],
  spatial: {
    pointBindings: [],
    shapeBindings: [{
      bindingId: "image-bounds",
      propertyId: "image_bounds",
      searchable: true,
      spatialReference: { srid: 4326, axisOrder: "longitude_latitude" }
    }]
  }
} as unknown as ObjectType;

const clockwiseBounds = {
  type: "Polygon",
  coordinates: [[
    [103.7, 1.2],
    [103.7, 1.3],
    [103.8, 1.3],
    [103.8, 1.2],
    [103.7, 1.2]
  ]]
};

describe("Map georectified images", () => {
  it("derives the image URL and bounds pair only from the official type class contract", () => {
    expect(mapGeorectifiedImageBindings(objectType)).toEqual([{
      imageUrlPropertyId: "image_url",
      boundsPropertyId: "image_bounds",
      shapeBindingId: "image-bounds"
    }]);
    expect(mapGeorectifiedImageBindings({
      ...objectType,
      properties: objectType.properties.map((property) => (
        property.id === "image_bounds" ? { ...property, typeClasses: [] } : property
      ))
    })).toEqual([]);
  });

  it("accepts supported HTTP image URLs and rejects unsupported or unsafe values", () => {
    expect(mapGeorectifiedImageUrl("https://example.com/aerial.WEBP?version=2"))
      .toBe("https://example.com/aerial.WEBP?version=2");
    expect(mapGeorectifiedImageUrl("/api/media/chart.svg")).toBe("/api/media/chart.svg");
    expect(mapGeorectifiedImageUrl("javascript:alert(1).png")).toBeNull();
    expect(mapGeorectifiedImageUrl("https://example.com/aerial.tif")).toBeNull();
  });

  it("requires one clockwise quadrilateral ring", () => {
    expect(mapGeorectifiedImageBounds(clockwiseBounds)).toHaveLength(4);
    expect(mapGeorectifiedImageBounds({
      ...clockwiseBounds,
      coordinates: [[...clockwiseBounds.coordinates[0]].reverse()]
    })).toBeNull();
    expect(mapGeorectifiedImageBounds({
      type: "Polygon",
      coordinates: [[[0, 0], [1, 1], [0, 1], [1, 0], [0, 0]]]
    })).toBeNull();
  });

  it("projects only records satisfying the published binding and data contract", () => {
    expect(mapObjectGeorectifiedImages([
      {
        objectTypeId: "imagery",
        objectId: "scene-1",
        displayName: "Aerial scene",
        properties: {
          image_url: "https://example.com/scene.png",
          image_bounds: clockwiseBounds
        }
      },
      {
        objectTypeId: "imagery",
        objectId: "scene-2",
        properties: {
          image_url: "https://example.com/scene.tif",
          image_bounds: clockwiseBounds
        }
      }
    ], objectType, mapGeorectifiedImageBindings(objectType)[0]!)).toMatchObject([{
      objectId: "scene-1",
      imageUrl: "https://example.com/scene.png",
      boundsPropertyId: "image_bounds"
    }]);
  });
});
