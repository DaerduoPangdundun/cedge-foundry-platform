import { describe, expect, it } from "vitest";
import { parseMapChoroplethValue } from "./mapChoroplethValue";

describe("Map Choropleth value definitions", () => {
  it("preserves a governed expression with declared aggregation and region inputs", () => {
    expect(parseMapChoroplethValue({
      kind: "expression",
      aggregations: [{
        id: "tonnage",
        metric: { operation: "sum", propertyId: "grossTonnage" }
      }],
      regionProperties: [{ id: "area", propertyId: "areaSquareKm" }],
      expression: {
        kind: "operator",
        operator: "divide",
        args: [
          { kind: "input", path: "aggregations.tonnage" },
          { kind: "input", path: "region.area" }
        ]
      }
    })).toMatchObject({
      kind: "expression",
      aggregations: [{ id: "tonnage" }],
      regionProperties: [{ id: "area", propertyId: "areaSquareKm" }]
    });
  });

  it("rejects undeclared expression inputs and duplicate references", () => {
    expect(parseMapChoroplethValue({
      kind: "expression",
      aggregations: [
        { id: "value", metric: { operation: "count" } },
        { id: "value", metric: { operation: "count" } }
      ],
      regionProperties: [],
      expression: { kind: "input", path: "aggregations.value" }
    })).toBeUndefined();
    expect(parseMapChoroplethValue({
      kind: "expression",
      aggregations: [{ id: "value", metric: { operation: "count" } }],
      regionProperties: [],
      expression: { kind: "input", path: "browser.metric" }
    })).toBeUndefined();
  });
});
