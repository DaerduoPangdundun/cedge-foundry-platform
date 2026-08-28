import { describe, expect, it } from "vitest";
import type { ObjectType, OntologyGroup } from "../../../shared/types";
import { filterObjectTypeGroups, objectTypeGroups, recordColumns } from "./objectExplorerModel";

const partType = {
  id: "Part",
  label: { default: "Part", translations: { "zh-CN": "零件" } },
  description: "Manufactured part",
  category: "manufacturing",
  primaryKey: "id",
  displayField: "name",
  dataSources: [],
  properties: [{ id: "name", label: "Name", type: "string" }],
  tools: [],
  groups: ["manufacturing"]
} as ObjectType;

describe("Object Explorer model", () => {
  it("builds configured groups from live ontology membership", () => {
    const groups = objectTypeGroups([partType], [{
      id: "manufacturing",
      label: "Manufacturing",
      description: "",
      objectTypeIds: ["Part"],
      status: "ready"
    } as OntologyGroup], "en-US");
    expect(groups[0]?.objectTypes.map((item) => item.id)).toEqual(["Part"]);
  });

  it("searches labels, descriptions, identifiers, and property labels", () => {
    const groups = objectTypeGroups([partType], [], "en-US");
    expect(filterObjectTypeGroups(groups, "Name", "all")[0]?.objectTypes[0]?.id).toBe("Part");
    expect(filterObjectTypeGroups(groups, "Manuf* AND Name", "all")[0]?.objectTypes[0]?.id).toBe("Part");
    expect(filterObjectTypeGroups(groups, "Manufactured NOT missing", "all")[0]?.objectTypes[0]?.id).toBe("Part");
    expect(filterObjectTypeGroups(groups, "missing", "all")).toEqual([]);
  });

  it("puts the display field first when choosing result columns", () => {
    expect(recordColumns(partType, [{
      objectTypeId: "Part",
      objectId: "P-1",
      properties: { status: "active", name: "Pump" }
    }])).toEqual(["name", "status"]);
  });
});
