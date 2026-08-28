import { describe, expect, it } from "vitest";
import { createExpression } from "@maplibre/maplibre-gl-style-spec";
import type { MapResolvedPointDisplay } from "../../model/displays/mapDisplays";
import {
  mapClusterLabelExpression,
  mapClusterMetricDomain,
  mapClusterMetricExpression,
  mapClusterOpacityExpression,
  mapClusterPointRadiusExpression,
  mapClusterRuntimeIds,
  mapClusterRuntimePrefix
} from "./mapClusterDisplayRuntime";

describe("map cluster display runtime ids", () => {
  it("isolates sources by display and source-defining cluster configuration", () => {
    const display: MapResolvedPointDisplay = {
      id: "main points",
      type: "circle",
      visible: true,
      radius: 7,
      radiusStyle: { mode: "fixed" },
      shape: "circle",
      iconSource: { type: "object-default" },
      rotation: { mode: "fixed", degrees: 0 },
      zoom: { min: 0, max: 24 },
      loadingMethod: "auto",
      label: {
        visibility: "hidden",
        presentation: "minimal",
        rows: [{ type: "display-name" }],
        enableHeader: false,
        showMissingData: false,
        zoom: { min: 0, max: 24 }
      },
      cluster: {
        enabled: true,
        radius: 55,
        maxZoom: 13,
        aggregation: "average",
        propertyId: "speed",
        colorByValue: true,
        radiusByValue: true
      }
    };
    const ids = mapClusterRuntimeIds("vessels", display);
    expect(ids.source).toContain("main-points-55-13-average-speed-opacity-v1-source");
    expect(Object.values(ids).every((id) => (
      id.startsWith(mapClusterRuntimePrefix("vessels"))
    ))).toBe(true);
    expect(mapClusterRuntimeIds("vessels", {
      ...display,
      cluster: { ...display.cluster, radius: 60 }
    }).source).not.toBe(ids.source);
  });

  it("computes stable domains and expressions for supported aggregations", () => {
    expect(mapClusterMetricDomain([], "count", 12)).toEqual([1, 12]);
    expect(mapClusterMetricDomain([-3, 2, 7], "sum", 3)).toEqual([-3, 9]);
    expect(mapClusterMetricDomain([4, 4], "average", 2)).toEqual([4, 5]);
    expect(mapClusterMetricExpression("sum")).toEqual(["get", "clusterMetricSum"]);
    expect(mapClusterMetricExpression("average")).toEqual([
      "case",
      [">", ["get", "clusterMetricCount"], 0],
      ["/", ["get", "clusterMetricSum"], ["get", "clusterMetricCount"]],
      0
    ]);
    expect(createExpression(mapClusterMetricExpression("average")).result).toBe("success");
    expect(createExpression(mapClusterLabelExpression("average")).result).toBe("success");
    expect(createExpression(mapClusterPointRadiusExpression()).result).toBe("success");
    expect(createExpression(mapClusterOpacityExpression()).result).toBe("success");
  });
});
