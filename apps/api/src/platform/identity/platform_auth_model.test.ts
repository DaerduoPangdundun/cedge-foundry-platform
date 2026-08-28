import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assertPlatformPermission,
  effectiveAccessForUser,
  hasPlatformPermission,
  isAdmin,
  principalForUser,
  platformAuthAuthorizationModel,
  platformUserPermissionSet,
  PLATFORM_PERMISSION_AIP_CONTROL_MANAGE,
  PLATFORM_PERMISSION_AIP_CREDENTIAL_WRITE_PLATFORM,
  PLATFORM_PERMISSION_AIP_CREDENTIAL_WRITE_USER,
  PLATFORM_PERMISSION_AGENT_MANAGE,
  PLATFORM_PERMISSION_AGENT_RUN,
  PLATFORM_PERMISSION_AUTH_AUDIT_READ,
  PLATFORM_PERMISSION_AUTH_IDENTITY_SOURCES_MANAGE,
  PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE,
  PLATFORM_PERMISSION_AUTH_SESSIONS_MANAGE,
  PLATFORM_PERMISSION_AUTH_USERS_MANAGE,
  PLATFORM_PERMISSION_BILLING_MANAGE,
  PLATFORM_PERMISSION_GOVERNED_TASK_WORKER,
  PLATFORM_PERMISSION_SIMULATION_FLEET_SAMPLER_COORDINATE,
  PLATFORM_PERMISSION_SIMULATION_FLEET_TELEMETRY_WRITE,
  PLATFORM_PERMISSION_SIMULATION_WORKER_EXECUTE,
  PLATFORM_PERMISSION_LOGIC_MANAGE,
  PLATFORM_PERMISSION_LOGIC_RUN,
  PLATFORM_PERMISSION_ONTOLOGY_OBJECT_SECURITY_MANAGE,
  PLATFORM_PERMISSION_OBJECT_SET_POLICY_MANAGE,
  PLATFORM_PERMISSION_PLATFORM_ADMIN,
  PLATFORM_PERMISSION_PROJECT_CREATE,
  PLATFORM_PERMISSION_PROJECT_MANAGE,
  PLATFORM_PERMISSION_MARKETPLACE_READ_LOCAL,
  PLATFORM_PERMISSION_MARKETPLACE_LINK_TO_LOCAL,
  PLATFORM_PERMISSION_MARKETPLACE_INSTALL_FROM_LOCAL,
  PLATFORM_PERMISSION_MARKETPLACE_USE_RESOURCE_AS_INPUT,
  PLATFORM_PERMISSION_FOUNDRY_DATA_GET_FILES,
  PLATFORM_PERMISSION_SQL_DOWNLOAD,
  PLATFORM_PERMISSION_SQL_PREVIEW,
  PLATFORM_PERMISSION_SQL_READ,
  PLATFORM_PERMISSION_SQL_WORKSHEET_READ,
  PLATFORM_PERMISSION_SQL_WORKSHEET_WRITE,
  PlatformAuthError,
  type PlatformAuthUser
} from "./platform_auth_model.js";

