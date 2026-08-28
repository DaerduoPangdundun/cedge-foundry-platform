import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { OntologyObjectTypeDefinition, OntologySecurityConditionExpression } from "#shared/ontology";
import type { PlatformObjectSetPrincipal } from "#shared/objects";
import { postgresObjectSecurityPredicate } from "./platform_object_security_sql.js";

describe("PostgreSQL object-security policy compiler", () => {
  it("compiles mandatory controls and object/principal conditions as parameters", () => {
    const params: unknown[] = ["tenant"];
    const predicate = postgresObjectSecurityPredicate(securityPlan(securedType(), {
        id: "user-1",
        groups: ["dispatchers"],
        markingIds: ["VIP"],
        organizationIds: ["acme"],
        attributes: { employeeId: "employee-1" }
      }), params);

    assert.match(predicate ?? "", /objects\.payload -> 'properties'/);
    assert.match(predicate ?? "", /is not distinct from/);
    assert.equal((predicate ?? "").includes("employee-1"), false);
    assert.equal((predicate ?? "").includes("ownerId"), false);
    assert.equal(params.length, 4);
    assert.equal(params[1], "Passenger");
    assert.equal(params[2], "ownerId");
    assert.equal(JSON.parse(String(params[3])), "employee-1");
  });

  it("fails closed before SQL when current grants do not satisfy a mandatory control", () => {
    const params: unknown[] = [];
    const predicate = postgresObjectSecurityPredicate(securityPlan(securedType(), {
        id: "user-1",
        groups: ["dispatchers"],
        markingIds: [],
        organizationIds: ["acme"],
        attributes: { employeeId: "employee-1" }
      }), params);
    assert.equal(predicate, "false");
    assert.deepEqual(params, []);
  });

  it("rolls back parameters atomically when any policy fails closed", () => {
    const objectType = securedType();
    objectType.security!.objectPolicies.push({
      id: "second-policy",
      label: "Second policy",
      status: "ready",
      condition: {
        kind: "comparison",
        left: { kind: "object_property", propertyId: "ownerId" },
        operator: "equals",
        right: { kind: "literal", value: "employee-1" }
      }
    });
    const params: unknown[] = ["existing"];
    const predicate = postgresObjectSecurityPredicate(securityPlan(objectType, {
        id: "user-1",
        groups: ["dispatchers"],
        markingIds: [],
        organizationIds: ["acme"]
      }), params);

    assert.equal(predicate, "false");
    assert.deepEqual(params, ["existing"]);
  });

  it("does not let platform administration bypass mandatory row-policy controls", () => {
    const params: unknown[] = [];
    const predicate = postgresObjectSecurityPredicate(
      securityPlan(securedType(), { id: "admin", permissions: ["platform.admin"] }),
      params
    );
    assert.equal(predicate, "false");
    assert.deepEqual(params, []);
  });

  it("fails closed for retired role requirements and role-valued policy conditions", () => {
    const requirementType = securedType();
    requirementType.security!.objectPolicies[0]!.principalRequirements = { roleIds: ["operator"] };
    const requirementParams: unknown[] = [];
    assert.equal(postgresObjectSecurityPredicate(
      securityPlan(requirementType, { id: "operator", roles: ["operator"] }),
      requirementParams
    ), "false");
    assert.deepEqual(requirementParams, []);

    const conditionType = securedType();
    conditionType.security!.objectPolicies[0]!.condition = {
      kind: "comparison",
      left: { kind: "principal", attribute: "roles" },
      operator: "contains",
      right: { kind: "literal", value: "operator" }
    };
    const conditionParams: unknown[] = [];
    assert.equal(postgresObjectSecurityPredicate(
      securityPlan(conditionType, { id: "operator", roles: ["operator"] }),
      conditionParams
    ), "false");
    assert.deepEqual(conditionParams, []);
  });

  it("does not treat legacy role names or policy-management permission as row-policy bypasses", () => {
    for (const principal of [
      { id: "legacy-admin", roles: ["admin"] },
      { id: "legacy-security", roles: ["security"] },
      { id: "policy-manager", permissions: ["ontology.object-security.manage"] }
    ]) {
      const params: unknown[] = [];
      const predicate = postgresObjectSecurityPredicate(securityPlan(securedType(), principal), params);
      assert.equal(predicate, "false");
      assert.deepEqual(params, []);
    }
  });

  it("fails closed when the registry is absent and requires datasource ACL evidence", () => {
    assert.equal(postgresObjectSecurityPredicate({
      kind: "object_security_disabled",
      reason: "registry_not_configured"
    }, []), "false");

    const datasourceType = securedType();
    datasourceType.security = { inheritance: "datasource", objectPolicies: [], propertyPolicies: [] };
    assert.equal(postgresObjectSecurityPredicate(securityPlan(datasourceType, { id: "user-1" }), []), "false");
    const params: unknown[] = [];
    const predicate = postgresObjectSecurityPredicate({
      ...securityPlan(datasourceType, { id: "user-1" }),
      datasourceAccess: { source: "project_acl", projectIds: ["project one"] }
    }, params);
    assert.match(predicate, /starts_with/);
    assert.equal(params.at(-1), "dataset:project%20one:");
  });

  it("keeps a missing principal attribute distinct from a literal JSON null", () => {
    const objectType = securedType();
    objectType.security!.objectPolicies[0]!.condition = {
      kind: "comparison",
      left: { kind: "principal", attribute: "missing" },
      operator: "equals",
      right: { kind: "literal", value: null }
    };
    const params: unknown[] = [];
    const predicate = postgresObjectSecurityPredicate(securityPlan(objectType, {
        id: "user-1",
        groups: ["dispatchers"],
        markingIds: ["VIP"],
        organizationIds: ["acme"]
      }), params);
    assert.match(predicate ?? "", /null is not distinct from \$2::jsonb/);
    assert.equal(params[0], "Passenger");
    assert.equal(JSON.parse(String(params[1])), null);
  });

  it("applies the condition complexity budget independently to every policy", () => {
    const objectType = securedType();
    objectType.security!.objectPolicies = ["wide-one", "wide-two"].map((id) => ({
      id,
      label: id,
      status: "ready",
      condition: wideValidCondition()
    }));
    const params: unknown[] = [];

    const predicate = postgresObjectSecurityPredicate(securityPlan(objectType, { id: "user-1" }), params);

    assert.equal((predicate ?? "").includes("false"), false);
    assert.equal(params.length, 295);
  });
});

