import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { OntologyObjectTypeDefinition } from "#shared/ontology";
import { validateOntologyObjectSecurityPolicyConfiguration } from "./ontology_object_security_policy_validation.js";

describe("ontology object-security policy publication validation", () => {
  it("rejects condition property references that are absent from the object type", () => {
    const objectType = securedType();
    objectType.security!.objectPolicies[0]!.condition = {
      kind: "comparison",
      left: { kind: "object_property", propertyId: "deletedOwnerId" },
      operator: "equals",
      right: { kind: "principal", attribute: "employeeId" }
    };

    const issues = validateOntologyObjectSecurityPolicyConfiguration(objectType);

    assert.equal(issues.length, 1);
    assert.match(issues[0]!, /condition references unknown property deletedOwnerId/i);
  });

  it("rejects blank labels even when a caller bypasses the policy editor", () => {
    const objectType = securedType();
    objectType.security!.objectPolicies[0]!.label = { default: "", translations: {} };

    const issues = validateOntologyObjectSecurityPolicyConfiguration(objectType);

    assert.equal(issues.length, 1);
    assert.match(issues[0]!, /requires a label/i);
  });

  it("rejects account roles and permissions as granular object-policy authority", () => {
    const objectType = securedType();
    objectType.security!.objectPolicies[0]!.principalRequirements = {
      groupIds: ["passenger-readers"],
      roleIds: ["operator"],
      permissionIds: ["ontology.read"]
    };
    objectType.security!.objectPolicies[0]!.condition = {
      kind: "comparison",
      left: { kind: "principal", attribute: "roles" },
      operator: "contains",
      right: { kind: "literal", value: "operator" }
    };

    const issues = validateOntologyObjectSecurityPolicyConfiguration(objectType);

    assert.ok(issues.some((issue) => /retired row-policy roles/i.test(issue)));
    assert.ok(issues.some((issue) => /retired row-policy permissions/i.test(issue)));
    assert.ok(issues.some((issue) => /retired principal roles/i.test(issue)));
  });
});

function securedType(): OntologyObjectTypeDefinition {
  return {
    id: "Passenger",
    label: "Passenger",
    description: "Passenger",
    category: "transportation",
    primaryKey: "id",
    displayField: "ownerId",
    dataSources: ["passengers"],
    properties: [
      { id: "id", label: "ID", type: "string", required: true },
      { id: "ownerId", label: "Owner", type: "string" }
    ],
    tools: [],
    security: {
      inheritance: "override",
      objectPolicies: [{ id: "owned", label: "Owned", status: "ready" }],
      propertyPolicies: []
    }
  };
}
