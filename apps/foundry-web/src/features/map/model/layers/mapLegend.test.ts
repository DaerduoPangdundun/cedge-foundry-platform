import { describe, expect, it } from "vitest";
import { defaultMapLayerStyle, type MapLayerStyle } from "../shared/mapTypes";
import {
  mapLayerLegendEntries,
  resolvedMapLayerLegendStyle,
  visibleMapLayerLegendEntries
} from "./mapLegend";

describe("map legend model", () => {
  it("derives stable entries from configured layer displays", () => {
    expect(mapLayerLegendEntries(style()).map((entry) => entry.id)).toEqual([
      "color",
      "radius:circle-1",
      "cluster:circle-1",
      "choropleth:regions-1",
      "opacity"
    ]);
  });

  it("defaults the layer title on and normalizes hidden entry identifiers", () => {
    expect(resolvedMapLayerLegendStyle(undefined)).toEqual({
      visible: true,
      hiddenEntryIds: []
    });
    expect(resolvedMapLayerLegendStyle({
      visible: false,
      hiddenEntryIds: [" color ", "", "color", "radius:circle-1"]
    })).toEqual({
      visible: false,
      hiddenEntryIds: ["color", "radius:circle-1"]
    });
  });

  it("filters only configured legend rows without changing display styling", () => {
    expect(visibleMapLayerLegendEntries({
      ...style(),
      legend: {
        visible: true,
        hiddenEntryIds: ["color", "cluster:circle-1"]
      }
    }).map((entry) => entry.id)).toEqual([
      "radius:circle-1",
      "choropleth:regions-1",
      "opacity"
    ]);
  });

  it("keeps new fixed-color layers out of the legend until explicitly included", () => {
    expect(defaultMapLayerStyle.legend).toEqual({
      visible: true,
      hiddenEntryIds: ["color"]
    });
    expect(visibleMapLayerLegendEntries(defaultMapLayerStyle)).toEqual([]);
    expect(visibleMapLayerLegendEntries({
      ...defaultMapLayerStyle,
      color: {
        mode: "continuous",
        valueSource: { type: "property", propertyId: "speed" },
        min: 0,
        max: 10,
        startColor: "#000000",
        endColor: "#ffffff"
      },
      legend: undefined
    }).map((entry) => entry.id)).toEqual(["color"]);
  });
});

function style(): MapLayerStyle {
  return {
    opacity: 0.9,
    opacityStyle: {
      mode: "time",
      activeOpacity: 1,
      inactiveOpacity: 0.2,
      activeBufferSeconds: 30,
      fadeDurationSeconds: 60,
      hideUntilOccurred: false
    },
    color: { mode: "fixed" },
    displays: [
      {
        id: "circle-1",
        type: "circle",
        visible: true,
        radius: 7,
        radiusStyle: {
          mode: "value",
          valueSource: { type: "property", propertyId: "speed" },
          mapping: "none"
        },
        cluster: {
          enabled: true,
          radius: 50,
          maxZoom: 14,
          aggregation: "count",
          colorByValue: false,
          radiusByValue: true
        }
      },
      {
        id: "regions-1",
        type: "choropleth",
        visible: true,
        regionPropertyId: "country",
        regionObjectTypeId: "Region",
        regionIdentityPropertyId: "code",
        regionShapeBindingId: "boundary",
        value: { kind: "standard", metric: { operation: "count" } },
        startColor: "#ffffff",
        endColor: "#000000",
        noDataColor: "#cccccc",
        strokeColor: "#333333",
        width: 1
      }
    ]
  };
}