function securityPlan(objectType: OntologyObjectTypeDefinition, principal: PlatformObjectSetPrincipal) {
  return { kind: "object_security" as const, objectTypes: [objectType], principal };
}

function wideValidCondition(): OntologySecurityConditionExpression {
  return {
    kind: "group",
    operator: "all",
    clauses: Array.from({ length: 49 }, () => ({
      kind: "group" as const,
      operator: "all" as const,
      clauses: Array.from({ length: 3 }, () => ({
        kind: "comparison" as const,
        left: { kind: "object_property" as const, propertyId: "ownerId" },
        operator: "exists" as const
      }))
    }))
  };
}

function securedType(): OntologyObjectTypeDefinition {
  return {
    id: "Passenger",
    label: "Passenger",
    description: "Passenger",
    category: "transportation",
    primaryKey: "id",
    displayField: "name",
    dataSources: ["passengers"],
    properties: [
      { id: "id", label: "ID", type: "string", required: true },
      { id: "ownerId", label: "Owner", type: "string" }
    ],
    tools: [],
    security: {
      inheritance: "override",
      objectPolicies: [{
        id: "owned-vip",
        label: "Owned VIP",
        status: "ready",
        markingIds: ["VIP"],
        organizationIds: ["acme"],
        principalRequirements: { groupIds: ["dispatchers"] },
        condition: {
          kind: "comparison",
          left: { kind: "object_property", propertyId: "ownerId" },
          operator: "equals",
          right: { kind: "principal", attribute: "employeeId" }
        }
      }],
      propertyPolicies: []
    }
  };
}
