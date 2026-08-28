import { createExpression } from "@maplibre/maplibre-gl-style-spec";
import { describe, expect, it } from "vitest";
import {
  mapFeatureOpacityExpression,
  mapPointDisplayRadiusExpression,
  mapPointDisplayRadiusProperty,
  mapPointDisplayTextSizeExpression
} from "./mapPointDisplayRuntime";

describe("map point display runtime", () => {
  it("creates isolated, valid data-driven radius expressions", () => {
    expect(mapPointDisplayRadiusProperty("main points/1"))
      .toBe("displayRadius_main_points_1");
    expect(mapPointDisplayRadiusExpression("main points/1")).toEqual([
      "+",
      ["to-number", ["get", "displayRadius_main_points_1"], 0],
      ["case", ["boolean", ["get", "selected"], false], 2, 0]
    ]);
    expect(createExpression(mapPointDisplayRadiusExpression("main points/1")).result)
      .toBe("success");
    expect(createExpression(mapPointDisplayTextSizeExpression("main points/1")).result)
      .toBe("success");
    expect(createExpression(mapFeatureOpacityExpression()).result).toBe("success");
  });

  it("converts governed meter radii with feature latitude and map zoom", () => {
    const expression = mapPointDisplayRadiusExpression("pond", "meters");
    expect(expression).toContain("interpolate");
    expect(JSON.stringify(expression)).toContain('"zoom"');
    expect(JSON.stringify(expression)).toContain('"latitude"');
    expect(JSON.stringify(expression)).toContain('"cos"');
    expect(createExpression(expression).result).toBe("success");
  });
});
