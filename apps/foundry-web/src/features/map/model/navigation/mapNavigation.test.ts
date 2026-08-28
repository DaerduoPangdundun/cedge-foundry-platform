import type { PlatformObjectRecord } from "#shared/objects";
import { describe, expect, it } from "vitest";
import type { ObjectType } from "../../../../shared/types";
import type { MapAnnotation } from "../annotations/mapAnnotations";
import {
  mapNavigationTargetPoints,
  parseMapCoordinateQuery
} from "./mapNavigation";
import {
  defaultMapLayerStyle,
  type MapLayerState,
  type MapSelection
} from "../shared/mapTypes";

const objectType = {
  id: "MaritimeReportingPoint",
  displayName: "Maritime reporting point"
} as unknown as ObjectType;

const records = [
  {
    objectId: "bedok-light",
    objectTypeId: objectType.id,
    displayName: "Bedok Light",
    properties: { station: "VTIS East", channel: 10 }
  },
  {
    objectId: "sultan-shoal-light",
    objectTypeId: objectType.id,
    displayName: "Sultan Shoal Light",
    properties: { station: "Reference" }
  }
] as PlatformObjectRecord[];

const layer = {
  id: "reporting-points",
  name: "Reporting points",
  objectType,
  records,
  points: [
    {
      id: "bedok-point",
      objectId: "bedok-light",
      objectTypeId: objectType.id,
      displayName: "Bedok Light",
      bindingId: "location",
      longitude: 103.93275,
      latitude: 1.309066667
    },
    {
      id: "sultan-point",
      objectId: "sultan-shoal-light",
      objectTypeId: objectType.id,
      displayName: "Sultan Shoal Light",
      bindingId: "location",
      longitude: 103.648066667,
      latitude: 1.239616667
    }
  ],
  excludedObjectIds: [],
  status: "ready",
  visible: true,
  locked: false,
  color: "#2d72d2",
  style: defaultMapLayerStyle
} satisfies MapLayerState;

const annotation = {
  id: "harbour-area",
  shape: "rectangle",
  coordinates: [[179, 1], [-179, 2]],
  title: "Harbour area",
  notes: ""
} satisfies MapAnnotation;

describe("map navigation", () => {
  it("parses latitude-longitude and longitude-latitude coordinate input", () => {
    expect(parseMapCoordinateQuery("1.3521, 103.8198")).toEqual({
      coordinate: [103.8198, 1.3521],
      label: "1.3521, 103.8198"
    });
    expect(parseMapCoordinateQuery("103.8198 E, 1.3521 N")?.coordinate).toEqual([
      103.8198,
      1.3521
    ]);
    expect(parseMapCoordinateQuery("103.8198, 1.3521")?.coordinate).toEqual([
      103.8198,
      1.3521
    ]);
  });

  it("rejects malformed and out-of-range coordinates", () => {
    expect(parseMapCoordinateQuery("bedok 1.2 103.8")).toBeNull();
    expect(parseMapCoordinateQuery("91, 181")).toBeNull();
  });

  it("uses selected points before all visible layer points for keyboard focus", () => {
    const selection = {
      objectTypeId: objectType.id,
      objectId: "bedok-light",
      displayName: "Bedok Light",
      bindingId: "location",
      point: layer.points[0],
      record: records[0]
    } satisfies MapSelection;
    expect(mapNavigationTargetPoints([layer], [selection])).toEqual([[103.93275, 1.309066667]]);
    expect(mapNavigationTargetPoints([layer], [])).toHaveLength(2);
    expect(mapNavigationTargetPoints([{ ...layer, visible: false }], [])).toEqual([]);
  });

  it("includes annotation geometry and prioritizes mixed selection", () => {
    const allPoints = mapNavigationTargetPoints([layer], [], [annotation]);
    expect(allPoints).toHaveLength(6);

    const selectedPoints = mapNavigationTargetPoints([layer], [], [annotation], [annotation]);
    expect(selectedPoints).toHaveLength(4);
    expect(selectedPoints.every((point) => point[0] >= 179 && point[0] <= 181)).toBe(true);
  });

  it("unwraps only dateline-crossing longitudes for compact bounds", () => {
    const datelinePoints = mapNavigationTargetPoints([], [], [annotation]);
    const longitudes = datelinePoints.map(([longitude]) => longitude);
    expect(Math.max(...longitudes) - Math.min(...longitudes)).toBe(2);

    const ordinaryPoints = mapNavigationTargetPoints([layer], []);
    expect(ordinaryPoints).toEqual(layer.points.map(
      (point) => [point.longitude, point.latitude]
    ));
  });
});

