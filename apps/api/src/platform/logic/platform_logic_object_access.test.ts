import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LogicFunctionDefinition, LogicFunctionRunRequest } from "#shared/logic";
import { logicObjectReadAccess } from "./platform_logic_object_access.js";

describe("Logic server-owned object access", () => {
  it("preserves the verified principal and datasource proof at project scope", () => {
    const principal = {
      id: "user-one",
      roles: ["operations"],
      groups: ["group-readers"],
      permissions: ["ontology:objects:read"],
      markingIds: ["marking-internal"],
      source: "verified_session" as const
    };
    const access = logicObjectReadAccess(definition(), request(), {
      tenant: { organizationId: "org-one", spaceId: "space-one" },
      principal,
      objectAccess: {
        organizationId: "org-one",
        spaceId: "space-one",
        projectId: "project-one",
        mode: "use",
        principal,
        datasourceAccess: {
          source: "project_acl",
          projectIds: ["project-one"]
        }
      }
    });

    assert.deepEqual(access, {
      organizationId: "org-one",
      spaceId: "space-one",
      mode: "read",
      principal,
      projectId: "project-one",
      scope: "project",
      datasourceAccess: {
        source: "project_acl",
        projectIds: ["project-one"]
      }
    });
  });

  it("fails closed when only the public actor audit identifier is available", () => {
    assert.throws(
      () => logicObjectReadAccess(definition(), request(), {
        tenant: { organizationId: "org-one", spaceId: "space-one" }
      }),
      /server-verified principal/i
    );
  });

  it("uses a live project credential without relabeling the initiating actor", () => {
    const principal = { id: "project-runtime-one", source: "function_runtime" as const };
    const access = logicObjectReadAccess(definition(), request(), {
      tenant: { organizationId: "org-one", spaceId: "space-one" },
      principal,
      objectAccess: {
        organizationId: "org-one",
        spaceId: "space-one",
        projectId: "project-one",
        mode: "use",
        principal,
        datasourceAccess: { source: "project_acl", projectIds: ["project-one"] }
      },
      projectCredential: {
        kind: "project_scope",
        projectId: "project-one",
        principalId: "project-runtime-one",
        importedResourceIds: ["logic-one"],
        issuedAt: new Date(Date.now() - 1_000).toISOString(),
        expiresAt: new Date(Date.now() + 60_000).toISOString()
      }
    });

    assert.equal(access.principal?.id, "project-runtime-one");
    assert.equal(request().actor, "user-one");
  });

  it("rejects principal and tenant scope drift", () => {
    assert.throws(
      () => logicObjectReadAccess(definition(), request(), {
        tenant: { organizationId: "org-one", spaceId: "space-one" },
        principal: { id: "other-user", source: "verified_session" }
      }),
      /does not match/i
    );
    assert.throws(
      () => logicObjectReadAccess(definition(), request(), {
        tenant: { organizationId: "org-one", spaceId: "space-one" },
        principal: { id: "user-one", source: "verified_session" },
        objectAccess: {
          organizationId: "other-org",
          principal: { id: "user-one", source: "verified_session" }
        }
      }),
      /organization scope/i
    );
  });
});

function definition(): LogicFunctionDefinition {
  return {
    id: "logic.test.object-access",
    projectBinding: { projectId: "project-one", resourceId: "logic-one" }
  } as LogicFunctionDefinition;
}

function request(): LogicFunctionRunRequest {
  return {
    functionId: "logic.test.object-access",
    input: {},
    actor: "user-one"
  };
}
