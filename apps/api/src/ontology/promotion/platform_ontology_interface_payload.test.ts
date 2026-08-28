import assert from "node:assert/strict";
import test from "node:test";
import {
  interfaceFromPayload,
  normalizeInterfaceActionTypeConstraints,
  normalizeInterfaceImplementations,
  normalizeInterfacePropertyRequirements
} from "./platform_ontology_promotion_validation_payload.js";

test("normalizes first-class interface properties, action constraints, and implementation mappings", () => {
  const properties = normalizeInterfacePropertyRequirements([{
    propertyId: "name",
    apiName: "name",
    label: "Name",
    description: "Facility name",
    type: "string",
    required: true,
    primaryKeyConstraint: "forbidden",
    typeClasses: ["name"],
    renderHints: ["searchable"],
    visibility: "prominent"
  }]);
  assert.deepEqual(properties, [{
    propertyId: "name",
    apiName: "name",
    label: "Name",
    description: "Facility name",
    type: "string",
    required: true,
    primaryKeyConstraint: "forbidden",
    typeClasses: ["name"],
    renderHints: ["searchable"],
    visibility: "prominent"
  }]);

  const actions = normalizeInterfaceActionTypeConstraints([{
    id: "inspect",
    label: "Inspect",
    required: true,
    parameterConstraints: [{ id: "note", label: "Note", type: "string", required: true }],
    fulfilledByActionTypeIds: ["inspect-airport"]
  }]);
  assert.equal(actions[0]?.parameterConstraints[0]?.id, "note");

  const implementations = normalizeInterfaceImplementations([{
    objectTypeId: "Airport",
    propertyMappings: [{ interfacePropertyId: "name", objectPropertyId: "airportName" }],
    linkTypeMappings: [{ constraintId: "region", linkTypeId: "airport-region" }],
    actionTypeMappings: [{
      constraintId: "inspect",
      actionTypeId: "inspect-airport",
      parameterMappings: [{ constraintParameterId: "note", actionParameterId: "inspectionNote" }]
    }]
  }]);
  assert.equal(implementations[0]?.actionTypeMappings[0]?.parameterMappings[0]?.actionParameterId, "inspectionNote");
});

test("derives implementedBy from explicit implementation definitions", () => {
  const issues: Parameters<typeof interfaceFromPayload>[1] = [];
  const ontologyInterface = interfaceFromPayload({
    id: "facility",
    label: "Facility",
    description: "Facility",
    propertyIds: ["name"],
    propertyRequirements: [{ propertyId: "name", type: "string", required: true }],
    actionTypeIds: [],
    implementedBy: [],
    implementations: [{
      objectTypeId: "Airport",
      propertyMappings: [{ interfacePropertyId: "name", objectPropertyId: "airportName" }],
      linkTypeMappings: [],
      actionTypeMappings: []
    }],
    status: "ready"
  }, issues);
  assert.deepEqual(issues, []);
  assert.deepEqual(ontologyInterface?.implementedBy, ["Airport"]);
});
