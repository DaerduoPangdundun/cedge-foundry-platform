import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type {
  PlatformProjectPrincipalRecord,
  PlatformProjectRecord
} from "#shared/projects";
import { projectOntologyAccessResponse } from "./platform_project_ontology_access.js";

describe("project ontology effective-access analysis", () => {
  it("combines account permission with direct and group project capabilities", () => {
    const response = projectOntologyAccessResponse(project(), user({
      groups: ["ontology-editors"],
      permissions: ["ontology.edit", "ontology.publish"]
    }), "2026-08-11T00:00:00.000Z");
    assert.equal(response.projectRole, "member");
    assert.deepEqual(response.matchedMemberPrincipalIds, ["ontology-editors"]);
    assert.deepEqual(response.effectiveCapabilities, ["ontology.edit"]);
    assert.deepEqual(response.decisions.find((entry) => entry.capability === "ontology.edit"), {
      capability: "ontology.edit",
      allowed: true,
      accountPermission: true,
      projectCapability: true,
      projectCapabilityPrincipalIds: ["ontology-editors"],
      reason: "allowed_by_dual_grant"
    });
    assert.equal(
      response.decisions.find((entry) => entry.capability === "ontology.publish")?.reason,
      "missing_project_capability"
    );
  });

  it("keeps project management separate and reports disabled principals fail closed", () => {
    const manager = projectOntologyAccessResponse(project(), user({
      permissions: ["project.manage", "ontology.edit"]
    }));
    assert.deepEqual(manager.effectiveCapabilities, []);
    assert.equal(manager.decisions[0]?.reason, "missing_project_membership");

    const disabled = projectOntologyAccessResponse(project(), user({
      status: "disabled",
      permissions: ["platform.admin"]
    }));
    assert.deepEqual(disabled.effectiveCapabilities, []);
    assert.equal(disabled.decisions.every((entry) => entry.reason === "principal_disabled"), true);
  });

  it("requires owners and platform administrators to satisfy both account and project authority", () => {
    const owner = projectOntologyAccessResponse(project(), user({ principalId: "owner-user" }));
    assert.equal(owner.decisions.every((entry) => entry.reason === "missing_account_permission" && !entry.allowed), true);
    const authorizedOwner = projectOntologyAccessResponse(project(), user({
      principalId: "owner-user",
      permissions: ["ontology.edit"]
    }));
    assert.deepEqual(authorizedOwner.effectiveCapabilities, ["ontology.edit"]);

    const admin = projectOntologyAccessResponse(project(), user({ permissions: ["platform.admin"] }));
    assert.equal(admin.decisions.every((entry) => entry.reason === "missing_project_membership" && !entry.allowed), true);
    const projectAdmin = projectOntologyAccessResponse(project(), user({
      groups: ["ontology-editors"],
      permissions: ["platform.admin"]
    }));
    assert.deepEqual(projectAdmin.effectiveCapabilities, ["ontology.edit"]);
  });
});

function user(patch: Partial<PlatformProjectPrincipalRecord> = {}): PlatformProjectPrincipalRecord {
  return {
    principalId: "user-one",
    principalType: "user",
    displayName: "User One",
    status: "active",
    groups: [],
    permissions: [],
    ...patch
  };
}

function project(): PlatformProjectRecord {
  return {
    projectId: "project-one",
    name: "Project One",
    portfolio: "Tests",
    role: "owner",
    status: "active",
    icon: "folder-close",
    createdAt: "2026-08-11T00:00:00.000Z",
    createdBy: "owner-user",
    updatedAt: "2026-08-11T00:00:00.000Z",
    updatedBy: "owner-user",
    tags: [],
    members: [{
      principalId: "owner-user",
      role: "owner",
      addedAt: "2026-08-11T00:00:00.000Z",
      addedBy: "owner-user"
    }, {
      principalId: "ontology-editors",
      role: "member",
      capabilities: ["ontology.edit"],
      addedAt: "2026-08-11T00:00:00.000Z",
      addedBy: "owner-user"
    }]
  };
}
