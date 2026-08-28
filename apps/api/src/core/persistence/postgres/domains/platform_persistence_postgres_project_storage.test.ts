import assert from "node:assert/strict";
import test from "node:test";
import type { PlatformProjectRecord } from "../../../../platform/projects/platform_project_contract.js";
import { projectStorageRecord } from "./platform_persistence_postgres_project_resources.js";

test("project storage excludes request-principal authorization state", () => {
  const project: PlatformProjectRecord = {
    projectId: "project-security-contract",
    name: "Security contract",
    portfolio: "Governance",
    role: "viewer",
    status: "active",
    icon: "folder-close",
    createdAt: "2026-08-11T00:00:00.000Z",
    createdBy: "owner-1",
    updatedAt: "2026-08-11T00:00:00.000Z",
    updatedBy: "owner-1",
    tags: [],
    members: [{
      principalId: "owner-1",
      role: "owner",
      addedAt: "2026-08-11T00:00:00.000Z",
      addedBy: "owner-1"
    }],
    effectiveAccess: {
      role: "viewer",
      source: "membership",
      matchedMemberPrincipalIds: ["viewer-1"],
      canReadResources: true,
      canWriteResources: false,
      canManageProject: false,
      canManageMembers: false
    }
  };

  const stored = projectStorageRecord(project);

  assert.equal("role" in stored, false);
  assert.equal("effectiveAccess" in stored, false);
  assert.equal(stored.projectId, project.projectId);
  assert.deepEqual(stored.members, project.members);
});
