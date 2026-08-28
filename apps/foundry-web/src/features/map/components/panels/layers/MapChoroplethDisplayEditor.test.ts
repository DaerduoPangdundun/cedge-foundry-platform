import { describe, expect, it } from "vitest";
import type { ObjectType } from "../../../../../shared/types";
import { choroplethMetricProperties } from "./MapChoroplethDisplayEditor";

const objectType = {
  id: "vessel",
  properties: [
    { id: "name", type: "string" },
    { id: "grossTonnage", type: "double" },
    { id: "yearBuilt", type: "integer" },
    { id: "speedSourceValue", type: "number" }
  ]
} as ObjectType;

describe("choropleth metric properties", () => {
  it("uses every property for cardinality and numeric properties for calculations", () => {
    expect(choroplethMetricProperties(objectType, "cardinality").map(({ id }) => id))
      .toEqual(["name", "grossTonnage", "yearBuilt", "speedSourceValue"]);
    expect(choroplethMetricProperties(objectType, "sum").map(({ id }) => id))
      .toEqual(["grossTonnage", "yearBuilt", "speedSourceValue"]);
  });
});
