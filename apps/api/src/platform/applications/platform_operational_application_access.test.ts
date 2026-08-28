import assert from "node:assert/strict";
import { it } from "node:test";
import { operationalApplicationProjectObjectAccess } from "./platform_operational_application_access.js";

it("keeps tenant identity while narrowing operational application reads to the authorized project", () => {
  assert.deepEqual(
    operationalApplicationProjectObjectAccess({
      organizationId: "org-one",
      spaceId: "space-one",
      mode: "read",
      principal: {
        id: "operator-one",
        roles: ["operations"],
        groups: ["group-operators"],
        permissions: ["ontology:objects:read"],
        markingIds: ["marking-internal"],
        source: "verified_session"
      },
      datasourceAccess: { source: "project_acl", projectIds: ["project-one"] },
      projectId: "project-one",
      resourceId: "runtime-agent:gotham",
      resourceType: "runtime-agent",
      scope: "project"
    }, "project-one"),
    {
      organizationId: "org-one",
      spaceId: "space-one",
      mode: "read",
      principal: {
        id: "operator-one",
        roles: ["operations"],
        groups: ["group-operators"],
        permissions: ["ontology:objects:read"],
        markingIds: ["marking-internal"],
        source: "verified_session"
      },
      projectId: "project-one",
      scope: "project",
      datasourceAccess: { source: "project_acl", projectIds: ["project-one"] }
    }
  );
});

it("fails closed when the operational application principal or project scope is not verified", () => {
  assert.equal(operationalApplicationProjectObjectAccess({
    organizationId: "org-one",
    spaceId: "space-one",
    projectId: "project-one"
  }, "project-one"), undefined);
  assert.equal(operationalApplicationProjectObjectAccess({
    organizationId: "org-one",
    spaceId: "space-one",
    projectId: "other-project",
    principal: { id: "operator-one", source: "verified_session" }
  }, "project-one"), undefined);
});
