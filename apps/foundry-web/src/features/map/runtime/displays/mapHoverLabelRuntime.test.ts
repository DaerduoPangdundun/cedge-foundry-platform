import { describe, expect, it } from "vitest";
import type { FilterSpecification } from "maplibre-gl";
import { mapPointLabelFilter } from "./mapHoverLabelRuntime";

describe("Map hover label runtime", () => {
  const displayFilter = [
    "==",
    ["get", "pointDisplayId"],
    "display-one"
  ] as FilterSpecification;

  it("keeps an always-visible label on its display filter", () => {
    expect(mapPointLabelFilter(displayFilter, "always")).toBe(displayFilter);
  });

  it("fails closed until an object is hovered", () => {
    expect(mapPointLabelFilter(displayFilter, "hover")).toEqual([
      "all",
      displayFilter,
      [
        "==",
        ["get", "objectId"],
        "__platform_map_no_hovered_object__"
      ]
    ]);
  });

  it("filters a hover label to the current system object id", () => {
    expect(mapPointLabelFilter(displayFilter, "hover", "vessel-42")).toEqual([
      "all",
      displayFilter,
      ["==", ["get", "objectId"], "vessel-42"]
    ]);
  });
});
