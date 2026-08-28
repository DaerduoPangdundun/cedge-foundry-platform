import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { simulationObjectSetAccess } from "./simulation_object_access.js";

describe("Simulation server-owned object access", () => {
  it("preserves the complete principal and datasource proof while narrowing scope", () => {
    const principal = {
      id: "operator-one",
      roles: ["simulation-operator"],
      groups: ["group-simulation"],
      permissions: ["ontology:objects:read"],
      markingIds: ["marking-internal"],
      source: "verified_session" as const
    };
    const access = simulationObjectSetAccess({
      defaultAccess: {
        organizationId: "org-one",
        spaceId: "space-one",
        projectId: "project-one",
        principal,
        datasourceAccess: { source: "project_acl", projectIds: ["project-one"] }
      },
      scope: { projectId: "project-one", resourceId: "simulation-one", resourceType: "simulation" },
      actor: "operator-one"
    });
    assert.deepEqual(access, {
      organizationId: "org-one",
      spaceId: "space-one",
      mode: "use",
      principal,
      projectId: "project-one",
      scope: "project",
      resourceId: "simulation-one",
      resourceType: "simulation",
      datasourceAccess: { source: "project_acl", projectIds: ["project-one"] }
    });
  });

  it("rejects request overrides, incomplete access, actor drift, and project drift", () => {
    const access = verifiedAccess();
    assert.throws(
      () => simulationObjectSetAccess({
        defaultAccess: access,
        requestAccess: { ...access, principal: { id: "other-user", source: "verified_session" } }
      }),
      /principal object access/i
    );
    assert.throws(() => simulationObjectSetAccess({ requestAccess: { projectId: "project-one" } }), /complete server-verified/i);
    assert.throws(() => simulationObjectSetAccess({ defaultAccess: access, actor: "other-user" }), /actor does not match/i);
    assert.throws(
      () => simulationObjectSetAccess({ defaultAccess: access, scope: { projectId: "other-project" } }),
      /outside the verified project/i
    );
  });
});

function verifiedAccess() {
  return {
    organizationId: "org-one",
    spaceId: "space-one",
    projectId: "project-one",
    principal: { id: "operator-one", source: "verified_session" as const }
  };
}