describe("platform auth permission model", () => {
  it("expands the platform administrator role into platform permissions", () => {
    const admin = authUser({
      roles: ["platform-admin"],
      permissions: []
    });

    assert.equal(isAdmin(admin), true);
    assert.equal(hasPlatformPermission(admin, PLATFORM_PERMISSION_AUTH_USERS_MANAGE), true);
    assert.equal(hasPlatformPermission(admin, PLATFORM_PERMISSION_AUTH_IDENTITY_SOURCES_MANAGE), true);
    assert.equal(hasPlatformPermission(admin, PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE), true);
    assert.equal(hasPlatformPermission(admin, PLATFORM_PERMISSION_AUTH_SESSIONS_MANAGE), true);
    assert.equal(hasPlatformPermission(admin, PLATFORM_PERMISSION_AUTH_AUDIT_READ), true);
    assert.equal(hasPlatformPermission(admin, PLATFORM_PERMISSION_AIP_CONTROL_MANAGE), true);
    assert.equal(hasPlatformPermission(admin, PLATFORM_PERMISSION_AIP_CREDENTIAL_WRITE_PLATFORM), true);
    assert.equal(hasPlatformPermission(admin, PLATFORM_PERMISSION_LOGIC_MANAGE), true);
    assert.equal(hasPlatformPermission(admin, PLATFORM_PERMISSION_AGENT_MANAGE), true);
    assert.equal(hasPlatformPermission(admin, PLATFORM_PERMISSION_PROJECT_MANAGE), true);
    assert.equal(hasPlatformPermission(admin, PLATFORM_PERMISSION_ONTOLOGY_OBJECT_SECURITY_MANAGE), true);
    assert.equal(hasPlatformPermission(admin, PLATFORM_PERMISSION_OBJECT_SET_POLICY_MANAGE), true);
    assert.equal(platformUserPermissionSet(admin).has(PLATFORM_PERMISSION_PLATFORM_ADMIN), true);
  });

  it("publishes platform-admin without the removed admin compatibility role", () => {
    const model = platformAuthAuthorizationModel();
    const canonical = model.roles.find((role) => role.id === "platform-admin");

    assert.equal(canonical?.assignable, true);
    assert.equal(canonical?.permissions.includes(PLATFORM_PERMISSION_BILLING_MANAGE), true);
    assert.equal(model.roles.some((role) => role.id === "admin"), false);
    assert.deepEqual(model.roles.filter((role) => role.defaultForNewUsers).map((role) => role.id), ["operator"]);
    assert.equal(model.permissions.find((permission) => permission.id === "platform.admin")?.label, "Full platform access");
    assert.equal(model.permissions.find((permission) => permission.id === PLATFORM_PERMISSION_OBJECT_SET_POLICY_MANAGE)?.category, "Ontology security");
  });

  it("treats platform admin permission as full platform access", () => {
    const delegatedAdmin = authUser({
      roles: [],
      permissions: [PLATFORM_PERMISSION_PLATFORM_ADMIN]
    });

    assert.equal(isAdmin(delegatedAdmin), true);
    assert.equal(hasPlatformPermission(delegatedAdmin, PLATFORM_PERMISSION_AUTH_USERS_MANAGE), true);
    assert.equal(hasPlatformPermission(delegatedAdmin, PLATFORM_PERMISSION_AIP_CREDENTIAL_WRITE_PLATFORM), true);
  });

  it("returns self-access descriptors for canonical grants", () => {
    const access = effectiveAccessForUser(authUser({ roles: ["platform-admin"], permissions: [] }));

    assert.deepEqual(access.roles.map((role) => role.id), ["platform-admin"]);
    assert.equal(access.roles[0]?.label, "Platform administrator");
    assert.equal(access.permissions.some((permission) => permission.id === PLATFORM_PERMISSION_PLATFORM_ADMIN), true);
    assert.equal(access.permissions.every((permission) => Boolean(permission.label && permission.category)), true);
  });

  it("allows delegated permissions without making the user an admin", () => {
    const userManager = authUser({
      roles: [],
      permissions: [PLATFORM_PERMISSION_AUTH_USERS_MANAGE]
    });

    assert.equal(isAdmin(userManager), false);
    assert.doesNotThrow(() => assertPlatformPermission(userManager, PLATFORM_PERMISSION_AUTH_USERS_MANAGE));
    assert.equal(hasPlatformPermission(userManager, PLATFORM_PERMISSION_AUTH_IDENTITY_SOURCES_MANAGE), false);
    assert.equal(hasPlatformPermission(userManager, PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE), false);
    assert.equal(hasPlatformPermission(userManager, PLATFORM_PERMISSION_AUTH_SESSIONS_MANAGE), false);
    assert.equal(hasPlatformPermission(userManager, PLATFORM_PERMISSION_AUTH_AUDIT_READ), false);
    assert.equal(hasPlatformPermission(userManager, PLATFORM_PERMISSION_AIP_CONTROL_MANAGE), false);
  });

  it("keeps operators limited to user-scoped model credentials", () => {
    const operator = authUser({
      roles: ["operator"],
      permissions: []
    });

    assert.equal(hasPlatformPermission(operator, PLATFORM_PERMISSION_AIP_CREDENTIAL_WRITE_USER), true);
    assert.equal(hasPlatformPermission(operator, PLATFORM_PERMISSION_AIP_CREDENTIAL_WRITE_PLATFORM), false);
    assert.equal(hasPlatformPermission(operator, PLATFORM_PERMISSION_AIP_CONTROL_MANAGE), false);
    assert.equal(hasPlatformPermission(operator, PLATFORM_PERMISSION_LOGIC_RUN), true);
    assert.equal(hasPlatformPermission(operator, PLATFORM_PERMISSION_LOGIC_MANAGE), false);
    assert.equal(hasPlatformPermission(operator, PLATFORM_PERMISSION_AGENT_RUN), true);
    assert.equal(hasPlatformPermission(operator, PLATFORM_PERMISSION_AGENT_MANAGE), false);
    assert.equal(hasPlatformPermission(operator, PLATFORM_PERMISSION_PROJECT_CREATE), true);
    assert.equal(hasPlatformPermission(operator, PLATFORM_PERMISSION_PROJECT_MANAGE), false);
    assert.equal(hasPlatformPermission(operator, PLATFORM_PERMISSION_MARKETPLACE_LINK_TO_LOCAL), true);
    assert.equal(hasPlatformPermission(operator, PLATFORM_PERMISSION_SQL_PREVIEW), true);
    assert.equal(hasPlatformPermission(operator, PLATFORM_PERMISSION_SQL_READ), true);
    assert.equal(hasPlatformPermission(operator, PLATFORM_PERMISSION_SQL_DOWNLOAD), true);
    assert.equal(hasPlatformPermission(operator, PLATFORM_PERMISSION_SQL_WORKSHEET_READ), true);
    assert.equal(hasPlatformPermission(operator, PLATFORM_PERMISSION_SQL_WORKSHEET_WRITE), true);
    assert.deepEqual(principalForUser(operator).permissions, [
      PLATFORM_PERMISSION_AIP_CREDENTIAL_WRITE_USER,
      PLATFORM_PERMISSION_LOGIC_RUN,
      PLATFORM_PERMISSION_AGENT_RUN,
      PLATFORM_PERMISSION_PROJECT_CREATE,
      PLATFORM_PERMISSION_MARKETPLACE_READ_LOCAL,
      PLATFORM_PERMISSION_MARKETPLACE_LINK_TO_LOCAL,
      PLATFORM_PERMISSION_MARKETPLACE_INSTALL_FROM_LOCAL,
      PLATFORM_PERMISSION_MARKETPLACE_USE_RESOURCE_AS_INPUT,
      PLATFORM_PERMISSION_FOUNDRY_DATA_GET_FILES,
      PLATFORM_PERMISSION_SQL_PREVIEW,
      PLATFORM_PERMISSION_SQL_READ,
      PLATFORM_PERMISSION_SQL_DOWNLOAD,
      PLATFORM_PERMISSION_SQL_WORKSHEET_READ,
      PLATFORM_PERMISSION_SQL_WORKSHEET_WRITE
    ]);
    assert.throws(
      () => assertPlatformPermission(operator, PLATFORM_PERMISSION_AIP_CREDENTIAL_WRITE_PLATFORM),
      (error) => error instanceof PlatformAuthError && error.status === 403
    );
  });

  it("splits author roles from runtime operator access", () => {
    const logicAuthor = authUser({
      roles: ["logic-author"],
      permissions: []
    });
    const agentAuthor = authUser({
      roles: ["agent-author"],
      permissions: []
    });

    assert.equal(hasPlatformPermission(logicAuthor, PLATFORM_PERMISSION_LOGIC_RUN), true);
    assert.equal(hasPlatformPermission(logicAuthor, PLATFORM_PERMISSION_LOGIC_MANAGE), true);
    assert.equal(hasPlatformPermission(logicAuthor, PLATFORM_PERMISSION_AGENT_MANAGE), false);
    assert.equal(hasPlatformPermission(agentAuthor, PLATFORM_PERMISSION_AGENT_RUN), true);
    assert.equal(hasPlatformPermission(agentAuthor, PLATFORM_PERMISSION_AGENT_MANAGE), true);
    assert.equal(hasPlatformPermission(agentAuthor, PLATFORM_PERMISSION_LOGIC_MANAGE), false);
  });

  it("supports delegated project managers without platform admin", () => {
    const projectManager = authUser({
      roles: ["project-manager"],
      permissions: []
    });

    assert.equal(isAdmin(projectManager), false);
    assert.equal(hasPlatformPermission(projectManager, PLATFORM_PERMISSION_PROJECT_CREATE), true);
    assert.equal(hasPlatformPermission(projectManager, PLATFORM_PERMISSION_PROJECT_MANAGE), true);
    assert.equal(hasPlatformPermission(projectManager, PLATFORM_PERMISSION_AUTH_USERS_MANAGE), false);
  });

  it("keeps governed task workers on a dedicated least-privilege role", () => {
    const worker = authUser({ roles: ["governed-task-worker"], permissions: [] });

    assert.equal(isAdmin(worker), false);
    assert.equal(hasPlatformPermission(worker, PLATFORM_PERMISSION_GOVERNED_TASK_WORKER), true);
    assert.equal(hasPlatformPermission(worker, PLATFORM_PERMISSION_PLATFORM_ADMIN), false);
    assert.equal(hasPlatformPermission(worker, PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE), false);
    assert.deepEqual(principalForUser(worker).permissions, [PLATFORM_PERMISSION_GOVERNED_TASK_WORKER]);
    const role = platformAuthAuthorizationModel().roles.find((item) => item.id === "governed-task-worker");
    assert.equal(role?.label, "Governed task worker");
    assert.deepEqual(role?.permissions, [PLATFORM_PERMISSION_GOVERNED_TASK_WORKER]);
  });

  it("keeps Simulation fleet samplers on a dedicated least-privilege role", () => {
    const sampler = authUser({ roles: ["simulation-fleet-sampler"], permissions: [] });

    assert.equal(isAdmin(sampler), false);
    assert.equal(hasPlatformPermission(sampler, PLATFORM_PERMISSION_SIMULATION_FLEET_SAMPLER_COORDINATE), true);
    assert.equal(hasPlatformPermission(sampler, PLATFORM_PERMISSION_SIMULATION_FLEET_TELEMETRY_WRITE), true);
    assert.equal(hasPlatformPermission(sampler, PLATFORM_PERMISSION_SIMULATION_WORKER_EXECUTE), false);
    assert.equal(hasPlatformPermission(sampler, PLATFORM_PERMISSION_PLATFORM_ADMIN), false);
    assert.equal(hasPlatformPermission(sampler, PLATFORM_PERMISSION_AUTH_SERVICE_ACCOUNTS_MANAGE), false);
    assert.deepEqual(principalForUser(sampler).permissions, [
      PLATFORM_PERMISSION_SIMULATION_FLEET_SAMPLER_COORDINATE,
      PLATFORM_PERMISSION_SIMULATION_FLEET_TELEMETRY_WRITE
    ]);
    const role = platformAuthAuthorizationModel().roles.find((item) => item.id === "simulation-fleet-sampler");
    assert.equal(role?.label, "Simulation fleet sampler");
    assert.deepEqual(role?.permissions, [
      PLATFORM_PERMISSION_SIMULATION_FLEET_SAMPLER_COORDINATE,
      PLATFORM_PERMISSION_SIMULATION_FLEET_TELEMETRY_WRITE
    ]);
  });

  it("keeps Simulation worker runtimes on a dedicated least-privilege role", () => {
    const worker = authUser({ roles: ["simulation-worker-runtime"], permissions: [] });

    assert.equal(isAdmin(worker), false);
    assert.equal(hasPlatformPermission(worker, PLATFORM_PERMISSION_SIMULATION_WORKER_EXECUTE), true);
    assert.equal(hasPlatformPermission(worker, PLATFORM_PERMISSION_SIMULATION_FLEET_SAMPLER_COORDINATE), false);
    assert.equal(hasPlatformPermission(worker, PLATFORM_PERMISSION_SIMULATION_FLEET_TELEMETRY_WRITE), false);
    assert.equal(hasPlatformPermission(worker, PLATFORM_PERMISSION_PROJECT_MANAGE), false);
    assert.deepEqual(principalForUser(worker).permissions, [PLATFORM_PERMISSION_SIMULATION_WORKER_EXECUTE]);
    const role = platformAuthAuthorizationModel().roles.find((item) => item.id === "simulation-worker-runtime");
    assert.equal(role?.label, "Simulation worker runtime");
    assert.deepEqual(role?.permissions, [PLATFORM_PERMISSION_SIMULATION_WORKER_EXECUTE]);
  });

  it("inherits permissions from active user groups", () => {
    const user = authUser({
      groups: ["group_aip_managers"],
      permissions: []
    });
    const groups = [
      {
        groupId: "group_aip_managers",
        name: "aip-managers",
        displayName: "AIP Managers",
        status: "active" as const,
        roles: [],
        permissions: [PLATFORM_PERMISSION_AIP_CONTROL_MANAGE],
        createdAt: new Date(0).toISOString(),
        updatedAt: new Date(0).toISOString()
      },
      {
        groupId: "group_disabled",
        name: "disabled",
        displayName: "Disabled",
        status: "disabled" as const,
        roles: ["admin"],
        permissions: [],
        createdAt: new Date(0).toISOString(),
        updatedAt: new Date(0).toISOString()
      }
    ];

    assert.equal(hasPlatformPermission(user, PLATFORM_PERMISSION_AIP_CONTROL_MANAGE, groups), true);
    assert.equal(hasPlatformPermission(user, PLATFORM_PERMISSION_PLATFORM_ADMIN, groups), false);
    const principal = principalForUser(user, groups);
    assert.deepEqual(principal.permissions, [PLATFORM_PERMISSION_AIP_CONTROL_MANAGE]);
    assert.deepEqual(principal.groups, ["group_aip_managers", "aip-managers"]);
  });

  it("merges object-security grants from active groups without inventing conflicting attributes", () => {
    const user = authUser({
      organizationId: "org-home",
      organizationIds: ["org-direct"],
      markingIds: ["marking-direct"],
      classificationIds: ["classification-direct"],
      attributes: {
        region: "direct-region",
        clearance: 4
      },
      groups: ["group-security-a", "security-b"]
    });
    const groups = [
      {
        groupId: "group-security-a",
        name: "security-a",
        displayName: "Security A",
        status: "active" as const,
        roles: ["project-manager"],
        permissions: [],
        organizationIds: ["org-a"],
        markingIds: ["marking-a"],
        classificationIds: ["classification-a"],
        attributes: { region: "group-a", desk: "operations", shared: true },
        createdAt: new Date(0).toISOString(),
        updatedAt: new Date(0).toISOString()
      },
      {
        groupId: "group-security-b",
        name: "security-b",
        displayName: "Security B",
        status: "active" as const,
        roles: ["logic-author"],
        permissions: [],
        organizationIds: ["org-b"],
        markingIds: ["marking-b"],
        classificationIds: ["classification-b"],
        attributes: { region: "group-b", desk: "operations", shared: true },
        createdAt: new Date(0).toISOString(),
        updatedAt: new Date(0).toISOString()
      }
    ];

    const principal = principalForUser(user, groups);

    assert.deepEqual(new Set(principal.roles), new Set(["project-manager", "logic-author"]));
    assert.deepEqual(new Set(principal.organizationIds), new Set(["org-home", "org-direct", "org-a", "org-b"]));
    assert.deepEqual(new Set(principal.markingIds), new Set(["marking-direct", "marking-a", "marking-b"]));
    assert.deepEqual(
      new Set(principal.classificationIds),
      new Set(["classification-direct", "classification-a", "classification-b"])
    );
    assert.deepEqual(principal.attributes, {
      region: "direct-region",
      desk: "operations",
      shared: true,
      clearance: 4
    });
    assert.equal(principal.permissions?.includes(PLATFORM_PERMISSION_PROJECT_MANAGE), true);
    assert.equal(principal.permissions?.includes(PLATFORM_PERMISSION_LOGIC_MANAGE), true);
  });

  it("ignores disabled group object-security grants", () => {
    const principal = principalForUser(authUser({ groups: ["group-disabled"] }), [{
      groupId: "group-disabled",
      name: "disabled",
      displayName: "Disabled",
      status: "disabled",
      roles: ["platform-admin"],
      permissions: [PLATFORM_PERMISSION_PLATFORM_ADMIN],
      organizationIds: ["org-hidden"],
      markingIds: ["marking-hidden"],
      classificationIds: ["classification-hidden"],
      attributes: { hidden: true },
      createdAt: new Date(0).toISOString(),
      updatedAt: new Date(0).toISOString()
    }]);

    assert.deepEqual(principal.roles, []);
    assert.deepEqual(principal.permissions, []);
    assert.equal(principal.organizationIds, undefined);
    assert.equal(principal.markingIds, undefined);
    assert.equal(principal.classificationIds, undefined);
    assert.equal(principal.attributes, undefined);
  });
});

function authUser(patch: Partial<PlatformAuthUser>): PlatformAuthUser {
  return {
    userId: "user_1",
    username: "user1",
    displayName: "User 1",
    status: "active",
    roles: [],
    groups: [],
    permissions: [],
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
    ...patch
  };
}
