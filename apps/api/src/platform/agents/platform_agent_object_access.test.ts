import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { agentObjectReadAccess } from "./platform_agent_object_access.js";

describe("Agent server-owned object access", () => {
  it("preserves complete principal attributes and authoritative datasource proof", () => {
    const principal = {
      id: "user-one",
      roles: ["operations"],
      groups: ["group-readers"],
      permissions: ["ontology:objects:read"],
      markingIds: ["marking-internal"],
      source: "verified_session" as const
    };
    const access = agentObjectReadAccess(
      { actor: "user-one" },
      { projectId: "project-one", resourceId: "dataset-one", resourceType: "dataset" },
      {
        organizationId: "org-one",
        spaceId: "space-one",
        projectId: "project-one",
        principal,
        datasourceAccess: { source: "project_acl", projectIds: ["project-one"] }
      }
    );

    assert.deepEqual(access, {
      organizationId: "org-one",
      spaceId: "space-one",
      mode: "read",
      principal,
      projectId: "project-one",
      scope: "project",
      resourceId: "dataset-one",
      resourceType: "dataset",
      datasourceAccess: { source: "project_acl", projectIds: ["project-one"] }
    });
  });

  it("fails closed for missing, mismatched, or cross-project access", () => {
    assert.throws(
      () => agentObjectReadAccess({ actor: "user-one" }, { projectId: "project-one" }, undefined),
      /server-verified principal/i
    );
    assert.throws(
      () => agentObjectReadAccess(
        { actor: "user-one" },
        { projectId: "project-one" },
        verified({ id: "other-user", source: "verified_session" })
      ),
      /does not match/i
    );
    assert.throws(
      () => agentObjectReadAccess(
        { actor: "user-one" },
        { projectId: "other-project" },
        verified({ id: "user-one", source: "verified_session" })
      ),
      /outside the verified project/i
    );
  });
});

function verified(principal: { id: string; source: "verified_session" }) {
  return {
    organizationId: "org-one",
    spaceId: "space-one",
    projectId: "project-one",
    principal
  };
}
