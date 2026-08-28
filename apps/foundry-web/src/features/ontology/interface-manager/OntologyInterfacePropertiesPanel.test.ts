import { describe, expect, it } from "vitest";
import type { OntologyInterfacePropertyRequirement } from "#shared/ontology";
import {
  interfacePropertyConflict,
  interfacePropertyForSelection,
  interfacePropertyContractIssues,
  interfacePropertyValueTypeIsCompatible,
  interfacePropertyValueTypeOptions,
  interfacePropertyWithBaseType,
  newInterfacePropertySelectionId
} from "./OntologyInterfacePropertiesPanel";
import type { OntologyRegistryResponse, ValueType } from "../../../shared/types";

const property: OntologyInterfacePropertyRequirement = {
  propertyId: "sourceId",
  apiName: "sourceId",
  label: "Source ID",
  type: "string",
  required: true
};

describe("interface property editor selection", () => {
  it("preserves the synthetic new-property selection for the editor draft", () => {
    expect(interfacePropertyForSelection(newInterfacePropertySelectionId, [])).toBeUndefined();
  });

  it("refreshes an existing property selection from the registry", () => {
    expect(interfacePropertyForSelection("sourceId", [property])).toBe(property);
  });

  it("reports a removed existing property without treating it as a new draft", () => {
    expect(interfacePropertyForSelection("removedProperty", [property])).toBeNull();
  });
});

describe("interface property editor conflicts", () => {
  const inheritedProperty: OntologyInterfacePropertyRequirement = {
    propertyId: "inheritedStatus",
    apiName: "status",
    label: "Status",
    type: "string",
    required: false
  };

  it("blocks a new property whose property id already exists", () => {
    expect(interfacePropertyConflict(
      { ...property },
      newInterfacePropertySelectionId,
      [property]
    )).toBe("propertyId");
  });

  it("blocks an API name already supplied by an inherited property", () => {
    expect(interfacePropertyConflict(
      { ...property, propertyId: "newStatus", apiName: "status" },
      newInterfacePropertySelectionId,
      [property, inheritedProperty]
    )).toBe("apiName");
  });

  it("blocks the short alias of an existing shared property id", () => {
    expect(interfacePropertyConflict({
      ...property,
      propertyId: "vessel-id",
      apiName: "differentApiName"
    }, newInterfacePropertySelectionId, [{
      ...property,
      propertyId: "shared-property:vessel-id",
      sharedPropertyId: "shared-property:vessel-id",
      apiName: "vesselId"
    }])).toBe("propertyId");
  });

  it("allows an existing property to keep its own identifiers", () => {
    expect(interfacePropertyConflict(property, "sourceId", [property, inheritedProperty])).toBeNull();
  });

  it("blocks an existing property from taking another property's API name", () => {
    expect(interfacePropertyConflict(
      { ...property, propertyId: "sourceId", apiName: "status" },
      "sourceId",
      [property, inheritedProperty]
    )).toBe("apiName");
  });
});

describe("interface property value type contracts", () => {
  const valueTypes: ValueType[] = [{
    id: "value-type:status",
    apiName: "status",
    label: "Status",
    description: "",
    baseType: "text",
    constraints: [],
    usedByProperties: [],
    status: "ready"
  }, {
    id: "value-type:amount",
    apiName: "amount",
    label: "Amount",
    description: "",
    baseType: "number",
    constraints: [],
    usedByProperties: [],
    status: "ready"
  }];

  it("filters registered value types by normalized interface property type", () => {
    const options = interfacePropertyValueTypeOptions({
      ...property,
      type: "string"
    }, valueTypes, "en-US", "No value type");
    expect(options.map((option) => option.value)).toEqual(["", "value-type:status"]);
    expect(interfacePropertyValueTypeIsCompatible({
      ...property,
      type: "number",
      valueTypeId: "value-type:status"
    }, valueTypes)).toBe(false);
  });

  it("keeps an unknown existing value type visible for governed repair", () => {
    const options = interfacePropertyValueTypeOptions({
      ...property,
      valueTypeId: "value-type:legacy"
    }, valueTypes, "en-US");
    expect(options.map((option) => option.value)).toContain("value-type:legacy");
    expect(interfacePropertyValueTypeIsCompatible({
      ...property,
      valueTypeId: "value-type:legacy"
    }, valueTypes)).toBe(true);
  });

  it("reports shared property and Value Type contract mismatches together", () => {
    const propertyWithContracts = {
      ...property,
      type: "string",
      sharedPropertyId: "shared-property:amount",
      valueTypeId: "value-type:amount"
    };
    const issues = interfacePropertyContractIssues(propertyWithContracts, {
      ok: true,
      kind: "ontology_registry",
      generatedAt: "2026-08-02T00:00:00.000Z",
      version: "test",
      summary: {} as never,
      sharedProperties: [{
        id: "shared-property:amount",
        label: "Amount",
        description: "",
        type: "number",
        objectTypeIds: [],
        propertyIds: [],
        valueTypeId: "value-type:status",
        requiredCount: 0,
        status: "ready"
      }],
      valueTypes,
      objectTypes: [],
      links: [],
      dataSources: [],
      queryPatterns: [],
      sourceMappings: [],
      configuration: {} as never,
      governance: {} as never,
      gaps: [],
      nextActions: []
    } as OntologyRegistryResponse);
    expect(issues).toEqual({
      valueTypeIncompatible: true,
      sharedPropertyIncompatible: true,
      valueTypeSharedMismatch: true
    });
  });

  it("clears known typed references when an interface property changes base type", () => {
    const next = interfacePropertyWithBaseType({
      ...property,
      valueTypeId: "value-type:status",
      sharedPropertyId: "shared-property:status"
    }, "number", {
      valueTypes,
      sharedProperties: [{
        id: "shared-property:status",
        label: "Status",
        description: "",
        type: "string",
        objectTypeIds: [],
        propertyIds: [],
        requiredCount: 0,
        status: "ready"
      }]
    } as unknown as OntologyRegistryResponse);
    expect(next).toMatchObject({ type: "number" });
    expect(next.valueTypeId).toBeUndefined();
    expect(next.sharedPropertyId).toBeUndefined();
  });
});
