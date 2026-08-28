import { describe, expect, it } from "vitest";
import {
  objectExplorerAddFilterNode,
  objectExplorerApiFilterExpression,
  objectExplorerEmptyFilterGroup,
  objectExplorerFilterOperators,
  objectExplorerFilterTermCount,
  objectExplorerFilterValue,
  objectExplorerRelations,
  objectExplorerRemoveFilterNode,
  objectExplorerSetFilterGroupOperator
} from "./objectExplorerFilterModel";

describe("Object Explorer property filter model", () => {
  it("uses text modifiers only for text-like properties", () => {
    expect(objectExplorerFilterOperators("string")).toEqual([
      "equals",
      "not_equals",
      "contains",
      "starts_with"
    ]);
    expect(objectExplorerFilterOperators("number")).toEqual(["equals", "not_equals"]);
  });

  it("coerces typed values without inventing missing values", () => {
    expect(objectExplorerFilterValue("number", "12.5")).toBe(12.5);
    expect(objectExplorerFilterValue("number", "not-a-number")).toBeNull();
    expect(objectExplorerFilterValue("boolean", "false")).toBe(false);
    expect(objectExplorerFilterValue("string", "  Singapore  ")).toBe("Singapore");
  });

  it("builds the governed object query filter payload", () => {
    expect(objectExplorerApiFilterExpression({
      ...objectExplorerEmptyFilterGroup(),
      children: [{
        id: "filter-one",
        kind: "property",
        label: "Name",
        propertyId: "name",
        propertyType: "string",
        operator: "starts_with",
        value: "Jolly"
      }]
    })).toEqual({
      kind: "property",
      propertyId: "name",
      operator: "starts_with",
      value: "Jolly"
    });
  });

  it("builds nested AND/OR relationship payloads from live ontology links", () => {
    const objectTypes = [
      {
        id: "Flight",
        label: "Flight",
        description: "",
        category: "Demo",
        primaryKey: "id",
        displayField: "id",
        dataSources: [],
        properties: [],
        tools: []
      },
      {
        id: "Aircraft",
        label: "Aircraft",
        description: "",
        category: "Demo",
        primaryKey: "id",
        displayField: "id",
        dataSources: [],
        properties: [],
        tools: []
      }
    ];
    const relations = objectExplorerRelations("Flight", [{
      id: "flight-aircraft",
      label: "Aircraft",
      description: "",
      from: "Flight",
      to: "Aircraft",
      cardinality: "many_to_one",
      dataSources: [],
      resolverTools: [],
      implemented: true
    }], objectTypes, "en-US");
    expect(relations).toMatchObject([{
      linkTypeId: "flight-aircraft",
      direction: "outgoing",
      linkedObjectTypeId: "Aircraft"
    }]);
    expect(objectExplorerApiFilterExpression({
      id: "root",
      kind: "group",
      operator: "or",
      children: [{
        id: "filter-one",
        kind: "link",
        label: "Aircraft",
        linkTypeId: "flight-aircraft",
        direction: "outgoing",
        operator: "has"
      }, {
        id: "filter-two",
        kind: "linked_object",
        label: "Aircraft",
        linkTypeId: "flight-aircraft",
        direction: "outgoing",
        linkedObjectTypeId: "Aircraft",
        objectIds: ["aircraft-one"]
      }]
    })).toEqual({
      kind: "group",
      operator: "or",
      clauses: [
        {
          kind: "link",
          linkTypeId: "flight-aircraft",
          direction: "outgoing",
          operator: "has"
        },
        {
          kind: "linked_object",
          linkTypeId: "flight-aircraft",
          direction: "outgoing",
          linkedObjectTypeId: "Aircraft",
          objectIds: ["aircraft-one"]
        }
      ]
    });
  });

  it("builds nested expressions and simplifies adjacent equal operators", () => {
    const first = {
      id: "first",
      kind: "property" as const,
      label: "Status",
      propertyId: "status",
      propertyType: "string",
      operator: "equals" as const,
      value: "open"
    };
    const second = { ...first, id: "second", value: "pending" };
    const third = { ...first, id: "third", value: "closed" };
    let root = objectExplorerAddFilterNode(objectExplorerEmptyFilterGroup(), "root", first);
    root = objectExplorerAddFilterNode(root, "root", {
      id: "nested",
      kind: "group",
      operator: "or",
      children: [second, third]
    });

    expect(objectExplorerFilterTermCount(root)).toBe(3);
    expect(objectExplorerApiFilterExpression(root)).toMatchObject({
      kind: "group",
      operator: "and",
      clauses: [
        { kind: "property", value: "open" },
        {
          kind: "group",
          operator: "or",
          clauses: [
            { kind: "property", value: "pending" },
            { kind: "property", value: "closed" }
          ]
        }
      ]
    });

    root = objectExplorerSetFilterGroupOperator(root, "nested", "and");
    expect(root.children.map((child) => child.id)).toEqual(["first", "second", "third"]);
    expect(objectExplorerFilterTermCount(objectExplorerRemoveFilterNode(root, "second"))).toBe(2);
  });
});
