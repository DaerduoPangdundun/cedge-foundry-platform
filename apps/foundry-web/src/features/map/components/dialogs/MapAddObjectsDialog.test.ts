import { describe, expect, it } from "vitest";
import type { ObjectType } from "../../../../shared/types";
import {
  mapCanAddEntireObjectType,
  mapVisibleSelectedObjectType
} from "./MapAddObjectsDialog";

const spatialType = (id: string) => ({
  id,
  label: { default: id },
  description: { default: "" },
  category: "custom",
  primaryKey: "id",
  displayField: "name",
  dataSources: [],
  properties: [],
  spatial: { pointBindings: [{ bindingId: "position", longitudePropertyId: "lon", latitudePropertyId: "lat" }] },
  tools: []
} as ObjectType);

describe("MapAddObjectsDialog complete object-type policy", () => {
  it("allows an unfiltered object type to persist as a governed query even when its first page is complete", () => {
    expect(mapCanAddEntireObjectType({ objectQuery: "", filterCount: 0 })).toBe(true);
  });

  it("does not widen a searched or filtered result into the complete object type", () => {
    expect(mapCanAddEntireObjectType({ objectQuery: "forecast", filterCount: 0 })).toBe(false);
    expect(mapCanAddEntireObjectType({ objectQuery: "   ", filterCount: 1 })).toBe(false);
  });

  it("does not keep querying the previously selected type after the type search hides it", () => {
    const weather = spatialType("NeaTwoHourWeatherForecastArea");
    expect(mapVisibleSelectedObjectType(weather, [spatialType("AquacultureFarm")])).toBeNull();
    expect(mapVisibleSelectedObjectType(weather, [weather])).toBe(weather);
  });
});
