import assert from "node:assert/strict";
import test from "node:test";
import type { OntologyRegistryResponse } from "#shared/ontology";
import { ontologyObjectSecurityReferenceUsage } from "./ontology_object_security_reference_usage.js";
import { createMemoryPlatformPersistence } from "../../core/persistence/platform_persistence_memory.test_support.js";

test("finds active user and group references without returning an unbounded usage list", () => {
  const objectTypes = Array.from({ length: 50 }, (_, index) => ({
    id: `Asset${index}`,
    projectId: "project-one",
    security: {
      inheritance: "override" as const,
      objectPolicies: [{
        id: `policy-${index}`,
        label: `Policy ${index}`,
        status: "ready" as const,
        principalRequirements: { groupIds: [index % 2 ? "operators" : "other"] }
      }],
      propertyPolicies: []
    }
  }));
  const registry = { objectTypes } as unknown as OntologyRegistryResponse;

  const usage = ontologyObjectSecurityReferenceUsage(registry, {
    userIds: [],
    groupIds: ["OPERATORS"],
    roleIds: [],
    permissionIds: []
  });

  assert.equal(usage.total, 25);
  assert.equal(usage.usages.length, 20);
  assert.deepEqual(usage.usages[0], {
    objectTypeId: "Asset1",
    policyId: "policy-1",
    layer: "object",
    projectId: "project-one"
  });
});

test("ignores draft and disabled object security policies", () => {
  const registry = {
    objectTypes: [{
      id: "Asset",
      security: {
        inheritance: "override",
        objectPolicies: [{
          id: "draft-policy",
          label: "Draft policy",
          status: "draft",
          principalRequirements: { userIds: ["user-one"] }
        }],
        propertyPolicies: []
      }
    }]
  } as unknown as OntologyRegistryResponse;

  assert.equal(ontologyObjectSecurityReferenceUsage(registry, {
    userIds: ["user-one"],
    groupIds: [],
    roleIds: [],
    permissionIds: []
  }).total, 0);
});

test("memory persistence isolates active reference usage by tenant", async () => {
  const persistence = createMemoryPlatformPersistence();
  await persistence.writeBatch([{
    kind: "ontology-definition.projections.replace",
    namespace: "foundry",
    organizationId: "org-one",
    spaceId: "space-one",
    status: "published",
    draftId: "draft-one",
    sourceKind: "ontology_object_type",
    title: "Asset",
    publishedVersion: "version-one",
    publishedAt: "2026-08-11T00:00:00.000Z",
    updatedAt: "2026-08-11T00:00:00.000Z",
    definitions: [{
      definitionType: "object_type",
      definitionId: "Asset",
      payload: {
        id: "Asset",
        projectId: "project-one",
        security: {
          inheritance: "override",
          objectPolicies: [{
            id: "asset-read",
            label: "Asset read",
            status: "ready",
            principalRequirements: { groupIds: ["operators"] }
          }],
          propertyPolicies: []
        }
      }
    }]
  }]);
  const usage = persistence.ontologyDefinitions?.objectSecurityReferenceUsage;
  assert.ok(usage);
  const request = { userIds: [], groupIds: ["operators"], roleIds: [], permissionIds: [] };

  assert.equal((await usage("foundry", request, {
    organizationId: "org-one",
    spaceId: "space-one"
  })).total, 1);
  assert.equal((await usage("foundry", request, {
    organizationId: "org-two",
    spaceId: "space-two"
  })).total, 0);
});
