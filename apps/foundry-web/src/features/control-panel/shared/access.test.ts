import { describe, expect, it } from "vitest";
import type { PlatformAuthSessionResponse } from "../../../shared/types";
import { accountAdministrationTargets, isAuthManager } from "../../auth/account-settings/accountSettingsModel";
import {
  AUTH_AUDIT_READ_PERMISSION,
  AUTH_IDENTITY_SOURCES_MANAGE_PERMISSION,
  AUTH_SERVICE_ACCOUNTS_MANAGE_PERMISSION,
  AUTH_SESSIONS_MANAGE_PERMISSION,
  AUTH_USERS_MANAGE_PERMISSION,
  controlPanelViewForSession,
  sessionCanGrantPlatformPermissions,
  sessionCanOpenControlPanelView,
  sessionHasPlatformPermission
} from "./access";

function sessionWithPermissions(permissions: string[]): PlatformAuthSessionResponse {
  return {
    ok: true,
    authenticated: true,
    auth: {
      configured: true,
      bootstrapRequired: false,
      userCount: 1,
      sessionCount: 1,
      serviceAccountCount: 0
    },
    user: {
      userId: "user_manager",
      username: "manager",
      displayName: "Manager",
      status: "active",
      roles: [],
      groups: [],
      permissions,
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString()
    }
  } as unknown as PlatformAuthSessionResponse;
}

function sessionWithLegacyAdminRole(): PlatformAuthSessionResponse {
  const session = sessionWithPermissions([]);
  session.user!.roles = ["admin", "platform-admin"];
  return session;
}

describe("Control Panel auth administration access", () => {
  it("keeps each delegated permission scoped to its own administration surface", () => {
    const usersOnly = sessionWithPermissions([AUTH_USERS_MANAGE_PERMISSION]);

    expect(sessionHasPlatformPermission(usersOnly, AUTH_USERS_MANAGE_PERMISSION)).toBe(true);
    expect(sessionHasPlatformPermission(usersOnly, AUTH_IDENTITY_SOURCES_MANAGE_PERMISSION)).toBe(false);
    expect(sessionHasPlatformPermission(usersOnly, AUTH_SERVICE_ACCOUNTS_MANAGE_PERMISSION)).toBe(false);
    expect(sessionHasPlatformPermission(usersOnly, AUTH_SESSIONS_MANAGE_PERMISSION)).toBe(false);
    expect(sessionHasPlatformPermission(usersOnly, AUTH_AUDIT_READ_PERMISSION)).toBe(false);
  });

  it("still exposes account administration navigation for every granular auth manager", () => {
    for (const permission of [
      AUTH_USERS_MANAGE_PERMISSION,
      AUTH_IDENTITY_SOURCES_MANAGE_PERMISSION,
      AUTH_SERVICE_ACCOUNTS_MANAGE_PERMISSION,
      AUTH_SESSIONS_MANAGE_PERMISSION,
      AUTH_AUDIT_READ_PERMISSION
    ]) {
      expect(isAuthManager(sessionWithPermissions([permission]))).toBe(true);
    }
    expect(accountAdministrationTargets(sessionWithPermissions([AUTH_USERS_MANAGE_PERMISSION])))
      .toEqual(["organizationPermissions"]);
    expect(accountAdministrationTargets(sessionWithPermissions([AUTH_SESSIONS_MANAGE_PERMISSION])))
      .toEqual(["sessionManagement"]);
    expect(accountAdministrationTargets(sessionWithPermissions([AUTH_AUDIT_READ_PERMISSION])))
      .toEqual(["auditLog"]);
  });

  it("does not treat unexpanded legacy role strings as permissions", () => {
    const legacy = sessionWithLegacyAdminRole();
    expect(sessionHasPlatformPermission(legacy, AUTH_USERS_MANAGE_PERMISSION)).toBe(false);
    expect(isAuthManager(legacy)).toBe(false);
    expect(accountAdministrationTargets(legacy)).toEqual([]);
  });

  it("only lets delegated managers grant permissions already in their effective scope", () => {
    const usersOnly = sessionWithPermissions([AUTH_USERS_MANAGE_PERMISSION]);

    expect(sessionCanGrantPlatformPermissions(usersOnly, [AUTH_USERS_MANAGE_PERMISSION])).toBe(true);
    expect(sessionCanGrantPlatformPermissions(usersOnly, [
      AUTH_USERS_MANAGE_PERMISSION,
      AUTH_AUDIT_READ_PERMISSION
    ])).toBe(false);
    expect(sessionCanGrantPlatformPermissions(sessionWithPermissions(["platform.admin"]), [
      AUTH_USERS_MANAGE_PERMISSION,
      AUTH_AUDIT_READ_PERMISSION
    ])).toBe(true);
  });

  it("limits delegated managers to their exact Control Panel surfaces", () => {
    const sessionManager = sessionWithPermissions([AUTH_SESSIONS_MANAGE_PERMISSION]);

    expect(sessionCanOpenControlPanelView(sessionManager, "sessionManagement")).toBe(true);
    expect(sessionCanOpenControlPanelView(sessionManager, "aipSettings")).toBe(true);
    expect(sessionCanOpenControlPanelView(sessionManager, "organizationPermissions")).toBe(false);
    expect(sessionCanOpenControlPanelView(sessionManager, "simulationPlanning")).toBe(false);
    expect(controlPanelViewForSession(sessionManager, "simulationPlanning")).toBe("sessionManagement");
  });

  it("keeps the complete Control Panel available to platform administrators", () => {
    const platformAdmin = sessionWithPermissions(["platform.admin"]);

    expect(sessionCanOpenControlPanelView(platformAdmin, "home")).toBe(true);
    expect(sessionCanOpenControlPanelView(platformAdmin, "simulationPlanning")).toBe(true);
    expect(controlPanelViewForSession(platformAdmin, "simulationPlanning")).toBe("simulationPlanning");
  });
});
