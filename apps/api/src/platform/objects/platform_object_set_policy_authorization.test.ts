import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  normalizeObjectSetPolicySaveRequest,
  principalCanManageObjectSetPolicies
} from "./platform_object_set_policies.js";

describe("ObjectSet policy management authorization", () => {
  it("rejects legacy role names and accepts only explicit management permissions", () => {
    assert.equal(principalCanManageObjectSetPolicies({ id: "legacy-admin", roles: ["admin"] }), false);
    assert.equal(principalCanManageObjectSetPolicies({ id: "legacy-security", roles: ["security"] }), false);
    assert.equal(principalCanManageObjectSetPolicies({
      id: "policy-manager",
      permissions: ["object-sets:policy:write"]
    }), true);
    assert.equal(principalCanManageObjectSetPolicies({
      id: "object-writer",
      permissions: ["object-sets:write:all"]
    }), false);
    assert.equal(principalCanManageObjectSetPolicies({
      id: "platform-admin",
      permissions: ["platform.admin"]
    }), true);
  });

  it("rejects retired role sharing and preserves group-based sharing", () => {
    assert.throws(
      () => normalizeObjectSetPolicySaveRequest({
        policyId: "sensitive",
        modes: ["read"],
        expectedUpdatedAt: null,
        roles: ["risk-reviewer"]
      }),
      /roles are retired/
    );
    assert.deepEqual(normalizeObjectSetPolicySaveRequest({
      policyId: "sensitive",
      modes: ["read"],
      expectedUpdatedAt: null,
      groupIds: ["risk-reviewers"]
    }).groupIds, ["risk-reviewers"]);
  });

  it("creates least-privilege drafts and rejects empty access modes", () => {
    const created = normalizeObjectSetPolicySaveRequest({
      policyId: "least-privilege",
      expectedUpdatedAt: null
    });
    assert.equal(created.status, "draft");
    assert.deepEqual(created.modes, ["read"]);
    assert.throws(
      () => normalizeObjectSetPolicySaveRequest({
        policyId: "empty-modes",
        expectedUpdatedAt: null,
        modes: []
      }),
      /at least one access mode/
    );

    const updated = normalizeObjectSetPolicySaveRequest({
      policyId: "existing-policy",
      label: "Renamed policy",
      expectedUpdatedAt: "2026-08-12T00:00:00.000Z"
    }, {
      policyId: "existing-policy",
      label: "Existing policy",
      status: "active",
      modes: ["use"],
      source: "custom",
      updatedAt: "2026-08-12T00:00:00.000Z"
    });
    assert.equal(updated.status, "active");
    assert.deepEqual(updated.modes, ["use"]);
  });
});
