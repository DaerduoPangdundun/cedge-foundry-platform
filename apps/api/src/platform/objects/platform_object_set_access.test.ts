import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  PlatformObjectSetPolicyDescriptor,
  PlatformSavedObjectSetRecord
} from "../../core/runtime/platform_runtime_services.js";
import { objectSetAccessDecision } from "./platform_object_set_access.js";

describe("platform object set access", () => {
  it("does not let operator principals bypass protected ObjectSet policies", () => {
    const protectedSet = savedSet("sensitive-policy");
    const policy: PlatformObjectSetPolicyDescriptor = {
      policyId: "sensitive-policy",
      label: "Sensitive policy",
      status: "active",
      modes: ["read", "use"],
      groupIds: ["risk-reviewers"],
      permissions: ["object-sets:read:sensitive-policy"]
    };

    const operator = objectSetAccessDecision(
      protectedSet,
      { mode: "read", principal: { id: "operator-user", roles: ["operator"] } },
      "read",
      [policy]
    );
    assert.equal(operator.ok, false);
    assert.equal(operator.reason, "Saved ObjectSet saved-sensitive-policy is protected by policy sensitive-policy.");

    const legacySecurityRole = objectSetAccessDecision(
      protectedSet,
      { mode: "read", principal: { id: "security-user", roles: ["security"] } },
      "read",
      [policy]
    );
    assert.equal(legacySecurityRole.ok, false);

    const platformAdmin = objectSetAccessDecision(
      protectedSet,
      { mode: "read", principal: { id: "admin-user", permissions: ["platform.admin"] } },
      "read",
      [policy]
    );
    assert.equal(platformAdmin.ok, true);
    assert.equal(platformAdmin.reason, "Saved ObjectSet principal is a platform administrator.");

    const legacyRolePolicy = {
      ...policy,
      roles: ["operator"]
    };
    const explicitlyAllowed = objectSetAccessDecision(
      protectedSet,
      { mode: "read", principal: { id: "operator-user", roles: ["operator"] } },
      "read",
      [legacyRolePolicy]
    );
    assert.equal(explicitlyAllowed.ok, false);

    const groupPolicy = { ...policy, groupIds: ["operators"] };
    const groupAllowed = objectSetAccessDecision(
      protectedSet,
      { mode: "read", principal: { id: "operator-user", groups: ["operators"] } },
      "read",
      [groupPolicy]
    );
    assert.equal(groupAllowed.ok, true);
    assert.equal(groupAllowed.reason, "Saved ObjectSet principal belongs to an accepted group or has an explicit ObjectSet permission.");
  });

  it("allows public ObjectSets to be read and used across resources in the same project without widening writes", () => {
    const publicSet = {
      ...savedSet("public"),
      projectId: "project-one",
      resourceId: "pipeline-one",
      resourceType: "data-pipeline"
    };
    const workshopScope = {
      principal: { id: "workshop-user", roles: ["operator"] },
      projectId: "project-one",
      resourceId: "workshop-one",
      resourceType: "runtime-workshop"
    };

    const read = objectSetAccessDecision(publicSet, { ...workshopScope, mode: "read" }, "read");
    assert.equal(read.ok, true);
    assert.equal(read.reason, "Saved ObjectSet policy is public.");

    const use = objectSetAccessDecision(publicSet, { ...workshopScope, mode: "use" }, "use");
    assert.equal(use.ok, true);

    const write = objectSetAccessDecision(publicSet, { ...workshopScope, mode: "write" }, "write");
    assert.equal(write.ok, false);
    assert.equal(write.reason, "Saved ObjectSet saved-public is outside resource scope workshop-one.");

    const otherProject = objectSetAccessDecision(publicSet, {
      ...workshopScope,
      mode: "read",
      projectId: "project-two"
    }, "read");
    assert.equal(otherProject.ok, false);
    assert.equal(otherProject.reason, "Saved ObjectSet saved-public is outside project scope project-two.");
  });

  it("keeps protected ObjectSets resource scoped", () => {
    const protectedSet = {
      ...savedSet("sensitive-policy"),
      projectId: "project-one",
      resourceId: "pipeline-one",
      resourceType: "data-pipeline"
    };
    const policy: PlatformObjectSetPolicyDescriptor = {
      policyId: "sensitive-policy",
      label: "Sensitive policy",
      status: "active",
      modes: ["read", "use"],
      groupIds: ["risk-reviewers"]
    };
    const decision = objectSetAccessDecision(protectedSet, {
      mode: "read",
      principal: { id: "reviewer", groups: ["risk-reviewers"] },
      projectId: "project-one",
      resourceId: "workshop-one",
      resourceType: "runtime-workshop"
    }, "read", [policy]);

    assert.equal(decision.ok, false);
    assert.equal(decision.reason, "Saved ObjectSet saved-sensitive-policy is outside resource scope workshop-one.");
  });
});

function savedSet(policyId: string): PlatformSavedObjectSetRecord {
  return {
    objectSetId: `saved-${policyId}`,
    sourceObjectSetId: "object-set-one",
    name: "Protected ObjectSet",
    owner: "owner-user",
    securityPolicyId: policyId,
    query: {
      objectTypeId: "Sales",
      query: "status = open"
    },
    objectTypeId: "Sales",
    total: 2,
    objectIds: ["SO-1", "SO-2"],
    membershipVersion: "v1",
    savedAt: "2026-06-16T00:00:00.000Z",
    updatedAt: "2026-06-16T00:00:00.000Z"
  };
}
