import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformProjectAccessOptions } from "../../platform/projects/platform_project_contract.js";
import { createActionAttachmentObjectAccessResolver } from "./action_attachment_object_access_resolver.js";

const scope = {
  projectId: "project-a",
  organizationId: "org-a",
  spaceId: "space-a"
};

describe("action attachment object access resolver", () => {
  it("refreshes the complete principal and current project membership", async () => {
    let projectAccess: PlatformProjectAccessOptions | undefined;
    const principal = {
      id: "user-a",
      groups: ["operators"],
      permissions: ["ontology.object.read"],
      markingIds: ["operations"],
      classificationIds: ["internal"],
      attributes: { region: "hk" },
      source: "verified_session" as const
    };
    const resolve = createActionAttachmentObjectAccessResolver({
      resolvePrincipal: async () => principal,
      projects: {
        getProject: async (_projectId, access) => {
          projectAccess = access;
          return projectResponse(true);
        }
      }
    });

    assert.deepEqual(await resolve(principal.id, scope), {
      ...scope,
      scope: "project",
      mode: "read",
      principal
    });
    assert.deepEqual(projectAccess, {
      organizationId: scope.organizationId,
      spaceId: scope.spaceId,
      actor: principal.id,
      actorGroups: principal.groups
    });
  });

  it("fails closed when identity or project access has been revoked", async () => {
    let projectReads = 0;
    const missingIdentity = createActionAttachmentObjectAccessResolver({
      resolvePrincipal: async () => null,
      projects: {
        getProject: async () => {
          projectReads += 1;
          return projectResponse(true);
        }
      }
    });
    assert.equal(await missingIdentity("disabled-user", scope), null);
    assert.equal(projectReads, 0);

    const missingProject = createActionAttachmentObjectAccessResolver({
      resolvePrincipal: async (id) => ({ id, source: "verified_session" }),
      projects: { getProject: async () => projectResponse(false) }
    });
    assert.equal(await missingProject("removed-member", scope), null);
  });

  it("uses canonical administrator permissions instead of role names", async () => {
    const observed: PlatformProjectAccessOptions[] = [];
    const resolve = createActionAttachmentObjectAccessResolver({
      resolvePrincipal: async (id) => ({
        id,
        roles: ["admin"],
        permissions: id === "canonical-admin" ? ["platform.admin"] : [],
        source: "verified_session"
      }),
      projects: {
        getProject: async (_projectId, access) => {
          observed.push(access ?? {});
          return projectResponse(true);
        }
      }
    });

    await resolve("legacy-admin", scope);
    await resolve("canonical-admin", scope);
    assert.equal(observed[0]?.unrestricted, undefined);
    assert.equal(observed[0]?.actor, "legacy-admin");
    assert.equal(observed[1]?.unrestricted, true);
    assert.equal(observed[1]?.actor, "canonical-admin");
    assert.deepEqual(observed[1]?.elevation, {
      kind: "platform_permission",
      principalId: "canonical-admin",
      permission: "platform.admin",
      reason: "platform.admin"
    });
  });
});

function projectResponse(found: boolean) {
  return {
    ok: true as const,
    kind: "platform_project" as const,
    generatedAt: "2026-08-11T00:00:00.000Z",
    project: found ? {
      projectId: scope.projectId,
      name: "Project A",
      portfolio: "Tests",
      role: "owner" as const,
      status: "active" as const,
      icon: "folder-close",
      createdAt: "2026-08-11T00:00:00.000Z",
      createdBy: "owner",
      updatedAt: "2026-08-11T00:00:00.000Z",
      updatedBy: "owner",
      tags: [],
      members: []
    } : null
  };
}
