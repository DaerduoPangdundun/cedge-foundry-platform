import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PlatformAuthUser } from "#shared/identity";
import { createPlatformAuthAccessOperations } from "./platform_auth_service_access.js";
import type { PlatformAuthRepository } from "./platform_auth_repository.js";

describe("platform auth object-security references", () => {
  it("exposes a bounded reference catalog without requiring identity-administration permission", async () => {
    const operations = service();
    const catalog = await operations.objectSecurityReferenceCatalog!(actor());

    assert.deepEqual(catalog.roles.map((role) => role.id), ["operator"]);
    assert.deepEqual(catalog.permissions.map((permission) => permission.id), ["logic.run"]);
  });

  it("resolves active, disabled, and unknown references inside the actor tenant", async () => {
    const scopes: unknown[] = [];
    const operations = service({
      listUsersByIds: async (_ids, scope) => {
        scopes.push(scope);
        return [
          { userId: "user-active", status: "active" },
          { userId: "user-disabled", status: "disabled" }
        ] as never;
      },
      listGroupsByIds: async (_ids, scope) => {
        scopes.push(scope);
        return [
          { groupId: "group-active", name: "operators", status: "active" },
          { groupId: "group-disabled", name: "retired", status: "disabled" }
        ] as never;
      }
    });

    const result = await operations.validateObjectSecurityReferences!({
      userIds: ["user-active", "user-disabled", "user-missing"],
      groupIds: ["group-active", "retired", "group-missing"],
      roleIds: ["operator", "missing-role"],
      permissionIds: ["logic.run", "missing.permission"]
    }, actor());

    assert.deepEqual(result.unknownUserIds, ["user-missing"]);
    assert.deepEqual(result.disabledUserIds, ["user-disabled"]);
    assert.deepEqual(result.unknownGroupIds, ["group-missing"]);
    assert.deepEqual(result.disabledGroupIds, ["retired"]);
    assert.deepEqual(result.unknownRoleIds, ["missing-role"]);
    assert.deepEqual(result.unknownPermissionIds, ["missing.permission"]);
    assert.deepEqual(scopes, [
      { organizationId: "org-one", spaceId: "space-one" },
      { organizationId: "org-one", spaceId: "space-one" }
    ]);
  });

  it("supports the internal authoritative tenant boundary without an actor", async () => {
    const scopes: unknown[] = [];
    const operations = service({
      listUsersByIds: async (_ids, scope) => {
        scopes.push(scope);
        return [];
      },
      listGroupsByIds: async (_ids, scope) => {
        scopes.push(scope);
        return [];
      }
    });

    const result = await operations.validateObjectSecurityReferencesForTenant!({
      userIds: ["missing-user"],
      groupIds: [],
      roleIds: [],
      permissionIds: []
    }, { organizationId: "tenant-two", spaceId: "space-two" });

    assert.deepEqual(result.unknownUserIds, ["missing-user"]);
    assert.deepEqual(scopes, [
      { organizationId: "tenant-two", spaceId: "space-two" },
      { organizationId: "tenant-two", spaceId: "space-two" }
    ]);
  });
});

function service(overrides: Partial<PlatformAuthRepository> = {}) {
  const repository = {
    listUsersByIds: async () => [],
    listGroupsByIds: async () => [],
    ...overrides
  } as unknown as PlatformAuthRepository;
  return createPlatformAuthAccessOperations({
    repository,
    sessionSecret: "test-session-secret-with-sufficient-length",
    isPublicRoute: () => false,
    requireAuthorizationModel: async () => ({
      ok: true,
      kind: "platform_auth_authorization_model",
      generatedAt: "2026-08-11T00:00:00.000Z",
      permissions: [{
        id: "logic.run",
        label: "Run Logic",
        description: "Run Logic",
        category: "Logic"
      }],
      roles: [{
        id: "operator",
        label: "Operator",
        description: "Operator",
        permissions: ["logic.run"],
        builtIn: true,
        assignable: true
      }],
      roleSets: []
    })
  });
}

function actor(): PlatformAuthUser {
  return {
    userId: "owner-one",
    username: "owner-one",
    displayName: "Owner One",
    organizationId: "org-one",
    defaultSpaceId: "space-one",
    status: "active",
    roles: [],
    groups: [],
    permissions: [],
    createdAt: "2026-08-11T00:00:00.000Z",
    updatedAt: "2026-08-11T00:00:00.000Z"
  };
}
