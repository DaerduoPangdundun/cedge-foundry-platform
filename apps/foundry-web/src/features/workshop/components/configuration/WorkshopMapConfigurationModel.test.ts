import { describe, expect, it } from "vitest";
import type { ObjectType } from "../../../../shared/types";
import {
  availableWorkshopMapDisplayKinds,
  moveWorkshopMapItem,
  nextWorkshopMapId
} from "./WorkshopMapConfigurationModel";
import { defaultDisplayForKind } from "./WorkshopMapGeometryDisplayEditor";

describe("Workshop Map canonical configuration model", () => {
  it("offers official object display families from published spatial bindings", () => {
    expect(availableWorkshopMapDisplayKinds(factObjectType(), [factObjectType(), regionObjectType()]))
      .toEqual([
        "point",
        "heatmap",
        "line-segment",
        "geoshape",
        "h3-hexagon",
        "track-line",
        "track-breadcrumb",
        "choropleth"
      ]);
    const trackOnly = factObjectType();
    trackOnly.spatial!.pointBindings = [];
    expect(availableWorkshopMapDisplayKinds(trackOnly, [trackOnly])).toEqual([
      "point",
      "heatmap",
      "geoshape",
      "h3-hexagon",
      "track-line",
      "track-breadcrumb",
      "choropleth"
    ]);
  });

  it("creates governed defaults for line segment, H3, and Choropleth displays", () => {
    const objectType = factObjectType();
    const objectTypes = [objectType, regionObjectType()];
    expect(defaultDisplayForKind("line-segment", objectType, objectTypes, "line")).toMatchObject({
      id: "line",
      kind: "line-segment",
      sourceBindingId: "origin",
      targetBindingId: "destination",
      loadingMethod: "object",
      strokeStyle: "solid"
    });
    expect(defaultDisplayForKind("h3-hexagon", objectType, objectTypes, "h3")).toMatchObject({
      id: "h3",
      kind: "h3-hexagon",
      h3BindingId: "cell",
      fill: true,
      loadingMethod: "object"
    });
    expect(defaultDisplayForKind("choropleth", objectType, objectTypes, "regions")).toMatchObject({
      id: "regions",
      kind: "choropleth",
      regionPropertyId: "regionCode",
      regionObjectTypeId: "Region",
      regionIdentityPropertyId: "code",
      regionShapeBindingId: "boundary",
      value: { kind: "standard", metric: { operation: "count" } }
    });
    expect(defaultDisplayForKind("track-line", objectType, objectTypes, "track")).toMatchObject({
      id: "track",
      kind: "track-line",
      geometrySource: { type: "track", bindingId: "history" },
      interpolationMode: "linear",
      maxTimeGapSeconds: 3_600,
      loadingMethod: "object"
    });
    expect(defaultDisplayForKind("point", {
      ...objectType,
      spatial: { ...objectType.spatial, pointBindings: [] }
    }, objectTypes, "current-position")).toMatchObject({
      id: "current-position",
      kind: "point",
      geometrySource: { type: "track", bindingId: "history" },
      interpolationMode: "linear",
      maxTimeGapSeconds: 3_600
    });
  });

  it("keeps layer order and generated IDs deterministic", () => {
    expect(moveWorkshopMapItem(["a", "b", "c"], 1, -1)).toEqual(["b", "a", "c"]);
    expect(moveWorkshopMapItem(["a", "b", "c"], 2, 1)).toEqual(["a", "b", "c"]);
    expect(nextWorkshopMapId("point", ["point-1", "point-2"])).toBe("point-3");
  });
});

function factObjectType(): ObjectType {
  return {
    id: "Fact",
    label: { default: "Fact" },
    properties: [
      { id: "regionCode", label: { default: "Region code" }, type: "string" },
      { id: "value", label: { default: "Value" }, type: "double" }
    ],
    spatial: {
      pointBindings: [
        { bindingId: "origin", longitudePropertyId: "originLon", latitudePropertyId: "originLat" },
        { bindingId: "destination", longitudePropertyId: "destinationLon", latitudePropertyId: "destinationLat" }
      ],
      shapeBindings: [{ bindingId: "footprint", propertyId: "shape" }],
      h3Bindings: [{ bindingId: "cell", propertyId: "h3" }],
      trackBindings: [{
        bindingId: "history",
        longitudeTimeSeriesPropertyId: "longitudeHistory",
        latitudeTimeSeriesPropertyId: "latitudeHistory"
      }]
    }
  } as ObjectType;
}

function regionObjectType(): ObjectType {
  return {
    id: "Region",
    label: { default: "Region" },
    properties: [{ id: "code", label: { default: "Code" }, type: "string" }],
    spatial: { shapeBindings: [{ bindingId: "boundary", propertyId: "shape" }] }
  } as ObjectType;
}
