import { describe, expect, it } from "vitest";
import { createI18nFromMessages } from "../../../../i18n/core";
import type { PlatformAuthGrantCatalogResponse, PlatformAuthSessionResponse } from "../../../../shared/types";
import { serviceAccountGrantOptions } from "./serviceAccountGrantOptions";

function sessionWithPermissions(permissions: string[]): PlatformAuthSessionResponse {
  return {
    ok: true,
    authenticated: true,
    auth: { configured: true, bootstrapRequired: false, userCount: 1, sessionCount: 1, serviceAccountCount: 0 },
    user: {
      userId: "delegated-manager",
      username: "delegated-manager",
      displayName: "Delegated manager",
      status: "active",
      roles: [],
      groups: [],
      permissions,
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString()
    }
  } as unknown as PlatformAuthSessionResponse;
}

const catalog = {
  ok: true,
  kind: "platform_auth_grant_catalog",
  generatedAt: new Date(0).toISOString(),
  roles: [
    { id: "user-manager", label: "User manager", description: "", permissions: ["auth.users.manage"], builtIn: false, assignable: true },
    { id: "audit-reader", label: "Audit reader", description: "", permissions: ["auth.audit.read"], builtIn: false, assignable: true },
    { id: "reserved", label: "Reserved", description: "", permissions: [], builtIn: true, assignable: false }
  ],
  permissions: [
    { id: "auth.users.manage", label: "Manage users", description: "", category: "Platform security" },
    { id: "auth.audit.read", label: "Read audit", description: "", category: "Platform security" }
  ],
  groups: [
    { groupId: "grantable-group", name: "grantable-group", displayName: "Grantable", status: "active", roles: [], permissions: ["auth.users.manage"], createdAt: new Date(0).toISOString(), updatedAt: new Date(0).toISOString() },
    { groupId: "privileged-group", name: "privileged-group", displayName: "Privileged", status: "active", roles: [], permissions: ["auth.audit.read"], createdAt: new Date(0).toISOString(), updatedAt: new Date(0).toISOString() },
    { groupId: "role-privileged-group", name: "role-privileged-group", displayName: "Role privileged", status: "active", roles: ["audit-reader"], permissions: [], createdAt: new Date(0).toISOString(), updatedAt: new Date(0).toISOString() },
    { groupId: "disabled-group", name: "disabled-group", displayName: "Disabled", status: "disabled", roles: [], permissions: [], createdAt: new Date(0).toISOString(), updatedAt: new Date(0).toISOString() }
  ]
} satisfies PlatformAuthGrantCatalogResponse;

describe("service account delegated grant options", () => {
  it("only enables grants already present in the delegated manager's effective permissions", () => {
    const options = serviceAccountGrantOptions(
      catalog,
      sessionWithPermissions(["auth.service-accounts.manage", "auth.users.manage"]),
      createI18nFromMessages("en-US", {})
    );

    expect(options.roles.map(({ id, assignable }) => [id, assignable])).toEqual([
      ["user-manager", true],
      ["audit-reader", false],
      ["reserved", false]
    ]);
    expect(options.groups.map(({ id, assignable }) => [id, assignable])).toEqual([
      ["grantable-group", true],
      ["privileged-group", false],
      ["role-privileged-group", false],
      ["disabled-group", false]
    ]);
    expect(options.permissions.map(({ id, assignable }) => [id, assignable])).toEqual([
      ["auth.users.manage", true],
      ["auth.audit.read", false]
    ]);
  });

  it("lets platform administrators grant every active assignable catalog entry", () => {
    const options = serviceAccountGrantOptions(catalog, sessionWithPermissions(["platform.admin"]), createI18nFromMessages("en-US", {}));
    expect(options.roles.find((option) => option.id === "audit-reader")?.assignable).toBe(true);
    expect(options.roles.find((option) => option.id === "reserved")?.assignable).toBe(false);
    expect(options.groups.find((option) => option.id === "privileged-group")?.assignable).toBe(true);
    expect(options.groups.find((option) => option.id === "disabled-group")?.assignable).toBe(false);
    expect(options.permissions.every((option) => option.assignable)).toBe(true);
  });
});
